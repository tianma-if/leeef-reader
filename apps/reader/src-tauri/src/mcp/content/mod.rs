mod html;
mod pdf;

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::panic::{self, AssertUnwindSafe};
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use mobi::headers::{Compression as MobiCompression, Encryption as MobiEncryption, TextEncoding as MobiTextEncoding};
use regex::Regex;
use rmcp::schemars;
use roxmltree::{Document, Node};
use serde::{Deserialize, Serialize};

use crate::cfi::{self, Position};
use crate::db::{Book, ReadingProgress};
use crate::epub::{read_xml, resolve_href};

use self::html::{decode_text_bytes, extract_html_document};
use self::pdf::PdfBook;

const MAX_RECAP_CHARS: usize = 1200;
const CACHE_CAPACITY: usize = 4;
const MAX_EPUB_ENTRY_BYTES: u64 = 16 << 20;
const DEFAULT_CONTENT_LIMIT: usize = 20_000;
const MAX_CONTENT_LIMIT: usize = 100_000;
const DEFAULT_SEARCH_LIMIT: usize = 10;
const MAX_SEARCH_LIMIT: usize = 50;
const DEFAULT_SEARCH_CONTEXT: usize = 180;
const MAX_SEARCH_CONTEXT: usize = 1_000;
const MAX_COLLECTED_SEARCH_MATCHES: usize = 1_000;
const TXT_LONG_CHUNK_THRESHOLD: usize = 30_000;
const TXT_CHUNK_TARGET_CHARS: usize = 15_000;

static TXT_HEADING_RE: OnceLock<Regex> = OnceLock::new();
static MOBI_PAGEBREAK_RE: OnceLock<Regex> = OnceLock::new();
static MOBI_HEADING_SPLIT_RE: OnceLock<Regex> = OnceLock::new();
static FB2_BINARY_RE: OnceLock<Regex> = OnceLock::new();

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BookFormat {
    Epub,
    Txt,
    Fb2,
    Pdf,
    Mobi,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct CacheKey {
    path: String,
    media_type: String,
    len: u64,
    modified_nanos: u128,
}

#[derive(Clone, Default)]
pub(super) struct BookContentCache {
    entries: Arc<Mutex<Vec<(CacheKey, Arc<ParsedBook>)>>>,
}

impl BookContentCache {
    pub(super) fn load(&self, path: &str, media_type: &str) -> Result<Arc<ParsedBook>, String> {
        let meta = fs::metadata(path).map_err(|e| e.to_string())?;
        let modified_nanos = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let key = CacheKey {
            path: path.to_owned(),
            media_type: media_type.to_owned(),
            len: meta.len(),
            modified_nanos,
        };

        if let Ok(mut guard) = self.entries.lock() {
            if let Some(pos) = guard.iter().position(|(k, _)| *k == key) {
                let entry = guard.remove(pos);
                let book = entry.1.clone();
                guard.push(entry);
                return Ok(book);
            }
        }

        let parsed = Arc::new(parse_book(path, media_type)?);
        if let Ok(mut guard) = self.entries.lock() {
            guard.retain(|(k, _)| *k != key);
            if guard.len() >= CACHE_CAPACITY {
                guard.remove(0);
            }
            guard.push((key, parsed.clone()));
        }
        Ok(parsed)
    }
}

pub(crate) struct BookChapter {
    pub index: usize,
    pub title: String,
    pub spine_index: Option<usize>,
    pub text: String,
    pub char_count: usize,
    pub id_offsets: HashMap<String, usize>,
}

pub(crate) struct TextBook {
    pub chapters: Vec<BookChapter>,
    pub toc: Vec<TocEntry>,
    pub total_chars: usize,
}

pub(crate) enum ParsedBook {
    Text(TextBook),
    Pdf(PdfBook),
}

#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct TocEntry {
    pub title: String,
    pub level: usize,
    pub chapter_index: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub char_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub char_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_page: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_page: Option<usize>,
}

#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ChapterSummary {
    pub index: usize,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub char_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_page: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_page: Option<usize>,
}

