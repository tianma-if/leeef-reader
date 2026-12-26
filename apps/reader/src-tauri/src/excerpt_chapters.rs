use crate::cfi;
use crate::db::{self, AppState, ExcerptChapter};
use crate::epub::resolve_href;
use roxmltree::{Document, Node};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::Path;

const MAX_XML_ENTRY_BYTES: u64 = 16 * 1024 * 1024;
const MAX_TOC_DEPTH: usize = 16;
const MAX_TOC_NODES: usize = 4000;

const GENERIC_TOC_WRAPPERS: &[&str] = &[
    "目录",
    "總目錄",
    "总目录",
    "正文",
    "全文",
    "contents",
    "table of contents",
];

const VOLUME_AFTERWORD_SUFFIXES: &[&str] = &[
    "后记", "後記", "感言", "总结", "總結", "小结", "小結", "尾声", "尾聲", "序", "前言",
    "引子", "说明", "說明", "番外",
];

const STANDALONE_BOOK_MATTER_PREFIXES: &[&str] = &[
    "后记",
    "後記",
    "跋",
    "尾声",
    "尾聲",
    "完本感言",
    "全书完",
    "全書完",
    "结语",
    "結語",
    "致谢",
    "致謝",
    "谢辞",
    "謝辭",
    "附录",
    "附錄",
    "参考文献",
    "參考文獻",
    "参考书目",
    "索引",
    "注释",
    "注釋",
    "版权",
    "版權",
    "封底",
    "番外",
    "epilogue",
    "afterword",
    "appendix",
    "acknowledgments",
    "acknowledgment",
    "bibliography",
    "references",
    "index",
    "colophon",
    "copyright",
];

#[derive(Debug, Clone)]
struct TocNode {
    label: String,
    href: Option<String>,
    resolved_path: Option<String>,
    fragment: Option<String>,
    subitems: Vec<TocNode>,
}

#[derive(Clone)]
struct FlatTocEntry {
    spine_index: Option<usize>,
    fragment: Option<String>,
    chapter: ExcerptChapter,
}

fn clean_label(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_book_title(value: Option<&str>) -> String {
    value
        .unwrap_or("")
        .chars()
        .filter(|ch| {
            !ch.is_whitespace()
                && !matches!(
                    ch,
                    '《' | '》' | '<' | '>' | '「' | '」' | '『' | '』' | '【' | '】' | '[' | ']' | '(' | ')' | '（' | '）'
                )
        })
        .flat_map(char::to_lowercase)
        .collect()
}

fn is_cn_or_ascii_num_char(ch: char) -> bool {
    ch.is_ascii_digit()
        || matches!(
            ch,
            '零' | '〇'
                | '一'
                | '二'
                | '三'
                | '四'
                | '五'
                | '六'
                | '七'
                | '八'
                | '九'
                | '十'
                | '百'
                | '千'
                | '万'
                | '两'
        )
}

fn is_heading_delimiter(ch: char) -> bool {
    ch.is_whitespace()
        || matches!(
            ch,
            ':' | '：'
                | '、'
                | '，'
                | ','
                | '·'
                | '.'
                | '-'
                | '—'
                | '（'
                | '('
                | '【'
                | '['
        )
}

fn has_chapter_marker(value: &str) -> bool {
    let lower = value.to_ascii_lowercase();
    if let Some(rest) = lower.find("chapter").map(|idx| &lower[idx + "chapter".len()..]) {
        let trimmed = rest.trim_start();
        if trimmed.len() < rest.len() && trimmed.chars().next().is_some_and(|ch| ch.is_ascii_digit()) {
            return true;
        }
    }
    let mut chars = value.char_indices();
    while let Some((idx, ch)) = chars.next() {
        if ch == '第' {
            let after = value[idx + ch.len_utf8()..].trim_start();
            let num_len = after
                .char_indices()
                .take_while(|(_, c)| is_cn_or_ascii_num_char(*c))
                .map(|(i, c)| i + c.len_utf8())
                .last()
                .unwrap_or(0);
            if num_len > 0 {
                let tail = after[num_len..].trim_start();
                if tail.starts_with('章') || tail.starts_with('节') || tail.starts_with('回') {
                    return true;
                }
            }
        }
    }
    false
}

fn is_english_volume_token(token: &str) -> bool {
    if token.is_empty() {
        return false;
    }
    if token.chars().all(|ch| ch.is_ascii_digit()) {
        return true;
    }
    if token
        .chars()
        .all(|ch| matches!(ch, 'i' | 'v' | 'x' | 'l' | 'c' | 'd' | 'm'))
    {
        return true;
    }
    matches!(
        token,
        "one" | "two" | "three" | "four" | "five" | "six" | "seven" | "eight" | "nine" | "ten"
    )
}

fn is_volume_heading(label: &str) -> bool {
    let trimmed = clean_label(label);
    if trimmed.is_empty() || has_chapter_marker(&trimmed) {
        return false;
    }

    if let Some(rest) = trimmed.strip_prefix('第') {
        let rest = rest.trim_start();
        let num_len = rest
            .char_indices()
            .take_while(|(_, ch)| is_cn_or_ascii_num_char(*ch))
            .map(|(idx, ch)| idx + ch.len_utf8())
            .last()
            .unwrap_or(0);
        if num_len > 0 {
            let after_num = rest[num_len..].trim_start();
            if let Some(after_unit) = after_num
                .strip_prefix('卷')
                .or_else(|| after_num.strip_prefix('部'))
                .or_else(|| after_num.strip_prefix('册'))
                .or_else(|| after_num.strip_prefix('辑'))
            {
                let tail = after_unit.trim_start();
                return !VOLUME_AFTERWORD_SUFFIXES
                    .iter()
                    .any(|suffix| tail.starts_with(suffix));
            }
            if let Some(after_pian) = after_num.strip_prefix('篇') {
                return after_pian.is_empty()
                    || after_pian.chars().next().is_some_and(is_heading_delimiter);
            }
        }
    }

    for prefix in ['卷', '部', '册', '辑'] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let rest = rest.trim_start();
            let num_len = rest
                .char_indices()
                .take_while(|(_, ch)| is_cn_or_ascii_num_char(*ch))
                .map(|(idx, ch)| idx + ch.len_utf8())
                .last()
                .unwrap_or(0);
            if num_len > 0 {
                let tail = rest[num_len..].trim_start();
                return !VOLUME_AFTERWORD_SUFFIXES
                    .iter()
                    .any(|suffix| tail.starts_with(suffix));
            }
        }
    }

    if let Some(after_part) = trimmed
        .strip_prefix(['上', '中', '下'])
        .and_then(|rest| rest.strip_prefix('部'))
    {
        return after_part.is_empty()
            || after_part.chars().next().is_some_and(is_heading_delimiter);
    }

    let lower = trimmed.to_ascii_lowercase();
    for prefix in ["book", "part", "volume", "vol.", "vol", "act"] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            let after_ws = rest.trim_start();
            if after_ws.len() == rest.len() {
                continue;
            }
            let token_len = after_ws
                .char_indices()
                .take_while(|(_, ch)| ch.is_ascii_alphanumeric())
                .map(|(idx, ch)| idx + ch.len_utf8())
                .last()
                .unwrap_or(0);
            if token_len == 0 {
                continue;
            }
            let token = &after_ws[..token_len];
            let tail = &after_ws[token_len..];
            if is_english_volume_token(token)
                && (tail.is_empty() || tail.chars().next().is_some_and(is_heading_delimiter))
            {
                return true;
            }
        }
    }

    false
}

