use std::collections::{BTreeMap, HashMap, HashSet};
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;
use std::sync::Mutex;

use encoding_rs::UTF_16BE;
use pdf_extract::{Dictionary, Document, Object, ObjectId, PlainTextOutput};

use super::TocEntry;

const MAX_OUTLINE_ITEMS: usize = 2000;
const MAX_OUTLINE_DEPTH: usize = 32;
const MAX_NAME_TREE_DEPTH: usize = 16;
const PDF_UNOUTLINED_CHUNK_PAGES: usize = 10;
const PDF_SINGLE_PAGE_CHAPTER_LIMIT: usize = 30;

#[derive(Debug, Clone)]
pub(crate) struct PdfChapterMeta {
    pub index: usize,
    pub title: String,
    pub start_page: usize,
    pub end_page: usize,
}

pub(crate) struct PdfBook {
    doc: Mutex<Document>,
    page_numbers: Vec<u32>,
    pub chapters: Vec<PdfChapterMeta>,
    pub toc: Vec<TocEntry>,
    page_cache: Mutex<HashMap<usize, String>>,
}

impl PdfBook {
    pub(crate) fn open(path: &str) -> Result<Self, String> {
        let path_owned = path.to_owned();
        let doc_result = panic::catch_unwind(AssertUnwindSafe(move || {
            let mut doc = Document::load(Path::new(&path_owned)).map_err(|e| e.to_string())?;
            if doc.is_encrypted() {
                doc.decrypt("").map_err(|_| {
                    "This PDF is password-protected and its text cannot be extracted".to_string()
                })?;
            }
            Ok::<Document, String>(doc)
        }));
        let doc = match doc_result {
            Ok(Ok(doc)) => doc,
            Ok(Err(err)) => return Err(err),
            Err(_) => return Err("failed to parse PDF structure".into()),
        };

        let pages: BTreeMap<u32, ObjectId> = doc.get_pages();
        if pages.is_empty() {
            return Err("PDF contains no pages".into());
        }

        let mut page_numbers = Vec::with_capacity(pages.len());
        let mut page_index_by_id: HashMap<ObjectId, usize> = HashMap::with_capacity(pages.len());
        for (idx, (&pdf_page_num, &obj_id)) in pages.iter().enumerate() {
            let one_based = idx + 1;
            page_numbers.push(pdf_page_num);
            page_index_by_id.insert(obj_id, one_based);
        }
        let total_pages = page_numbers.len();

        let outlines = panic::catch_unwind(AssertUnwindSafe(|| {
            extract_outlines(&doc, &page_index_by_id)
        }))
        .unwrap_or_default();

        let (chapters, toc) = build_pdf_structure(total_pages, outlines);

        Ok(Self {
            doc: Mutex::new(doc),
            page_numbers,
            chapters,
            toc,
            page_cache: Mutex::new(HashMap::new()),
        })
    }

    pub(crate) fn total_pages(&self) -> usize {
        self.page_numbers.len()
    }

    pub(crate) fn page_text(&self, one_based_page: usize) -> Result<String, String> {
        if one_based_page == 0 || one_based_page > self.page_numbers.len() {
            return Err(format!(
                "page {one_based_page} is out of range (1..={})",
                self.page_numbers.len()
            ));
        }
        if let Ok(cache) = self.page_cache.lock() {
            if let Some(cached) = cache.get(&one_based_page) {
                return Ok(cached.clone());
            }
        }

        let pdf_page_num = self.page_numbers[one_based_page - 1];
        let extracted = {
            let doc = self
                .doc
                .lock()
                .map_err(|_| "PDF document lock poisoned".to_string())?;
            let result = panic::catch_unwind(AssertUnwindSafe(|| {
                let mut buf = String::new();
                let mut output = PlainTextOutput::new(&mut buf);
                pdf_extract::output_doc_page(&doc, &mut output, pdf_page_num)
                    .map_err(|e| e.to_string())?;
                Ok::<String, String>(buf)
            }));
            match result {
                Ok(Ok(raw)) => clean_pdf_page_text(&raw),
                Ok(Err(_)) | Err(_) => String::new(),
            }
        };

        if let Ok(mut cache) = self.page_cache.lock() {
            cache.insert(one_based_page, extracted.clone());
        }
        Ok(extracted)
    }