#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct BookTocOutput {
    pub book_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub media_type: String,
    pub total_chapters: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_chars: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_pages: Option<usize>,
    pub current_progress: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_chapter_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_chapter_title: Option<String>,
    pub toc: Vec<TocEntry>,
    pub chapters: Vec<ChapterSummary>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct BookContentInput {
    pub book_id: String,
    /// Optional 0-based chapter/section index from get_book_toc. Omit to read across the book from offset.
    pub chapter_index: Option<usize>,
    /// Optional 1-based start page for PDF books. Cannot be combined with chapterIndex.
    pub start_page: Option<usize>,
    /// Optional 1-based inclusive end page for PDF books (defaults to startPage when startPage is set).
    pub end_page: Option<usize>,
    /// 0-based character offset within the selected chapter, page range, or full book. Defaults to 0.
    pub offset: Option<usize>,
    /// Maximum characters to return (1 to 100000, defaults to 20000).
    pub limit: Option<usize>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct BookContentOutput {
    pub book_id: String,
    pub title: String,
    pub media_type: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chapter_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chapter_title: Option<String>,
    pub total_chapters: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_page: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_page: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_pages: Option<usize>,
    pub offset: usize,
    pub returned_chars: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_chars: Option<usize>,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prev_chapter_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_chapter_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct SearchBookContentInput {
    /// Optional book ID. Provide to search inside one book (downloads cloud-synced books on demand); omit to search across all locally available books.
    pub book_id: Option<String>,
    /// Case-insensitive substring to search for.
    pub query: Option<String>,
    /// Alternative case-insensitive terms; matching any term counts as a hit.
    pub queries: Option<Vec<String>>,
    /// Optional 0-based chapter index to restrict search (requires bookId).
    pub chapter_index: Option<usize>,
    /// Characters of context to include before and after each match (0 to 1000, defaults to 180).
    pub context_chars: Option<usize>,
    /// 0-based match offset for pagination. Defaults to 0.
    pub offset: Option<usize>,
    /// Maximum matches to return per page (1 to 50, defaults to 10).
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ContentSearchMatch {
    pub book_id: String,
    pub book_title: String,
    pub chapter_index: usize,
    pub chapter_title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page: Option<usize>,
    /// 0-based character offset of this match inside the chapter; pass near this offset to get_book_content to expand context.
    pub match_offset: usize,
    pub matched_term: String,
    pub snippet: String,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct SearchBookContentOutput {
    pub total_matches: usize,
    pub returned_matches: usize,
    pub has_more: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<usize>,
    pub searched_books: usize,
    pub skipped_books: usize,
    pub matches: Vec<ContentSearchMatch>,
}

impl ParsedBook {
    pub(super) fn toc_output(
        &self,
        book: &Book,
        progress: Option<&ReadingProgress>,
    ) -> BookTocOutput {
        let current_chapter_index = self.resolve_current_chapter(progress);
        match self {
            ParsedBook::Text(text_book) => {
                let chapters: Vec<ChapterSummary> = text_book
                    .chapters
                    .iter()
                    .map(|ch| ChapterSummary {
                        index: ch.index,
                        title: ch.title.clone(),
                        char_count: Some(ch.char_count),
                        start_page: None,
                        end_page: None,
                    })
                    .collect();
                let current_chapter_title = current_chapter_index
                    .and_then(|idx| text_book.chapters.get(idx))
                    .map(|ch| ch.title.clone());
                BookTocOutput {
                    book_id: book.id.clone(),
                    title: book.title.clone(),
                    author: book.author.clone(),
                    media_type: book.media_type.clone(),
                    total_chapters: chapters.len(),
                    total_chars: Some(text_book.total_chars),
                    total_pages: None,
                    current_progress: book.progress,
                    current_chapter_index,
                    current_chapter_title,
                    toc: text_book.toc.clone(),
                    chapters,
                }
            }
            ParsedBook::Pdf(pdf) => {
                let chapters: Vec<ChapterSummary> = pdf
                    .chapters
                    .iter()
                    .map(|ch| ChapterSummary {
                        index: ch.index,
                        title: ch.title.clone(),
                        char_count: pdf.cached_chapter_char_count(ch.index),
                        start_page: Some(ch.start_page),
                        end_page: Some(ch.end_page),
                    })
                    .collect();
                let current_chapter_title = current_chapter_index
                    .and_then(|idx| pdf.chapters.get(idx))
                    .map(|ch| ch.title.clone());
                BookTocOutput {
                    book_id: book.id.clone(),
                    title: book.title.clone(),
                    author: book.author.clone(),
                    media_type: book.media_type.clone(),
                    total_chapters: chapters.len(),
                    total_chars: None,
                    total_pages: Some(pdf.total_pages()),
                    current_progress: book.progress,
                    current_chapter_index,
                    current_chapter_title,
                    toc: pdf.toc.clone(),
                    chapters,
                }
            }
        }
    }

    pub(super) fn read_content(
        &self,
        book: &Book,
        input: &BookContentInput,
    ) -> Result<BookContentOutput, String> {
        let offset = input.offset.unwrap_or(0);
        let limit = match input.limit {
            Some(0) => return Err("limit must be between 1 and 100000".into()),
            Some(n) if n > MAX_CONTENT_LIMIT => {
                return Err(format!("limit must be between 1 and {MAX_CONTENT_LIMIT}"));
            }
            Some(n) => n,
            None => DEFAULT_CONTENT_LIMIT,
        };

        let has_page_range = input.start_page.is_some() || input.end_page.is_some();
        if input.chapter_index.is_some() && has_page_range {
            return Err("chapterIndex cannot be combined with startPage/endPage".into());
        }

        match self {
            ParsedBook::Text(text_book) => {
                if has_page_range {
                    return Err("startPage and endPage are only supported for PDF books".into());
                }
                let total_chapters = text_book.chapters.len();
                if let Some(ch_idx) = input.chapter_index {
                    let chapter = text_book.chapters.get(ch_idx).ok_or_else(|| {
                        format!("chapterIndex {ch_idx} is out of range (0..{total_chapters})")
                    })?;
                    let (content, returned_chars) = slice_chars(&chapter.text, offset, limit);
                    let total_chars = chapter.char_count;
                    let has_more = offset.saturating_add(returned_chars) < total_chars;
                    let next_offset = has_more.then(|| offset.saturating_add(returned_chars));
                    let prev_chapter_index = ch_idx.checked_sub(1);
                    let next_chapter_index = (ch_idx + 1 < total_chapters).then_some(ch_idx + 1);
                    let notice = has_more.then(|| {
                        format!(
                            "Chapter truncated at {limit} chars; pass offset={} to continue reading this chapter.",
                            next_offset.unwrap_or(0)
                        )
                    });
                    Ok(BookContentOutput {
                        book_id: book.id.clone(),
                        title: book.title.clone(),
                        media_type: book.media_type.clone(),
                        content,
                        chapter_index: Some(ch_idx),
                        chapter_title: Some(chapter.title.clone()),
                        total_chapters,
                        start_page: None,
                        end_page: None,
                        total_pages: None,
                        offset,
                        returned_chars,
                        total_chars: Some(total_chars),
                        has_more,
                        next_offset,
                        prev_chapter_index,
                        next_chapter_index,
                        notice,
                    })
                } else {
                    let full = text_book.full_text();
                    let total_chars = text_book.total_chars;
                    let (content, returned_chars) = slice_chars(&full, offset, limit);
                    let has_more = offset.saturating_add(returned_chars) < total_chars;
                    let next_offset = has_more.then(|| offset.saturating_add(returned_chars));
                    let notice = has_more.then(|| {
                        if total_chapters > 1 {
                            format!(
                                "Returned {returned_chars} of {total_chars} chars. Call get_book_toc to read by chapterIndex, or pass offset={} to continue.",
                                next_offset.unwrap_or(0)
                            )
                        } else {
                            format!(
                                "Returned {returned_chars} of {total_chars} chars. Pass offset={} to continue.",
                                next_offset.unwrap_or(0)
                            )
                        }
                    });
                    Ok(BookContentOutput {
                        book_id: book.id.clone(),
                        title: book.title.clone(),
                        media_type: book.media_type.clone(),
                        content,
                        chapter_index: None,
                        chapter_title: None,
                        total_chapters,
                        start_page: None,
                        end_page: None,
                        total_pages: None,
                        offset,
                        returned_chars,
                        total_chars: Some(total_chars),
                        has_more,
                        next_offset,
                        prev_chapter_index: None,
                        next_chapter_index: None,
                        notice,
                    })
                }
            }
            ParsedBook::Pdf(pdf) => {
                let total_pages = pdf.total_pages();
                let total_chapters = pdf.chapters.len();
                let (chapter_index, chapter_title, start_page, end_page, prev_ch, next_ch) =
                    if let Some(ch_idx) = input.chapter_index {
                        let ch = pdf.chapters.get(ch_idx).ok_or_else(|| {
                            format!("chapterIndex {ch_idx} is out of range (0..{total_chapters})")
                        })?;
                        (
                            Some(ch_idx),
                            Some(ch.title.clone()),
                            ch.start_page,
                            ch.end_page,
                            ch_idx.checked_sub(1),
                            (ch_idx + 1 < total_chapters).then_some(ch_idx + 1),
                        )
                    } else if has_page_range {
                        let start = input.start_page.or(input.end_page).unwrap_or(1);
                        let end = input.end_page.unwrap_or(start);
                        (None, None, start, end, None, None)
                    } else {
                        (None, None, 1, total_pages, None, None)
                    };

                let window = pdf.read_pages_window(start_page, end_page, offset, limit)?;
                let notice = if window.returned_chars == 0 && offset == 0 {
                    Some(
                        "No selectable text was found in the requested PDF pages (this PDF may be scanned images)."
                            .into(),
                    )
                } else if window.has_more {
                    Some(format!(
                        "Returned {} chars from pages {start_page}-{end_page}. Pass offset={} to continue, or narrow with chapterIndex / startPage & endPage.",
                        window.returned_chars,
                        window.next_offset.unwrap_or(0)
                    ))
                } else {
                    None
                };

                Ok(BookContentOutput {
                    book_id: book.id.clone(),
                    title: book.title.clone(),
                    media_type: book.media_type.clone(),
                    content: window.content,
                    chapter_index,
                    chapter_title,
                    total_chapters,
                    start_page: Some(start_page),
                    end_page: Some(end_page),
                    total_pages: Some(total_pages),
                    offset,
                    returned_chars: window.returned_chars,
                    total_chars: window.total_chars,
                    has_more: window.has_more,
                    next_offset: window.next_offset,
                    prev_chapter_index: prev_ch,
                    next_chapter_index: next_ch,
                    notice,
                })
            }
        }
    }

    pub(super) fn read_chapter_full(&self, chapter_index: usize) -> Result<String, String> {
        match self {
            ParsedBook::Text(text_book) => text_book
                .chapters
                .get(chapter_index)
                .map(|ch| ch.text.clone())
                .ok_or_else(|| {
                    format!(
                        "chapterIndex {chapter_index} is out of range (0..{})",
                        text_book.chapters.len()
                    )
                }),
            ParsedBook::Pdf(pdf) => pdf.chapter_text(chapter_index),
        }
    }

    pub(super) fn full_text(&self) -> Result<String, String> {
        match self {
            ParsedBook::Text(text_book) => Ok(text_book.full_text()),
            ParsedBook::Pdf(pdf) => pdf.pages_text(1, pdf.total_pages()),
        }
    }

    pub(super) fn search_into(
        &self,
        book: &Book,
        terms: &[(String, String)],
        chapter_filter: Option<usize>,
        context_chars: usize,
        out: &mut Vec<ContentSearchMatch>,
        max_total: usize,
    ) -> Result<(), String> {
        match self {
            ParsedBook::Text(text_book) => {
                if let Some(ch_idx) = chapter_filter {
                    let chapter = text_book.chapters.get(ch_idx).ok_or_else(|| {
                        format!(
                            "chapterIndex {ch_idx} is out of range (0..{})",
                            text_book.chapters.len()
                        )
                    })?;
                    collect_matches_in_text(
                        &chapter.text,
                        0,
                        terms,
                        context_chars,
                        &book.id,
                        &book.title,
                        chapter.index,
                        &chapter.title,
                        None,
                        out,
                        max_total,
                    );
                } else {
                    for chapter in &text_book.chapters {
                        if out.len() >= max_total {
                            break;
                        }
                        collect_matches_in_text(
                            &chapter.text,
                            0,
                            terms,
                            context_chars,
                            &book.id,
                            &book.title,
                            chapter.index,
                            &chapter.title,
                            None,
                            out,
                            max_total,
                        );
                    }
                }
            }
            ParsedBook::Pdf(pdf) => {
                let chapters: Vec<&pdf::PdfChapterMeta> = if let Some(ch_idx) = chapter_filter {
                    let ch = pdf.chapters.get(ch_idx).ok_or_else(|| {
                        format!(
                            "chapterIndex {ch_idx} is out of range (0..{})",
                            pdf.chapters.len()
                        )
                    })?;
                    vec![ch]
                } else {
                    pdf.chapters.iter().collect()
                };
                for chapter in chapters {
                    if out.len() >= max_total {
                        break;
                    }
                    let mut chapter_offset = 0usize;
                    let mut non_empty_pages = 0usize;
                    for page in chapter.start_page..=chapter.end_page {
                        if out.len() >= max_total {
                            break;
                        }
                        let page_text = pdf.page_text(page)?;
                        if page_text.is_empty() {
                            continue;
                        }
                        if non_empty_pages > 0 {
                            chapter_offset += 2; // "\n\n" separator between pages
                        }
                        collect_matches_in_text(
                            &page_text,
                            chapter_offset,
                            terms,
                            context_chars,
                            &book.id,
                            &book.title,
                            chapter.index,
                            &chapter.title,
                            Some(page),
                            out,
                            max_total,
                        );
                        chapter_offset += page_text.chars().count();
                        non_empty_pages += 1;
                    }
                }
            }
        }
        Ok(())
    }

    fn resolve_current_chapter(&self, progress: Option<&ReadingProgress>) -> Option<usize> {
        let progress = progress?;
        match self {
            ParsedBook::Text(text_book) => {
                if let Some(target_spine) = spine_index_from_locator(&progress.locator) {
                    if let Some(ch) = text_book
                        .chapters
                        .iter()
                        .find(|ch| ch.spine_index == Some(target_spine))
                    {
                        return Some(ch.index);
                    }
                    if let Some(ch) = text_book
                        .chapters
                        .iter()
                        .find(|ch| ch.spine_index.is_some_and(|s| s >= target_spine))
                    {
                        return Some(ch.index);
                    }
                }
                if let Some(title) = progress
                    .chapter_title
                    .as_deref()
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                {
                    if let Some(ch) = text_book
                        .chapters
                        .iter()
                        .find(|ch| ch.title.trim().eq_ignore_ascii_case(title))
                    {
                        return Some(ch.index);
                    }
                    if let Some(entry) = text_book
                        .toc
                        .iter()
                        .find(|entry| entry.title.trim().eq_ignore_ascii_case(title))
                    {
                        return Some(entry.chapter_index);
                    }
                }
                None
            }
            ParsedBook::Pdf(pdf) => {
                if let Some(page) = progress.page.filter(|&p| p >= 1) {
                    if let Some(idx) = pdf.chapter_index_for_page(page as usize) {
                        return Some(idx);
                    }
                }
                if let Some(title) = progress
                    .chapter_title
                    .as_deref()
                    .map(str::trim)
                    .filter(|t| !t.is_empty())
                {
                    if let Some(ch) = pdf
                        .chapters
                        .iter()
                        .find(|ch| ch.title.trim().eq_ignore_ascii_case(title))
                    {
                        return Some(ch.index);
                    }
                }
                None
            }
        }
    }
}

impl TextBook {
    fn from_chapters(chapters: Vec<BookChapter>, toc: Vec<TocEntry>) -> Self {
        let total_chars = if chapters.is_empty() {
            0
        } else {
            chapters.iter().map(|c| c.char_count).sum::<usize>() + (chapters.len() - 1) * 2
        };
        let toc = if toc.is_empty() {
            chapters
                .iter()
                .map(|ch| TocEntry {
                    title: ch.title.clone(),
                    level: 0,
                    chapter_index: ch.index,
                    char_offset: None,
                    char_count: Some(ch.char_count),
                    start_page: None,
                    end_page: None,
                })
                .collect()
        } else {
            toc
        };
        Self {
            chapters,
            toc,
            total_chars,
        }
    }

    fn full_text(&self) -> String {
        if self.chapters.len() == 1 {
            return self.chapters[0].text.clone();
        }
        let mut out = String::new();
        for (idx, chapter) in self.chapters.iter().enumerate() {
            if idx > 0 {
                out.push_str("\n\n");
            }
            out.push_str(&chapter.text);
        }
        out
    }
}

#[cfg(test)]
pub fn extract_book_text(path: &str, media_type: &str) -> Result<String, String> {
    parse_book(path, media_type)?.full_text()
}

pub(super) fn normalize_search_terms(
    query: Option<&str>,
    queries: Option<&[String]>,
) -> Result<Vec<(String, String)>, String> {
    let mut raw = Vec::new();
    if let Some(q) = query {
        let trimmed = q.trim();
        if !trimmed.is_empty() {
            raw.push(trimmed.to_string());
        }
    }
    if let Some(list) = queries {
        for q in list {
            let trimmed = q.trim();
            if !trimmed.is_empty() {
                raw.push(trimmed.to_string());
            }
        }
    }
    let mut seen = HashSet::new();
    let mut terms = Vec::new();
    for term in raw {
        let lower = term.to_lowercase();
        if seen.insert(lower.clone()) {
            terms.push((term, lower));
        }
    }
    if terms.is_empty() {
        return Err("provide at least one non-empty query or queries term".into());
    }
    Ok(terms)
}

pub(super) fn search_books(
    cache: &BookContentCache,
    books: &[Book],
    input: &SearchBookContentInput,
) -> Result<SearchBookContentOutput, String> {
    let terms = normalize_search_terms(input.query.as_deref(), input.queries.as_deref())?;
    if input.chapter_index.is_some() && input.book_id.is_none() {
        return Err("chapterIndex requires bookId".into());
    }
    let context_chars = input
        .context_chars
        .unwrap_or(DEFAULT_SEARCH_CONTEXT)
        .min(MAX_SEARCH_CONTEXT);
    let offset = input.offset.unwrap_or(0);
    let limit = match input.limit {
        Some(0) => return Err("limit must be between 1 and 50".into()),
        Some(n) if n > MAX_SEARCH_LIMIT => {
            return Err(format!("limit must be between 1 and {MAX_SEARCH_LIMIT}"));
        }
        Some(n) => n,
        None => DEFAULT_SEARCH_LIMIT,
    };

    let max_collect = MAX_COLLECTED_SEARCH_MATCHES.max(offset.saturating_add(limit).saturating_add(1));
    let mut all_matches = Vec::new();
    let mut searched_books = 0usize;
    let mut skipped_books = 0usize;
    let single_book = input.book_id.is_some();

    for book in books {
        let Some(path) = book
            .file_path
            .as_deref()
            .filter(|p| book.is_available_locally && Path::new(p).is_file())
        else {
            if single_book {
                return Err("book file is not available locally".into());
            }
            skipped_books += 1;
            continue;
        };
        let parsed = match cache.load(path, &book.media_type) {
            Ok(parsed) => parsed,
            Err(error) => {
                if single_book {
                    return Err(error);
                }
                skipped_books += 1;
                continue;
            }
        };
        searched_books += 1;
        parsed.search_into(
            book,
            &terms,
            input.chapter_index,
            context_chars,
            &mut all_matches,
            max_collect,
        )?;
        if all_matches.len() >= max_collect {
            break;
        }
    }

    let total_matches = all_matches.len();
    let page: Vec<ContentSearchMatch> = all_matches
        .into_iter()
        .skip(offset)
        .take(limit)
        .collect();
    let returned_matches = page.len();
    let has_more = offset.saturating_add(returned_matches) < total_matches;
    let next_offset = has_more.then(|| offset.saturating_add(returned_matches));

    Ok(SearchBookContentOutput {
        total_matches,
        returned_matches,
        has_more,
        next_offset,
        searched_books,
        skipped_books,
        matches: page,
    })
}

fn detect_format(path: &str, media_type: &str) -> Result<BookFormat, String> {
    let base_mime = media_type
        .split(';')
        .next()
        .unwrap_or(media_type)
        .trim()
        .to_ascii_lowercase();
    match base_mime.as_str() {
        "application/epub+zip" => return Ok(BookFormat::Epub),
        "text/plain" => return Ok(BookFormat::Txt),
        "application/x-fictionbook+xml" | "application/fb2" | "application/x-fb2" => {
            return Ok(BookFormat::Fb2);
        }
        "application/pdf" => return Ok(BookFormat::Pdf),
        "application/mobi"
        | "application/x-mobipocket-ebook"
        | "application/azw3"
        | "application/azw"
        | "application/vnd.amazon.ebook"
        | "application/x-mobi8-ebook" => return Ok(BookFormat::Mobi),
        _ => {}
    }

    if let Some(ext) = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
    {
        match ext.as_str() {
            "epub" => return Ok(BookFormat::Epub),
            "txt" => return Ok(BookFormat::Txt),
            "fb2" => return Ok(BookFormat::Fb2),
            "pdf" => return Ok(BookFormat::Pdf),
            "mobi" | "azw3" | "azw" | "prc" => return Ok(BookFormat::Mobi),
            _ => {}
        }
    }

    Err(format!("text extraction is not available for {media_type}"))
}

fn parse_book(path: &str, media_type: &str) -> Result<ParsedBook, String> {
    match detect_format(path, media_type)? {
        BookFormat::Epub => parse_epub(path).map(ParsedBook::Text),
        BookFormat::Txt => parse_txt(path).map(ParsedBook::Text),
        BookFormat::Fb2 => parse_fb2(path).map(ParsedBook::Text),
        BookFormat::Pdf => PdfBook::open(path).map(ParsedBook::Pdf),
        BookFormat::Mobi => parse_mobi(path).map(ParsedBook::Text),
    }
}

fn parse_txt(path: &str) -> Result<TextBook, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let mut text = decode_text_bytes(&bytes);
    if text.contains('\r') {
        text = text.replace("\r\n", "\n").replace('\r', "\n");
    }

    let heading_re = TXT_HEADING_RE.get_or_init(|| {
        Regex::new(concat!(
            r"^(?:",
            r"第[零〇一二三四五六七八九十百千万两0-9]+[章节回部卷篇集话](?:[\s：:、.\-—].*)?",
            r"|(?i)(?:chapter|part|book|section)\s+[0-9ivxlcdm]+(?:[\s:.\-—].*)?",
            r"|(?i)(?:prologue|epilogue|preface|introduction|afterword)(?:[\s:.\-—].*)?",
            r"|(?:序言|前言|引言|楔子|引子|后记|尾声|番外)(?:[\s：:.\-—].*)?",
            r")$"
        ))
        .expect("txt heading regex")
    });

    let mut heading_lines: Vec<(usize, String)> = Vec::new();
    let lines: Vec<&str> = text.lines().collect();
    for (idx, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && trimmed.chars().count() <= 80 && heading_re.is_match(trimmed) {
            heading_lines.push((idx, trimmed.to_string()));
        }
    }

    // Split by detected chapter headings when there are multiple chapters, or a preface + chapter.
    let should_split_headings = heading_lines.len() >= 2
        || (heading_lines.len() == 1
            && heading_lines[0].0 > 0
            && lines[..heading_lines[0].0]
                .iter()
                .any(|line| !line.trim().is_empty()));

    if should_split_headings {
        let mut chapters = Vec::new();
        let first_line = heading_lines[0].0;
        if first_line > 0 {
            let intro = lines[..first_line].join("\n").trim().to_string();
            if !intro.is_empty() {
                let char_count = intro.chars().count();
                chapters.push(BookChapter {
                    index: 0,
                    title: "Front Matter".into(),
                    spine_index: None,
                    text: intro,
                    char_count,
                    id_offsets: HashMap::new(),
                });
            }
        }
        for (i, (start_line, title)) in heading_lines.iter().enumerate() {
            let end_line = heading_lines
                .get(i + 1)
                .map(|(next, _)| *next)
                .unwrap_or(lines.len());
            let body = lines[*start_line..end_line].join("\n").trim().to_string();
            if body.is_empty() {
                continue;
            }
            let char_count = body.chars().count();
            chapters.push(BookChapter {
                index: chapters.len(),
                title: title.clone(),
                spine_index: None,
                text: body,
                char_count,
                id_offsets: HashMap::new(),
            });
        }
        if !chapters.is_empty() {
            return Ok(TextBook::from_chapters(chapters, Vec::new()));
        }
    }

    let total_chars = text.chars().count();
    if total_chars > TXT_LONG_CHUNK_THRESHOLD {
        let chunks = chunk_long_text(&text, TXT_CHUNK_TARGET_CHARS);
        let chapters: Vec<BookChapter> = chunks
            .into_iter()
            .enumerate()
            .map(|(idx, chunk)| {
                let char_count = chunk.chars().count();
                BookChapter {
                    index: idx,
                    title: format!("Part {}", idx + 1),
                    spine_index: None,
                    text: chunk,
                    char_count,
                    id_offsets: HashMap::new(),
                }
            })
            .collect();
        return Ok(TextBook::from_chapters(chapters, Vec::new()));
    }

    let single_title = heading_lines
        .first()
        .map(|(_, t)| t.clone())
        .unwrap_or_else(|| "Full Text".into());
    let chapter = BookChapter {
        index: 0,
        title: single_title,
        spine_index: None,
        text,
        char_count: total_chars,
        id_offsets: HashMap::new(),
    };
    Ok(TextBook::from_chapters(vec![chapter], Vec::new()))
}

fn chunk_long_text(text: &str, target_chars: usize) -> Vec<String> {
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut current_chars = 0usize;

    for para in text.split("\n\n") {
        let trimmed = para.trim();
        if trimmed.is_empty() {
            continue;
        }
        let para_chars = trimmed.chars().count();
        if current_chars > 0 && current_chars + 2 + para_chars > target_chars {
            chunks.push(std::mem::take(&mut current));
            current_chars = 0;
        }
        if para_chars > target_chars && current.is_empty() {
            // Very long single paragraph without blank lines: split on single newlines or char limit.
            let mut offset = 0usize;
            while offset < para_chars {
                let (part, taken) = slice_chars(trimmed, offset, target_chars);
                if !part.is_empty() {
                    chunks.push(part);
                }
                if taken == 0 {
                    break;
                }
                offset += taken;
            }
            continue;
        }
        if !current.is_empty() {
            current.push_str("\n\n");
            current_chars += 2;
        }
        current.push_str(trimmed);
        current_chars += para_chars;
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    if chunks.is_empty() {
        chunks.push(text.to_owned());
    }
    chunks
}

struct ManifestEntry {
    resolved_path: String,
    media_type: String,
    is_nav: bool,
}

#[derive(Debug, Clone)]
struct RawEpubTocItem {
    title: String,
    level: usize,
    resolved_path: String,
    fragment: Option<String>,
}

fn parse_epub(path: &str) -> Result<TextBook, String> {
    let file = File::open(Path::new(path)).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;

    if let Some(book) = parse_epub_via_opf(&mut archive) {
        return Ok(book);
    }
    parse_epub_fallback_zip_order(&mut archive)
}

fn parse_epub_via_opf(archive: &mut zip::ZipArchive<File>) -> Option<TextBook> {
    let opf_path = find_opf_path(archive)?;
    let opf_bytes = read_zip_bytes(archive, &opf_path, MAX_EPUB_ENTRY_BYTES)?;
    let opf_xml = decode_text_bytes(&opf_bytes);
    let opf = Document::parse(&opf_xml).ok()?;
    let package = opf.root_element();
    let manifest = package
        .children()
        .find(|n| n.is_element() && n.has_tag_name("manifest"))?;
    let spine = package
        .children()
        .find(|n| n.is_element() && n.has_tag_name("spine"))?;

    let mut manifest_by_id: HashMap<String, ManifestEntry> = HashMap::new();
    let mut nav_path: Option<String> = None;
    let mut fallback_ncx_path: Option<String> = None;

    for item in manifest
        .children()
        .filter(|n| n.is_element() && n.has_tag_name("item"))
    {
        let Some(id) = item.attribute("id") else {
            continue;
        };
        let Some(href) = item.attribute("href") else {
            continue;
        };
        let Some(resolved) = resolve_href(&opf_path, href) else {
            continue;
        };
        let media_type = item.attribute("media-type").unwrap_or("").to_ascii_lowercase();
        let is_nav = item.attribute("properties").is_some_and(|props| {
            props
                .split_ascii_whitespace()
                .any(|prop| prop.eq_ignore_ascii_case("nav"))
        });
        if is_nav && nav_path.is_none() {
            nav_path = Some(resolved.clone());
        }
        if fallback_ncx_path.is_none() && media_type == "application/x-dtbncx+xml" {
            fallback_ncx_path = Some(resolved.clone());
        }
        manifest_by_id.insert(
            id.to_string(),
            ManifestEntry {
                resolved_path: resolved,
                media_type,
                is_nav,
            },
        );
    }

    let ncx_path = spine
        .attribute("toc")
        .and_then(|id| manifest_by_id.get(id))
        .map(|entry| entry.resolved_path.clone())
        .or(fallback_ncx_path);

    let itemrefs: Vec<Node<'_, '_>> = spine
        .children()
        .filter(|n| n.is_element() && n.has_tag_name("itemref"))
        .collect();
    if itemrefs.is_empty() {
        return None;
    }

    let has_linear = itemrefs
        .iter()
        .any(|node| node.attribute("linear") != Some("no"));

    let mut chapters: Vec<BookChapter> = Vec::new();
    let mut path_to_chapter: HashMap<String, usize> = HashMap::new();
    let mut lower_path_to_chapter: HashMap<String, usize> = HashMap::new();

    for (spine_idx, itemref) in itemrefs.iter().enumerate() {
        if has_linear && itemref.attribute("linear") == Some("no") {
            continue;
        }
        let Some(idref) = itemref.attribute("idref") else {
            continue;
        };
        let Some(entry) = manifest_by_id.get(idref) else {
            continue;
        };
        if !is_readable_epub_doc(&entry.media_type, &entry.resolved_path) {
            continue;
        }
        let Some(bytes) = read_zip_bytes(archive, &entry.resolved_path, MAX_EPUB_ENTRY_BYTES) else {
            continue;
        };
        let raw_html = decode_text_bytes(&bytes);
        let extracted = extract_html_document(&raw_html);
        if extracted.text.trim().is_empty() {
            continue;
        }
        let index = chapters.len();
        let char_count = extracted.text.chars().count();
        let fallback_title = extracted
            .title
            .unwrap_or_else(|| format!("Section {}", index + 1));
        let norm = normalize_zip_path(&entry.resolved_path);
        path_to_chapter.entry(norm.clone()).or_insert(index);
        lower_path_to_chapter
            .entry(norm.to_ascii_lowercase())
            .or_insert(index);
        chapters.push(BookChapter {
            index,
            title: fallback_title,
            spine_index: Some(spine_idx),
            text: extracted.text,
            char_count,
            id_offsets: extracted.id_offsets,
        });
    }

    if chapters.is_empty() {
        return None;
    }

    // Parse TOC from EPUB 3 nav.xhtml first, then fallback to EPUB 2 toc.ncx.
    let mut raw_toc = nav_path
        .as_deref()
        .and_then(|p| parse_epub3_nav_toc(archive, p))
        .unwrap_or_default();
    if raw_toc.is_empty() {
        raw_toc = ncx_path
            .as_deref()
            .and_then(|p| parse_epub2_ncx_toc(archive, p))
            .unwrap_or_default();
    }

    // If a dedicated nav document ended up in chapters even though other chapters exist,
    // keep it navigable if referenced, or let TOC titles refine chapter titles.
    let mut chapter_title_from_toc: HashMap<usize, String> = HashMap::new();
    let mut toc_entries: Vec<TocEntry> = Vec::new();
    for item in raw_toc {
        let norm = normalize_zip_path(&item.resolved_path);
        let Some(&ch_idx) = path_to_chapter
            .get(&norm)
            .or_else(|| lower_path_to_chapter.get(&norm.to_ascii_lowercase()))
        else {
            continue;
        };
        let chapter = &chapters[ch_idx];
        let char_offset = item
            .fragment
            .as_deref()
            .and_then(|frag| chapter.id_offsets.get(frag).copied());
        if char_offset.is_none() || char_offset == Some(0) {
            chapter_title_from_toc
                .entry(ch_idx)
                .or_insert_with(|| item.title.clone());
        }
        toc_entries.push(TocEntry {
            title: item.title,
            level: item.level,
            chapter_index: ch_idx,
            char_offset,
            char_count: (char_offset.is_none() || char_offset == Some(0))
                .then_some(chapter.char_count),
            start_page: None,
            end_page: None,
        });
    }

    for (ch_idx, toc_title) in chapter_title_from_toc {
        if let Some(ch) = chapters.get_mut(ch_idx) {
            ch.title = toc_title;
        }
    }

    // Also skip marking `is_nav` unused if we want:
    let _ = manifest_by_id.values().any(|m| m.is_nav);

    Some(TextBook::from_chapters(chapters, toc_entries))
}

fn find_opf_path(archive: &mut zip::ZipArchive<File>) -> Option<String> {
    if let Some(container_xml) = read_xml(archive, "META-INF/container.xml") {
        if let Ok(container) = Document::parse(&container_xml) {
            let rootfiles = || {
                container
                    .descendants()
                    .filter(|n| n.is_element() && n.has_tag_name("rootfile"))
            };
            if let Some(path) = rootfiles()
                .find(|n| n.attribute("media-type") == Some("application/oebps-package+xml"))
                .or_else(|| rootfiles().next())
                .and_then(|n| n.attribute("full-path"))
            {
                return Some(normalize_zip_path(path));
            }
        }
    }
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(i) {
            if entry.name().to_ascii_lowercase().ends_with(".opf") {
                return Some(entry.name().to_owned());
            }
        }
    }
    None
}

fn parse_epub3_nav_toc(
    archive: &mut zip::ZipArchive<File>,
    nav_path: &str,
) -> Option<Vec<RawEpubTocItem>> {
    let bytes = read_zip_bytes(archive, nav_path, MAX_EPUB_ENTRY_BYTES)?;
    let xml = sanitize_xml_html_entities(&decode_text_bytes(&bytes));
    let doc = Document::parse(&xml).ok()?;

    let navs: Vec<Node<'_, '_>> = doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("nav"))
        .collect();
    let toc_nav = navs
        .iter()
        .copied()
        .find(|n| {
            n.attributes().any(|a| {
                (a.name() == "type" || a.name().ends_with(":type"))
                    && a.value()
                        .split_ascii_whitespace()
                        .any(|tok| tok.eq_ignore_ascii_case("toc"))
            }) || n
                .attribute("role")
                .is_some_and(|r| r.eq_ignore_ascii_case("doc-toc"))
        })
        .or_else(|| navs.first().copied())?;

    let mut out = Vec::new();
    for child in toc_nav.children() {
        if child.is_element()
            && (child.tag_name().name().eq_ignore_ascii_case("ol")
                || child.tag_name().name().eq_ignore_ascii_case("ul"))
        {
            walk_nav_list(child, nav_path, 0, &mut out);
        }
    }
    Some(out)
}

fn walk_nav_list(
    list: Node<'_, '_>,
    nav_path: &str,
    level: usize,
    out: &mut Vec<RawEpubTocItem>,
) {
    if level > 16 || out.len() >= 4000 {
        return;
    }
    for li in list
        .children()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("li"))
    {
        if let Some(anchor) = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("a"))
        {
            if let Some(href) = anchor.attribute("href") {
                let title = collect_node_text(anchor);
                if !title.is_empty() {
                    if let Some((resolved_path, fragment)) =
                        resolve_href_with_fragment(nav_path, href)
                    {
                        out.push(RawEpubTocItem {
                            title,
                            level,
                            resolved_path,
                            fragment,
                        });
                    }
                }
            }
        }
        for child in li.children() {
            if child.is_element()
                && (child.tag_name().name().eq_ignore_ascii_case("ol")
                    || child.tag_name().name().eq_ignore_ascii_case("ul"))
            {
                walk_nav_list(child, nav_path, level + 1, out);
            }
        }
    }
}