fn is_standalone_book_matter(label: &str) -> bool {
    let trimmed = clean_label(label);
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    for prefix in STANDALONE_BOOK_MATTER_PREFIXES {
        let Some(rest) = lower.strip_prefix(prefix) else {
            continue;
        };
        if rest.is_empty() {
            return true;
        }
        if let Some(next) = rest.chars().next() {
            if is_heading_delimiter(next)
                || next.is_ascii_digit()
                || matches!(
                    next,
                    '零' | '〇' | '一' | '二' | '三' | '四' | '五' | '六' | '七' | '八' | '九' | '十'
                )
            {
                return true;
            }
        }
    }
    false
}

fn is_generic_wrapper(label: &str) -> bool {
    let lower = label.to_ascii_lowercase();
    GENERIC_TOC_WRAPPERS.iter().any(|w| *w == lower)
}

fn should_skip_root_wrapper(root: &TocNode, toc: &[TocNode], book_title: Option<&str>) -> bool {
    if toc.len() != 1 || root.subitems.is_empty() {
        return false;
    }
    let label = clean_label(&root.label);
    if label.is_empty() {
        return true;
    }
    if is_volume_heading(&label) {
        return false;
    }
    if is_generic_wrapper(&label) {
        return true;
    }
    let normalized_book = normalize_book_title(book_title);
    let normalized_label = normalize_book_title(Some(&label));
    !normalized_book.is_empty()
        && !normalized_label.is_empty()
        && (normalized_book == normalized_label
            || normalized_book.starts_with(&normalized_label)
            || normalized_label.starts_with(&normalized_book))
}

fn flat_siblings_use_volumes(siblings: &[TocNode]) -> bool {
    let volume_indices: Vec<usize> = siblings
        .iter()
        .enumerate()
        .filter(|(_, item)| is_volume_heading(&item.label))
        .map(|(index, _)| index)
        .collect();
    if volume_indices.is_empty() {
        return false;
    }

    if volume_indices.len() >= 2 {
        let has_chapter_between = volume_indices.windows(2).any(|pair| {
            siblings[pair[0] + 1..pair[1]].iter().any(|item| {
                let label = clean_label(&item.label);
                !label.is_empty() && !is_standalone_book_matter(&label)
            })
        });
        if has_chapter_between {
            return true;
        }
        let last_volume = *volume_indices.last().unwrap();
        return siblings[last_volume + 1..]
            .iter()
            .any(|item| has_chapter_marker(&clean_label(&item.label)));
    }

    let only_volume = volume_indices[0];
    siblings[only_volume + 1..].iter().any(|item| {
        let label = clean_label(&item.label);
        !label.is_empty() && !is_standalone_book_matter(&label)
    })
}