    pub(crate) fn cached_chapter_char_count(&self, chapter_index: usize) -> Option<usize> {
        let meta = self.chapters.get(chapter_index)?;
        let cache = self.page_cache.lock().ok()?;
        let mut total = 0usize;
        let mut non_empty = 0usize;
        for page in meta.start_page..=meta.end_page {
            let text = cache.get(&page)?;
            if !text.is_empty() {
                if non_empty > 0 {
                    total += 2;
                }
                total += text.chars().count();
                non_empty += 1;
            }
        }
        Some(total)
    }

    pub(crate) fn chapter_text(&self, chapter_index: usize) -> Result<String, String> {
        let meta = self
            .chapters
            .get(chapter_index)
            .ok_or_else(|| format!("chapterIndex {chapter_index} out of range"))?;
        self.pages_text(meta.start_page, meta.end_page)
    }

    pub(crate) fn pages_text(&self, start_page: usize, end_page: usize) -> Result<String, String> {
        let total = self.total_pages();
        if start_page == 0 || end_page == 0 || start_page > end_page || end_page > total {
            return Err(format!(
                "invalid page range {start_page}..={end_page} (book has {total} pages)"
            ));
        }
        let mut parts = Vec::new();
        for page in start_page..=end_page {
            let text = self.page_text(page)?;
            if !text.is_empty() {
                parts.push(text);
            }
        }
        Ok(parts.join("\n\n"))
    }

    /// Lazily read pages `start_page..=end_page` until `offset + limit` characters are available
    /// (stopping early on large PDFs when reading from the start).
    pub(crate) fn read_pages_window(
        &self,
        start_page: usize,
        end_page: usize,
        offset: usize,
        limit: usize,
    ) -> Result<PdfWindowSlice, String> {
        let total = self.total_pages();
        if start_page == 0 || end_page == 0 || start_page > end_page || end_page > total {
            return Err(format!(
                "invalid page range {start_page}..={end_page} (book has {total} pages)"
            ));
        }

        // We want `limit` chars starting at `offset`, plus 1 lookahead char to know `has_more`.
        let needed_end = offset.saturating_add(limit).saturating_add(1);
        let mut collected = String::new();
        let mut collected_chars = 0usize;
        let mut last_scanned_page = start_page - 1;
        let mut hit_needed = false;

        for page in start_page..=end_page {
            let text = self.page_text(page)?;
            last_scanned_page = page;
            if !text.is_empty() {
                if !collected.is_empty() {
                    collected.push_str("\n\n");
                    collected_chars += 2;
                }
                collected_chars += text.chars().count();
                collected.push_str(&text);
            }
            if collected_chars >= needed_end {
                hit_needed = true;
                break;
            }
        }

        let scanned_all = !hit_needed && last_scanned_page == end_page;
        let (slice, returned_chars) = super::slice_chars(&collected, offset, limit);
        let has_more = if scanned_all {
            offset.saturating_add(returned_chars) < collected_chars
        } else {
            // We stopped early because we already have at least 1 char beyond `offset + limit`.
            true
        };
        let total_chars = scanned_all.then_some(collected_chars);

        Ok(PdfWindowSlice {
            content: slice,
            returned_chars,
            total_chars,
            has_more,
            next_offset: has_more.then(|| offset.saturating_add(returned_chars)),
        })
    }

    pub(crate) fn chapter_index_for_page(&self, page: usize) -> Option<usize> {
        self.chapters
            .iter()
            .find(|ch| page >= ch.start_page && page <= ch.end_page)
            .map(|ch| ch.index)
    }
}

pub(crate) struct PdfWindowSlice {
    pub content: String,
    pub returned_chars: usize,
    pub total_chars: Option<usize>,
    pub has_more: bool,
    pub next_offset: Option<usize>,
}