fn parse_epub2_ncx_toc(
    archive: &mut zip::ZipArchive<File>,
    ncx_path: &str,
) -> Option<Vec<RawEpubTocItem>> {
    let bytes = read_zip_bytes(archive, ncx_path, MAX_EPUB_ENTRY_BYTES)?;
    let xml = sanitize_xml_html_entities(&decode_text_bytes(&bytes));
    let doc = Document::parse(&xml).ok()?;
    let nav_map = doc
        .descendants()
        .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navMap"))?;
    let mut out = Vec::new();
    walk_ncx_points(nav_map, ncx_path, 0, &mut out);
    Some(out)
}

fn walk_ncx_points(
    parent: Node<'_, '_>,
    ncx_path: &str,
    level: usize,
    out: &mut Vec<RawEpubTocItem>,
) {
    if level > 16 || out.len() >= 4000 {
        return;
    }
    for point in parent
        .children()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navPoint"))
    {
        let title = point
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navLabel"))
            .and_then(|label| {
                label
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("text"))
            })
            .map(collect_node_text)
            .unwrap_or_default();
        let src = point
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("content"))
            .and_then(|c| c.attribute("src"));
        if !title.is_empty() {
            if let Some(src) = src {
                if let Some((resolved_path, fragment)) = resolve_href_with_fragment(ncx_path, src) {
                    out.push(RawEpubTocItem {
                        title,
                        level,
                        resolved_path,
                        fragment,
                    });
                }
            }
        }
        walk_ncx_points(point, ncx_path, level + 1, out);
    }
}