fn find_preceding_volume_label(siblings: &[TocNode], target_index: usize) -> Option<String> {
    let target_label = clean_label(&siblings[target_index].label);
    if is_standalone_book_matter(&target_label) || !flat_siblings_use_volumes(siblings) {
        return None;
    }
    let mut latest_volume: Option<String> = None;
    for sibling in &siblings[..target_index] {
        let label = clean_label(&sibling.label);
        if is_volume_heading(&label) {
            latest_volume = Some(label);
        }
    }
    latest_volume
}

fn format_toc_path(
    ancestors: &[&TocNode],
    siblings: &[TocNode],
    target_index: usize,
    root_toc: &[TocNode],
    book_title: Option<&str>,
) -> Vec<String> {
    let item = &siblings[target_index];
    let leaf_title = clean_label(&item.label);
    if leaf_title.is_empty() {
        return Vec::new();
    }

    let mut parts: Vec<String> = Vec::new();
    for (index, ancestor) in ancestors.iter().enumerate() {
        if index == 0 && should_skip_root_wrapper(ancestor, root_toc, book_title) {
            continue;
        }
        let label = clean_label(&ancestor.label);
        if label.is_empty() || is_generic_wrapper(&label) {
            continue;
        }
        if parts.iter().any(|existing| existing == &label) {
            continue;
        }
        if leaf_title.contains(&label) {
            continue;
        }
        parts.push(label);
    }

    if parts.is_empty() && !is_volume_heading(&leaf_title) {
        if let Some(preceding_volume) = find_preceding_volume_label(siblings, target_index) {
            if !leaf_title.contains(&preceding_volume) {
                parts.push(preceding_volume);
            }
        }
    }

    parts.push(leaf_title);
    parts
}

fn flatten_toc<'a>(
    items: &'a [TocNode],
    root_toc: &'a [TocNode],
    ancestors: &mut Vec<&'a TocNode>,
    book_title: Option<&str>,
    spine_by_path: &HashMap<String, usize>,
    out: &mut Vec<FlatTocEntry>,
) {
    for (index, item) in items.iter().enumerate() {
        let path = format_toc_path(ancestors, items, index, root_toc, book_title);
        if !path.is_empty() {
            let spine_index = item
                .resolved_path
                .as_deref()
                .and_then(|p| spine_by_path.get(&p.to_ascii_lowercase()).copied());
            let key = item
                .href
                .clone()
                .filter(|h| !h.is_empty())
                .unwrap_or_else(|| path.last().cloned().unwrap_or_default());
            let title = path.join(" · ");
            out.push(FlatTocEntry {
                spine_index,
                fragment: item.fragment.clone(),
                chapter: ExcerptChapter { key, title, path },
            });
        }
        if !item.subitems.is_empty() {
            ancestors.push(item);
            flatten_toc(
                &item.subitems,
                root_toc,
                ancestors,
                book_title,
                spine_by_path,
                out,
            );
            ancestors.pop();
        }
    }
}

fn normalize_zip_path(path: &str) -> String {
    path.replace('\\', "/").trim_start_matches('/').to_owned()
}

fn decode_xml_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (decoded, _, _) = encoding_rs::UTF_16LE.decode(&bytes[2..]);
        return decoded.into_owned();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (decoded, _, _) = encoding_rs::UTF_16BE.decode(&bytes[2..]);
        return decoded.into_owned();
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_owned();
    }
    let (decoded, _, _) = encoding_rs::GB18030.decode(bytes);
    decoded.into_owned()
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
            if let Some(text) = desc.text() {
                out.push_str(text);
            }
        }
    }
    clean_label(&out)
}

