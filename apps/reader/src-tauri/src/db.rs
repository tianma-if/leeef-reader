use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use time::{
    format_description::well_known::Rfc3339, macros::format_description, Date, OffsetDateTime, Time,
    UtcOffset,
};
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub db: Arc<Mutex<Connection>>,
    pub root: PathBuf,
    pub device_id: String,
    pub connector_sync_trigger: Arc<tokio::sync::Notify>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub sha256: String,
    pub title: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub media_type: String,
    pub file_path: Option<String>,
    pub cover_path: Option<String>,
    pub rating: Option<f64>,
    pub is_available_locally: bool,
    pub created_at: String,
    pub updated_at: String,
    pub progress: f64,
    pub locator: Option<String>,
    pub chapter_title: Option<String>,
    pub tags: Vec<String>,
    #[serde(default)]
    pub shelf_ids: Vec<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shelf {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_order: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Excerpt {
    pub id: String,
    pub book_id: String,
    pub locator: String,
    pub quote: String,
    pub note: Option<String>,
    pub color: String,
    pub created_at: String,
    pub book_title: Option<String>,
    pub chapter: Option<ExcerptChapter>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct ExcerptChapter {
    pub key: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub path: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct ConnectorSyncLink {
    pub connector_id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub target_fingerprint: String,
    pub remote_id: String,
    pub remote_revision: i64,
    pub remote_content_hash: String,
    pub local_content_hash: String,
    pub metadata_json: String,
    #[allow(dead_code)]
    pub last_error: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub locator: String,
    pub title: Option<String>,
    pub note: Option<String>,
    pub created_at: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub book_id: String,
    pub started_at: String,
    pub ended_at: String,
    pub duration_seconds: i64,
}

pub fn now() -> String {
    // Keep ISO-8601 text like Drift/MCP tests.
    chrono_like()
}

pub(crate) fn parse_stored_time(value: &str) -> Option<OffsetDateTime> {
    value
        .parse::<i64>()
        .ok()
        .and_then(|seconds| OffsetDateTime::from_unix_timestamp(seconds).ok())
        .or_else(|| OffsetDateTime::parse(value, &Rfc3339).ok())
}

pub(crate) fn normalize_created_at(value: Option<&str>) -> Result<Option<String>, String> {
    let Some(raw) = value.map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    if let Ok(seconds) = raw.parse::<i64>() {
        if OffsetDateTime::from_unix_timestamp(seconds).is_ok() {
            return Ok(Some(seconds.to_string()));
        }
    }
    if let Ok(dt) = OffsetDateTime::parse(raw, &Rfc3339) {
        return Ok(Some(dt.unix_timestamp().to_string()));
    }
    if let Ok(date) = Date::parse(raw, format_description!("[year]-[month]-[day]")) {
        let noon = date.with_time(Time::from_hms(12, 0, 0).expect("valid noon"));
        let utc_noon = noon.assume_utc();
        let offset = UtcOffset::local_offset_at(utc_noon)
            .or_else(|_| UtcOffset::current_local_offset())
            .unwrap_or(UtcOffset::UTC);
        let dt = noon.assume_offset(offset);
        return Ok(Some(dt.unix_timestamp().to_string()));
    }
    Err("createdAt must be a Unix timestamp (seconds), RFC 3339 timestamp, or YYYY-MM-DD date".into())
}

fn chrono_like() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("{secs}")
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buf).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buf[..read]);
    }
    Ok(hex::encode(hasher.finalize()))
}