fn parse_epub_fallback_zip_order(archive: &mut zip::ZipArchive<File>) -> Result<TextBook, String> {
    let mut names: Vec<String> = Vec::new();
    for idx in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(idx) {
            let name = entry.name().to_owned();
            let lower = name.to_ascii_lowercase();
            if lower.ends_with(".xhtml") || lower.ends_with(".html") || lower.ends_with(".htm") {
                names.push(name);
            }
        }
    }
    names.sort_by(|a, b| natural_cmp(a, b));

    let mut chapters = Vec::new();
    for name in names {
        let Some(bytes) = read_zip_bytes(archive, &name, MAX_EPUB_ENTRY_BYTES) else {
            continue;
        };
        let extracted = extract_html_document(&decode_text_bytes(&bytes));
        if extracted.text.trim().is_empty() {
            continue;
        }
        let index = chapters.len();
        let char_count = extracted.text.chars().count();
        let title = extracted
            .title
            .unwrap_or_else(|| format!("Section {}", index + 1));
        chapters.push(BookChapter {
            index,
            title,
            spine_index: None,
            text: extracted.text,
            char_count,
            id_offsets: extracted.id_offsets,
        });
    }
    if chapters.is_empty() {
        return Err("EPUB contains no readable XHTML".into());
    }
    Ok(TextBook::from_chapters(chapters, Vec::new()))
}

fn is_readable_epub_doc(media_type: &str, path: &str) -> bool {
    if matches!(
        media_type,
        "application/xhtml+xml" | "text/html" | "application/x-dtbook+xml"
    ) {
        return true;
    }
    if media_type.is_empty() {
        let lower = path.to_ascii_lowercase();
        return lower.ends_with(".xhtml") || lower.ends_with(".html") || lower.ends_with(".htm");
    }
    false
}

fn resolve_href_with_fragment(base_path: &str, href: &str) -> Option<(String, Option<String>)> {
    let trimmed = href.trim();
    let (rel_path, raw_frag) = match trimmed.split_once('#') {
        Some((p, f)) => (p, Some(f)),
        None => (trimmed, None),
    };
    let resolved = if rel_path.is_empty() {
        normalize_zip_path(base_path)
    } else {
        normalize_zip_path(&resolve_href(base_path, rel_path)?)
    };
    let fragment = raw_frag
        .filter(|f| !f.is_empty())
        .map(|f| urlencoding::decode(f).map(|s| s.into_owned()).unwrap_or_else(|_| f.to_owned()));
    Some((resolved, fragment))
}

fn normalize_zip_path(path: &str) -> String {
    path.replace('\\', "/").trim_start_matches('/').to_owned()
}