fn read_zip_bytes(archive: &mut zip::ZipArchive<File>, path: &str) -> Option<Vec<u8>> {
    let normalized = normalize_zip_path(path);
    if let Ok(entry) = archive.by_name(&normalized) {
        let mut bytes = Vec::new();
        entry.take(MAX_XML_ENTRY_BYTES).read_to_end(&mut bytes).ok()?;
        return Some(bytes);
    }
    let lower = normalized.to_ascii_lowercase();
    let target_idx = (0..archive.len()).find(|&idx| {
        archive
            .by_index_raw(idx)
            .ok()
            .is_some_and(|e| normalize_zip_path(e.name()).to_ascii_lowercase() == lower)
    })?;
    let entry = archive.by_index(target_idx).ok()?;
    let mut bytes = Vec::new();
    entry.take(MAX_XML_ENTRY_BYTES).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

fn find_opf_path(archive: &mut zip::ZipArchive<File>) -> Option<String> {
    if let Some(container_bytes) = read_zip_bytes(archive, "META-INF/container.xml") {
        let container_xml = decode_xml_bytes(&container_bytes);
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
    for idx in 0..archive.len() {
        if let Ok(entry) = archive.by_index_raw(idx) {
            if entry.name().to_ascii_lowercase().ends_with(".opf") {
                return Some(normalize_zip_path(entry.name()));
            }
        }
    }
    None
}

fn resolve_href_parts(base_path: &str, href: &str) -> Option<(String, String, Option<String>)> {
    let trimmed = href.trim();
    if trimmed.is_empty() {
        return None;
    }
    let (before_frag, raw_frag) = match trimmed.split_once('#') {
        Some((path, frag)) => (path, Some(frag)),
        None => (trimmed, None),
    };
    let rel_path = before_frag.split('?').next().unwrap_or("");
    let resolved_path = if rel_path.is_empty() {
        normalize_zip_path(base_path)
    } else {
        normalize_zip_path(&resolve_href(base_path, rel_path)?)
    };
    let fragment = raw_frag
        .filter(|frag| !frag.is_empty())
        .map(|frag| {
            urlencoding::decode(frag)
                .map(|s| s.into_owned())
                .unwrap_or_else(|_| frag.to_owned())
        });
    let full_href = match &fragment {
        Some(frag) => format!("{resolved_path}#{frag}"),
        None => resolved_path.clone(),
    };
    Some((full_href, resolved_path, fragment))
}

fn parse_epub3_nav_toc(archive: &mut zip::ZipArchive<File>, nav_path: &str) -> Option<Vec<TocNode>> {
    let bytes = read_zip_bytes(archive, nav_path)?;
    let xml = sanitize_xml_html_entities(&decode_xml_bytes(&bytes));
    let doc = Document::parse(&xml).ok()?;

    let navs: Vec<Node<'_, '_>> = doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("nav"))
        .collect();
    let toc_nav = navs
        .iter()
        .copied()
        .find(|n| {
            n.attributes().any(|attr| {
                (attr.name() == "type" || attr.name().ends_with(":type"))
                    && attr
                        .value()
                        .split_ascii_whitespace()
                        .any(|tok| tok.eq_ignore_ascii_case("toc"))
            }) || n
                .attribute("role")
                .is_some_and(|role| role.eq_ignore_ascii_case("doc-toc"))
        })
        .or_else(|| navs.first().copied())?;

    let mut nodes = Vec::new();
    let mut count = 0usize;
    for child in toc_nav.children() {
        if child.is_element()
            && (child.tag_name().name().eq_ignore_ascii_case("ol")
                || child.tag_name().name().eq_ignore_ascii_case("ul"))
        {
            nodes.extend(walk_nav_list(child, nav_path, 0, &mut count));
        }
    }
    Some(nodes)
}

fn walk_nav_list(
    list: Node<'_, '_>,
    nav_path: &str,
    depth: usize,
    count: &mut usize,
) -> Vec<TocNode> {
    if depth > MAX_TOC_DEPTH || *count >= MAX_TOC_NODES {
        return Vec::new();
    }
    let mut out = Vec::new();
    for li in list
        .children()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("li"))
    {
        if *count >= MAX_TOC_NODES {
            break;
        }
        let anchor = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("a"));
        let span = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("span"));

        let (label, href, resolved_path, fragment) = if let Some(anchor) = anchor {
            let label = collect_node_text(anchor);
            let parts = anchor
                .attribute("href")
                .and_then(|raw| resolve_href_parts(nav_path, raw));
            match parts {
                Some((full_href, resolved, frag)) => (label, Some(full_href), Some(resolved), frag),
                None => (label, None, None, None),
            }
        } else if let Some(span) = span {
            (collect_node_text(span), None, None, None)
        } else {
            (String::new(), None, None, None)
        };

        let mut subitems = Vec::new();
        for child in li.children() {
            if child.is_element()
                && (child.tag_name().name().eq_ignore_ascii_case("ol")
                    || child.tag_name().name().eq_ignore_ascii_case("ul"))
            {
                subitems.extend(walk_nav_list(child, nav_path, depth + 1, count));
            }
        }

        if label.is_empty() {
            out.extend(subitems);
        } else {
            *count += 1;
            out.push(TocNode {
                label,
                href,
                resolved_path,
                fragment,
                subitems,
            });
        }
    }
    out
}

fn parse_epub2_ncx_toc(archive: &mut zip::ZipArchive<File>, ncx_path: &str) -> Option<Vec<TocNode>> {
    let bytes = read_zip_bytes(archive, ncx_path)?;
    let xml = sanitize_xml_html_entities(&decode_xml_bytes(&bytes));
    let doc = Document::parse(&xml).ok()?;
    let nav_map = doc
        .descendants()
        .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navMap"))?;
    let mut count = 0usize;
    Some(walk_ncx_points(nav_map, ncx_path, 0, &mut count))
}