#[derive(Debug, Clone)]
struct RawOutlineItem {
    title: String,
    level: usize,
    start_page: usize,
}

fn build_pdf_structure(
    total_pages: usize,
    outlines: Vec<RawOutlineItem>,
) -> (Vec<PdfChapterMeta>, Vec<TocEntry>) {
    if outlines.is_empty() {
        let mut chapters = Vec::new();
        let mut toc = Vec::new();
        if total_pages <= PDF_SINGLE_PAGE_CHAPTER_LIMIT {
            for page in 1..=total_pages {
                let idx = page - 1;
                let title = format!("Page {page}");
                chapters.push(PdfChapterMeta {
                    index: idx,
                    title: title.clone(),
                    start_page: page,
                    end_page: page,
                });
                toc.push(TocEntry {
                    title,
                    level: 0,
                    chapter_index: idx,
                    char_offset: None,
                    char_count: None,
                    start_page: Some(page),
                    end_page: Some(page),
                });
            }
        } else {
            let mut start = 1usize;
            while start <= total_pages {
                let end = (start + PDF_UNOUTLINED_CHUNK_PAGES - 1).min(total_pages);
                let idx = chapters.len();
                let title = if start == end {
                    format!("Page {start}")
                } else {
                    format!("Pages {start}-{end}")
                };
                chapters.push(PdfChapterMeta {
                    index: idx,
                    title: title.clone(),
                    start_page: start,
                    end_page: end,
                });
                toc.push(TocEntry {
                    title,
                    level: 0,
                    chapter_index: idx,
                    char_offset: None,
                    char_count: None,
                    start_page: Some(start),
                    end_page: Some(end),
                });
                start = end + 1;
            }
        }
        return (chapters, toc);
    }

    // Build contiguous non-overlapping chapter spans from outline start pages.
    let mut first_title_by_page: BTreeMap<usize, String> = BTreeMap::new();
    for item in &outlines {
        if item.start_page >= 1 && item.start_page <= total_pages {
            first_title_by_page
                .entry(item.start_page)
                .or_insert_with(|| item.title.clone());
        }
    }
    if first_title_by_page.is_empty() {
        return build_pdf_structure(total_pages, Vec::new());
    }

    let mut boundaries: Vec<(usize, String)> = first_title_by_page.into_iter().collect();
    if boundaries[0].0 > 1 {
        boundaries.insert(0, (1, "Front Matter".into()));
    }

    let mut chapters = Vec::with_capacity(boundaries.len());
    for (idx, (start_page, title)) in boundaries.iter().enumerate() {
        let end_page = boundaries
            .get(idx + 1)
            .map(|(next_start, _)| next_start.saturating_sub(1).max(*start_page))
            .unwrap_or(total_pages);
        chapters.push(PdfChapterMeta {
            index: idx,
            title: title.clone(),
            start_page: *start_page,
            end_page,
        });
    }

    let toc = outlines
        .into_iter()
        .filter_map(|item| {
            let chapter = chapters
                .iter()
                .find(|ch| item.start_page >= ch.start_page && item.start_page <= ch.end_page)?;
            Some(TocEntry {
                title: item.title,
                level: item.level,
                chapter_index: chapter.index,
                char_offset: None,
                char_count: None,
                start_page: Some(item.start_page),
                end_page: Some(chapter.end_page),
            })
        })
        .collect();

    (chapters, toc)
}

fn extract_outlines(
    doc: &Document,
    page_index_by_id: &HashMap<ObjectId, usize>,
) -> Vec<RawOutlineItem> {
    let Ok(catalog) = doc.catalog() else {
        return Vec::new();
    };
    let Some(outlines_root) = catalog
        .get(b"Outlines")
        .ok()
        .and_then(|obj| resolve_dict(doc, obj))
    else {
        return Vec::new();
    };
    let Some(first_ref) = outlines_root
        .get(b"First")
        .ok()
        .and_then(|obj| obj.as_reference().ok())
    else {
        return Vec::new();
    };

    let named_dests = collect_named_destinations(doc, catalog);
    let mut visited = HashSet::new();
    let mut items = Vec::new();
    walk_outline_chain(
        doc,
        first_ref,
        0,
        page_index_by_id,
        &named_dests,
        &mut visited,
        &mut items,
    );
    items
}