fn read_zip_bytes(archive: &mut zip::ZipArchive<File>, path: &str, limit: u64) -> Option<Vec<u8>> {
    let normalized = normalize_zip_path(path);
    if let Ok(entry) = archive.by_name(&normalized) {
        let mut bytes = Vec::new();
        entry.take(limit).read_to_end(&mut bytes).ok()?;
        return Some(bytes);
    }
    let lower = normalized.to_ascii_lowercase();
    let target_idx = (0..archive.len()).find(|&i| {
        archive
            .by_index_raw(i)
            .ok()
            .is_some_and(|e| normalize_zip_path(e.name()).to_ascii_lowercase() == lower)
    })?;
    let entry = archive.by_index(target_idx).ok()?;
    let mut bytes = Vec::new();
    entry.take(limit).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

fn parse_fb2(path: &str) -> Result<TextBook, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let raw = decode_text_bytes(&bytes);

    if let Ok(doc) = Document::parse(&raw) {
        let root = doc.root_element();
        let bodies: Vec<Node<'_, '_>> = root
            .children()
            .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("body"))
            .collect();
        if !bodies.is_empty() {
            let mut chapters: Vec<BookChapter> = Vec::new();
            let mut toc: Vec<TocEntry> = Vec::new();
            for body in bodies {
                let is_notes = body
                    .attribute("name")
                    .is_some_and(|name| name.eq_ignore_ascii_case("notes"));
                let body_title = body
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("title"))
                    .map(collect_fb2_blocks)
                    .filter(|s| !s.is_empty());

                let sections: Vec<Node<'_, '_>> = body
                    .children()
                    .filter(|n| {
                        n.is_element() && n.tag_name().name().eq_ignore_ascii_case("section")
                    })
                    .collect();

                if sections.is_empty() {
                    let text = collect_fb2_blocks(body);
                    if !text.is_empty() {
                        let idx = chapters.len();
                        let title = body_title.unwrap_or_else(|| {
                            if is_notes {
                                "Notes".into()
                            } else {
                                format!("Section {}", idx + 1)
                            }
                        });
                        let char_count = text.chars().count();
                        toc.push(TocEntry {
                            title: title.clone(),
                            level: 0,
                            chapter_index: idx,
                            char_offset: None,
                            char_count: Some(char_count),
                            start_page: None,
                            end_page: None,
                        });
                        chapters.push(BookChapter {
                            index: idx,
                            title,
                            spine_index: None,
                            text,
                            char_count,
                            id_offsets: HashMap::new(),
                        });
                    }
                } else {
                    for section in sections {
                        walk_fb2_section(section, 0, &mut chapters, &mut toc);
                    }
                }
            }
            if !chapters.is_empty() {
                return Ok(TextBook::from_chapters(chapters, toc));
            }
        }
    }

    // Resilient fallback if FB2 XML is malformed: strip <binary> base64 blobs first.
    let bin_re = FB2_BINARY_RE
        .get_or_init(|| Regex::new(r"(?is)<binary\b[^>]*>.*?</binary>").expect("fb2 binary regex"));
    let without_binaries = bin_re.replace_all(&raw, "");
    let extracted = extract_html_document(&without_binaries);
    if extracted.text.trim().is_empty() {
        return Err("FB2 contains no readable text".into());
    }
    let char_count = extracted.text.chars().count();
    let chapter = BookChapter {
        index: 0,
        title: extracted.title.unwrap_or_else(|| "Full Text".into()),
        spine_index: None,
        text: extracted.text,
        char_count,
        id_offsets: HashMap::new(),
    };
    Ok(TextBook::from_chapters(vec![chapter], Vec::new()))
}

fn walk_fb2_section(
    section: Node<'_, '_>,
    level: usize,
    chapters: &mut Vec<BookChapter>,
    toc: &mut Vec<TocEntry>,
) {
    let title = section
        .children()
        .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("title"))
        .map(collect_fb2_title)
        .filter(|s| !s.is_empty());

    let child_sections: Vec<Node<'_, '_>> = section
        .children()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("section"))
        .collect();

    // Collect direct non-section content of this section (including its title).
    let mut own_blocks = Vec::new();
    for child in section.children() {
        if !child.is_element() {
            continue;
        }
        let name = child.tag_name().name();
        if name.eq_ignore_ascii_case("section") || name.eq_ignore_ascii_case("image") {
            continue;
        }
        let block = collect_fb2_blocks(child);
        if !block.is_empty() {
            own_blocks.push(block);
        }
    }
    let own_text = own_blocks.join("\n\n");

    let start_chapter_idx = chapters.len();
    let has_only_title = title
        .as_deref()
        .is_some_and(|t| own_text.trim() == t.trim());

    if !own_text.is_empty() && (child_sections.is_empty() || !has_only_title) {
        let idx = chapters.len();
        let chapter_title = title
            .clone()
            .unwrap_or_else(|| format!("Section {}", idx + 1));
        let char_count = own_text.chars().count();
        toc.push(TocEntry {
            title: chapter_title.clone(),
            level,
            chapter_index: idx,
            char_offset: None,
            char_count: Some(char_count),
            start_page: None,
            end_page: None,
        });
        chapters.push(BookChapter {
            index: idx,
            title: chapter_title,
            spine_index: None,
            text: own_text,
            char_count,
            id_offsets: HashMap::new(),
        });
    } else if let Some(group_title) = title.filter(|_| !child_sections.is_empty()) {
        // Group heading whose text starts at the first child section.
        let toc_slot = toc.len();
        toc.push(TocEntry {
            title: group_title,
            level,
            chapter_index: start_chapter_idx,
            char_offset: None,
            char_count: None,
            start_page: None,
            end_page: None,
        });
        for child in child_sections {
            walk_fb2_section(child, level + 1, chapters, toc);
        }
        if chapters.len() == start_chapter_idx {
            // No child sections yielded text; remove dangling TOC entry.
            toc.truncate(toc_slot);
        }
        return;
    }

    for child in child_sections {
        walk_fb2_section(child, level + 1, chapters, toc);
    }
}

fn collect_fb2_title(node: Node<'_, '_>) -> String {
    let mut parts = Vec::new();
    for child in node.children() {
        if child.is_element() {
            let text = collect_node_text(child);
            if !text.is_empty() {
                parts.push(text);
            }
        }
    }
    if parts.is_empty() {
        collect_node_text(node)
    } else {
        parts.join(" ")
    }
}

fn collect_fb2_blocks(node: Node<'_, '_>) -> String {
    let tag = node.tag_name().name().to_ascii_lowercase();
    match tag.as_str() {
        "p" | "subtitle" | "v" | "text-author" => collect_node_text(node),
        "empty-line" | "image" | "binary" => String::new(),
        "tr" => {
            let cells: Vec<String> = node
                .children()
                .filter(|n| n.is_element())
                .map(collect_node_text)
                .filter(|s| !s.is_empty())
                .collect();
            cells.join(" | ")
        }
        "stanza" => {
            let lines: Vec<String> = node
                .children()
                .filter(|n| n.is_element())
                .map(collect_fb2_blocks)
                .filter(|s| !s.is_empty())
                .collect();
            lines.join("\n")
        }
        _ => {
            let parts: Vec<String> = node
                .children()
                .filter(|n| n.is_element())
                .map(collect_fb2_blocks)
                .filter(|s| !s.is_empty())
                .collect();
            if parts.is_empty() {
                collect_node_text(node)
            } else {
                parts.join("\n\n")
            }
        }
    }
}

fn parse_mobi(path: &str) -> Result<TextBook, String> {
    let path_owned = path.to_owned();
    let parsed = panic::catch_unwind(AssertUnwindSafe(move || {
        let book = mobi::Mobi::from_path(&path_owned).map_err(|e| e.to_string())?;
        if book.encryption() != MobiEncryption::No {
            return Err(
                "This MOBI/AZW3 book is DRM-protected and its text cannot be extracted".into(),
            );
        }
        let html = extract_mobi_html(&book)?;
        Ok::<String, String>(html)
    }));
    let raw_html = match parsed {
        Ok(Ok(html)) => html,
        Ok(Err(err)) => return Err(err),
        Err(_) => return Err("failed to parse MOBI/AZW3 structure".into()),
    };

    if raw_html.trim().is_empty() {
        return Err("MOBI/AZW3 contains no readable text".into());
    }

    let pb_re = MOBI_PAGEBREAK_RE
        .get_or_init(|| Regex::new(r"(?i)<mbp:pagebreak[^>]*/?>").expect("mobi pagebreak regex"));
    let mut segments: Vec<&str> = pb_re
        .split(&raw_html)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if segments.len() <= 1 && raw_html.len() > 15_000 {
        let heading_re = MOBI_HEADING_SPLIT_RE
            .get_or_init(|| Regex::new(r"(?i)<h[12]\b").expect("mobi heading regex"));
        let starts: Vec<usize> = heading_re.find_iter(&raw_html).map(|m| m.start()).collect();
        if starts.len() >= 2 {
            let mut split_segs = Vec::new();
            if starts[0] > 0 && !raw_html[..starts[0]].trim().is_empty() {
                split_segs.push(raw_html[..starts[0]].trim());
            }
            for (i, &start) in starts.iter().enumerate() {
                let end = starts.get(i + 1).copied().unwrap_or(raw_html.len());
                let seg = raw_html[start..end].trim();
                if !seg.is_empty() {
                    split_segs.push(seg);
                }
            }
            if split_segs.len() >= 2 {
                segments = split_segs;
            }
        }
    }

    let mut chapters = Vec::new();
    for seg in segments {
        let extracted = extract_html_document(seg);
        if extracted.text.trim().is_empty() {
            continue;
        }
        let idx = chapters.len();
        let char_count = extracted.text.chars().count();
        let title = extracted
            .title
            .unwrap_or_else(|| format!("Section {}", idx + 1));
        chapters.push(BookChapter {
            index: idx,
            title,
            spine_index: None,
            text: extracted.text,
            char_count,
            id_offsets: extracted.id_offsets,
        });
    }

    if chapters.is_empty() {
        return Err("MOBI/AZW3 contains no readable text".into());
    }

    // If the entire book ended up as a single long chapter, chunk by paragraphs for easy navigation.
    if chapters.len() == 1 && chapters[0].char_count > TXT_LONG_CHUNK_THRESHOLD {
        let chunks = chunk_long_text(&chapters[0].text, TXT_CHUNK_TARGET_CHARS);
        chapters = chunks
            .into_iter()
            .enumerate()
            .map(|(idx, chunk)| {
                let char_count = chunk.chars().count();
                BookChapter {
                    index: idx,
                    title: format!("Part {}", idx + 1),
                    spine_index: None,
                    text: chunk,
                    char_count,
                    id_offsets: HashMap::new(),
                }
            })
            .collect();
    }

    Ok(TextBook::from_chapters(chapters, Vec::new()))
}

fn extract_mobi_html(book: &mobi::Mobi) -> Result<String, String> {
    if book.compression() == MobiCompression::Huff {
        return Ok(book
            .content_as_string()
            .unwrap_or_else(|_| book.content_as_string_lossy()));
    }

    let raw = book.raw_records();
    let records = raw.records();
    if records.len() <= 1 {
        return Err("MOBI/AZW3 contains no readable text".into());
    }

    let first = (book.metadata.mobi.first_content_record as usize).max(1);
    let record_count = book.metadata.palmdoc.record_count as usize;
    let mut end = if record_count > 0 {
        first.saturating_add(record_count)
    } else {
        records.len()
    };
    let first_non_book = book.metadata.mobi.first_non_book_index as usize;
    if first_non_book > first && first_non_book != 0xFFFF_FFFF {
        end = end.min(first_non_book);
    }
    end = end.min(records.len());
    if first >= end {
        return Err("MOBI/AZW3 contains no readable text".into());
    }

    let mut combined = Vec::new();
    for rec in &records[first..end] {
        match book.compression() {
            MobiCompression::No => combined.extend_from_slice(rec.content),
            MobiCompression::PalmDoc => decompress_palmdoc_into(rec.content, &mut combined),
            MobiCompression::Huff => unreachable!(),
        }
    }

    let expected_len = book.metadata.palmdoc.text_length as usize;
    if expected_len > 0 && combined.len() > expected_len {
        combined.truncate(expected_len);
    }

    Ok(match book.text_encoding() {
        MobiTextEncoding::CP1252 => {
            let (decoded, _, _) = encoding_rs::WINDOWS_1252.decode(&combined);
            decoded.into_owned()
        }
        MobiTextEncoding::UTF8 | MobiTextEncoding::Unknown(_) => decode_text_bytes(&combined),
    })
}