fn walk_ncx_points(
    parent: Node<'_, '_>,
    ncx_path: &str,
    depth: usize,
    count: &mut usize,
) -> Vec<TocNode> {
    if depth > MAX_TOC_DEPTH || *count >= MAX_TOC_NODES {
        return Vec::new();
    }
    let mut out = Vec::new();
    for point in parent
        .children()
        .filter(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navPoint"))
    {
        if *count >= MAX_TOC_NODES {
            break;
        }
        let label = point
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("navLabel"))
            .and_then(|nav_label| {
                nav_label
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("text"))
            })
            .map(collect_node_text)
            .unwrap_or_default();
        let parts = point
            .children()
            .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("content"))
            .and_then(|content| content.attribute("src"))
            .and_then(|src| resolve_href_parts(ncx_path, src));
        let (href, resolved_path, fragment) = match parts {
            Some((full_href, resolved, frag)) => (Some(full_href), Some(resolved), frag),
            None => (None, None, None),
        };
        let subitems = walk_ncx_points(point, ncx_path, depth + 1, count);
        if label.is_empty() {
            out.extend(subitems);
        } else {
            *count += 1;
            out.push(TocNode {
                label,
                href,
                resolved_path,
                fragment,
                subitems,
            });
        }
    }
    out
}

fn collect_dom_id_cfi_paths(xml: &str) -> HashMap<String, Vec<(u32, u32)>> {
    let sanitized = sanitize_xml_html_entities(xml);
    let Ok(doc) = Document::parse(&sanitized) else {
        return HashMap::new();
    };
    let mut map = HashMap::new();
    let mut stack = Vec::new();

    fn visit(
        node: Node<'_, '_>,
        path: &mut Vec<(u32, u32)>,
        out: &mut HashMap<String, Vec<(u32, u32)>>,
    ) {
        if let Some(id) = node.attribute("id").or_else(|| node.attribute("name")) {
            let trimmed = id.trim();
            if !trimmed.is_empty() {
                out.entry(trimmed.to_owned())
                    .or_insert_with(|| path.clone());
            }
        }
        let mut elem_idx = 0u32;
        for child in node.children() {
            if child.is_element() {
                elem_idx += 1;
                path.push((elem_idx * 2, 0));
                visit(child, path, out);
                path.pop();
            }
        }
    }

    visit(doc.root_element(), &mut stack, &mut map);
    map
}

struct EpubTocIndex {
    archive: zip::ZipArchive<File>,
    spine_paths: Vec<String>,
    flat_toc: Vec<FlatTocEntry>,
    anchor_cache: HashMap<usize, HashMap<String, Vec<(u32, u32)>>>,
}

impl EpubTocIndex {
    fn open(path: &Path, book_title: Option<&str>) -> Option<Self> {
        let file = File::open(path).ok()?;
        let mut archive = zip::ZipArchive::new(file).ok()?;
        let opf_path = find_opf_path(&mut archive)?;
        let opf_bytes = read_zip_bytes(&mut archive, &opf_path)?;
        let opf_xml = decode_xml_bytes(&opf_bytes);
        let opf = Document::parse(&opf_xml).ok()?;
        let package = opf.root_element();
        let manifest = package
            .children()
            .find(|n| n.is_element() && n.has_tag_name("manifest"))?;
        let spine = package
            .children()
            .find(|n| n.is_element() && n.has_tag_name("spine"))?;

        let mut manifest_by_id: HashMap<String, String> = HashMap::new();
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
            let resolved = normalize_zip_path(&resolved);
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
            manifest_by_id.insert(id.to_owned(), resolved);
        }

        let ncx_path = spine
            .attribute("toc")
            .and_then(|id| manifest_by_id.get(id).cloned())
            .or(fallback_ncx_path);

        // Preserve every `<itemref>` position verbatim so CFI `/6/2N` maps 1:1 to `spine_paths[N - 1]`.
        let mut spine_paths: Vec<String> = Vec::new();
        let mut spine_by_path: HashMap<String, usize> = HashMap::new();
        for itemref in spine
            .children()
            .filter(|n| n.is_element() && n.has_tag_name("itemref"))
        {
            let path = itemref
                .attribute("idref")
                .and_then(|idref| manifest_by_id.get(idref))
                .cloned()
                .unwrap_or_default();
            let index = spine_paths.len();
            if !path.is_empty() {
                spine_by_path
                    .entry(path.to_ascii_lowercase())
                    .or_insert(index);
            }
            spine_paths.push(path);
        }

        let mut toc = nav_path
            .as_deref()
            .and_then(|p| parse_epub3_nav_toc(&mut archive, p))
            .unwrap_or_default();
        if toc.is_empty() {
            toc = ncx_path
                .as_deref()
                .and_then(|p| parse_epub2_ncx_toc(&mut archive, p))
                .unwrap_or_default();
        }
        if toc.is_empty() {
            return None;
        }

        let mut flat_toc = Vec::new();
        let mut ancestors = Vec::new();
        flatten_toc(
            &toc,
            &toc,
            &mut ancestors,
            book_title,
            &spine_by_path,
            &mut flat_toc,
        );
        if flat_toc.is_empty() {
            return None;
        }

