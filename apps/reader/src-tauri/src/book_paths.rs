//! Relocate and self-heal app-managed book and cover file paths.
//!
//! iOS assigns a new sandbox container UUID across app updates, and desktop users
//! may relocate their app data directory. Persisted absolute paths under the old
//! container root (`books/`, `covers/`, `sync-objects/`) can become stale even
//! though the files still exist under the current `state.root`.

use crate::library_sync;
use rusqlite::{params, Connection};
use std::path::{Path, PathBuf};

const MANAGED_BOOK_DIRS: &[&str] = &["books", "sync-objects"];
const MANAGED_COVER_DIRS: &[&str] = &["covers", "sync-objects"];

fn is_safe_leaf(segment: &str) -> bool {
    !segment.is_empty() && segment != "." && segment != ".."
}

/// Extract `(managed_dir, filename)` when `raw` ends with `<managed_dir>/<filename>`,
/// handling both POSIX `/` and Windows `\` separators.
pub(crate) fn extract_managed_subpath<'a>(
    raw: &'a str,
    allowed_dirs: &[&str],
) -> Option<(&'a str, &'a str)> {
    let mut parts = raw
        .trim()
        .split(['/', '\\'])
        .filter(|segment| !segment.is_empty());
    let leaf = parts.next_back()?;
    let dir = parts.next_back()?;
    if is_safe_leaf(leaf) && allowed_dirs.contains(&dir) {
        Some((dir, leaf))
    } else {
        None
    }
}