#[derive(Copy, Clone)]
enum BookDataSource<'a> {
    Bytes(&'a [u8]),
    File(&'a Path),
}

impl<'a> BookDataSource<'a> {
    fn sha256(self) -> Result<String, String> {
        match self {
            Self::Bytes(bytes) => Ok(sha256_hex(bytes)),
            Self::File(path) => sha256_file(path),
        }
    }

    fn write_to(self, dest: &Path) -> Result<(), String> {
        match self {
            Self::Bytes(bytes) => fs::write(dest, bytes).map_err(|e| e.to_string()),
            Self::File(src) => copy_file_atomic(src, dest),
        }
    }
}

fn copy_file_atomic(src: &Path, dest: &Path) -> Result<(), String> {
    if src == dest {
        return Ok(());
    }
    let parent = dest.parent().ok_or_else(|| "无效的目标书籍路径".to_string())?;
    let temp = parent.join(format!(".importing-{}.tmp", Uuid::new_v4()));
    if let Err(error) = fs::copy(src, &temp) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    if let Err(error) = fs::rename(&temp, dest) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    Ok(())
}

pub fn open(root: PathBuf) -> Result<AppState, String> {
    fs::create_dir_all(root.join("books")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join("covers")).map_err(|e| e.to_string())?;
    fs::create_dir_all(root.join("fonts")).map_err(|e| e.to_string())?;
    let db_path = root.join("leeef.sqlite");
    let mut db = Connection::open(&db_path).map_err(|e| e.to_string())?;
    db.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS books (
          id TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL UNIQUE,
          md5 TEXT,
          title TEXT NOT NULL,
          author TEXT,
          description TEXT,
          media_type TEXT NOT NULL,
          file_path TEXT,
          cover_path TEXT,
          cover_sha256 TEXT,
          rating REAL,
          is_available_locally INTEGER NOT NULL DEFAULT 1,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS book_id_aliases (
          alias_id TEXT PRIMARY KEY,
          canonical_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS tags (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          color INTEGER NOT NULL,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS book_tag_entries (
          tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          updated_at TEXT NOT NULL,
          PRIMARY KEY(tag_id, book_id)
        );
        CREATE TABLE IF NOT EXISTS bookshelves (
          id TEXT PRIMARY KEY,
          parent_id TEXT REFERENCES bookshelves(id) ON DELETE SET NULL,
          name TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS bookshelf_entries (
          bookshelf_id TEXT NOT NULL REFERENCES bookshelves(id) ON DELETE CASCADE,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY(bookshelf_id, book_id)
        );
        CREATE TABLE IF NOT EXISTS excerpts (
          id TEXT PRIMARY KEY,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          locator TEXT NOT NULL,
          quote TEXT NOT NULL,
          note TEXT,
          color TEXT NOT NULL DEFAULT 'yellow',
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS bookmarks (
          id TEXT PRIMARY KEY,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          locator TEXT NOT NULL,
          title TEXT,
          note TEXT,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reading_progresses (
          book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
          locator TEXT NOT NULL,
          progress REAL NOT NULL,
          chapter_title TEXT,
          page INTEGER,
          device_id TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reading_progress_history (
          operation_id TEXT PRIMARY KEY,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          locator TEXT NOT NULL,
          progress REAL NOT NULL,
          chapter_title TEXT,
          page INTEGER,
          device_id TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS reading_sessions (
          id TEXT PRIMARY KEY,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          device_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          ended_at TEXT NOT NULL,
          duration_seconds INTEGER NOT NULL,
          is_deleted INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_operations (
          operation_id TEXT PRIMARY KEY,
          device_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          payload_json TEXT,
          occurred_at TEXT NOT NULL,
          applied_at TEXT
        );
        CREATE TABLE IF NOT EXISTS edgeever_excerpt_notes (
          book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
          instance_url TEXT NOT NULL,
          memo_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          remote_content_hash TEXT NOT NULL,
          local_content_hash TEXT NOT NULL,
          synced_at TEXT NOT NULL,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS edgeever_stats_notes (
          instance_url TEXT PRIMARY KEY,
          memo_id TEXT NOT NULL,
          revision INTEGER NOT NULL,
          remote_content_hash TEXT NOT NULL,
          local_content_hash TEXT NOT NULL,
          data_fingerprint TEXT NOT NULL,
          synced_day TEXT NOT NULL,
          synced_at INTEGER NOT NULL,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS excerpt_chapters (
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          locator TEXT NOT NULL,
          chapter_key TEXT NOT NULL,
          title TEXT NOT NULL,
          path_json TEXT,
          PRIMARY KEY(book_id, locator)
        );
        CREATE TABLE IF NOT EXISTS edgeever_pending_books (
          book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
          generation INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS connector_sync_links (
          connector_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          target_fingerprint TEXT NOT NULL,
          remote_id TEXT NOT NULL,
          remote_revision INTEGER NOT NULL DEFAULT 0,
          remote_content_hash TEXT NOT NULL DEFAULT '',
          local_content_hash TEXT NOT NULL DEFAULT '',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          synced_at TEXT NOT NULL,
          last_error TEXT,
          PRIMARY KEY(connector_id, entity_type, entity_id)
        );
        CREATE TABLE IF NOT EXISTS connector_pending_jobs (
          connector_id TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          generation INTEGER NOT NULL,
          PRIMARY KEY(connector_id, entity_type, entity_id)
        );
        CREATE TABLE IF NOT EXISTS network_library_downloads (
          source_id TEXT NOT NULL,
          remote_key TEXT NOT NULL,
          book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
          remote_url TEXT NOT NULL,
          downloaded_at TEXT NOT NULL,
          PRIMARY KEY(source_id, remote_key)
        );
        CREATE TABLE IF NOT EXISTS audit_events (
          id TEXT PRIMARY KEY,
          caller TEXT NOT NULL,
          action TEXT NOT NULL,
          parameters_json TEXT NOT NULL,
          result TEXT NOT NULL,
          occurred_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        "#,
    )
    .map_err(|e| e.to_string())?;

    ensure_column(&db, "excerpt_chapters", "path_json", "TEXT")?;

    let device_id = {
        let existing: Option<String> = db
            .query_row("SELECT value FROM kv WHERE key = 'device_id'", [], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some(id) = existing {
            id
        } else {
            let id = Uuid::new_v4().to_string();
            db.execute(
                "INSERT INTO kv(key, value) VALUES ('device_id', ?1)",
                params![id],
            )
            .map_err(|e| e.to_string())?;
            id
        }
    };

    crate::library_sync::initialize(&db)?;
    crate::book_paths::repair_managed_paths(&mut db, &root)?;
    Ok(AppState {
        db: Arc::new(Mutex::new(db)),
        root,
        device_id,
        connector_sync_trigger: Arc::default(),
    })
}

fn log_op(
    db: &Connection,
    device_id: &str,
    entity_type: &str,
    entity_id: &str,
    kind: &str,
    payload: &str,
) {
    let _ = db.execute(
        "INSERT INTO sync_operations(operation_id, device_id, entity_type, entity_id, kind, payload_json, occurred_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![Uuid::new_v4().to_string(), device_id, entity_type, entity_id, kind, payload, now()],
    );
}

pub fn list_books(state: &AppState) -> Result<Vec<Book>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT b.id, b.sha256, b.title, b.author, b.description, b.media_type, b.file_path,
                    b.cover_path, b.rating, b.is_available_locally, b.created_at, b.updated_at,
                    COALESCE(p.progress, 0), p.locator, p.chapter_title,
                    COALESCE(p.updated_at, b.updated_at)
             FROM books b
             LEFT JOIN reading_progresses p ON p.book_id = b.id
             WHERE b.is_deleted = 0
             ORDER BY COALESCE(p.updated_at, b.updated_at) DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                Book {
                    id: row.get(0)?,
                    sha256: row.get(1)?,
                    title: row.get(2)?,
                    author: row.get(3)?,
                    description: row.get(4)?,
                    media_type: row.get(5)?,
                    file_path: row.get(6)?,
                    cover_path: row.get(7)?,
                    rating: row.get(8)?,
                    is_available_locally: row.get::<_, i64>(9)? != 0,
                    created_at: row.get(10)?,
                    updated_at: row.get(11)?,
                    progress: row.get(12)?,
                    locator: row.get(13)?,
                    chapter_title: row.get(14)?,
                    tags: vec![],
                    shelf_ids: vec![],
                },
                row.get::<_, String>(15)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut book_rows = Vec::new();
    for row in rows {
        book_rows.push(row.map_err(|e| e.to_string())?);
    }
    book_rows.sort_by(|(_, a_ts), (_, b_ts)| {
        match (parse_stored_time(a_ts), parse_stored_time(b_ts)) {
            (Some(a_time), Some(b_time)) => b_time.cmp(&a_time),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => b_ts.cmp(a_ts),
        }
    });
    let mut books: Vec<Book> = book_rows.into_iter().map(|(book, _)| book).collect();
    let mut tags_by_book: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    {
        let mut tag_stmt = db
            .prepare(
                "SELECT e.book_id, t.name
                 FROM book_tag_entries e
                 JOIN tags t ON t.id = e.tag_id
                 WHERE t.is_deleted = 0",
            )
            .map_err(|e| e.to_string())?;
        let tag_rows = tag_stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in tag_rows {
            let (book_id, name) = row.map_err(|e| e.to_string())?;
            tags_by_book.entry(book_id).or_default().push(name);
        }
    }
    let mut shelves_by_book: std::collections::HashMap<String, Vec<String>> =
        std::collections::HashMap::new();
    {
        let mut shelf_stmt = db
            .prepare(
                "SELECT e.book_id, e.bookshelf_id
                 FROM bookshelf_entries e
                 JOIN bookshelves s ON s.id = e.bookshelf_id
                 WHERE s.is_deleted = 0
                 ORDER BY s.sort_order, s.name, e.bookshelf_id",
            )
            .map_err(|e| e.to_string())?;
        let shelf_rows = shelf_stmt
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        for row in shelf_rows {
            let (book_id, shelf_id) = row.map_err(|e| e.to_string())?;
            shelves_by_book.entry(book_id).or_default().push(shelf_id);
        }
    }
    for book in &mut books {
        if let Some(tags) = tags_by_book.remove(&book.id) {
            book.tags = tags;
        }
        if let Some(shelf_ids) = shelves_by_book.remove(&book.id) {
            book.shelf_ids = shelf_ids;
        }
    }
    Ok(books)
}

pub fn book_cover(state: &AppState, id: &str) -> Result<Vec<u8>, String> {
    let path: Option<String> = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.query_row(
            "SELECT cover_path FROM books WHERE id = ?1 AND is_deleted = 0",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .flatten()
    };
    let Some(path) = path.filter(|value| !value.is_empty()) else {
        return Ok(Vec::new());
    };
    if let Ok(bytes) = fs::read(&path) {
        return Ok(bytes);
    }
    if let Some(relocated) = crate::book_paths::relocate_cover_file(&state.root, &path) {
        if let Ok(bytes) = fs::read(relocated) {
            return Ok(bytes);
        }
    }
    Ok(Vec::new())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenOrImportOutcome {
    pub book: Book,
    pub imported: bool,
}

pub fn import_book(
    state: &AppState,
    name: &str,
    bytes: &[u8],
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<Book, String> {
    import_book_with_source(
        state,
        name,
        BookDataSource::Bytes(bytes),
        title,
        author,
        media_type,
        cover,
    )
}

pub fn import_book_from_path(
    state: &AppState,
    name: &str,
    source_path: &Path,
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<Book, String> {
    import_book_with_source(
        state,
        name,
        BookDataSource::File(source_path),
        title,
        author,
        media_type,
        cover,
    )
}

fn import_book_with_source(
    state: &AppState,
    name: &str,
    source: BookDataSource<'_>,
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<Book, String> {
    let hash = source.sha256()?;
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    if let Some((existing_id, is_deleted, existing_file_path, existing_cover_path, available)) = db
        .query_row(
            "SELECT id, is_deleted, file_path, cover_path, is_available_locally
             FROM books
             WHERE sha256 = ?1",
            params![hash],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)? != 0,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, i64>(4)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    {
        let ext = Path::new(name)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("epub");
        if !is_deleted {
            let has_local_file = available
                && existing_file_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .is_some_and(|value| Path::new(value).is_file());
            if has_local_file {
                return Err(format!("已存在相同文件：{existing_id}"));
            }
            let file_path = state.root.join("books").join(format!("{existing_id}.{ext}"));
            source.write_to(&file_path)?;
            let has_existing_cover = existing_cover_path
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .is_some_and(|value| Path::new(value).is_file());
            let next_cover_path = if has_existing_cover {
                existing_cover_path
            } else if let Some(cover_bytes) = cover {
                let path = state.root.join("covers").join(format!("{existing_id}.img"));
                fs::write(&path, cover_bytes).map_err(|e| e.to_string())?;
                Some(path.to_string_lossy().into_owned())
            } else {
                existing_cover_path
            };
            crate::book_paths::update_book_paths_silently(
                &mut db,
                &[(
                    existing_id.clone(),
                    Some(file_path.to_string_lossy().into_owned()),
                    next_cover_path,
                    true,
                )],
            )?;
            drop(db);
            return list_books(state)?
                .into_iter()
                .find(|book| book.id == existing_id)
                .ok_or_else(|| "导入后未找到书籍".into());
        }
        let file_path = state.root.join("books").join(format!("{existing_id}.{ext}"));
        source.write_to(&file_path)?;
        let cover_path = if let Some(cover_bytes) = cover {
            let path = state.root.join("covers").join(format!("{existing_id}.img"));
            fs::write(&path, cover_bytes).map_err(|e| e.to_string())?;
            Some(path.to_string_lossy().into_owned())
        } else {
            None
        };
        let ts = now();
        db.execute(
            "UPDATE books
             SET title = ?2,
                 author = ?3,
                 media_type = ?4,
                 file_path = ?5,
                 cover_path = COALESCE(?6, cover_path),
                 is_available_locally = 1,
                 is_deleted = 0,
                 updated_at = ?7
             WHERE id = ?1",
            params![
                existing_id,
                title,
                author,
                media_type,
                file_path.to_string_lossy().as_ref(),
                cover_path,
                ts
            ],
        )
        .map_err(|e| e.to_string())?;
        log_op(&db, &state.device_id, "book", &existing_id, "create", title);
        drop(db);
        return list_books(state)?
            .into_iter()
            .find(|book| book.id == existing_id)
            .ok_or_else(|| "导入后未找到书籍".into());
    }
    let id = Uuid::new_v4().to_string();
    let ext = Path::new(name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("epub");
    let file_path = state.root.join("books").join(format!("{id}.{ext}"));
    source.write_to(&file_path)?;
    let cover_path = if let Some(cover_bytes) = cover {
        let path = state.root.join("covers").join(format!("{id}.img"));
        fs::write(&path, cover_bytes).map_err(|e| e.to_string())?;
        Some(path.to_string_lossy().into_owned())
    } else {
        None
    };
    let ts = now();
    db.execute(
        "INSERT INTO books(id, sha256, title, author, media_type, file_path, cover_path,
            is_available_locally, is_deleted, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, 0, ?8, ?8)",
        params![
            id,
            hash,
            title,
            author,
            media_type,
            file_path.to_string_lossy().as_ref(),
            cover_path,
            ts
        ],
    )
    .map_err(|e| e.to_string())?;
    log_op(&db, &state.device_id, "book", &id, "create", title);
    drop(db);
    list_books(state)?
        .into_iter()
        .find(|book| book.id == id)
        .ok_or_else(|| "导入后未找到书籍".into())
}

pub fn open_or_import_book(
    state: &AppState,
    name: &str,
    bytes: &[u8],
    source_bytes: Option<&[u8]>,
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<OpenOrImportOutcome, String> {
    open_or_import_book_with_source(
        state,
        name,
        BookDataSource::Bytes(bytes),
        source_bytes,
        title,
        author,
        media_type,
        cover,
    )
}

pub fn open_or_import_book_from_path(
    state: &AppState,
    name: &str,
    source_path: &Path,
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<OpenOrImportOutcome, String> {
    open_or_import_book_with_source(
        state,
        name,
        BookDataSource::File(source_path),
        None,
        title,
        author,
        media_type,
        cover,
    )
}

fn open_or_import_book_with_source(
    state: &AppState,
    name: &str,
    source: BookDataSource<'_>,
    source_bytes: Option<&[u8]>,
    title: &str,
    author: Option<&str>,
    media_type: &str,
    cover: Option<&[u8]>,
) -> Result<OpenOrImportOutcome, String> {
    let hash = source.sha256()?;
    let alt_hash = source_bytes.map(sha256_hex);
    let existing = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.query_row(
            "SELECT id, sha256, file_path, cover_path, is_available_locally
             FROM books
             WHERE is_deleted = 0 AND (sha256 = ?1 OR (?2 IS NOT NULL AND sha256 = ?2))
             ORDER BY CASE WHEN sha256 = ?1 THEN 0 ELSE 1 END
             LIMIT 1",
            params![hash, alt_hash],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, i64>(4)? != 0,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
    };

    if let Some((existing_id, matched_sha, existing_file_path, existing_cover_path, available)) =
        existing
    {
        let file_missing = existing_file_path
            .as_deref()
            .filter(|value| !value.is_empty())
            .map(|value| !Path::new(value).is_file())
            .unwrap_or(true);
        if !available || file_missing {
            let (hydrate_source, hydrate_ext) = if matched_sha != hash {
                if let Some(raw) = source_bytes {
                    (BookDataSource::Bytes(raw), "txt")
                } else {
                    (
                        source,
                        Path::new(name)
                            .extension()
                            .and_then(|s| s.to_str())
                            .unwrap_or("epub"),
                    )
                }
            } else {
                (
                    source,
                    Path::new(name)
                        .extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("epub"),
                )
            };
            let file_path = state
                .root
                .join("books")
                .join(format!("{existing_id}.{hydrate_ext}"));
            hydrate_source.write_to(&file_path)?;
            let has_existing_cover = existing_cover_path
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .is_some_and(|value| Path::new(value).is_file());
            let next_cover_path = if has_existing_cover {
                existing_cover_path
            } else if let Some(cover_bytes) = cover {
                let path = state.root.join("covers").join(format!("{existing_id}.img"));
                fs::write(&path, cover_bytes).map_err(|e| e.to_string())?;
                Some(path.to_string_lossy().into_owned())
            } else {
                existing_cover_path
            };
            let mut db = state.db.lock().map_err(|e| e.to_string())?;
            crate::book_paths::update_book_paths_silently(
                &mut db,
                &[(
                    existing_id.clone(),
                    Some(file_path.to_string_lossy().into_owned()),
                    next_cover_path,
                    true,
                )],
            )?;
        }

        let book = list_books(state)?
            .into_iter()
            .find(|book| book.id == existing_id)
            .ok_or_else(|| "未找到书籍".to_string())?;
        return Ok(OpenOrImportOutcome {
            book,
            imported: false,
        });
    }

    let book = import_book_with_source(state, name, source, title, author, media_type, cover)?;
    Ok(OpenOrImportOutcome {
        book,
        imported: true,
    })
}

pub fn delete_book(state: &AppState, id: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE books SET is_deleted = 1, updated_at = ?2 WHERE id = ?1",
        params![id, now()],
    )
    .map_err(|e| e.to_string())?;
    log_op(&db, &state.device_id, "book", id, "delete", "{}");
    Ok(())
}

pub fn update_book(
    state: &AppState,
    id: &str,
    title: Option<&str>,
    author: Option<&str>,
    rating: Option<f64>,
    description: Option<&str>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let ts = now();
    let changed = db
        .execute(
            "UPDATE books SET
                title = COALESCE(?2, title),
                author = COALESCE(?3, author),
                rating = COALESCE(?4, rating),
                description = COALESCE(?5, description),
                updated_at = ?6
             WHERE id = ?1 AND is_deleted = 0",
            params![id, title, author, rating, description, ts],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("book does not exist".into());
    }
    log_op(
        &db,
        &state.device_id,
        "book",
        id,
        "upsert",
        &serde_json::json!({
            "title": title,
            "author": author,
            "rating": rating,
            "description": description
        })
        .to_string(),
    );
    Ok(())
}

pub fn book_file_path(state: &AppState, id: &str) -> Result<PathBuf, String> {
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let (stored_path, sha256, cover_path): (Option<String>, String, Option<String>) = db
        .query_row(
            "SELECT file_path, sha256, cover_path FROM books WHERE id = ?1 AND is_deleted = 0",
            params![id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|e| e.to_string())?;
    let trimmed = stored_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if let Some(raw) = trimmed {
        let candidate = PathBuf::from(raw);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }
    if let Some(relocated) =
        crate::book_paths::relocate_book_file(&state.root, trimmed, &sha256)
    {
        let _ = crate::book_paths::update_book_paths_silently(
            &mut db,
            &[(
                id.to_owned(),
                Some(relocated.to_string_lossy().into_owned()),
                cover_path,
                true,
            )],
        );
        return Ok(relocated);
    }
    if trimmed.is_none() {
        return Err("书籍文件尚未下载到本地".to_string());
    }
    Err("本地书籍文件不存在".to_string())
}

pub fn book_bytes(state: &AppState, id: &str) -> Result<Vec<u8>, String> {
    let path = book_file_path(state, id)?;
    fs::read(path).map_err(|e| e.to_string())
}

pub fn save_progress(
    state: &AppState,
    book_id: &str,
    locator: &str,
    progress: f64,
    chapter_title: Option<&str>,
    page: Option<i64>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.unchecked_transaction().map_err(|e| e.to_string())?;
    let ts = now();
    tx.execute(
        "INSERT INTO reading_progresses(book_id, locator, progress, chapter_title, page, device_id, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(book_id) DO UPDATE SET
           locator = excluded.locator,
           progress = excluded.progress,
           chapter_title = excluded.chapter_title,
           page = excluded.page,
           device_id = excluded.device_id,
           updated_at = excluded.updated_at",
        params![book_id, locator, progress, chapter_title, page, state.device_id, ts],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &tx,
        &state.device_id,
        "readingProgress",
        book_id,
        "upsert",
        &serde_json::json!({
            "locator": locator,
            "progress": progress,
            "chapterTitle": chapter_title,
            "page": page
        })
        .to_string(),
    );
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_excerpts(state: &AppState, book_id: Option<&str>) -> Result<Vec<Excerpt>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let select =
        "SELECT e.id, e.book_id, e.locator, e.quote, e.note, e.color, e.created_at, b.title,
                         c.chapter_key, c.title, c.path_json
                  FROM excerpts e JOIN books b ON b.id = e.book_id
                  LEFT JOIN excerpt_chapters c ON c.book_id = e.book_id AND c.locator = e.locator
                  WHERE e.is_deleted = 0";
    let sql = if book_id.is_some() {
        format!("{select} AND e.book_id = ?1 ORDER BY e.updated_at DESC, e.id")
    } else {
        format!("{select} ORDER BY e.updated_at DESC, e.id")
    };
    let mut stmt = db.prepare(&sql).map_err(|e| e.to_string())?;
    let map_row = |row: &rusqlite::Row| {
        let chapter = match row.get::<_, Option<String>>(8)? {
            Some(key) => {
                let path = row
                    .get::<_, Option<String>>(10)?
                    .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
                    .unwrap_or_default();
                Some(ExcerptChapter {
                    key,
                    title: row.get(9)?,
                    path,
                })
            }
            None => None,
        };
        Ok(Excerpt {
            id: row.get(0)?,
            book_id: row.get(1)?,
            locator: row.get(2)?,
            quote: row.get(3)?,
            note: row.get(4)?,
            color: row.get(5)?,
            created_at: row.get(6)?,
            book_title: row.get(7)?,
            chapter,
        })
    };
    let rows = if let Some(id) = book_id {
        stmt.query_map(params![id], map_row)
    } else {
        stmt.query_map([], map_row)
    }
    .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn excerpt_location(state: &AppState, id: &str) -> Result<(String, String), String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    db.query_row(
        "SELECT e.book_id, e.locator FROM excerpts e JOIN books b ON b.id = e.book_id
         WHERE e.id = ?1 AND e.is_deleted = 0 AND b.is_deleted = 0",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
    .map_err(|error| error.to_string())?
    .ok_or_else(|| "此书摘已删除或不在此书库中".into())
}

fn ensure_column(
    db: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let mut stmt = db
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|e| e.to_string())?;
    let existing = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    if !existing.iter().any(|name| name == column) {
        db.execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn normalized_chapter_path_json(path: &[String]) -> Option<String> {
    let normalized: Vec<String> = path
        .iter()
        .map(|segment| segment.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|segment| !segment.is_empty())
        .collect();
    if normalized.is_empty() {
        None
    } else {
        serde_json::to_string(&normalized).ok()
    }
}

pub fn save_excerpt_chapters(
    state: &AppState,
    book_id: &str,
    chapters: &[(String, ExcerptChapter)],
) -> Result<bool, String> {
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let mut updated_titles = false;
    {
        let mut insert = tx
            .prepare_cached(
                "INSERT INTO excerpt_chapters(book_id, locator, chapter_key, title, path_json)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(book_id, locator) DO UPDATE SET
               chapter_key = excluded.chapter_key,
               title = excluded.title,
               path_json = CASE
                 WHEN excluded.path_json IS NOT NULL THEN excluded.path_json
                 WHEN title <> excluded.title THEN NULL
                 ELSE path_json
               END
             WHERE excluded.title <> ''
               AND (
                 chapter_key <> excluded.chapter_key
                 OR title <> excluded.title
                 OR (excluded.path_json IS NOT NULL AND COALESCE(path_json, '') <> excluded.path_json)
               )",
            )
            .map_err(|e| e.to_string())?;
        for (locator, chapter) in chapters {
            let path_json = normalized_chapter_path_json(&chapter.path);
            let affected = insert
                .execute(params![
                    book_id,
                    locator,
                    chapter.key,
                    chapter.title,
                    path_json
                ])
                .map_err(|e| e.to_string())?;
            if affected > 0 && !chapter.title.trim().is_empty() {
                updated_titles = true;
            }
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(updated_titles)
}

pub fn upsert_excerpt(
    state: &AppState,
    book_id: &str,
    locator: &str,
    quote: &str,
    note: Option<&str>,
    color: &str,
) -> Result<String, String> {
    upsert_excerpt_with_created_at(state, book_id, locator, quote, note, color, None)
}

pub fn upsert_excerpt_with_created_at(
    state: &AppState,
    book_id: &str,
    locator: &str,
    quote: &str,
    note: Option<&str>,
    color: &str,
    created_at: Option<&str>,
) -> Result<String, String> {
    let created_override = normalize_created_at(created_at)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let updated_ts = now();
    let created_ts = created_override.unwrap_or_else(|| updated_ts.clone());
    db.execute(
        "INSERT INTO excerpts(id, book_id, locator, quote, note, color, is_deleted, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)",
        params![id, book_id, locator, quote, note, color, created_ts, updated_ts],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &db,
        &state.device_id,
        "excerpt",
        &id,
        "upsert",
        &serde_json::json!({
            "id": id, "bookId": book_id, "locator": locator,
            "quote": quote, "note": note, "color": color, "createdAt": created_ts
        })
        .to_string(),
    );
    Ok(id)
}

pub fn update_excerpt(
    state: &AppState,
    id: &str,
    quote: Option<&str>,
    note: Option<&str>,
    color: &str,
) -> Result<(), String> {
    update_excerpt_with_created_at(state, id, quote, note, color, None)
}

pub fn update_excerpt_with_created_at(
    state: &AppState,
    id: &str,
    quote: Option<&str>,
    note: Option<&str>,
    color: &str,
    created_at: Option<&str>,
) -> Result<(), String> {
    let created_override = normalize_created_at(created_at)?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let changed = db
        .execute(
            "UPDATE excerpts
             SET quote = COALESCE(?2, quote),
                 note = ?3,
                 color = ?4,
                 created_at = COALESCE(?5, created_at),
                 updated_at = ?6
             WHERE id = ?1 AND is_deleted = 0",
            params![id, quote, note, color, created_override, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("excerpt does not exist".into());
    }
    log_op(&db, &state.device_id, "excerpt", id, "upsert", "{}");
    Ok(())
}

pub fn excerpt_book_id(state: &AppState, id: &str) -> Result<String, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT book_id FROM excerpts WHERE id = ?1",
        params![id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "excerpt does not exist".into())
}

pub fn connector_sync_link(
    state: &AppState,
    connector_id: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<Option<ConnectorSyncLink>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT connector_id, entity_type, entity_id, target_fingerprint, remote_id,
                remote_revision, remote_content_hash, local_content_hash, metadata_json, last_error
         FROM connector_sync_links
         WHERE connector_id = ?1 AND entity_type = ?2 AND entity_id = ?3",
        params![connector_id, entity_type, entity_id],
        |row| {
            Ok(ConnectorSyncLink {
                connector_id: row.get(0)?,
                entity_type: row.get(1)?,
                entity_id: row.get(2)?,
                target_fingerprint: row.get(3)?,
                remote_id: row.get(4)?,
                remote_revision: row.get(5)?,
                remote_content_hash: row.get(6)?,
                local_content_hash: row.get(7)?,
                metadata_json: row.get(8)?,
                last_error: row.get(9)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn save_connector_sync_link(state: &AppState, link: &ConnectorSyncLink) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO connector_sync_links(
           connector_id, entity_type, entity_id, target_fingerprint, remote_id,
           remote_revision, remote_content_hash, local_content_hash, metadata_json,
           synced_at, last_error
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)
         ON CONFLICT(connector_id, entity_type, entity_id) DO UPDATE SET
           target_fingerprint = excluded.target_fingerprint,
           remote_id = excluded.remote_id,
           remote_revision = excluded.remote_revision,
           remote_content_hash = excluded.remote_content_hash,
           local_content_hash = excluded.local_content_hash,
           metadata_json = excluded.metadata_json,
           synced_at = excluded.synced_at,
           last_error = NULL",
        params![
            link.connector_id,
            link.entity_type,
            link.entity_id,
            link.target_fingerprint,
            link.remote_id,
            link.remote_revision,
            link.remote_content_hash,
            link.local_content_hash,
            link.metadata_json,
            now()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn save_connector_sync_error(
    state: &AppState,
    connector_id: &str,
    entity_type: &str,
    entity_id: &str,
    error: &str,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "UPDATE connector_sync_links
         SET last_error = ?4
         WHERE connector_id = ?1 AND entity_type = ?2 AND entity_id = ?3",
        params![connector_id, entity_type, entity_id, error],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_connector_state_on(db: &Connection, connector_id: &str) -> Result<(), String> {
    db.execute(
        "DELETE FROM connector_pending_jobs WHERE connector_id = ?1",
        [connector_id],
    )
    .map_err(|e| e.to_string())?;
    db.execute(
        "DELETE FROM connector_sync_links WHERE connector_id = ?1",
        [connector_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn queue_connector_job(
    state: &AppState,
    connector_id: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO connector_pending_jobs(connector_id, entity_type, entity_id, generation)
         VALUES (?1, ?2, ?3, 1)
         ON CONFLICT(connector_id, entity_type, entity_id)
         DO UPDATE SET generation = generation + 1",
        params![connector_id, entity_type, entity_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn queue_existing_books_for_connector(
    db: &Connection,
    connector_id: &str,
) -> Result<(), String> {
    db.execute(
        "INSERT INTO connector_pending_jobs (connector_id, entity_type, entity_id, generation)
         SELECT DISTINCT ?1, 'book_excerpts', e.book_id, 1
         FROM excerpts e JOIN books b ON b.id = e.book_id
         WHERE e.is_deleted = 0 AND b.is_deleted = 0
         ON CONFLICT(connector_id, entity_type, entity_id) DO NOTHING",
        [connector_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn pending_connector_books(
    state: &AppState,
    connector_id: &str,
) -> Result<Vec<String>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut statement = db
        .prepare(
            "SELECT p.entity_id
             FROM connector_pending_jobs p
             JOIN books b ON b.id = p.entity_id
             WHERE p.connector_id = ?1 AND p.entity_type = 'book_excerpts' AND b.is_deleted = 0
             ORDER BY p.entity_id",
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([connector_id], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

pub fn connector_pending_generation(
    state: &AppState,
    connector_id: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<Option<i64>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT generation FROM connector_pending_jobs
         WHERE connector_id = ?1 AND entity_type = ?2 AND entity_id = ?3",
        params![connector_id, entity_type, entity_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn finish_connector_job(
    state: &AppState,
    connector_id: &str,
    entity_type: &str,
    entity_id: &str,
    generation: i64,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "DELETE FROM connector_pending_jobs
         WHERE connector_id = ?1 AND entity_type = ?2 AND entity_id = ?3 AND generation = ?4",
        params![connector_id, entity_type, entity_id, generation],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn connector_pending_count(state: &AppState, connector_id: &str) -> Result<usize, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM connector_pending_jobs p
             JOIN books b ON b.id = p.entity_id
             WHERE p.connector_id = ?1 AND p.entity_type = 'book_excerpts' AND b.is_deleted = 0",
            [connector_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count.max(0) as usize)
}

pub fn connector_error_count(state: &AppState, connector_id: &str) -> Result<usize, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM connector_sync_links
             WHERE connector_id = ?1 AND last_error IS NOT NULL AND TRIM(last_error) != ''",
            [connector_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count.max(0) as usize)
}

pub(crate) fn migrate_legacy_edgeever_tables(
    db: &Connection,
    connector_id: &str,
) -> Result<(), String> {
    db.execute(
        "INSERT OR IGNORE INTO connector_sync_links(
           connector_id, entity_type, entity_id, target_fingerprint, remote_id,
           remote_revision, remote_content_hash, local_content_hash, metadata_json,
           synced_at, last_error
         )
         SELECT ?1, 'book_excerpts', book_id, instance_url, memo_id,
                revision, remote_content_hash, local_content_hash, '{}',
                synced_at, last_error
         FROM edgeever_excerpt_notes",
        [connector_id],
    )
    .map_err(|e| e.to_string())?;

    let mut stmt = db
        .prepare(
            "SELECT instance_url, memo_id, revision, remote_content_hash, local_content_hash,
                    data_fingerprint, synced_day, synced_at, last_error
             FROM edgeever_stats_notes",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, Option<String>>(8)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in rows {
        let (
            instance_url,
            memo_id,
            revision,
            remote_hash,
            local_hash,
            data_fingerprint,
            synced_day,
            synced_at,
            last_error,
        ) = row.map_err(|e| e.to_string())?;
        let metadata = serde_json::json!({
            "dataFingerprint": data_fingerprint,
            "syncedDay": synced_day,
            "syncedAtUnix": synced_at,
        })
        .to_string();
        db.execute(
            "INSERT OR IGNORE INTO connector_sync_links(
               connector_id, entity_type, entity_id, target_fingerprint, remote_id,
               remote_revision, remote_content_hash, local_content_hash, metadata_json,
               synced_at, last_error
             ) VALUES (?1, 'reading_stats', 'global', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                connector_id,
                instance_url,
                memo_id,
                revision,
                remote_hash,
                local_hash,
                metadata,
                synced_at.to_string(),
                last_error,
            ],
        )
        .map_err(|e| e.to_string())?;
    }

    db.execute(
        "INSERT OR IGNORE INTO connector_pending_jobs(connector_id, entity_type, entity_id, generation)
         SELECT ?1, 'book_excerpts', book_id, generation FROM edgeever_pending_books",
        [connector_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn delete_excerpt(state: &AppState, id: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let changed = db
        .execute(
            "UPDATE excerpts SET is_deleted = 1, updated_at = ?2 WHERE id = ?1 AND is_deleted = 0",
            params![id, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("excerpt does not exist".into());
    }
    log_op(&db, &state.device_id, "excerpt", id, "delete", "{}");
    Ok(())
}

pub fn list_bookmarks(state: &AppState, book_id: Option<&str>) -> Result<Vec<Bookmark>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let sql = if book_id.is_some() {
        "SELECT id, book_id, locator, title, note, created_at FROM bookmarks
         WHERE is_deleted = 0 AND book_id = ?1 ORDER BY created_at DESC"
    } else {
        "SELECT id, book_id, locator, title, note, created_at FROM bookmarks
         WHERE is_deleted = 0 ORDER BY created_at DESC"
    };
    let mut stmt = db.prepare(sql).map_err(|e| e.to_string())?;
    let map_row = |row: &rusqlite::Row| {
        Ok(Bookmark {
            id: row.get(0)?,
            book_id: row.get(1)?,
            locator: row.get(2)?,
            title: row.get(3)?,
            note: row.get(4)?,
            created_at: row.get(5)?,
        })
    };
    let rows = if let Some(id) = book_id {
        stmt.query_map(params![id], map_row)
    } else {
        stmt.query_map([], map_row)
    }
    .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn add_bookmark(
    state: &AppState,
    book_id: &str,
    locator: &str,
    title: Option<&str>,
    note: Option<&str>,
) -> Result<String, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let ts = now();
    db.execute(
        "INSERT INTO bookmarks(id, book_id, locator, title, note, is_deleted, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?6)",
        params![id, book_id, locator, title, note, ts],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &db,
        &state.device_id,
        "bookmark",
        &id,
        "upsert",
        &serde_json::json!({
            "id": id, "bookId": book_id, "locator": locator, "title": title, "note": note
        })
        .to_string(),
    );
    Ok(id)
}

pub fn update_bookmark(
    state: &AppState,
    id: &str,
    title: Option<&str>,
    note: Option<&str>,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let changed = db
        .execute(
            "UPDATE bookmarks SET title = COALESCE(?2, title), note = COALESCE(?3, note), updated_at = ?4
             WHERE id = ?1 AND is_deleted = 0",
            params![id, title, note, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("bookmark does not exist".into());
    }
    log_op(&db, &state.device_id, "bookmark", id, "upsert", "{}");
    Ok(())
}

pub fn delete_bookmark(state: &AppState, id: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let changed = db
        .execute(
            "UPDATE bookmarks SET is_deleted = 1, updated_at = ?2 WHERE id = ?1 AND is_deleted = 0",
            params![id, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("bookmark does not exist".into());
    }
    log_op(&db, &state.device_id, "bookmark", id, "delete", "{}");
    Ok(())
}

pub fn list_shelves(state: &AppState) -> Result<Vec<Shelf>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT id, parent_id, name, sort_order FROM bookshelves
             WHERE is_deleted = 0 ORDER BY sort_order, name",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Shelf {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                name: row.get(2)?,
                sort_order: row.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn add_book_to_shelf(
    state: &AppState,
    shelf_id: &str,
    book_id: &str,
    sort_order: i64,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO bookshelf_entries(bookshelf_id, book_id, sort_order, updated_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(bookshelf_id, book_id) DO UPDATE SET
           sort_order = excluded.sort_order,
           updated_at = excluded.updated_at",
        params![shelf_id, book_id, sort_order, now()],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &db,
        &state.device_id,
        "bookshelfEntry",
        &format!("{shelf_id}--{book_id}"),
        "upsert",
        &serde_json::json!({"bookshelfId": shelf_id, "bookId": book_id, "sortOrder": sort_order})
            .to_string(),
    );
    Ok(())
}

pub fn remove_book_from_shelf(
    state: &AppState,
    shelf_id: &str,
    book_id: &str,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "DELETE FROM bookshelf_entries WHERE bookshelf_id = ?1 AND book_id = ?2",
        params![shelf_id, book_id],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &db,
        &state.device_id,
        "bookshelfEntry",
        &format!("{shelf_id}--{book_id}"),
        "delete",
        &serde_json::json!({"bookshelfId": shelf_id, "bookId": book_id}).to_string(),
    );
    Ok(())
}

pub fn create_shelf(
    state: &AppState,
    name: &str,
    parent_id: Option<&str>,
    sort_order: i64,
) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("bookshelf name cannot be empty".into());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let ts = now();
    db.execute(
        "INSERT INTO bookshelves(id, parent_id, name, sort_order, is_deleted, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 0, ?5, ?5)",
        params![id, parent_id, trimmed, sort_order, ts],
    )
    .map_err(|e| e.to_string())?;
    log_op(
        &db,
        &state.device_id,
        "bookshelf",
        &id,
        "upsert",
        &serde_json::json!({"id": id, "name": trimmed, "parentId": parent_id, "sortOrder": sort_order})
            .to_string(),
    );
    Ok(id)
}

pub fn rename_shelf(state: &AppState, id: &str, name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("bookshelf name cannot be empty".into());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let changed = db
        .execute(
            "UPDATE bookshelves SET name = ?2, updated_at = ?3 WHERE id = ?1 AND is_deleted = 0",
            params![id, trimmed, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("bookshelf does not exist".into());
    }
    log_op(&db, &state.device_id, "bookshelf", id, "upsert", trimmed);
    Ok(())
}

pub fn move_shelf(
    state: &AppState,
    id: &str,
    parent_id: Option<&str>,
    sort_order: i64,
) -> Result<(), String> {
    if parent_id == Some(id) {
        return Err("a bookshelf cannot contain itself".into());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    if let Some(parent) = parent_id {
        let mut cursor = parent.to_string();
        loop {
            if cursor == id {
                return Err("moving the bookshelf would create a cycle".into());
            }
            let next: Option<String> = db
                .query_row(
                    "SELECT parent_id FROM bookshelves WHERE id = ?1 AND is_deleted = 0",
                    params![cursor],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?
                .flatten();
            match next {
                Some(value) => cursor = value,
                None => break,
            }
        }
    }
    let changed = db
        .execute(
            "UPDATE bookshelves SET parent_id = ?2, sort_order = ?3, updated_at = ?4
             WHERE id = ?1 AND is_deleted = 0",
            params![id, parent_id, sort_order, now()],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err("bookshelf does not exist".into());
    }
    log_op(&db, &state.device_id, "bookshelf", id, "upsert", "{}");
    Ok(())
}

pub fn delete_shelf(state: &AppState, id: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let ts = now();
    let parent_id: Option<String> = db
        .query_row(
            "SELECT parent_id FROM bookshelves WHERE id = ?1 AND is_deleted = 0",
            params![id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "bookshelf does not exist".to_string())?;
    db.execute(
        "UPDATE bookshelves SET is_deleted = 1, updated_at = ?2 WHERE id = ?1 AND is_deleted = 0",
        params![id, ts],
    )
    .map_err(|e| e.to_string())?;
    let child_shelf_ids = {
        let mut stmt = db
            .prepare("SELECT id FROM bookshelves WHERE parent_id = ?1 AND is_deleted = 0")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![id], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    db.execute(
        "UPDATE bookshelves SET parent_id = ?2, updated_at = ?3 WHERE parent_id = ?1",
        params![id, parent_id.as_deref(), ts],
    )
    .map_err(|e| e.to_string())?;
    for child_id in child_shelf_ids {
        log_op(&db, &state.device_id, "bookshelf", &child_id, "upsert", "{}");
    }
    let member_book_ids = {
        let mut stmt = db
            .prepare("SELECT book_id FROM bookshelf_entries WHERE bookshelf_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![id], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    if let Some(ref target_parent) = parent_id {
        for book_id in &member_book_ids {
            db.execute(
                "INSERT INTO bookshelf_entries(bookshelf_id, book_id, sort_order, updated_at)
                 VALUES (?1, ?2, 0, ?3)
                 ON CONFLICT(bookshelf_id, book_id) DO UPDATE SET updated_at = excluded.updated_at",
                params![target_parent, book_id, ts],
            )
            .map_err(|e| e.to_string())?;
            log_op(
                &db,
                &state.device_id,
                "bookshelfEntry",
                &format!("{target_parent}--{book_id}"),
                "upsert",
                &serde_json::json!({"bookshelfId": target_parent, "bookId": book_id, "sortOrder": 0})
                    .to_string(),
            );
        }
    }
    db.execute(
        "DELETE FROM bookshelf_entries WHERE bookshelf_id = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    for book_id in member_book_ids {
        log_op(
            &db,
            &state.device_id,
            "bookshelfEntry",
            &format!("{id}--{book_id}"),
            "delete",
            &serde_json::json!({"bookshelfId": id, "bookId": book_id}).to_string(),
        );
    }
    log_op(&db, &state.device_id, "bookshelf", id, "delete", "{}");
    Ok(())
}

pub fn remove_book_from_all_shelves(state: &AppState, book_id: &str) -> Result<(), String> {
    let shelf_ids = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = db
            .prepare("SELECT bookshelf_id FROM bookshelf_entries WHERE book_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![book_id], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for shelf_id in shelf_ids {
        remove_book_from_shelf(state, &shelf_id, book_id)?;
    }
    Ok(())
}

pub fn move_book_to_shelf(
    state: &AppState,
    book_id: &str,
    shelf_id: &str,
    sort_order: i64,
) -> Result<(), String> {
    let previous = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let mut stmt = db
            .prepare("SELECT bookshelf_id FROM bookshelf_entries WHERE book_id = ?1 AND bookshelf_id <> ?2")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![book_id, shelf_id], |row| row.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        rows
    };
    for previous_id in previous {
        remove_book_from_shelf(state, &previous_id, book_id)?;
    }
    add_book_to_shelf(state, shelf_id, book_id, sort_order)
}

pub fn list_tags(state: &AppState) -> Result<Vec<Tag>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare("SELECT id, name, color FROM tags WHERE is_deleted = 0 ORDER BY name")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn create_tag(state: &AppState, name: &str, color: i64) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO tags(id, name, color, is_deleted, created_at, updated_at)
         VALUES (?1, ?2, ?3, 0, ?4, ?4)",
        params![Uuid::new_v4().to_string(), name, color, now()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn set_book_tag(state: &AppState, book_id: &str, tag_id: &str, on: bool) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    if on {
        db.execute(
            "INSERT OR REPLACE INTO book_tag_entries(tag_id, book_id, updated_at) VALUES (?1, ?2, ?3)",
            params![tag_id, book_id, now()],
        )
        .map_err(|e| e.to_string())?;
    } else {
        db.execute(
            "DELETE FROM book_tag_entries WHERE tag_id = ?1 AND book_id = ?2",
            params![tag_id, book_id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn record_session(state: &AppState, book_id: &str, seconds: i64) -> Result<(), String> {
    if seconds <= 0 {
        return Err("阅读时长必须大于零".into());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let ts = now();
    let ended = ts.parse::<i64>().map_err(|e| e.to_string())?;
    let started = ended.saturating_sub(seconds).max(0).to_string();
    db.execute(
        "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?5)",
        params![Uuid::new_v4().to_string(), book_id, state.device_id, started, ts, seconds],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_sessions(state: &AppState) -> Result<Vec<Session>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT id, book_id, started_at, ended_at, duration_seconds FROM reading_sessions
             WHERE is_deleted = 0 ORDER BY started_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Session {
                id: row.get(0)?,
                book_id: row.get(1)?,
                started_at: row.get(2)?,
                ended_at: row.get(3)?,
                duration_seconds: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn kv_get(state: &AppState, key: &str) -> Result<Option<String>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    kv_get_on(&db, key)
}

pub(crate) fn kv_get_on(db: &Connection, key: &str) -> Result<Option<String>, String> {
    db.query_row("SELECT value FROM kv WHERE key = ?1", params![key], |row| {
        row.get(0)
    })
    .optional()
    .map_err(|e| e.to_string())
}

pub fn kv_set(state: &AppState, key: &str, value: &str) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    kv_set_on(&db, key, value)
}

pub(crate) fn kv_set_on(db: &Connection, key: &str, value: &str) -> Result<(), String> {
    db.execute(
        "INSERT INTO kv(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn kv_delete_on(db: &Connection, key: &str) -> Result<(), String> {
    db.execute("DELETE FROM kv WHERE key = ?1", params![key])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn database_path(state: &AppState) -> String {
    state
        .root
        .join("leeef.sqlite")
        .to_string_lossy()
        .into_owned()
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub books: i64,
    pub excerpts: i64,
    pub bookmarks: i64,
    pub pending_sync_operations: i64,
}

pub fn library_stats(state: &AppState) -> Result<LibraryStats, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let count = |sql: &str| -> Result<i64, String> {
        db.query_row(sql, [], |row| row.get(0))
            .map_err(|e| e.to_string())
    };
    Ok(LibraryStats {
        books: count("SELECT count(*) FROM books WHERE is_deleted = 0")?,
        excerpts: count("SELECT count(*) FROM excerpts WHERE is_deleted = 0")?,
        bookmarks: count("SELECT count(*) FROM bookmarks WHERE is_deleted = 0")?,
        pending_sync_operations: count(
            "SELECT count(*) FROM library_sync_records WHERE modified_at >
             COALESCE((SELECT CAST(value AS INTEGER) FROM kv WHERE key='library_last_uploaded_revision'), -1)",
        )?,
    })
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingProgress {
    pub book_id: String,
    pub locator: String,
    pub progress: f64,
    pub chapter_title: Option<String>,
    pub page: Option<i64>,
    pub device_id: String,
    pub updated_at: String,
}

pub fn get_reading_progress(state: &AppState, book_id: &str) -> Result<ReadingProgress, String> {
    find_reading_progress(state, book_id)?.ok_or_else(|| "reading progress does not exist".into())
}

pub fn find_reading_progress(
    state: &AppState,
    book_id: &str,
) -> Result<Option<ReadingProgress>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.query_row(
        "SELECT book_id, locator, progress, chapter_title, page, device_id, updated_at
         FROM reading_progresses WHERE book_id = ?1",
        params![book_id],
        |row| {
            Ok(ReadingProgress {
                book_id: row.get(0)?,
                locator: row.get(1)?,
                progress: row.get(2)?,
                chapter_title: row.get(3)?,
                page: row.get(4)?,
                device_id: row.get(5)?,
                updated_at: row.get(6)?,
            })
        },
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub fn shelf_book_ids(state: &AppState, shelf_id: &str) -> Result<Vec<String>, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT book_id FROM bookshelf_entries WHERE bookshelf_id = ?1 ORDER BY sort_order",
        )
        .map_err(|e| e.to_string())?;
    let ids = stmt
        .query_map(params![shelf_id], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(ids)
}

pub fn audit(
    state: &AppState,
    action: &str,
    parameters: &serde_json::Value,
    result: &str,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO audit_events(id, caller, action, parameters_json, result, occurred_at)
         VALUES (?1, 'mcp', ?2, ?3, ?4, ?5)",
        params![
            Uuid::new_v4().to_string(),
            action,
            parameters.to_string(),
            result,
            now()
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_records_its_actual_duration_and_rejects_empty_intervals() {
        let root = tempfile::tempdir().unwrap();
        let state = open(root.path().to_path_buf()).unwrap();
        let book = import_book(
            &state,
            "test.txt",
            b"book",
            "Book",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        record_session(&state, &book.id, 30).unwrap();
        let sessions = list_sessions(&state).unwrap();
        assert_eq!(sessions.len(), 1);
        let start = sessions[0].started_at.parse::<i64>().unwrap();
        let end = sessions[0].ended_at.parse::<i64>().unwrap();
        assert_eq!(end - start, 30);
        assert!(record_session(&state, &book.id, 0).is_err());
        assert!(record_session(&state, &book.id, -1).is_err());
    }

    #[test]
    fn excerpt_storage_preserves_internal_line_breaks() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let book = import_book(
            &state,
            "line-breaks.txt",
            b"book",
            "Line breaks",
            None,
            "text/plain",
            None,
        )
        .expect("import book");
        let quote = "第一段\n第二行\n\n第二段";
        let note = "想法一\n想法二";

        upsert_excerpt(
            &state,
            &book.id,
            "epubcfi(/6/2)",
            quote,
            Some(note),
            "#c4a35a",
        )
        .expect("create excerpt");

        let excerpts = list_excerpts(&state, Some(&book.id)).expect("list excerpts");
        assert_eq!(excerpts.len(), 1);
        assert_eq!(excerpts[0].quote, quote);
        assert_eq!(excerpts[0].note.as_deref(), Some(note));
    }

    #[test]
    fn book_file_path_returns_existing_path_and_rejects_missing_file() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let book = import_book(
            &state,
            "reveal.txt",
            b"hello",
            "Reveal Book",
            None,
            "text/plain",
            None,
        )
        .expect("import book");

        let path = book_file_path(&state, &book.id).expect("resolve book path");
        assert!(path.exists());

        fs::remove_file(&path).expect("remove local book file");
        assert!(book_file_path(&state, &book.id).is_err());
    }

    #[test]
    fn shelf_folder_lifecycle_moves_renames_and_dissolves_without_deleting_books() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let book = import_book(
            &state,
            "folder.txt",
            b"hello",
            "Folder Book",
            None,
            "text/plain",
            None,
        )
        .expect("import book");

        assert!(create_shelf(&state, "   ", None, 0).is_err());
        let fiction = create_shelf(&state, "小说", None, 0).expect("create first shelf");
        let history = create_shelf(&state, "历史", None, 0).expect("create second shelf");

        move_book_to_shelf(&state, &book.id, &fiction, 0).expect("move into first shelf");
        assert_eq!(list_books(&state).unwrap()[0].shelf_ids, vec![fiction.clone()]);

        move_book_to_shelf(&state, &book.id, &history, 0).expect("move into second shelf");
        assert_eq!(list_books(&state).unwrap()[0].shelf_ids, vec![history.clone()]);

        rename_shelf(&state, &history, "世界史").expect("rename shelf");
        let shelves = list_shelves(&state).unwrap();
        assert!(shelves.iter().any(|s| s.id == history && s.name == "世界史"));

        delete_shelf(&state, &history).expect("dissolve shelf");
        let books = list_books(&state).unwrap();
        assert_eq!(books.len(), 1);
        assert!(books[0].shelf_ids.is_empty());

        move_book_to_shelf(&state, &book.id, &fiction, 0).expect("move back to first shelf");
        remove_book_from_all_shelves(&state, &book.id).expect("remove from all shelves");
        assert!(list_books(&state).unwrap()[0].shelf_ids.is_empty());
    }

    #[test]
    fn nested_shelves_reparent_children_and_books_on_dissolve() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let book = import_book(
            &state,
            "nested.txt",
            b"nested book",
            "Nested Book",
            None,
            "text/plain",
            None,
        )
        .expect("import book");

        let shelf_a = create_shelf(&state, "A", None, 0).expect("create A");
        let shelf_b = create_shelf(&state, "B", Some(&shelf_a), 0).expect("create B under A");
        let shelf_c = create_shelf(&state, "C", Some(&shelf_b), 0).expect("create C under B");
        move_book_to_shelf(&state, &book.id, &shelf_b, 0).expect("move book into B");

        // Cycle check on move_shelf
        assert!(move_shelf(&state, &shelf_a, Some(&shelf_c), 0).is_err());

        // Dissolving B should promote C and B's books into A
        delete_shelf(&state, &shelf_b).expect("dissolve B");
        let shelves = list_shelves(&state).unwrap();
        let c = shelves.iter().find(|s| s.id == shelf_c).expect("C still exists");
        assert_eq!(c.parent_id.as_deref(), Some(shelf_a.as_str()));
        let books = list_books(&state).unwrap();
        assert_eq!(books[0].shelf_ids, vec![shelf_a.clone()]);
    }

    #[test]
    fn list_books_orders_recently_read_first_across_mixed_timestamp_formats() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let legacy = import_book(
            &state,
            "legacy.txt",
            b"legacy book",
            "Legacy Book",
            None,
            "text/plain",
            None,
        )
        .expect("import legacy book");
        let recent = import_book(
            &state,
            "recent.txt",
            b"recent book",
            "玩家凶猛",
            None,
            "text/plain",
            None,
        )
        .expect("import recent book");

        {
            let db = state.db.lock().unwrap();
            db.execute(
                "UPDATE books SET updated_at = ?2 WHERE id = ?1",
                params![legacy.id, "2026-01-01T00:00:00Z"],
            )
            .unwrap();
            db.execute(
                "UPDATE books SET updated_at = ?2 WHERE id = ?1",
                params![recent.id, "1700000000"],
            )
            .unwrap();
        }
        save_progress(&state, &recent.id, "loc-1", 0.12, Some("第一章"), None)
            .expect("save progress");

        let books = list_books(&state).unwrap();
        assert_eq!(books[0].id, recent.id);
        assert_eq!(books[1].id, legacy.id);
    }

    #[test]
    fn save_excerpt_chapters_reports_only_non_empty_title_changes() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = open(root.path().to_path_buf()).expect("open database");
        let book = import_book(
            &state,
            "chapters.txt",
            b"hello",
            "Chapters Book",
            None,
            "text/plain",
            None,
        )
        .expect("import book");

        let empty_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: String::new(),
                    title: String::new(),
                    path: Vec::new(),
                },
            )],
        )
        .expect("save empty chapter");
        assert!(!empty_changed);

        let initial_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: "ch1.xhtml".into(),
                    title: "第三十四章 通宝".into(),
                    path: Vec::new(),
                },
            )],
        )
        .expect("save chapter");
        assert!(initial_changed);

        let identical_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: "ch1.xhtml".into(),
                    title: "第三十四章 通宝".into(),
                    path: Vec::new(),
                },
            )],
        )
        .expect("save identical chapter");
        assert!(!identical_changed);

        let upgraded_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: "ch1.xhtml".into(),
                    title: "第一卷 潜龙在渊 · 第三十四章 通宝".into(),
                    path: Vec::new(),
                },
            )],
        )
        .expect("upgrade chapter title with volume");
        assert!(upgraded_changed);

        let structured_path_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: "ch1.xhtml".into(),
                    title: "第一卷 潜龙在渊 · 第三十四章 通宝".into(),
                    path: vec!["第一卷 潜龙在渊".into(), "第三十四章 通宝".into()],
                },
            )],
        )
        .expect("upgrade chapter with structured path");
        assert!(structured_path_changed);

        let identical_path_changed = save_excerpt_chapters(
            &state,
            &book.id,
            &[(
                "epubcfi(/6/2!/4/2/1:0)".into(),
                ExcerptChapter {
                    key: "ch1.xhtml".into(),
                    title: "第一卷 潜龙在渊 · 第三十四章 通宝".into(),
                    path: vec!["第一卷 潜龙在渊".into(), "第三十四章 通宝".into()],
                },
            )],
        )
        .expect("save identical structured path");
        assert!(!identical_path_changed);

        upsert_excerpt(
            &state,
            &book.id,
            "epubcfi(/6/2!/4/2/1:0)",
            "测试书摘",
            None,
            "yellow",
        )
        .expect("create excerpt");
        let saved = list_excerpts(&state, Some(&book.id)).expect("list excerpts");
        assert_eq!(
            saved[0].chapter.as_ref().map(|chapter| chapter.path.clone()),
            Some(vec!["第一卷 潜龙在渊".into(), "第三十四章 通宝".into()])
        );
    }

    #[test]
    fn open_or_import_deduplicates_preserves_progress_matches_raw_txt_and_revives_deleted() {
        let dir = tempfile::tempdir().expect("tempdir");
        let state = open(dir.path().to_path_buf()).expect("open db");

        // 1. Opening a brand-new book imports it.
        let first = open_or_import_book(
            &state,
            "Walden.epub",
            b"epub-bytes-1",
            None,
            "Walden",
            Some("Henry David Thoreau"),
            "application/epub+zip",
            None,
        )
        .expect("import new book");
        assert!(first.imported);

        save_progress(
            &state,
            &first.book.id,
            "epubcfi(/6/4!/4/2/1:0)",
            0.42,
            Some("Economy"),
            None,
        )
        .expect("save progress");

        // 2. Opening the exact same file again returns the existing book with progress intact.
        let second = open_or_import_book(
            &state,
            "Walden-copy.epub",
            b"epub-bytes-1",
            None,
            "Walden Copy",
            None,
            "application/epub+zip",
            None,
        )
        .expect("reopen existing book");
        assert!(!second.imported);
        assert_eq!(second.book.id, first.book.id);
        assert!((second.book.progress - 0.42).abs() < 1e-6);
        assert_eq!(
            second.book.locator.as_deref(),
            Some("epubcfi(/6/4!/4/2/1:0)")
        );
        assert_eq!(list_books(&state).expect("list books").len(), 1);

        // 3. If a TXT book was previously imported raw via MCP, opening via frontend TXT->EPUB
        // conversion still matches `source_bytes` instead of creating a duplicate.
        let raw_txt = b"Chapter 1\nHello world";
        let mcp_txt = import_book(
            &state,
            "novel.txt",
            raw_txt,
            "Novel",
            None,
            "text/plain",
            None,
        )
        .expect("import raw txt");
        let converted = open_or_import_book(
            &state,
            "novel.epub",
            b"converted-epub-bytes",
            Some(raw_txt),
            "Novel",
            None,
            "application/epub+zip",
            None,
        )
        .expect("open converted txt");
        assert!(!converted.imported);
        assert_eq!(converted.book.id, mcp_txt.id);

        // 4. Deleting a book and later opening/re-importing the same file revives it cleanly.
        delete_book(&state, &first.book.id).expect("delete book");
        assert_eq!(list_books(&state).expect("list books").len(), 1);
        let revived = open_or_import_book(
            &state,
            "Walden.epub",
            b"epub-bytes-1",
            None,
            "Walden",
            Some("Henry David Thoreau"),
            "application/epub+zip",
            None,
        )
        .expect("revive deleted book");
        assert!(revived.imported);
        assert_eq!(revived.book.id, first.book.id);
        assert_eq!(list_books(&state).expect("list books").len(), 2);
    }

    #[test]
    fn streaming_path_import_and_open_deduplicate_without_buffering() {
        let dir = tempfile::tempdir().expect("tempdir");
        let state = open(dir.path().to_path_buf()).expect("open db");

        let source_dir = tempfile::tempdir().expect("source tempdir");
        let pdf_path = source_dir.path().join("large-sample.pdf");
        let mut payload = b"%PDF-1.7\n".to_vec();
        payload.extend(std::iter::repeat_n(b'A', 200 * 1024));
        fs::write(&pdf_path, &payload).expect("write pdf");

        assert_eq!(
            sha256_file(&pdf_path).expect("sha256_file"),
            sha256_hex(&payload)
        );

        let imported = import_book_from_path(
            &state,
            "large-sample.pdf",
            &pdf_path,
            "Large Sample",
            None,
            "application/pdf",
            None,
        )
        .expect("import from path");
        assert_eq!(imported.sha256, sha256_hex(&payload));
        assert_eq!(book_bytes(&state, &imported.id).expect("read book"), payload);

        let dup = import_book_from_path(
            &state,
            "large-sample-dup.pdf",
            &pdf_path,
            "Large Sample",
            None,
            "application/pdf",
            None,
        );
        assert!(dup.is_err());

        let reopened = open_or_import_book_from_path(
            &state,
            "large-sample-copy.pdf",
            &pdf_path,
            "Large Sample Copy",
            None,
            "application/pdf",
            None,
        )
        .expect("reopen from path");
        assert!(!reopened.imported);
        assert_eq!(reopened.book.id, imported.id);
    }
}