        Some(Self {
            archive,
            spine_paths,
            flat_toc,
            anchor_cache: HashMap::new(),
        })
    }

    fn anchor_paths_for_spine(&mut self, spine_index: usize) -> &HashMap<String, Vec<(u32, u32)>> {
        if !self.anchor_cache.contains_key(&spine_index) {
            let map = self
                .spine_paths
                .get(spine_index)
                .filter(|p| !p.is_empty())
                .cloned()
                .and_then(|path| read_zip_bytes(&mut self.archive, &path))
                .map(|bytes| collect_dom_id_cfi_paths(&decode_xml_bytes(&bytes)))
                .unwrap_or_default();
            self.anchor_cache.insert(spine_index, map);
        }
        self.anchor_cache.get(&spine_index).unwrap()
    }

    fn preceding_toc_entry(&self, target_spine: usize) -> Option<&FlatTocEntry> {
        let mut best: Option<(usize, &FlatTocEntry)> = None;
        for entry in &self.flat_toc {
            let Some(spine_idx) = entry.spine_index else {
                continue;
            };
            if spine_idx < target_spine {
                match best {
                    Some((best_spine, _)) if spine_idx < best_spine => {}
                    _ => best = Some((spine_idx, entry)),
                }
            }
        }
        best.map(|(_, entry)| entry)
    }

    fn resolve_locator(&mut self, locator: &str) -> Option<ExcerptChapter> {
        let pos = cfi::position(locator)?;
        let (spine_step, _) = *pos.start.first()?.get(1)?;
        if spine_step < 2 || spine_step % 2 != 0 {
            return None;
        }
        let target_spine = (spine_step / 2 - 1) as usize;
        if target_spine >= self.spine_paths.len() {
            return None;
        }
        let doc_steps: &[(u32, u32)] = pos.start.get(1).map(|v| v.as_slice()).unwrap_or(&[]);

        let matching_indices: Vec<usize> = self
            .flat_toc
            .iter()
            .enumerate()
            .filter(|(_, entry)| entry.spine_index == Some(target_spine))
            .map(|(index, _)| index)
            .collect();

        if matching_indices.is_empty() {
            return self
                .preceding_toc_entry(target_spine)
                .map(|entry| entry.chapter.clone());
        }
        if matching_indices.len() == 1 {
            return Some(self.flat_toc[matching_indices[0]].chapter.clone());
        }

        let has_fragments = matching_indices
            .iter()
            .any(|&idx| self.flat_toc[idx].fragment.is_some());
        if has_fragments && !doc_steps.is_empty() {
            let anchors = self.anchor_paths_for_spine(target_spine).clone();
            let mut matched: Option<usize> = None;
            let mut has_positioned_fragment = false;
            for &idx in &matching_indices {
                let entry = &self.flat_toc[idx];
                match entry.fragment.as_deref() {
                    None => {
                        matched = Some(idx);
                    }
                    Some(fragment) => {
                        if let Some(anchor_steps) = anchors.get(fragment) {
                            has_positioned_fragment = true;
                            if anchor_steps.as_slice() <= doc_steps {
                                matched = Some(idx);
                            }
                        }
                    }
                }
            }
            if let Some(idx) = matched {
                return Some(self.flat_toc[idx].chapter.clone());
            }
            if has_positioned_fragment {
                if let Some(prev) = self.preceding_toc_entry(target_spine) {
                    return Some(prev.chapter.clone());
                }
                return Some(self.flat_toc[matching_indices[0]].chapter.clone());
            }
        }

        // Multiple entries pointing to the same file without distinguishable fragment positions
        // (e.g. parent volume node + first child chapter sharing one XHTML): prefer the most specific leaf.
        Some(self.flat_toc[*matching_indices.last().unwrap()].chapter.clone())
    }
}

fn is_epub_book(media_type: &str, path: &Path) -> bool {
    let lower_media = media_type.trim().to_ascii_lowercase();
    if lower_media == "application/epub+zip" || lower_media.contains("epub") {
        return true;
    }
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
}

pub(crate) fn resolve_epub_excerpt_chapters(
    path: &Path,
    book_title: Option<&str>,
    locators: &[String],
) -> Vec<(String, ExcerptChapter)> {
    if locators.is_empty() {
        return Vec::new();
    }
    let Some(mut index) = EpubTocIndex::open(path, book_title) else {
        return Vec::new();
    };
    let mut resolved = Vec::new();
    let mut seen = HashSet::new();
    for locator in locators {
        if !seen.insert(locator.as_str()) {
            continue;
        }
        if let Some(chapter) = index.resolve_locator(locator) {
            if !chapter.title.trim().is_empty() {
                resolved.push((locator.clone(), chapter));
            }
        }
    }
    resolved
}