/// Try to locate a book file under `root` when its stored `file_path` is missing or stale.
pub(crate) fn relocate_book_file(
    root: &Path,
    stored_path: Option<&str>,
    sha256: &str,
) -> Option<PathBuf> {
    if let Some(raw) = stored_path.map(str::trim).filter(|value| !value.is_empty()) {
        if let Some((dir, leaf)) = extract_managed_subpath(raw, MANAGED_BOOK_DIRS) {
            let candidate = root.join(dir).join(leaf);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    if library_sync::valid_hash(sha256) {
        let candidate = root.join("sync-objects").join(sha256);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

/// Try to locate a cover image under `root` when its stored `cover_path` is missing or stale.
pub(crate) fn relocate_cover_file(root: &Path, stored_path: &str) -> Option<PathBuf> {
    let (dir, leaf) = extract_managed_subpath(stored_path, MANAGED_COVER_DIRS)?;
    let candidate = root.join(dir).join(leaf);
    candidate.is_file().then_some(candidate)
}

pub(crate) fn update_book_paths_silently(
    db: &mut Connection,
    updates: &[(String, Option<String>, Option<String>, bool)],
) -> Result<usize, String> {
    if updates.is_empty() {
        return Ok(0);
    }
    let tx = db.transaction().map_err(|e| e.to_string())?;
    tx.execute("UPDATE library_sync_control SET applying = 1 WHERE id = 1", [])
        .map_err(|e| e.to_string())?;
    let mut changed = 0usize;
    for (id, file_path, cover_path, available) in updates {
        changed += tx
            .execute(
                "UPDATE books
                 SET file_path = ?2,
                     cover_path = ?3,
                     is_available_locally = ?4
                 WHERE id = ?1",
                params![id, file_path, cover_path, i64::from(*available)],
            )
            .map_err(|e| e.to_string())?;
    }
    tx.execute("UPDATE library_sync_control SET applying = 0 WHERE id = 1", [])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(changed)
}

/// Re-bind stale managed paths to `root` and clear missing managed local flags on startup.
///
/// Updates run with `library_sync_control.applying = 1` so local container relocation never
/// generates spurious sync journal mutations.
pub(crate) fn repair_managed_paths(db: &mut Connection, root: &Path) -> Result<usize, String> {
    let rows: Vec<(String, String, Option<String>, Option<String>, bool)> = {
        let mut stmt = db
            .prepare(
                "SELECT id, sha256, file_path, cover_path, is_available_locally
                 FROM books
                 WHERE is_deleted = 0",
            )
            .map_err(|e| e.to_string())?;
        let mapped = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, i64>(4)? != 0,
                ))
            })
            .map_err(|e| e.to_string())?;
        mapped
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?
    };

    let mut updates = Vec::new();
    for (id, sha256, file_path, cover_path, is_available_locally) in rows {
        let (next_file_path, next_available) = match file_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            Some(raw) if Path::new(raw).is_file() => (file_path.clone(), is_available_locally),
            Some(raw) => {
                if let Some(relocated) = relocate_book_file(root, Some(raw), &sha256) {
                    (Some(relocated.to_string_lossy().into_owned()), true)
                } else if extract_managed_subpath(raw, MANAGED_BOOK_DIRS).is_some() {
                    (None, false)
                } else {
                    (file_path.clone(), is_available_locally)
                }
            }
            None => {
                if is_available_locally {
                    if let Some(relocated) = relocate_book_file(root, None, &sha256) {
                        (Some(relocated.to_string_lossy().into_owned()), true)
                    } else {
                        (None, false)
                    }
                } else {
                    (file_path.clone(), false)
                }
            }
        };

        let next_cover_path = match cover_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            Some(raw) if Path::new(raw).is_file() => cover_path.clone(),
            Some(raw) => {
                if let Some(relocated) = relocate_cover_file(root, raw) {
                    Some(relocated.to_string_lossy().into_owned())
                } else if extract_managed_subpath(raw, MANAGED_COVER_DIRS).is_some() {
                    None
                } else {
                    cover_path.clone()
                }
            }
            None => cover_path.clone(),
        };

        if next_file_path != file_path
            || next_cover_path != cover_path
            || next_available != is_available_locally
        {
            updates.push((id, next_file_path, next_cover_path, next_available));
        }
    }

    update_book_paths_silently(db, &updates)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db, library_sync};
    use std::fs;

    #[test]
    fn extract_managed_subpath_handles_posix_windows_and_rejects_unmanaged_or_traversal() {
        assert_eq!(
            extract_managed_subpath(
                "/var/mobile/Containers/Data/Application/OLD-UUID/Library/Application Support/dev.leeef.leeef-reader/books/book-1.epub",
                MANAGED_BOOK_DIRS,
            ),
            Some(("books", "book-1.epub"))
        );
        assert_eq!(
            extract_managed_subpath(
                r"C:\Users\Reader\AppData\Roaming\Leeef\sync-objects\deadbeef",
                MANAGED_BOOK_DIRS,
            ),
            Some(("sync-objects", "deadbeef"))
        );
        assert_eq!(
            extract_managed_subpath("/old/covers/book-1.img", MANAGED_COVER_DIRS),
            Some(("covers", "book-1.img"))
        );
        assert_eq!(
            extract_managed_subpath("/Volumes/External/my-books/novel.epub", MANAGED_BOOK_DIRS),
            None
        );
        assert_eq!(
            extract_managed_subpath("/Users/books/nested/novel.epub", MANAGED_BOOK_DIRS),
            None
        );
        assert_eq!(
            extract_managed_subpath("/old/books/..", MANAGED_BOOK_DIRS),
            None
        );
        assert_eq!(
            extract_managed_subpath("/old/books/.", MANAGED_BOOK_DIRS),
            None
        );
    }

    #[test]
    fn startup_relocates_managed_paths_after_container_move_without_sync_churn() {
        let parent = tempfile::tempdir().expect("temp parent");
        let old_root = parent.path().join("container-old");
        let new_root = parent.path().join("container-new");

        let (book1_id, book2_id, book1_bytes, cover1_bytes, book2_bytes, cover2_bytes, before_records) = {
            let state = db::open(old_root.clone()).expect("open old container");
            let book1_bytes = b"ios-imported-epub-bytes".to_vec();
            let cover1_bytes = b"ios-cover-png".to_vec();
            let book1 = db::import_book(
                &state,
                "Walden.epub",
                &book1_bytes,
                "Walden",
                Some("Thoreau"),
                "application/epub+zip",
                Some(&cover1_bytes),
            )
            .expect("import book 1");
            db::save_progress(&state, &book1.id, "epubcfi(/6/4!/4/2)", 0.35, Some("Ch 1"), None)
                .expect("save progress");

            let book2_bytes = b"synced-book-bytes".to_vec();
            let cover2_bytes = b"synced-cover-bytes".to_vec();
            let book2 = db::import_book(
                &state,
                "Synced.epub",
                &book2_bytes,
                "Synced",
                None,
                "application/epub+zip",
                None,
            )
            .expect("import book 2");
            let book2_hash = db::sha256_hex(&book2_bytes);
            let cover2_hash = db::sha256_hex(&cover2_bytes);
            library_sync::store_asset(&state, &book2_hash, &book2_bytes).expect("store book2 asset");
            library_sync::store_asset(&state, &cover2_hash, &cover2_bytes)
                .expect("store cover2 asset");
            library_sync::attach_book_asset(&state, &book2_hash, Some(&cover2_hash))
                .expect("attach book2 asset");

            let before_records = serde_json::to_value(library_sync::records(&state).unwrap()).unwrap();
            (
                book1.id,
                book2.id,
                book1_bytes,
                cover1_bytes,
                book2_bytes,
                cover2_bytes,
                before_records,
            )
        };

        // Simulate iOS rotating the application sandbox container UUID on app update.
        fs::rename(&old_root, &new_root).expect("move container to new UUID path");

        let state = db::open(new_root.clone()).expect("open relocated container");
        let books = db::list_books(&state).expect("list books");
        let b1 = books.iter().find(|b| b.id == book1_id).expect("find book 1");
        let b2 = books.iter().find(|b| b.id == book2_id).expect("find book 2");

        assert!(b1.is_available_locally);
        assert!(b1
            .file_path
            .as_deref()
            .unwrap()
            .starts_with(&new_root.to_string_lossy().into_owned()));
        assert!(b1
            .cover_path
            .as_deref()
            .unwrap()
            .starts_with(&new_root.to_string_lossy().into_owned()));
        assert_eq!(db::book_bytes(&state, &book1_id).unwrap(), book1_bytes);
        assert_eq!(db::book_cover(&state, &book1_id).unwrap(), cover1_bytes);
        assert!((b1.progress - 0.35).abs() < 1e-6);

        assert!(b2.is_available_locally);
        assert!(b2
            .file_path
            .as_deref()
            .unwrap()
            .starts_with(&new_root.to_string_lossy().into_owned()));
        assert!(b2
            .cover_path
            .as_deref()
            .unwrap()
            .starts_with(&new_root.to_string_lossy().into_owned()));
        assert_eq!(db::book_bytes(&state, &book2_id).unwrap(), book2_bytes);
        assert_eq!(db::book_cover(&state, &book2_id).unwrap(), cover2_bytes);

        let after_records = serde_json::to_value(library_sync::records(&state).unwrap()).unwrap();
        assert_eq!(before_records, after_records, "relocation must not mutate sync journal");
        assert_eq!(library_sync::local_assets(&state).unwrap().len(), 2);
    }

    #[test]
    fn startup_resets_missing_managed_files_falls_back_to_sync_object_and_keeps_external_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path().to_path_buf();

        let (missing_id, fallback_id, external_id, before_records) = {
            let state = db::open(root.clone()).expect("open db");
            let missing = db::import_book(
                &state,
                "Missing.epub",
                b"missing-bytes",
                "Missing",
                None,
                "application/epub+zip",
                Some(b"missing-cover"),
            )
            .expect("import missing book");
            fs::remove_file(missing.file_path.as_deref().unwrap()).expect("remove missing file");
            fs::remove_file(missing.cover_path.as_deref().unwrap()).expect("remove missing cover");

            let fallback_bytes = b"fallback-sync-object-bytes";
            let fallback = db::import_book(
                &state,
                "Fallback.epub",
                fallback_bytes,
                "Fallback",
                None,
                "application/epub+zip",
                None,
            )
            .expect("import fallback book");
            library_sync::store_asset(&state, &fallback.sha256, fallback_bytes)
                .expect("store sync object");
            fs::remove_file(fallback.file_path.as_deref().unwrap()).expect("remove books copy");

            let external = db::import_book(
                &state,
                "External.epub",
                b"external-bytes",
                "External",
                None,
                "application/epub+zip",
                None,
            )
            .expect("import external book");
            {
                let mut db = state.db.lock().unwrap();
                update_book_paths_silently(
                    &mut db,
                    &[(
                        external.id.clone(),
                        Some("/Volumes/OfflineDisk/custom/External.epub".into()),
                        None,
                        true,
                    )],
                )
                .expect("set external path");
            }

            let before_records = serde_json::to_value(library_sync::records(&state).unwrap()).unwrap();
            (missing.id, fallback.id, external.id, before_records)
        };

        let state = db::open(root).expect("reopen db");
        let books = db::list_books(&state).expect("list books");

        let missing = books.iter().find(|b| b.id == missing_id).unwrap();
        assert!(!missing.is_available_locally);
        assert!(missing.file_path.is_none());
        assert!(missing.cover_path.is_none());

        let fallback = books.iter().find(|b| b.id == fallback_id).unwrap();
        assert!(fallback.is_available_locally);
        assert!(fallback.file_path.as_deref().unwrap().contains("sync-objects"));
        assert_eq!(
            db::book_bytes(&state, &fallback_id).unwrap(),
            b"fallback-sync-object-bytes"
        );

        let external = books.iter().find(|b| b.id == external_id).unwrap();
        assert!(external.is_available_locally);
        assert_eq!(
            external.file_path.as_deref(),
            Some("/Volumes/OfflineDisk/custom/External.epub")
        );

        let after_records = serde_json::to_value(library_sync::records(&state).unwrap()).unwrap();
        assert_eq!(before_records, after_records);
    }

    #[test]
    fn import_book_restores_missing_local_file_preserving_metadata_and_progress() {
        let dir = tempfile::tempdir().expect("tempdir");
        let state = db::open(dir.path().to_path_buf()).expect("open db");
        let payload = b"restore-me-epub-bytes";

        let original = db::import_book(
            &state,
            "Book.epub",
            payload,
            "Original Title",
            Some("Original Author"),
            "application/epub+zip",
            None,
        )
        .expect("initial import");
        db::update_book(
            &state,
            &original.id,
            Some("Edited Title"),
            Some("Edited Author"),
            Some(5.0),
            None,
        )
        .expect("edit metadata");
        db::save_progress(&state, &original.id, "epubcfi(/6/8!/4/2)", 0.62, Some("Ch 3"), None)
            .expect("save progress");

        // Remove the local file on disk while DB still thinks it is local.
        fs::remove_file(original.file_path.as_deref().unwrap()).expect("delete local file");
        let before_records = serde_json::to_value(library_sync::records(&state).unwrap()).unwrap();

        let restored = db::import_book(
            &state,
            "Book-reimport.epub",
            payload,
            "Incoming Title Should Not Overwrite",
            Some("Incoming Author"),
            "application/epub+zip",
            Some(b"fresh-cover"),
        )
        .expect("re-import should restore missing local file");

        assert_eq!(restored.id, original.id);
        assert!(restored.is_available_locally);
        assert_eq!(restored.title, "Edited Title");
        assert_eq!(restored.author.as_deref(), Some("Edited Author"));
        assert_eq!(restored.rating, Some(5.0));
        assert!((restored.progress - 0.62).abs() < 1e-6);
        assert_eq!(db::book_bytes(&state, &restored.id).unwrap(), payload);
        assert_eq!(db::book_cover(&state, &restored.id).unwrap(), b"fresh-cover");
        assert_eq!(
            before_records,
            serde_json::to_value(library_sync::records(&state).unwrap()).unwrap(),
            "restoring local file must not alter sync journal"
        );

        // Once the local file exists, importing the exact same file again still rejects duplicates.
        let dup = db::import_book(
            &state,
            "Book.epub",
            payload,
            "Duplicate",
            None,
            "application/epub+zip",
            None,
        );
        assert!(dup.is_err());
        assert!(dup.unwrap_err().contains("已存在相同文件"));

        // A cloud placeholder (`is_available_locally = 0, file_path = NULL`) can also be
        // hydrated locally by importing the same file without losing metadata or progress.
        {
            let mut db = state.db.lock().unwrap();
            update_book_paths_silently(&mut db, &[(original.id.clone(), None, None, false)])
                .expect("turn book into placeholder");
        }
        let hydrated = db::import_book(
            &state,
            "Book-local.epub",
            payload,
            "Placeholder Title Should Not Overwrite",
            None,
            "application/epub+zip",
            None,
        )
        .expect("import should hydrate cloud placeholder");
        assert_eq!(hydrated.id, original.id);
        assert!(hydrated.is_available_locally);
        assert_eq!(hydrated.title, "Edited Title");
        assert!((hydrated.progress - 0.62).abs() < 1e-6);
        assert_eq!(db::book_bytes(&state, &hydrated.id).unwrap(), payload);
    }

    #[test]
    fn book_file_path_relocates_stale_managed_path_at_runtime_and_persists_fix() {
        let dir = tempfile::tempdir().expect("tempdir");
        let state = db::open(dir.path().to_path_buf()).expect("open db");
        let payload = b"runtime-relocate-bytes";
        let book = db::import_book(
            &state,
            "Runtime.epub",
            payload,
            "Runtime",
            None,
            "application/epub+zip",
            Some(b"runtime-cover"),
        )
        .expect("import book");
        let expected_file = PathBuf::from(book.file_path.as_deref().unwrap());
        let file_name = expected_file.file_name().unwrap().to_string_lossy().into_owned();
        let cover_name = Path::new(book.cover_path.as_deref().unwrap())
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        {
            let mut db = state.db.lock().unwrap();
            update_book_paths_silently(
                &mut db,
                &[(
                    book.id.clone(),
                    Some(format!("/var/mobile/Containers/Data/Application/OLD/books/{file_name}")),
                    Some(format!("/var/mobile/Containers/Data/Application/OLD/covers/{cover_name}")),
                    true,
                )],
            )
            .expect("inject stale iOS paths");
        }

        let resolved = db::book_file_path(&state, &book.id).expect("relocate at runtime");
        assert_eq!(resolved, expected_file);
        assert_eq!(db::book_bytes(&state, &book.id).unwrap(), payload);
        assert_eq!(db::book_cover(&state, &book.id).unwrap(), b"runtime-cover");

        let refreshed = db::list_books(&state)
            .unwrap()
            .into_iter()
            .find(|item| item.id == book.id)
            .unwrap();
        assert_eq!(
            refreshed.file_path.as_deref(),
            Some(expected_file.to_string_lossy().as_ref())
        );
    }
}