fn decompress_palmdoc_into(data: &[u8], out: &mut Vec<u8>) {
    let mut pos = 0usize;
    let len = data.len();
    while pos < len {
        let byte = data[pos];
        pos += 1;
        match byte {
            0x00 | 0x09..=0x7F => out.push(byte),
            0x01..=0x08 => {
                let count = byte as usize;
                let end = (pos + count).min(len);
                out.extend_from_slice(&data[pos..end]);
                pos = end;
            }
            0x80..=0xBF => {
                if pos >= len {
                    break;
                }
                let next = data[pos];
                pos += 1;
                let pair = u16::from_be_bytes([byte, next]) & 0x3FFF;
                let distance = (pair >> 3) as usize;
                let copy_len = ((pair & 0x0007) + 3) as usize;
                if distance == 0 || distance > out.len() {
                    continue;
                }
                for _ in 0..copy_len {
                    let src = out.len() - distance;
                    let b = out[src];
                    out.push(b);
                }
            }
            0xC0..=0xFF => {
                out.push(b' ');
                out.push(byte ^ 0x80);
            }
        }
    }
}

fn sanitize_xml_html_entities(xml: &str) -> String {
    if !xml.contains('&') {
        return xml.to_owned();
    }
    xml.replace("&nbsp;", "&#160;")
        .replace("&mdash;", "&#8212;")
        .replace("&ndash;", "&#8211;")
        .replace("&hellip;", "&#8230;")
        .replace("&ldquo;", "&#8220;")
        .replace("&rdquo;", "&#8221;")
        .replace("&lsquo;", "&#8216;")
        .replace("&rsquo;", "&#8217;")
        .replace("&copy;", "&#169;")
        .replace("&middot;", "&#183;")
}

fn collect_node_text(node: Node<'_, '_>) -> String {
    let mut out = String::new();
    for desc in node.descendants() {
        if desc.is_text() {
            if let Some(t) = desc.text() {
                out.push_str(t);
            }
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn spine_index_from_locator(locator: &str) -> Option<usize> {
    let pos = cfi::position(locator)?;
    let steps = pos.start.first()?;
    let (step, _) = *steps.get(1)?;
    if step >= 2 && step % 2 == 0 {
        Some((step / 2 - 1) as usize)
    } else {
        None
    }
}

/// Exact Unicode scalar-value slice (`offset..offset + limit`).
pub(crate) fn slice_chars(text: &str, offset: usize, limit: usize) -> (String, usize) {
    if limit == 0 {
        return (String::new(), 0);
    }
    let mut iter = text.char_indices();
    let Some((start_byte, _)) = iter.nth(offset) else {
        return (String::new(), 0);
    };
    let mut count = 1usize;
    let mut end_byte = text.len();
    for (byte_idx, _) in iter {
        if count == limit {
            end_byte = byte_idx;
            break;
        }
        count += 1;
    }
    (text[start_byte..end_byte].to_owned(), count)
}

#[allow(clippy::too_many_arguments)]
fn collect_matches_in_text(
    text: &str,
    base_offset: usize,
    terms: &[(String, String)],
    context_chars: usize,
    book_id: &str,
    book_title: &str,
    chapter_index: usize,
    chapter_title: &str,
    page: Option<usize>,
    out: &mut Vec<ContentSearchMatch>,
    max_total: usize,
) {
    if text.is_empty() || out.len() >= max_total {
        return;
    }

    // Build a lowercased string alongside a byte-index -> original-char-index map so
    // case-folding expansions (e.g. 'İ' -> "i\u{307}") never panic or drift offsets.
    let mut lower = String::with_capacity(text.len());
    let mut lower_byte_to_orig_char: Vec<usize> = Vec::with_capacity(text.len() + 1);
    let mut orig_char_byte_offsets: Vec<usize> = Vec::new();
    for (orig_char_idx, (orig_byte_idx, ch)) in text.char_indices().enumerate() {
        orig_char_byte_offsets.push(orig_byte_idx);
        for lc in ch.to_lowercase() {
            let mut buf = [0u8; 4];
            let encoded = lc.encode_utf8(&mut buf);
            lower.push_str(encoded);
            for _ in 0..encoded.len() {
                lower_byte_to_orig_char.push(orig_char_idx);
            }
        }
    }
    let orig_total_chars = orig_char_byte_offsets.len();
    orig_char_byte_offsets.push(text.len());
    lower_byte_to_orig_char.push(orig_total_chars);

    let mut search_from_byte = 0usize;
    while search_from_byte < lower.len() && out.len() < max_total {
        let mut best: Option<(usize, usize, &str)> = None;
        for (orig_term, lower_term) in terms {
            if let Some(rel) = lower[search_from_byte..].find(lower_term.as_str()) {
                let start = search_from_byte + rel;
                let replace = match best {
                    None => true,
                    Some((best_start, best_len, _)) => {
                        start < best_start || (start == best_start && lower_term.len() > best_len)
                    }
                };
                if replace {
                    best = Some((start, lower_term.len(), orig_term.as_str()));
                }
            }
        }
        let Some((match_lower_start, match_lower_len, matched_term)) = best else {
            break;
        };
        let match_lower_end = (match_lower_start + match_lower_len).min(lower.len());
        let orig_start_char = lower_byte_to_orig_char[match_lower_start];
        let orig_end_char = lower_byte_to_orig_char[match_lower_end].max(orig_start_char + 1);

        let snippet_start_char = orig_start_char.saturating_sub(context_chars);
        let snippet_end_char = orig_end_char
            .saturating_add(context_chars)
            .min(orig_total_chars);
        let snippet_slice =
            &text[orig_char_byte_offsets[snippet_start_char]..orig_char_byte_offsets[snippet_end_char]];
        let mut snippet = String::new();
        if snippet_start_char > 0 {
            snippet.push_str("...");
        }
        snippet.push_str(snippet_slice.trim());
        if snippet_end_char < orig_total_chars {
            snippet.push_str("...");
        }

        out.push(ContentSearchMatch {
            book_id: book_id.to_owned(),
            book_title: book_title.to_owned(),
            chapter_index,
            chapter_title: chapter_title.to_owned(),
            page,
            match_offset: base_offset + orig_start_char,
            matched_term: matched_term.to_owned(),
            snippet,
        });

        search_from_byte = match_lower_end.max(match_lower_start + 1);
    }
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => return std::cmp::Ordering::Equal,
            (None, Some(_)) => return std::cmp::Ordering::Less,
            (Some(_), None) => return std::cmp::Ordering::Greater,
            (Some(ac), Some(bc)) if ac.is_ascii_digit() && bc.is_ascii_digit() => {
                let mut an = String::new();
                while let Some(&c) = ai.peek() {
                    if c.is_ascii_digit() {
                        an.push(c);
                        ai.next();
                    } else {
                        break;
                    }
                }
                let mut bn = String::new();
                while let Some(&c) = bi.peek() {
                    if c.is_ascii_digit() {
                        bn.push(c);
                        bi.next();
                    } else {
                        break;
                    }
                }
                let an_trim = an.trim_start_matches('0');
                let bn_trim = bn.trim_start_matches('0');
                let cmp = an_trim
                    .len()
                    .cmp(&bn_trim.len())
                    .then_with(|| an_trim.cmp(bn_trim))
                    .then_with(|| an.len().cmp(&bn.len()));
                if cmp != std::cmp::Ordering::Equal {
                    return cmp;
                }
            }
            (Some(ac), Some(bc)) => {
                let cmp = ac.to_ascii_lowercase().cmp(&bc.to_ascii_lowercase());
                if cmp != std::cmp::Ordering::Equal {
                    return cmp;
                }
                ai.next();
                bi.next();
            }
        }
    }
}

// Resolve the saved range's start using its package and document CFIs.
// Unknown anchors return no text, so an unsupported markup layout can't expose later passages.
pub(super) fn text_before_locator(path: &str, position: &Position) -> Option<String> {
    let [package_steps, text_steps] = position.start.as_slice() else {
        return None;
    };
    let mut archive = zip::ZipArchive::new(File::open(path).ok()?).ok()?;
    let container = read_xml(&mut archive, "META-INF/container.xml")?;
    let container = Document::parse(&container).ok()?;
    let opf_path = container
        .descendants()
        .find(|node| {
            node.has_tag_name("rootfile")
                && node.attribute("media-type") == Some("application/oebps-package+xml")
        })?
        .attribute("full-path")?;
    let opf = read_xml(&mut archive, opf_path)?;
    let opf = Document::parse(&opf).ok()?;
    let itemref = element_at(opf.root_element(), package_steps)?;
    if !itemref.has_tag_name("itemref")
        || !itemref
            .parent()
            .is_some_and(|node| node.has_tag_name("spine"))
    {
        return None;
    }
    let idref = itemref.attribute("idref")?;
    let href = opf
        .descendants()
        .find(|node| {
            node.has_tag_name("item")
                && node.attribute("id") == Some(idref)
                && node.attribute("media-type") == Some("application/xhtml+xml")
                && node
                    .parent()
                    .is_some_and(|node| node.has_tag_name("manifest"))
        })?
        .attribute("href")?;
    let chapter_path = resolve_href(opf_path, href)?;
    let chapter = read_xml(&mut archive, &chapter_path)?;
    let chapter = Document::parse(&chapter).ok()?;
    preceding_text(&chapter, text_steps)
}

fn element_at<'a, 'input>(
    mut node: Node<'a, 'input>,
    steps: &[(u32, u32)],
) -> Option<Node<'a, 'input>> {
    for &(index, offset) in steps {
        if index == 0 || index % 2 != 0 || offset != 0 {
            return None;
        }
        node = node
            .children()
            .filter(Node::is_element)
            .nth(index as usize / 2 - 1)?;
    }
    Some(node)
}

fn text_at<'a, 'input>(
    parent: Node<'a, 'input>,
    slot: u32,
    mut offset: usize,
) -> Option<(Node<'a, 'input>, usize)> {
    // A CFI counts even steps for elements and groups adjacent text nodes into odd steps.
    let mut elements = 0;
    for node in parent.children() {
        if node.is_element() {
            elements += 1;
        } else if elements == slot {
            let Some(text) = node.text().filter(|_| node.is_text()) else {
                continue;
            };
            for (byte, ch) in text.char_indices() {
                if offset == 0 {
                    return Some((node, byte));
                }
                offset = offset.checked_sub(ch.len_utf16())?;
            }
            if offset == 0 {
                return Some((node, text.len()));
            }
        }
        if elements > slot {
            break;
        }
    }
    None
}

fn preceding_text(chapter: &Document<'_>, steps: &[(u32, u32)]) -> Option<String> {
    let root = chapter.root_element();
    let body = root.children().find(|node| node.has_tag_name("body"))?;
    let (&(index, offset), parents) = steps.split_last()?;
    let (anchor, byte) = if index % 2 == 0 {
        (element_at(root, steps)?, None)
    } else {
        let parent = element_at(root, parents)?;
        let (anchor, byte) = text_at(parent, (index - 1) / 2, offset as usize)?;
        (anchor, Some(byte))
    };
    if !anchor.ancestors().any(|node| node == body) {
        return None;
    }

    let visible = |node: Node<'_, '_>| {
        !node.ancestors().any(|parent| {
            matches!(
                parent.tag_name().name(),
                "script" | "style" | "template" | "noscript"
            ) || parent.has_attribute("hidden")
        })
    };
    let mut text = String::new();
    for node in body.descendants() {
        if node == anchor {
            if let Some(byte) = byte.filter(|_| visible(node)) {
                text.push_str(node.text()?.get(..byte)?);
            }
            break;
        }
        if !visible(node) {
            continue;
        }
        if node.is_text() {
            text.push_str(node.text()?);
        } else if matches!(
            node.tag_name().name(),
            "p" | "div"
                | "br"
                | "li"
                | "blockquote"
                | "section"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
        ) {
            text.push(' ');
        }
    }
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let start = text
        .char_indices()
        .rev()
        .nth(MAX_RECAP_CHARS - 1)
        .map_or(0, |(index, _)| index);
    (!text.is_empty()).then(|| text[start..].trim_start().to_string())
}

#[cfg(test)]
pub(super) mod test_fixtures {
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    /// Build an EPUB where ZIP entry order is deliberately reversed relative to OPF spine order,
    /// includes a `linear="no"` entry, Chinese inline markup, HTML entities, and an EPUB 3 nav
    /// document with an `#anchor` pointing mid-chapter.
    pub(crate) fn structured_epub_bytes() -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let opts = SimpleFileOptions::default();
        // Deliberately write ch10 before ch1 and ch2 to verify spine-order extraction.
        let files: &[(&str, &str)] = &[
            (
                "META-INF/container.xml",
                r#"<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>"#,
            ),
            (
                "OEBPS/content.opf",
                r#"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Structured Guide</dc:title>
    <dc:creator>Leeef</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch10" href="text/ch10.xhtml" media-type="application/xhtml+xml"/>
    <item id="notes" href="text/notes.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
    <itemref idref="ch10"/>
    <itemref idref="notes" linear="no"/>
  </spine>
</package>"#,
            ),
            (
                "OEBPS/nav.xhtml",
                r#"<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
  <body>
    <nav epub:type="toc">
      <ol>
        <li><a href="text/ch1.xhtml">第一章&nbsp;起点</a></li>
        <li>
          <a href="text/ch2.xhtml">第二章 深入</a>
          <ol>
            <li><a href="text/ch2.xhtml#sec-entropy">2.1 熵增原理</a></li>
          </ol>
        </li>
        <li><a href="text/ch10.xhtml">第十章 尾声</a></li>
      </ol>
    </nav>
  </body>
</html>"#,
            ),
            (
                "OEBPS/text/ch10.xhtml",
                r#"<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>尾声</h1><p>最后一章的内容。</p></body></html>"#,
            ),
            (
                "OEBPS/text/ch1.xhtml",
                r#"<html><head><style>.x{color:red}</style><title>忽略</title></head><body><h1>第一章 起点</h1><p>这是<strong>重点</strong>内容&mdash;测试&#x2014;结束。</p><p>第二段保留换行。</p></body></html>"#,
            ),
            (
                "OEBPS/text/ch2.xhtml",
                r#"<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第二章 深入</h1><p>开场介绍段落。</p><section id="sec-entropy"><h2>2.1 熵增原理</h2><p>在孤立系统中，熵增是不可逆转的趋势，英文称为 Entropy。</p></section></body></html>"#,
            ),
            (
                "OEBPS/text/notes.xhtml",
                r#"<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Non-linear footnote page</p></body></html>"#,
            ),
        ];
        for (name, body) in files {
            zip.start_file(*name, opts).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    /// Build a valid 2-page PDF with `/Outlines` bookmarks pointing to Page 1 and Page 2.
    pub(crate) fn sample_pdf_bytes() -> Vec<u8> {
        use pdf_extract::{dictionary, Document, Object, Stream};

        let mut doc = Document::with_version("1.4");
        let pages_id = doc.new_object_id();
        let font_id = doc.add_object(dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => "Helvetica",
        });
        let resources_id = doc.add_object(dictionary! {
            "Font" => dictionary! {
                "F1" => font_id,
            },
        });

        let c1 = doc.add_object(Stream::new(
            dictionary! {},
            b"BT /F1 12 Tf 72 720 Td (Page one introduces Entropy and systems.) Tj ET".to_vec(),
        ));
        let p1 = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Resources" => resources_id,
            "Contents" => c1,
        });

        let c2 = doc.add_object(Stream::new(
            dictionary! {},
            b"BT /F1 12 Tf 72 720 Td (Page two covers feedback loops in depth.) Tj ET".to_vec(),
        ));
        let p2 = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
            "Resources" => resources_id,
            "Contents" => c2,
        });

        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => vec![p1.into(), p2.into()],
                "Count" => 2,
            }),
        );

        let outlines_id = doc.new_object_id();
        let o1_id = doc.new_object_id();
        let o2_id = doc.new_object_id();
        doc.objects.insert(
            o1_id,
            Object::Dictionary(dictionary! {
                "Title" => Object::string_literal("Intro Overview"),
                "Parent" => outlines_id,
                "Next" => o2_id,
                "Dest" => vec![p1.into(), Object::Name(b"Fit".to_vec())],
            }),
        );
        doc.objects.insert(
            o2_id,
            Object::Dictionary(dictionary! {
                "Title" => Object::string_literal("Feedback Loops"),
                "Parent" => outlines_id,
                "Prev" => o1_id,
                "Dest" => vec![p2.into(), Object::Name(b"Fit".to_vec())],
            }),
        );
        doc.objects.insert(
            outlines_id,
            Object::Dictionary(dictionary! {
                "Type" => "Outlines",
                "First" => o1_id,
                "Last" => o2_id,
                "Count" => 2,
            }),
        );

        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
            "Outlines" => outlines_id,
        });
        doc.trailer.set("Root", catalog_id);

        let mut bytes = Vec::new();
        doc.save_to(&mut bytes).unwrap();
        bytes
    }

    /// Build a minimal valid uncompressed MOBI file with optional encryption flag.
    pub(crate) fn sample_mobi_bytes(html: &str, encryption: u16) -> Vec<u8> {
        let html_bytes = html.as_bytes();
        let mut rec0 = Vec::new();
        // PalmDOC header (16 bytes): compression=1 (no compression), unused=0, text_len, record_count=1, record_size=4096, encryption, unknown=0
        rec0.extend_from_slice(&1u16.to_be_bytes());
        rec0.extend_from_slice(&0u16.to_be_bytes());
        rec0.extend_from_slice(&(html_bytes.len() as u32).to_be_bytes());
        rec0.extend_from_slice(&1u16.to_be_bytes());
        rec0.extend_from_slice(&4096u16.to_be_bytes());
        rec0.extend_from_slice(&encryption.to_be_bytes());
        rec0.extend_from_slice(&0u16.to_be_bytes());

        // MOBI header (232 bytes)
        let mut mobi_h = vec![0u8; 232];
        mobi_h[0..4].copy_from_slice(b"MOBI");
        mobi_h[4..8].copy_from_slice(&232u32.to_be_bytes()); // header length
        mobi_h[8..12].copy_from_slice(&2u32.to_be_bytes()); // MobiPocketBook
        mobi_h[12..16].copy_from_slice(&65001u32.to_be_bytes()); // UTF-8
        mobi_h[20..24].copy_from_slice(&6u32.to_be_bytes()); // format version
        mobi_h[64..68].copy_from_slice(&2u32.to_be_bytes()); // first_non_book_index
        let title_offset = (16 + 232) as u32;
        let title = b"Sample Mobi";
        mobi_h[68..72].copy_from_slice(&title_offset.to_be_bytes());
        mobi_h[72..76].copy_from_slice(&(title.len() as u32).to_be_bytes());
        mobi_h[176..178].copy_from_slice(&1u16.to_be_bytes()); // first_content_record
        mobi_h[178..180].copy_from_slice(&1u16.to_be_bytes()); // last_content_record
        rec0.extend_from_slice(&mobi_h);
        rec0.extend_from_slice(title);

        let num_records: u16 = 2;
        let mut out = Vec::new();
        // PalmDB 78-byte header
        let mut name = [0u8; 32];
        name[..11].copy_from_slice(b"Sample_Mobi");
        out.extend_from_slice(&name);
        out.extend_from_slice(&[0u8; 28]); // attributes..sortinfo
        out.extend_from_slice(b"BOOK"); // type
        out.extend_from_slice(b"MOBI"); // creator
        out.extend_from_slice(&[0u8; 8]); // unique_id_seed + next_record_list_id (bytes 68..76)
        out.extend_from_slice(&num_records.to_be_bytes()); // bytes 76..78

        // 2 record info entries (8 bytes each) + 2 padding bytes
        let rec0_offset = (78 + num_records as usize * 8 + 2) as u32;
        let rec1_offset = rec0_offset + rec0.len() as u32;
        out.extend_from_slice(&rec0_offset.to_be_bytes());
        out.extend_from_slice(&[0, 0, 0, 0]);
        out.extend_from_slice(&rec1_offset.to_be_bytes());
        out.extend_from_slice(&[0, 0, 0, 1]);
        out.extend_from_slice(&[0, 0]);
        out.extend_from_slice(&rec0);
        out.extend_from_slice(html_bytes);
        out
    }
}

