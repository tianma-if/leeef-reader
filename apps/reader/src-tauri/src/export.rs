#![cfg_attr(not(desktop), allow(dead_code))]

use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

use crate::cfi;
use crate::db::{self, AppState, Book, Bookmark, Excerpt, Shelf};

const KNOWN_EXTENSIONS: &[&str] = &["epub", "pdf", "mobi", "azw3", "azw", "fb2", "txt"];
const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

fn default_true() -> bool {
    true
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableExportOptions {
    #[serde(default)]
    pub book_ids: Option<Vec<String>>,
    #[serde(default)]
    pub shelf_ids: Option<Vec<String>>,
    #[serde(default = "default_true")]
    pub preserve_shelves: bool,
    #[serde(default = "default_true")]
    pub include_metadata: bool,
    #[serde(default)]
    pub reveal_after: bool,
}

impl Default for PortableExportOptions {
    fn default() -> Self {
        Self {
            book_ids: None,
            shelf_ids: None,
            preserve_shelves: true,
            include_metadata: true,
            reveal_after: false,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookFileExportResult {
    pub saved: bool,
    pub output_path: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableExportResult {
    pub cancelled: bool,
    pub exported_books: usize,
    pub skipped_unavailable: usize,
    pub exported_notes: usize,
    pub output_dir: Option<String>,
}

impl PortableExportResult {
    pub fn cancelled() -> Self {
        Self {
            cancelled: true,
            exported_books: 0,
            skipped_unavailable: 0,
            exported_notes: 0,
            output_dir: None,
        }
    }
}

#[derive(Clone, Debug)]
pub struct BookExportSource {
    pub source_path: PathBuf,
    pub suggested_filename: String,
    pub extension: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PortableManifest {
    format: &'static str,
    version: u8,
    exported_at: String,
    preserve_shelves: bool,
    book_count: usize,
    exported_books: usize,
    skipped_unavailable: usize,
    shelves: Vec<ExportedShelf>,
    tags: Vec<ExportedTag>,
    books: Vec<ExportedBookRecord>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedShelf {
    id: String,
    parent_id: Option<String>,
    name: String,
    path: Vec<String>,
    sort_order: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedTag {
    id: String,
    name: String,
    color: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedBookRecord {
    id: String,
    sha256: String,
    title: String,
    author: Option<String>,
    description: Option<String>,
    media_type: String,
    extension: String,
    rating: Option<f64>,
    progress: f64,
    locator: Option<String>,
    chapter_title: Option<String>,
    available_locally: bool,
    exported_file: Option<String>,
    exported_notes_file: Option<String>,
    reading_seconds: i64,
    tags: Vec<String>,
    shelf_ids: Vec<String>,
    shelf_paths: Vec<Vec<String>>,
    excerpts: Vec<ExportedExcerpt>,
    bookmarks: Vec<ExportedBookmark>,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedExcerpt {
    id: String,
    locator: String,
    quote: String,
    note: Option<String>,
    color: String,
    chapter_title: Option<String>,
    chapter_path: Vec<String>,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedBookmark {
    id: String,
    locator: String,
    title: Option<String>,
    note: Option<String>,
    created_at: String,
}

fn extension_from_media_type(media_type: &str) -> Option<&'static str> {
    match media_type.trim().to_ascii_lowercase().as_str() {
        "application/epub+zip" | "application/epub" => Some("epub"),
        "application/pdf" => Some("pdf"),
        "application/x-mobipocket-ebook" | "application/mobi" => Some("mobi"),
        "application/vnd.amazon.ebook" | "application/azw3" | "application/azw" => Some("azw3"),
        "application/x-fictionbook+xml" | "application/fb2" => Some("fb2"),
        "text/plain" | "application/txt" => Some("txt"),
        _ => None,
    }
}

fn extension_from_path(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.trim().to_ascii_lowercase();
    KNOWN_EXTENSIONS
        .iter()
        .find(|candidate| **candidate == ext)
        .map(|candidate| (*candidate).to_string())
}

fn extension_from_magic(path: &Path) -> Option<&'static str> {
    let mut file = File::open(path).ok()?;
    let mut header = [0u8; 512];
    let count = file.read(&mut header).ok()?;
    let slice = &header[..count];
    if slice.starts_with(b"%PDF-") {
        return Some("pdf");
    }
    if slice.starts_with(b"PK\x03\x04") || slice.starts_with(b"PK\x05\x06") {
        return Some("epub");
    }
    if slice.len() >= 68 && &slice[60..68] == b"BOOKMOBI" {
        return Some("mobi");
    }
    if let Ok(text) = std::str::from_utf8(slice) {
        if text.contains("<FictionBook") {
            return Some("fb2");
        }
        if !slice.contains(&0) {
            return Some("txt");
        }
    }
    None
}

pub fn resolve_extension(media_type: &str, source_path: Option<&Path>) -> String {
    if let Some(ext) = extension_from_media_type(media_type) {
        return ext.to_string();
    }
    if let Some(path) = source_path {
        if let Some(ext) = extension_from_path(path) {
            return ext;
        }
        if let Some(ext) = extension_from_magic(path) {
            return ext.to_string();
        }
    }
    "epub".to_string()
}

pub fn sanitize_segment(raw: &str, fallback: &str, max_chars: usize) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    let mut prev_space = false;
    for ch in raw.chars() {
        let forbidden = matches!(
            ch,
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\u{007f}'
        ) || ch <= '\u{001f}';
        if forbidden || ch.is_whitespace() {
            if !prev_space {
                cleaned.push(' ');
                prev_space = true;
            }
        } else {
            cleaned.push(ch);
            prev_space = false;
        }
    }

    let trimmed = cleaned.trim_matches(|ch: char| ch.is_whitespace() || ch == '.');
    let truncated: String = trimmed.chars().take(max_chars).collect();
    let final_stem = truncated
        .trim_matches(|ch: char| ch.is_whitespace() || ch == '.')
        .to_string();

    if final_stem.is_empty() {
        return fallback.to_string();
    }

    let stem_upper = final_stem
        .split('.')
        .next()
        .unwrap_or(&final_stem)
        .to_ascii_uppercase();
    if WINDOWS_RESERVED_NAMES.contains(&stem_upper.as_str()) {
        return format!("_{final_stem}");
    }

    final_stem
}

pub fn suggested_book_stem(title: &str, author: Option<&str>) -> String {
    let clean_title = title.trim();
    let clean_author = author.map(str::trim).filter(|value| !value.is_empty());
    let combined = match clean_author {
        Some(author_name)
            if !clean_title.is_empty()
                && !clean_title
                    .to_lowercase()
                    .ends_with(&author_name.to_lowercase()) =>
        {
            format!("{clean_title} - {author_name}")
        }
        _ => clean_title.to_string(),
    };
    sanitize_segment(&combined, "book", 110)
}

pub fn resolve_book_export_source(state: &AppState, id: &str) -> Result<BookExportSource, String> {
    let book = db::list_books(state)?
        .into_iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "未找到书籍".to_string())?;
    let source_path = db::book_file_path(state, id)?;
    let extension = resolve_extension(&book.media_type, Some(&source_path));
    let stem = suggested_book_stem(&book.title, book.author.as_deref());
    Ok(BookExportSource {
        source_path,
        suggested_filename: format!("{stem}.{extension}"),
        extension,
    })
}

fn build_normalized_parent_map<'a>(shelves: &'a [Shelf]) -> HashMap<&'a str, Option<&'a str>> {
    let by_id: HashMap<&str, &Shelf> = shelves
        .iter()
        .map(|shelf| (shelf.id.as_str(), shelf))
        .collect();
    let mut normalized = HashMap::with_capacity(shelves.len());

    for shelf in shelves {
        let raw_parent = shelf.parent_id.as_deref();
        let Some(parent_id) = raw_parent else {
            normalized.insert(shelf.id.as_str(), None);
            continue;
        };
        if parent_id == shelf.id || !by_id.contains_key(parent_id) {
            normalized.insert(shelf.id.as_str(), None);
            continue;
        }
        let mut seen = HashSet::new();
        seen.insert(shelf.id.as_str());
        let mut cursor = Some(parent_id);
        let mut cyclic = false;
        while let Some(current) = cursor {
            if !seen.insert(current) {
                cyclic = true;
                break;
            }
            cursor = by_id
                .get(current)
                .and_then(|item| item.parent_id.as_deref())
                .filter(|next| by_id.contains_key(next));
        }
        normalized.insert(shelf.id.as_str(), if cyclic { None } else { Some(parent_id) });
    }

    normalized
}

fn resolve_shelf_path(
    shelf_id: &str,
    by_id: &HashMap<&str, &Shelf>,
    parent_map: &HashMap<&str, Option<&str>>,
) -> Vec<String> {
    let mut chain = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = Some(shelf_id);
    while let Some(current) = cursor {
        if !seen.insert(current) {
            break;
        }
        let Some(shelf) = by_id.get(current) else {
            break;
        };
        chain.push(shelf.name.clone());
        cursor = parent_map.get(current).copied().flatten();
    }
    chain.reverse();
    chain
}

fn expand_selected_shelves(shelves: &[Shelf], selected_ids: &[String]) -> HashSet<String> {
    let parent_map = build_normalized_parent_map(shelves);
    let mut children_by_parent: HashMap<&str, Vec<&str>> = HashMap::new();
    for (child, parent) in &parent_map {
        if let Some(parent_id) = parent {
            children_by_parent
                .entry(*parent_id)
                .or_default()
                .push(*child);
        }
    }

    let mut expanded = HashSet::new();
    let mut stack: Vec<String> = selected_ids.to_vec();
    while let Some(current) = stack.pop() {
        if !expanded.insert(current.clone()) {
            continue;
        }
        if let Some(children) = children_by_parent.get(current.as_str()) {
            for child in children {
                stack.push((*child).to_string());
            }
        }
    }
    expanded
}

pub fn count_matching_books(
    state: &AppState,
    options: &PortableExportOptions,
) -> Result<usize, String> {
    let books = db::list_books(state)?;
    let shelves = db::list_shelves(state)?;
    Ok(select_books(&books, &shelves, options).len())
}

fn select_books<'a>(
    books: &'a [Book],
    shelves: &[Shelf],
    options: &PortableExportOptions,
) -> Vec<&'a Book> {
    let has_book_filter = options
        .book_ids
        .as_ref()
        .is_some_and(|items| !items.is_empty());
    let has_shelf_filter = options
        .shelf_ids
        .as_ref()
        .is_some_and(|items| !items.is_empty());

    let mut selected: Vec<&Book> = if !has_book_filter && !has_shelf_filter {
        books.iter().collect()
    } else {
        let wanted_books: HashSet<&str> = options
            .book_ids
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .map(String::as_str)
            .collect();
        let wanted_shelves = options
            .shelf_ids
            .as_deref()
            .map(|ids| expand_selected_shelves(shelves, ids))
            .unwrap_or_default();
        books
            .iter()
            .filter(|book| {
                wanted_books.contains(book.id.as_str())
                    || book
                        .shelf_ids
                        .iter()
                        .any(|shelf_id| wanted_shelves.contains(shelf_id))
            })
            .collect()
    };

    selected.sort_by(|a, b| {
        a.title
            .to_lowercase()
            .cmp(&b.title.to_lowercase())
            .then_with(|| a.author.cmp(&b.author))
            .then_with(|| a.id.cmp(&b.id))
    });
    selected
}

fn allocate_unique_file_path(
    dir: &Path,
    stem: &str,
    ext: &str,
    used_lower_paths: &mut HashSet<String>,
) -> PathBuf {
    let mut index = 1usize;
    loop {
        let filename = if index == 1 {
            format!("{stem}.{ext}")
        } else {
            format!("{stem} ({index}).{ext}")
        };
        let candidate = dir.join(&filename);
        let key = candidate.to_string_lossy().to_lowercase();
        if !used_lower_paths.contains(&key) && !candidate.exists() {
            used_lower_paths.insert(key);
            return candidate;
        }
        index += 1;
    }
}

fn allocate_export_root(dest_parent: &Path, is_subset: bool) -> Result<PathBuf, String> {
    let now = OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc());
    let date = format!(
        "{:04}-{:02}-{:02}",
        now.year(),
        u8::from(now.month()),
        now.day()
    );
    let prefix = if is_subset {
        "Leeef-Books"
    } else {
        "Leeef-Library"
    };
    let mut index = 1usize;
    loop {
        let name = if index == 1 {
            format!("{prefix}-{date}")
        } else {
            format!("{prefix}-{date} ({index})")
        };
        let candidate = dest_parent.join(name);
        if !candidate.exists() {
            fs::create_dir_all(&candidate).map_err(|e| e.to_string())?;
            return Ok(candidate);
        }
        index += 1;
    }
}

fn format_stored_date(raw: &str) -> String {
    if let Some(dt) = db::parse_stored_time(raw) {
        return format!(
            "{:04}-{:02}-{:02}",
            dt.year(),
            u8::from(dt.month()),
            dt.day()
        );
    }
    raw.chars().take(10).collect()
}

fn sort_excerpts_in_book_order(excerpts: &mut [Excerpt]) {
    excerpts.sort_by(|left, right| {
        let left_pos = cfi::position(&left.locator);
        let right_pos = cfi::position(&right.locator);
        match (left_pos, right_pos) {
            (Some(a), Some(b)) => a.cmp(&b),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => std::cmp::Ordering::Equal,
        }
        .then_with(|| {
            db::parse_stored_time(&left.created_at).cmp(&db::parse_stored_time(&right.created_at))
        })
        .then_with(|| left.id.cmp(&right.id))
    });
}

fn render_book_notes_markdown(book: &Book, excerpts: &[Excerpt]) -> String {
    let mut lines = Vec::new();
    lines.push(format!("# {}", book.title));
    if let Some(author) = book
        .author
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        lines.push(String::new());
        lines.push(format!("- Author: {author}"));
    }
    lines.push(format!("- Excerpts: {}", excerpts.len()));

    let mut current_chapter: Option<String> = None;
    for (index, excerpt) in excerpts.iter().enumerate() {
        let chapter_label = excerpt.chapter.as_ref().and_then(|chapter| {
            if !chapter.path.is_empty() {
                Some(chapter.path.join(" / "))
            } else {
                let title = chapter.title.trim();
                (!title.is_empty()).then(|| title.to_string())
            }
        });
        if chapter_label != current_chapter {
            if let Some(label) = chapter_label.as_ref() {
                lines.push(String::new());
                lines.push(format!("## {label}"));
            }
            current_chapter = chapter_label;
        }

        lines.push(String::new());
        lines.push(format!("### #{}", index + 1));
        lines.push(String::new());
        for quote_line in excerpt.quote.replace("\r\n", "\n").trim().split('\n') {
            if quote_line.is_empty() {
                lines.push(">".to_string());
            } else {
                lines.push(format!("> {quote_line}"));
            }
        }
        if let Some(note) = excerpt
            .note
            .as_deref()
            .map(|value| value.replace("\r\n", "\n"))
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
        {
            lines.push(String::new());
            lines.push(note);
        }
        lines.push(String::new());
        lines.push(format!("— {}", format_stored_date(&excerpt.created_at)));
    }

    lines.push(String::new());
    lines.join("\n")
}

fn relative_slash_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

pub fn export_portable_library_to_dir(
    state: &AppState,
    dest_parent: &Path,
    options: &PortableExportOptions,
) -> Result<PortableExportResult, String> {
    if !dest_parent.is_dir() {
        return Err("导出目标目录不存在".into());
    }

    let all_books = db::list_books(state)?;
    let shelves = db::list_shelves(state)?;
    let tags = db::list_tags(state)?;
    let all_excerpts = db::list_excerpts(state, None)?;
    let all_bookmarks = db::list_bookmarks(state, None)?;
    let all_sessions = db::list_sessions(state)?;

    let selected_books = select_books(&all_books, &shelves, options);
    if selected_books.is_empty() {
        return Err("书库中暂无可导出的书籍".into());
    }

    let is_subset = options
        .book_ids
        .as_ref()
        .is_some_and(|items| !items.is_empty())
        || options
            .shelf_ids
            .as_ref()
            .is_some_and(|items| !items.is_empty());

    let export_root = allocate_export_root(dest_parent, is_subset)?;
    let books_root = export_root.join("books");
    fs::create_dir_all(&books_root).map_err(|e| e.to_string())?;
    let notes_root = export_root.join("notes");

    let shelves_by_id: HashMap<&str, &Shelf> = shelves
        .iter()
        .map(|shelf| (shelf.id.as_str(), shelf))
        .collect();
    let parent_map = build_normalized_parent_map(&shelves);

    let mut excerpts_by_book: HashMap<String, Vec<Excerpt>> = HashMap::new();
    for excerpt in all_excerpts {
        excerpts_by_book
            .entry(excerpt.book_id.clone())
            .or_default()
            .push(excerpt);
    }
    let mut bookmarks_by_book: HashMap<String, Vec<Bookmark>> = HashMap::new();
    for bookmark in all_bookmarks {
        bookmarks_by_book
            .entry(bookmark.book_id.clone())
            .or_default()
            .push(bookmark);
    }
    let mut reading_seconds_by_book: HashMap<String, i64> = HashMap::new();
    for session in all_sessions {
        *reading_seconds_by_book.entry(session.book_id).or_default() += session.duration_seconds;
    }

    let mut used_paths = HashSet::new();
    let mut exported_books = 0usize;
    let mut skipped_unavailable = 0usize;
    let mut exported_notes = 0usize;
    let mut book_records = Vec::with_capacity(selected_books.len());

    for book in selected_books {
        let shelf_paths: Vec<Vec<String>> = book
            .shelf_ids
            .iter()
            .filter(|shelf_id| shelves_by_id.contains_key(shelf_id.as_str()))
            .map(|shelf_id| resolve_shelf_path(shelf_id, &shelves_by_id, &parent_map))
            .filter(|path| !path.is_empty())
            .collect();

        let local_source = book
            .file_path
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .map(PathBuf::from)
            .filter(|path| book.is_available_locally && path.is_file());

        let ext = resolve_extension(&book.media_type, local_source.as_deref());
        let stem = suggested_book_stem(&book.title, book.author.as_deref());

        let exported_file = if let Some(source_path) = local_source {
            let mut target_dir = books_root.clone();
            if options.preserve_shelves {
                if let Some(primary_path) = shelf_paths.first() {
                    for segment in primary_path {
                        target_dir = target_dir.join(sanitize_segment(segment, "shelf", 60));
                    }
                }
            }
            fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
            let target_path = allocate_unique_file_path(&target_dir, &stem, &ext, &mut used_paths);
            fs::copy(&source_path, &target_path).map_err(|e| e.to_string())?;
            exported_books += 1;
            Some(relative_slash_path(&export_root, &target_path))
        } else {
            skipped_unavailable += 1;
            None
        };

        let mut book_excerpts = excerpts_by_book.remove(&book.id).unwrap_or_default();
        sort_excerpts_in_book_order(&mut book_excerpts);

        let exported_notes_file = if options.include_metadata && !book_excerpts.is_empty() {
            fs::create_dir_all(&notes_root).map_err(|e| e.to_string())?;
            let note_path = allocate_unique_file_path(&notes_root, &stem, "md", &mut used_paths);
            let markdown = render_book_notes_markdown(book, &book_excerpts);
            fs::write(&note_path, markdown.as_bytes()).map_err(|e| e.to_string())?;
            exported_notes += 1;
            Some(relative_slash_path(&export_root, &note_path))
        } else {
            None
        };

        let book_bookmarks = bookmarks_by_book.remove(&book.id).unwrap_or_default();

        if options.include_metadata {
            book_records.push(ExportedBookRecord {
                id: book.id.clone(),
                sha256: book.sha256.clone(),
                title: book.title.clone(),
                author: book.author.clone(),
                description: book.description.clone(),
                media_type: book.media_type.clone(),
                extension: ext,
                rating: book.rating,
                progress: book.progress,
                locator: book.locator.clone(),
                chapter_title: book.chapter_title.clone(),
                available_locally: exported_file.is_some(),
                exported_file,
                exported_notes_file,
                reading_seconds: reading_seconds_by_book
                    .remove(&book.id)
                    .unwrap_or_default(),
                tags: book.tags.clone(),
                shelf_ids: book.shelf_ids.clone(),
                shelf_paths,
                excerpts: book_excerpts
                    .into_iter()
                    .map(|excerpt| ExportedExcerpt {
                        id: excerpt.id,
                        locator: excerpt.locator,
                        quote: excerpt.quote,
                        note: excerpt.note,
                        color: excerpt.color,
                        chapter_title: excerpt.chapter.as_ref().map(|c| c.title.clone()),
                        chapter_path: excerpt
                            .chapter
                            .map(|c| c.path)
                            .unwrap_or_default(),
                        created_at: excerpt.created_at,
                    })
                    .collect(),
                bookmarks: book_bookmarks
                    .into_iter()
                    .map(|bookmark| ExportedBookmark {
                        id: bookmark.id,
                        locator: bookmark.locator,
                        title: bookmark.title,
                        note: bookmark.note,
                        created_at: bookmark.created_at,
                    })
                    .collect(),
                created_at: book.created_at.clone(),
                updated_at: book.updated_at.clone(),
            });
        }
    }

    if options.include_metadata {
        let exported_at = OffsetDateTime::now_utc()
            .format(&Rfc3339)
            .unwrap_or_else(|_| db::now());
        let manifest = PortableManifest {
            format: "leeef-portable-library",
            version: 1,
            exported_at,
            preserve_shelves: options.preserve_shelves,
            book_count: book_records.len(),
            exported_books,
            skipped_unavailable,
            shelves: shelves
                .iter()
                .map(|shelf| ExportedShelf {
                    id: shelf.id.clone(),
                    parent_id: shelf.parent_id.clone(),
                    name: shelf.name.clone(),
                    path: resolve_shelf_path(&shelf.id, &shelves_by_id, &parent_map),
                    sort_order: shelf.sort_order,
                })
                .collect(),
            tags: tags
                .into_iter()
                .map(|tag| ExportedTag {
                    id: tag.id,
                    name: tag.name,
                    color: tag.color,
                })
                .collect(),
            books: book_records,
        };
        let json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
        fs::write(export_root.join("library.json"), json.as_bytes()).map_err(|e| e.to_string())?;
    }

    Ok(PortableExportResult {
        cancelled: false,
        exported_books,
        skipped_unavailable,
        exported_notes,
        output_dir: Some(export_root.to_string_lossy().into_owned()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library_sync;
    use rusqlite::params;
    use tempfile::tempdir;

    #[test]
    fn sanitize_segment_handles_forbidden_chars_reserved_names_and_dots() {
        assert_eq!(
            sanitize_segment("  Foo: Bar/Baz*?  ", "book", 100),
            "Foo Bar Baz"
        );
        assert_eq!(sanitize_segment("CON", "book", 100), "_CON");
        assert_eq!(sanitize_segment("nul.txt", "book", 100), "_nul.txt");
        assert_eq!(sanitize_segment("...", "fallback", 100), "fallback");
        assert_eq!(
            suggested_book_stem("Walden", Some("Henry David Thoreau")),
            "Walden - Henry David Thoreau"
        );
        assert_eq!(
            suggested_book_stem("Walden - Henry David Thoreau", Some("Henry David Thoreau")),
            "Walden - Henry David Thoreau"
        );
    }

    #[test]
    fn resolve_extension_recovers_extensionless_synced_files() {
        let dir = tempdir().unwrap();
        let pdf_blob = dir.path().join("0123456789abcdef");
        fs::write(&pdf_blob, b"%PDF-1.7\nhello").unwrap();
        let epub_blob = dir.path().join("fedcba9876543210");
        fs::write(&epub_blob, b"PK\x03\x04fake-epub").unwrap();

        assert_eq!(
            resolve_extension("application/pdf", Some(&pdf_blob)),
            "pdf"
        );
        assert_eq!(
            resolve_extension("application/octet-stream", Some(&pdf_blob)),
            "pdf"
        );
        assert_eq!(
            resolve_extension("application/octet-stream", Some(&epub_blob)),
            "epub"
        );
    }

    #[test]
    fn exports_portable_library_with_nested_shelves_synced_blobs_notes_and_manifest() {
        let app_dir = tempdir().unwrap();
        let export_parent = tempdir().unwrap();
        let state = db::open(app_dir.path().to_path_buf()).unwrap();

        let parent_shelf = db::create_shelf(&state, "History", None, 0).unwrap();
        let child_shelf = db::create_shelf(&state, "Ancient: Rome", Some(&parent_shelf), 0).unwrap();

        // Book 1: locally imported EPUB in nested shelf with excerpt and bookmark.
        let book1 = db::import_book(
            &state,
            "raw.epub",
            b"PK\x03\x04book-one-bytes",
            "Meditations",
            Some("Marcus Aurelius"),
            "application/epub+zip",
            None,
        )
        .unwrap();
        db::move_book_to_shelf(&state, &book1.id, &child_shelf, 0).unwrap();
        db::upsert_excerpt(
            &state,
            &book1.id,
            "epubcfi(/6/4!/4/2/1:0)",
            "You have power over your mind.",
            Some("Key Stoic reminder"),
            "yellow",
        )
        .unwrap();
        db::add_bookmark(
            &state,
            &book1.id,
            "epubcfi(/6/4!/4/2/1:0)",
            Some("Book IV"),
            None,
        )
        .unwrap();

        // Book 2: simulates a synced PDF stored as extensionless sync-objects/<sha256>.
        let pdf_bytes = b"%PDF-1.7\nbook-two-synced";
        let book2 = db::import_book(
            &state,
            "paper.pdf",
            pdf_bytes,
            "Design Essay",
            Some("Ada"),
            "application/pdf",
            None,
        )
        .unwrap();
        library_sync::store_asset(&state, &book2.sha256, pdf_bytes).unwrap();
        library_sync::attach_book_asset(&state, &book2.sha256, None).unwrap();

        // Book 3: cloud-only placeholder (not downloaded locally).
        let book3 = db::import_book(
            &state,
            "cloud.epub",
            b"PK\x03\x04book-three",
            "Cloud Only Book",
            None,
            "application/epub+zip",
            None,
        )
        .unwrap();
        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "UPDATE books SET file_path = NULL, is_available_locally = 0 WHERE id = ?1",
                params![book3.id],
            )
            .unwrap();
        }

        let result = export_portable_library_to_dir(
            &state,
            export_parent.path(),
            &PortableExportOptions::default(),
        )
        .unwrap();

        assert!(!result.cancelled);
        assert_eq!(result.exported_books, 2);
        assert_eq!(result.skipped_unavailable, 1);
        assert_eq!(result.exported_notes, 1);

        let root = PathBuf::from(result.output_dir.unwrap());
        let expected_book1 = root
            .join("books")
            .join("History")
            .join("Ancient Rome")
            .join("Meditations - Marcus Aurelius.epub");
        assert_eq!(fs::read(&expected_book1).unwrap(), b"PK\x03\x04book-one-bytes");

        let expected_book2 = root.join("books").join("Design Essay - Ada.pdf");
        assert_eq!(fs::read(&expected_book2).unwrap(), pdf_bytes);

        let expected_note = root
            .join("notes")
            .join("Meditations - Marcus Aurelius.md");
        let note_text = fs::read_to_string(&expected_note).unwrap();
        assert!(note_text.contains("# Meditations"));
        assert!(note_text.contains("You have power over your mind."));
        assert!(note_text.contains("Key Stoic reminder"));

        let manifest_raw = fs::read_to_string(root.join("library.json")).unwrap();
        let manifest: serde_json::Value = serde_json::from_str(&manifest_raw).unwrap();
        assert_eq!(manifest["format"], "leeef-portable-library");
        assert_eq!(manifest["exportedBooks"], 2);
        assert_eq!(manifest["skippedUnavailable"], 1);
        assert_eq!(manifest["books"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn subset_export_expands_selected_parent_shelf_and_handles_filename_collisions() {
        let app_dir = tempdir().unwrap();
        let export_parent = tempdir().unwrap();
        let state = db::open(app_dir.path().to_path_buf()).unwrap();

        let parent = db::create_shelf(&state, "Tech", None, 0).unwrap();
        let child = db::create_shelf(&state, "Rust", Some(&parent), 0).unwrap();

        let a = db::import_book(
            &state,
            "a.epub",
            b"PK\x03\x04edition-1",
            "Same Title",
            None,
            "application/epub+zip",
            None,
        )
        .unwrap();
        let b = db::import_book(
            &state,
            "b.epub",
            b"PK\x03\x04edition-2",
            "Same Title",
            None,
            "application/epub+zip",
            None,
        )
        .unwrap();
        let _outside = db::import_book(
            &state,
            "c.epub",
            b"PK\x03\x04outside",
            "Outside Book",
            None,
            "application/epub+zip",
            None,
        )
        .unwrap();
        db::move_book_to_shelf(&state, &a.id, &child, 0).unwrap();
        db::move_book_to_shelf(&state, &b.id, &child, 0).unwrap();

        let result = export_portable_library_to_dir(
            &state,
            export_parent.path(),
            &PortableExportOptions {
                book_ids: None,
                shelf_ids: Some(vec![parent]),
                preserve_shelves: false,
                include_metadata: false,
                reveal_after: false,
            },
        )
        .unwrap();

        assert_eq!(result.exported_books, 2);
        let root = PathBuf::from(result.output_dir.unwrap());
        assert!(root.join("books/Same Title.epub").is_file());
        assert!(root.join("books/Same Title (2).epub").is_file());
        assert!(!root.join("library.json").exists());
    }
}