fn book_title_and_media_type(state: &AppState, book_id: &str) -> Result<Option<(String, String)>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT title, media_type FROM books WHERE id = ?1 AND is_deleted = 0")
        .map_err(|e| e.to_string())?;
    let mut rows = stmt.query([book_id]).map_err(|e| e.to_string())?;
    if let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let title: String = row.get(0).map_err(|e| e.to_string())?;
        let media_type: String = row.get(1).map_err(|e| e.to_string())?;
        Ok(Some((title, media_type)))
    } else {
        Ok(None)
    }
}

/// Resolves and caches chapters for specific locators of a book from its local file when supported.
/// Returns `Ok(true)` if any non-empty chapter title was written or updated.
pub fn backfill_book_locators(
    state: &AppState,
    book_id: &str,
    locators: &[String],
) -> Result<bool, String> {
    if locators.is_empty() {
        return Ok(false);
    }
    let Some((book_title, media_type)) = book_title_and_media_type(state, book_id)? else {
        return Ok(false);
    };
    let Ok(path) = db::book_file_path(state, book_id) else {
        return Ok(false);
    };
    if !is_epub_book(&media_type, &path) {
        return Ok(false);
    }
    let resolved = resolve_epub_excerpt_chapters(&path, Some(&book_title), locators);
    if resolved.is_empty() {
        return Ok(false);
    }
    db::save_excerpt_chapters(state, book_id, &resolved)
}