#[cfg(test)]
mod tests {
    use super::test_fixtures::{sample_mobi_bytes, sample_pdf_bytes, structured_epub_bytes};
    use super::*;
    use encoding_rs::GB18030;
    use tempfile::NamedTempFile;

    fn dummy_book(id: &str, title: &str, media_type: &str, path: &Path) -> Book {
        Book {
            id: id.into(),
            sha256: "abc".into(),
            title: title.into(),
            author: Some("Author".into()),
            description: None,
            media_type: media_type.into(),
            file_path: Some(path.to_string_lossy().into_owned()),
            cover_path: None,
            rating: None,
            is_available_locally: true,
            created_at: "2026-01-01T00:00:00Z".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
            progress: 0.4,
            locator: None,
            chapter_title: None,
            tags: vec![],
            shelf_ids: vec![],
        }
    }

    #[test]
    fn epub_extracts_in_spine_order_with_toc_anchors_and_clean_cjk_paragraphs() {
        let file = NamedTempFile::with_suffix(".epub").unwrap();
        fs::write(file.path(), structured_epub_bytes()).unwrap();
        let book = dummy_book("b1", "Structured Guide", "application/epub+zip", file.path());
        let cache = BookContentCache::default();
        let parsed = cache.load(file.path().to_str().unwrap(), &book.media_type).unwrap();

        let progress = ReadingProgress {
            book_id: "b1".into(),
            locator: "epubcfi(/6/4!/4/2/1:0)".into(), // spine index 1 => ch2
            progress: 0.4,
            chapter_title: None,
            page: None,
            device_id: "dev".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
        };
        let toc = parsed.toc_output(&book, Some(&progress));
        assert_eq!(toc.total_chapters, 3);
        assert_eq!(toc.chapters[0].title, "第一章 起点");
        assert_eq!(toc.chapters[1].title, "第二章 深入");
        assert_eq!(toc.chapters[2].title, "第十章 尾声");
        assert_eq!(toc.current_chapter_index, Some(1));
        assert_eq!(toc.current_chapter_title.as_deref(), Some("第二章 深入"));

        // Verify nested TOC entry resolved the #sec-entropy anchor offset cleanly.
        let sub = toc.toc.iter().find(|e| e.title == "2.1 熵增原理").unwrap();
        assert_eq!(sub.level, 1);
        assert_eq!(sub.chapter_index, 1);
        let anchor_offset = sub.char_offset.expect("anchor offset resolved");
        assert!(anchor_offset > 0);

        // Jumping to chapterIndex + anchor charOffset lands right on the section heading.
        let jumped = parsed
            .read_content(
                &book,
                &BookContentInput {
                    book_id: "b1".into(),
                    chapter_index: Some(1),
                    start_page: None,
                    end_page: None,
                    offset: Some(anchor_offset),
                    limit: Some(500),
                },
            )
            .unwrap();
        assert!(
            jumped.content.starts_with("2.1 熵增原理"),
            "unexpected content at anchor: {:?}",
            jumped.content
        );

        // Verify inline CJK markup has no stray spaces, preserves paragraph breaks, decodes entities,
        // and omits non-linear footnote page from default reading flow.
        let ch0 = parsed
            .read_content(
                &book,
                &BookContentInput {
                    book_id: "b1".into(),
                    chapter_index: Some(0),
                    start_page: None,
                    end_page: None,
                    offset: None,
                    limit: None,
                },
            )
            .unwrap();
        assert!(ch0.content.contains("这是重点内容\u{2014}测试\u{2014}结束。"));
        assert!(ch0.content.contains("\n\n第二段保留换行。"));
        assert!(!ch0.content.contains("color:red"));
        let full = parsed.full_text().unwrap();
        assert!(!full.contains("Non-linear footnote page"));
    }