fn walk_outline_chain(
    doc: &Document,
    start_id: ObjectId,
    level: usize,
    page_index_by_id: &HashMap<ObjectId, usize>,
    named_dests: &HashMap<Vec<u8>, Object>,
    visited: &mut HashSet<ObjectId>,
    out: &mut Vec<RawOutlineItem>,
) {
    if level > MAX_OUTLINE_DEPTH || out.len() >= MAX_OUTLINE_ITEMS {
        return;
    }
    let mut current = Some(start_id);
    while let Some(id) = current {
        if out.len() >= MAX_OUTLINE_ITEMS || !visited.insert(id) {
            break;
        }
        let Some(dict) = doc.get_object(id).ok().and_then(|obj| obj.as_dict().ok()) else {
            break;
        };

        if let Some(title) = dict
            .get(b"Title")
            .ok()
            .and_then(|obj| resolve_object(doc, obj))
            .and_then(decode_pdf_string)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
        {
            if let Some(page) = resolve_outline_page(doc, dict, page_index_by_id, named_dests) {
                out.push(RawOutlineItem {
                    title,
                    level,
                    start_page: page,
                });
            }
        }

        if let Some(child_id) = dict
            .get(b"First")
            .ok()
            .and_then(|obj| obj.as_reference().ok())
        {
            walk_outline_chain(
                doc,
                child_id,
                level + 1,
                page_index_by_id,
                named_dests,
                visited,
                out,
            );
        }

        current = dict
            .get(b"Next")
            .ok()
            .and_then(|obj| obj.as_reference().ok());
    }
}

fn resolve_outline_page(
    doc: &Document,
    dict: &Dictionary,
    page_index_by_id: &HashMap<ObjectId, usize>,
    named_dests: &HashMap<Vec<u8>, Object>,
) -> Option<usize> {
    if let Ok(dest) = dict.get(b"Dest") {
        if let Some(page) = resolve_dest_to_page(doc, dest, page_index_by_id, named_dests) {
            return Some(page);
        }
    }
    if let Ok(action_obj) = dict.get(b"A") {
        if let Some(action) = resolve_dict(doc, action_obj) {
            if let Ok(subtype) = action.get(b"S").and_then(Object::as_name) {
                if subtype == b"GoTo" {
                    if let Ok(dest) = action.get(b"D") {
                        return resolve_dest_to_page(doc, dest, page_index_by_id, named_dests);
                    }
                }
            }
        }
    }
    None
}

fn resolve_dest_to_page(
    doc: &Document,
    dest: &Object,
    page_index_by_id: &HashMap<ObjectId, usize>,
    named_dests: &HashMap<Vec<u8>, Object>,
) -> Option<usize> {
    let resolved = resolve_object(doc, dest)?;
    match resolved {
        Object::Array(arr) => dest_array_page(arr, page_index_by_id),
        Object::Dictionary(dict) => {
            let d = dict.get(b"D").ok()?;
            let inner = resolve_object(doc, d)?;
            match inner {
                Object::Array(arr) => dest_array_page(arr, page_index_by_id),
                _ => None,
            }
        }
        Object::String(bytes, _) | Object::Name(bytes) => {
            let target = named_dests.get(bytes)?;
            resolve_dest_to_page(doc, target, page_index_by_id, named_dests)
        }
        _ => None,
    }
}

fn dest_array_page(
    arr: &[Object],
    page_index_by_id: &HashMap<ObjectId, usize>,
) -> Option<usize> {
    match arr.first()? {
        Object::Reference(page_id) => page_index_by_id.get(page_id).copied(),
        Object::Integer(zero_based) if *zero_based >= 0 => Some(*zero_based as usize + 1),
        _ => None,
    }
}