/// Resolves and caches chapters for all excerpts of a book that currently lack a chapter title.
/// Never overwrites existing non-empty cached chapters and silently returns `Ok(false)` when
/// the local book file or TOC is unavailable.
pub fn backfill_book_excerpts(state: &AppState, book_id: &str) -> Result<bool, String> {
    let excerpts = db::list_excerpts(state, Some(book_id))?;
    let mut missing = Vec::new();
    let mut seen = HashSet::new();
    for excerpt in &excerpts {
        let missing_title = excerpt
            .chapter
            .as_ref()
            .is_none_or(|chapter| chapter.title.trim().is_empty());
        if missing_title && seen.insert(excerpt.locator.as_str()) {
            missing.push(excerpt.locator.clone());
        }
    }
    if missing.is_empty() {
        return Ok(false);
    }
    backfill_book_locators(state, book_id, &missing)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::NamedTempFile;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn write_epub(entries: &[(&str, &str)]) -> NamedTempFile {
        let file = NamedTempFile::with_suffix(".epub").unwrap();
        let mut zip = ZipWriter::new(file.reopen().unwrap());
        for (name, content) in entries {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(content.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        file
    }

    #[test]
    fn resolves_nested_ncx_volumes_and_skips_book_title_root_wrapper() {
        let epub = write_epub(&[
            (
                "META-INF/container.xml",
                r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
                </container>"#,
            ),
            (
                "OEBPS/content.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                    <manifest>
                        <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
                        <item id="s1" href="Text/Section0801.xhtml" media-type="application/xhtml+xml"/>
                        <item id="s2" href="Text/Section0802.xhtml" media-type="application/xhtml+xml"/>
                        <item id="s2b" href="Text/Section0802_part2.xhtml" media-type="application/xhtml+xml"/>
                    </manifest>
                    <spine toc="ncx">
                        <itemref idref="s1"/>
                        <itemref idref="s2"/>
                        <itemref idref="s2b"/>
                    </spine>
                </package>"#,
            ),
            (
                "OEBPS/toc.ncx",
                r#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
                    <navMap>
                        <navPoint id="root">
                            <navLabel><text>《毛泽东选集》</text></navLabel>
                            <content src="Text/Section0801.xhtml"/>
                            <navPoint id="vol7">
                                <navLabel><text>第七卷（静火版）</text></navLabel>
                                <content src="Text/Section0801.xhtml"/>
                                <navPoint id="period">
                                    <navLabel><text>文化大革命时期</text></navLabel>
                                    <content src="Text/Section0801.xhtml"/>
                                    <navPoint id="ch1">
                                        <navLabel><text>关于农业机械化</text></navLabel>
                                        <content src="Text/Section0801.xhtml"/>
                                    </navPoint>
                                    <navPoint id="ch2">
                                        <navLabel><text>在中央政治局常委扩大会议上的讲话</text></navLabel>
                                        <content src="Text/Section0802.xhtml"/>
                                    </navPoint>
                                </navPoint>
                            </navPoint>
                        </navPoint>
                    </navMap>
                </ncx>"#,
            ),
            ("OEBPS/Text/Section0801.xhtml", "<html><body><p>one</p></body></html>"),
            ("OEBPS/Text/Section0802.xhtml", "<html><body><p>two</p></body></html>"),
            ("OEBPS/Text/Section0802_part2.xhtml", "<html><body><p>two-b</p></body></html>"),
        ]);

        let resolved = resolve_epub_excerpt_chapters(
            epub.path(),
            Some("毛泽东选集"),
            &[
                "epubcfi(/6/2!/4/2,/1:0,/1:3)".into(),
                "epubcfi(/6/4!/4/2,/1:0,/1:3)".into(),
                "epubcfi(/6/6!/4/2,/1:0,/1:5)".into(),
            ],
        );
        assert_eq!(resolved.len(), 3);
        assert_eq!(resolved[0].1.key, "OEBPS/Text/Section0801.xhtml");
        assert_eq!(
            resolved[0].1.path,
            vec!["第七卷（静火版）", "文化大革命时期", "关于农业机械化"]
        );
        assert_eq!(
            resolved[0].1.title,
            "第七卷（静火版） · 文化大革命时期 · 关于农业机械化"
        );
        assert_eq!(resolved[1].1.key, "OEBPS/Text/Section0802.xhtml");
        assert_eq!(
            resolved[1].1.path,
            vec![
                "第七卷（静火版）",
                "文化大革命时期",
                "在中央政治局常委扩大会议上的讲话"
            ]
        );
        // Spine item not listed in TOC inherits the preceding TOC entry.
        assert_eq!(resolved[2].1.key, "OEBPS/Text/Section0802.xhtml");
        assert_eq!(resolved[2].1.title, resolved[1].1.title);
    }

    #[test]
    fn resolves_epub3_nav_and_distinguishes_same_file_fragment_anchors() {
        let epub = write_epub(&[
            (
                "META-INF/container.xml",
                r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles><rootfile full-path="OPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles>
                </container>"#,
            ),
            (
                "OPS/package.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                    <manifest>
                        <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
                        <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>
                    </manifest>
                    <spine>
                        <itemref idref="c1"/>
                    </spine>
                </package>"#,
            ),
            (
                "OPS/nav.xhtml",
                r#"<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
                    <body>
                        <nav epub:type="toc">
                            <ol>
                                <li>
                                    <span>尾声</span>
                                    <ol>
                                        <li><a href="text/ch1.xhtml#sec1">记一</a></li>
                                        <li><a href="text/ch1.xhtml#sec2">记二</a></li>
                                    </ol>
                                </li>
                            </ol>
                        </nav>
                    </body>
                </html>"#,
            ),
            (
                "OPS/text/ch1.xhtml",
                r#"<html xmlns="http://www.w3.org/1999/xhtml">
                    <head><title>尾声</title></head>
                    <body>
                        <h2 id="sec1">记一</h2>
                        <p>第一段文字</p>
                        <h2 id="sec2">记二</h2>
                        <p>第二段文字</p>
                    </body>
                </html>"#,
            ),
        ]);

        let resolved = resolve_epub_excerpt_chapters(
            epub.path(),
            Some("测试书"),
            &[
                "epubcfi(/6/2!/4/4,/1:0,/1:4)".into(),
                "epubcfi(/6/2!/4/8,/1:0,/1:4)".into(),
            ],
        );
        assert_eq!(resolved.len(), 2);
        assert_eq!(resolved[0].1.key, "OPS/text/ch1.xhtml#sec1");
        assert_eq!(resolved[0].1.path, vec!["尾声", "记一"]);
        assert_eq!(resolved[1].1.key, "OPS/text/ch1.xhtml#sec2");
        assert_eq!(resolved[1].1.path, vec!["尾声", "记二"]);
    }

    #[test]
    fn flat_toc_prefixes_preceding_volume_and_skips_back_matter() {
        let epub = write_epub(&[
            (
                "META-INF/container.xml",
                r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                    <rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>
                </container>"#,
            ),
            (
                "content.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
                    <manifest>
                        <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
                        <item id="v1" href="v1.xhtml" media-type="application/xhtml+xml"/>
                        <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
                        <item id="end" href="end.xhtml" media-type="application/xhtml+xml"/>
                    </manifest>
                    <spine toc="ncx">
                        <itemref idref="v1"/>
                        <itemref idref="c1"/>
                        <itemref idref="end"/>
                    </spine>
                </package>"#,
            ),
            (
                "toc.ncx",
                r#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/">
                    <navMap>
                        <navPoint id="p1"><navLabel><text>第一卷 潜龙在渊</text></navLabel><content src="v1.xhtml"/></navPoint>
                        <navPoint id="p2"><navLabel><text>第一章 初入汴京</text></navLabel><content src="c1.xhtml"/></navPoint>
                        <navPoint id="p3"><navLabel><text>完本感言</text></navLabel><content src="end.xhtml"/></navPoint>
                    </navMap>
                </ncx>"#,
            ),
            ("v1.xhtml", "<html><body><p>v1</p></body></html>"),
            ("c1.xhtml", "<html><body><p>c1</p></body></html>"),
            ("end.xhtml", "<html><body><p>end</p></body></html>"),
        ]);

        let resolved = resolve_epub_excerpt_chapters(
            epub.path(),
            Some("绍宋"),
            &[
                "epubcfi(/6/4!/4/2,/1:0,/1:2)".into(),
                "epubcfi(/6/6!/4/2,/1:0,/1:3)".into(),
            ],
        );
        assert_eq!(resolved.len(), 2);
        assert_eq!(resolved[0].1.path, vec!["第一卷 潜龙在渊", "第一章 初入汴京"]);
        assert_eq!(resolved[1].1.path, vec!["完本感言"]);
    }
}