    #[test]
    fn gbk_txt_decodes_cleanly_splits_chapters_and_paginates() {
        let source = "序言\n这是作者的话。\n\n第一章 开篇\n故事从这里开始。\n\n第二章 转折\n风雨欲来。";
        let (gbk_bytes, _, had_errors) = GB18030.encode(source);
        assert!(!had_errors);

        let file = NamedTempFile::with_suffix(".txt").unwrap();
        fs::write(file.path(), &*gbk_bytes).unwrap();
        let book = dummy_book("txt1", "中文小说", "text/plain", file.path());
        let cache = BookContentCache::default();
        let parsed = cache.load(file.path().to_str().unwrap(), "text/plain").unwrap();

        let toc = parsed.toc_output(&book, None);
        assert_eq!(toc.total_chapters, 3);
        assert_eq!(toc.chapters[0].title, "序言");
        assert_eq!(toc.chapters[1].title, "第一章 开篇");
        assert_eq!(toc.chapters[2].title, "第二章 转折");

        let page1 = parsed
            .read_content(
                &book,
                &BookContentInput {
                    book_id: "txt1".into(),
                    chapter_index: Some(1),
                    start_page: None,
                    end_page: None,
                    offset: Some(0),
                    limit: Some(6),
                },
            )
            .unwrap();
        assert_eq!(page1.content, "第一章 开篇");
        assert!(page1.has_more);
        assert_eq!(page1.next_offset, Some(6));

        let page2 = parsed
            .read_content(
                &book,
                &BookContentInput {
                    book_id: "txt1".into(),
                    chapter_index: Some(1),
                    start_page: None,
                    end_page: None,
                    offset: page1.next_offset,
                    limit: Some(100),
                },
            )
            .unwrap();
        assert_eq!(page2.content, "\n故事从这里开始。");
        assert!(!page2.has_more);
    }

    #[test]
    fn fb2_strips_binary_blobs_and_accepts_legacy_media_type() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0">
  <description><title-info><book-title>FB2 Sample</book-title></title-info></description>
  <body>
    <section>
      <title><p>Chapter Alpha</p></title>
      <p>First paragraph of FB2.</p>
      <p>Second paragraph.</p>
    </section>
    <section>
      <title><p>Chapter Beta</p></title>
      <p>Beta content here.</p>
    </section>
  </body>
  <binary id="cover.jpg" content-type="image/jpeg">/9j/4AAQSkZJRgABAQEASABIAAD/BASE64JUNK</binary>
</FictionBook>"#;
        let file = NamedTempFile::with_suffix(".fb2").unwrap();
        fs::write(file.path(), xml).unwrap();

        // Both canonical and legacy UI-imported MIME types work.
        for media_type in ["application/x-fictionbook+xml", "application/fb2"] {
            let text = extract_book_text(file.path().to_str().unwrap(), media_type).unwrap();
            assert!(text.contains("First paragraph of FB2.\n\nSecond paragraph."));
            assert!(text.contains("Beta content here."));
            assert!(!text.contains("BASE64JUNK"));
        }
    }

    #[test]
    fn pdf_extracts_outlines_pages_and_supports_search() {
        let file = NamedTempFile::with_suffix(".pdf").unwrap();
        fs::write(file.path(), sample_pdf_bytes()).unwrap();
        let book = dummy_book("pdf1", "Systems PDF", "application/pdf", file.path());
        let cache = BookContentCache::default();
        let parsed = cache
            .load(file.path().to_str().unwrap(), "application/pdf")
            .unwrap();

        let progress = ReadingProgress {
            book_id: "pdf1".into(),
            locator: "".into(),
            progress: 0.5,
            chapter_title: None,
            page: Some(2),
            device_id: "dev".into(),
            updated_at: "2026-01-01T00:00:00Z".into(),
        };
        let toc = parsed.toc_output(&book, Some(&progress));
        assert_eq!(toc.total_pages, Some(2));
        assert_eq!(toc.total_chapters, 2);
        assert_eq!(toc.chapters[0].title, "Intro Overview");
        assert_eq!(toc.chapters[0].start_page, Some(1));
        assert_eq!(toc.chapters[1].title, "Feedback Loops");
        assert_eq!(toc.chapters[1].start_page, Some(2));
        assert_eq!(toc.current_chapter_index, Some(1));

        let p2 = parsed
            .read_content(
                &book,
                &BookContentInput {
                    book_id: "pdf1".into(),
                    chapter_index: None,
                    start_page: Some(2),
                    end_page: Some(2),
                    offset: None,
                    limit: None,
                },
            )
            .unwrap();
        assert!(p2.content.contains("feedback loops"), "{:?}", p2.content);
        assert!(!p2.content.contains("Entropy"));

        let hits = search_books(
            &cache,
            &[book],
            &SearchBookContentInput {
                book_id: Some("pdf1".into()),
                query: Some("entropy".into()),
                queries: None,
                chapter_index: None,
                context_chars: Some(40),
                offset: None,
                limit: None,
            },
        )
        .unwrap();
        assert_eq!(hits.total_matches, 1);
        assert_eq!(hits.matches[0].page, Some(1));
        assert_eq!(hits.matches[0].chapter_index, 0);
        assert_eq!(hits.matches[0].chapter_title, "Intro Overview");
    }

    #[test]
    fn mobi_extracts_chapters_and_rejects_drm() {
        let html = "<html><body><h1>Opening</h1><p>Hello from MOBI chapter one.</p><mbp:pagebreak/><h1>Finale</h1><p>Closing thoughts in chapter two.</p></body></html>";
        let file = NamedTempFile::with_suffix(".mobi").unwrap();
        fs::write(file.path(), sample_mobi_bytes(html, 0)).unwrap();

        let book = dummy_book("m1", "Mobi Test", "application/mobi", file.path());
        let cache = BookContentCache::default();
        let parsed = cache
            .load(file.path().to_str().unwrap(), "application/azw3")
            .unwrap();
        let toc = parsed.toc_output(&book, None);
        assert_eq!(toc.total_chapters, 2);
        assert_eq!(toc.chapters[0].title, "Opening");
        assert_eq!(toc.chapters[1].title, "Finale");
        assert!(parsed.read_chapter_full(1).unwrap().contains("Closing thoughts"));

        let drm_file = NamedTempFile::with_suffix(".mobi").unwrap();
        fs::write(drm_file.path(), sample_mobi_bytes(html, 2)).unwrap();
        let err = parse_book(drm_file.path().to_str().unwrap(), "application/mobi")
            .err()
            .unwrap();
        assert!(err.contains("DRM"), "{err}");

        // Verify PalmDOC LZ77 back-reference (including overlapping copy where len > distance) and 0xC0..=0xFF space-XOR.
        let mut out = Vec::new();
        // "ab" + space+'c' (0x80 ^ 'c' = 0xE3) => "ab c" (len 4)
        // copy distance=4, len=6 ((4<<3)|(6-3) = 0x0023 => 0x80, 0x23) => "ab cab cab"
        let compressed = [b'a', b'b', b'c' ^ 0x80, 0x80, 0x23];
        decompress_palmdoc_into(&compressed, &mut out);
        assert_eq!(std::str::from_utf8(&out).unwrap(), "ab cab cab");
    }

    #[test]
    fn epub2_ncx_toc_and_paginated_chapter_search_work() {
        use std::io::{Cursor, Write};
        use zip::write::SimpleFileOptions;
        use zip::ZipWriter;

        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let opts = SimpleFileOptions::default();
        for (name, body) in [
            (
                "META-INF/container.xml",
                r#"<container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
            ),
            (
                "OEBPS/book.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>"#,
            ),
            (
                "OEBPS/toc.ncx",
                r#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
  <navMap>
    <navPoint id="n1"><navLabel><text>Part One</text></navLabel><content src="c1.xhtml"/>
      <navPoint id="n2"><navLabel><text>Part Two</text></navLabel><content src="c2.xhtml"/></navPoint>
    </navPoint>
  </navMap>
</ncx>"#,
            ),
            (
                "OEBPS/c1.xhtml",
                r#"<html><body><p>Alpha signal beta signal gamma.</p></body></html>"#,
            ),
            (
                "OEBPS/c2.xhtml",
                r#"<html><body><p>İstanbul SIGNAL delta.</p></body></html>"#,
            ),
        ] {
            zip.start_file(name, opts).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        let epub_bytes = zip.finish().unwrap().into_inner();
        let file = NamedTempFile::with_suffix(".epub").unwrap();
        fs::write(file.path(), epub_bytes).unwrap();

        let book = dummy_book("ncx1", "NCX Book", "application/epub+zip", file.path());
        let cache = BookContentCache::default();
        let parsed = cache
            .load(file.path().to_str().unwrap(), "application/epub+zip")
            .unwrap();
        let toc = parsed.toc_output(&book, None);
        assert_eq!(toc.chapters[0].title, "Part One");
        assert_eq!(toc.chapters[1].title, "Part Two");
        assert_eq!(toc.toc[1].level, 1);

        // Paginate across 3 matches of "signal" (including Unicode Turkish 'İ' before SIGNAL in ch2).
        let p1 = search_books(
            &cache,
            std::slice::from_ref(&book),
            &SearchBookContentInput {
                book_id: Some("ncx1".into()),
                query: Some("signal".into()),
                queries: None,
                chapter_index: None,
                context_chars: Some(15),
                offset: Some(0),
                limit: Some(2),
            },
        )
        .unwrap();
        assert_eq!(p1.total_matches, 3);
        assert_eq!(p1.returned_matches, 2);
        assert!(p1.has_more);
        assert_eq!(p1.next_offset, Some(2));

        let p2 = search_books(
            &cache,
            std::slice::from_ref(&book),
            &SearchBookContentInput {
                book_id: Some("ncx1".into()),
                query: Some("signal".into()),
                queries: None,
                chapter_index: None,
                context_chars: Some(15),
                offset: p1.next_offset,
                limit: Some(2),
            },
        )
        .unwrap();
        assert_eq!(p2.returned_matches, 1);
        assert!(!p2.has_more);
        assert_eq!(p2.matches[0].chapter_index, 1);
        assert!(p2.matches[0].snippet.contains("SIGNAL"));

        // Restrict search to chapter 1 only.
        let ch1_only = search_books(
            &cache,
            std::slice::from_ref(&book),
            &SearchBookContentInput {
                book_id: Some("ncx1".into()),
                query: Some("signal".into()),
                queries: None,
                chapter_index: Some(1),
                context_chars: Some(15),
                offset: None,
                limit: None,
            },
        )
        .unwrap();
        assert_eq!(ch1_only.total_matches, 1);
        assert_eq!(ch1_only.matches[0].chapter_index, 1);
    }
}