fn collect_named_destinations(doc: &Document, catalog: &Dictionary) -> HashMap<Vec<u8>, Object> {
    let mut map = HashMap::new();
    // PDF 1.1 style /Catalog /Dests dictionary
    if let Some(dests_dict) = catalog
        .get(b"Dests")
        .ok()
        .and_then(|obj| resolve_dict(doc, obj))
    {
        for (name, val) in dests_dict.iter() {
            map.insert(name.clone(), val.clone());
        }
    }
    // PDF 1.2+ style /Catalog /Names /Dests name tree
    if let Some(names_dict) = catalog
        .get(b"Names")
        .ok()
        .and_then(|obj| resolve_dict(doc, obj))
    {
        if let Some(dests_tree) = names_dict
            .get(b"Dests")
            .ok()
            .and_then(|obj| resolve_dict(doc, obj))
        {
            let mut visited = HashSet::new();
            walk_name_tree(doc, dests_tree, 0, &mut visited, &mut map);
        }
    }
    map
}

fn walk_name_tree(
    doc: &Document,
    node: &Dictionary,
    depth: usize,
    visited: &mut HashSet<ObjectId>,
    out: &mut HashMap<Vec<u8>, Object>,
) {
    if depth > MAX_NAME_TREE_DEPTH || out.len() >= MAX_OUTLINE_ITEMS * 2 {
        return;
    }
    if let Ok(Object::Array(names)) = node.get(b"Names").and_then(|o| {
        resolve_object(doc, o).ok_or(pdf_extract::Error::ObjectNotFound((0, 0)))
    }) {
        for pair in names.chunks(2) {
            if let [Object::String(key, _) | Object::Name(key), value] = pair {
                out.insert(key.clone(), value.clone());
            }
        }
    }
    if let Ok(Object::Array(kids)) = node.get(b"Kids").and_then(|o| {
        resolve_object(doc, o).ok_or(pdf_extract::Error::ObjectNotFound((0, 0)))
    }) {
        for kid in kids {
            if let Ok(kid_id) = kid.as_reference() {
                if !visited.insert(kid_id) {
                    continue;
                }
            }
            if let Some(kid_dict) = resolve_dict(doc, kid) {
                walk_name_tree(doc, kid_dict, depth + 1, visited, out);
            }
        }
    }
}

fn resolve_object<'a>(doc: &'a Document, obj: &'a Object) -> Option<&'a Object> {
    match obj {
        Object::Reference(id) => doc.get_object(*id).ok(),
        other => Some(other),
    }
}

fn resolve_dict<'a>(doc: &'a Document, obj: &'a Object) -> Option<&'a Dictionary> {
    resolve_object(doc, obj)?.as_dict().ok()
}

fn decode_pdf_string(obj: &Object) -> Option<String> {
    let bytes = match obj {
        Object::String(bytes, _) => bytes.as_slice(),
        Object::Name(bytes) => bytes.as_slice(),
        _ => return None,
    };
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let (decoded, _, _) = UTF_16BE.decode(rest);
        return Some(decoded.into_owned());
    }
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return Some(String::from_utf8_lossy(rest).into_owned());
    }
    if let Ok(valid) = std::str::from_utf8(bytes) {
        return Some(valid.to_owned());
    }
    // PDFDocEncoding / Latin-1 fallback
    Some(bytes.iter().map(|&b| char::from(b)).collect())
}

fn clean_pdf_page_text(raw: &str) -> String {
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");
    let mut lines: Vec<String> = Vec::new();
    let mut empty_run = 0usize;
    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            if !lines.is_empty() && empty_run == 0 {
                lines.push(String::new());
            }
            empty_run += 1;
        } else {
            empty_run = 0;
            lines.push(trimmed.to_string());
        }
    }
    while lines.last().is_some_and(String::is_empty) {
        lines.pop();
    }
    lines.join("\n")
}
