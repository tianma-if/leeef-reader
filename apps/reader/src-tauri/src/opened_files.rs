#[cfg(desktop)]
use std::ffi::OsStr;
#[cfg(desktop)]
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri_plugin_native_bridge::PickedFolderFile;

#[derive(Default)]
pub struct PendingOpenedFiles(Mutex<Vec<PickedFolderFile>>);

#[tauri::command]
pub async fn take_opened_files(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingOpenedFiles>,
) -> Result<Vec<PickedFolderFile>, String> {
    #[cfg_attr(not(target_os = "android"), allow(unused_mut))]
    let mut files = {
        let mut guard = pending.0.lock().map_err(|error| error.to_string())?;
        std::mem::take(&mut *guard)
    };
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_native_bridge::NativeBridgeExt;
        let android_files = app
            .native_bridge()
            .take_opened_files()
            .await
            .map_err(|error| error.to_string())?;
        files.extend(android_files);
    }
    #[cfg(not(target_os = "android"))]
    let _ = app;
    Ok(files)
}

#[cfg(desktop)]
pub fn resolve_candidate_path(raw: &OsStr, base_dir: Option<&Path>) -> Option<PathBuf> {
    let text = raw.to_str().map(str::trim).unwrap_or_default();
    if !text.is_empty() {
        if text.starts_with('-') || text.starts_with("leeef-reader://") {
            return None;
        }
        if text.starts_with("file://") {
            let path = tauri::Url::parse(text).ok()?.to_file_path().ok()?;
            return validate_book_file(path);
        }
    }

    let candidate = Path::new(raw);
    if candidate.as_os_str().is_empty() {
        return None;
    }
    let resolved = if candidate.is_absolute() {
        candidate.to_path_buf()
    } else if let Some(base) = base_dir {
        base.join(candidate)
    } else {
        std::env::current_dir().ok()?.join(candidate)
    };
    validate_book_file(resolved)
}

#[cfg(desktop)]
fn validate_book_file(path: PathBuf) -> Option<PathBuf> {
    if !tauri_plugin_native_bridge::is_supported_book_path(&path) {
        return None;
    }
    let meta = std::fs::metadata(&path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some(path.canonicalize().unwrap_or(path))
}

#[cfg(desktop)]
pub fn enqueue_paths(app: &tauri::AppHandle, paths: Vec<PathBuf>, notify_window: bool) -> usize {
    use tauri::{Emitter, Manager};
    use tauri_plugin_native_bridge::NativeBridgeExt;

    if paths.is_empty() {
        return 0;
    }
    let staged = app.native_bridge().stage_open_files(paths);
    if staged.is_empty() {
        return 0;
    }
    let count = staged.len();
    let pending = app.state::<PendingOpenedFiles>();
    if let Ok(mut guard) = pending.0.lock() {
        guard.extend(staged);
    }
    if notify_window {
        focus_main_window(app, true);
    }
    let _ = app.emit("external-files-opened", ());
    count
}

#[cfg(desktop)]
pub fn focus_main_window(app: &tauri::AppHandle, emit_event: bool) {
    use tauri::{Emitter, Manager};

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        if emit_event {
            let _ = window.emit("external-files-opened", ());
        }
    }
}

#[cfg(desktop)]
pub fn capture_startup_args(app: &tauri::AppHandle) {
    let cwd = std::env::current_dir().ok();
    let paths: Vec<PathBuf> = std::env::args_os()
        .skip(1)
        .filter_map(|arg| resolve_candidate_path(&arg, cwd.as_deref()))
        .collect();
    let _ = enqueue_paths(app, paths, false);
}

#[cfg(any(windows, target_os = "linux"))]
pub fn handle_single_instance(app: &tauri::AppHandle, argv: &[String], cwd: &str) {
    let base = (!cwd.trim().is_empty()).then(|| Path::new(cwd));
    let paths: Vec<PathBuf> = argv
        .iter()
        .skip(1)
        .filter_map(|arg| resolve_candidate_path(OsStr::new(arg), base))
        .collect();
    if enqueue_paths(app, paths, true) == 0 {
        // Still bring the existing window to front when user launches Leeef Reader again
        // (unless it was a deep-link URL, which reading_links already handles).
        let has_deep_link = argv
            .iter()
            .skip(1)
            .any(|arg| arg.trim().starts_with("leeef-reader://"));
        if !has_deep_link {
            focus_main_window(app, false);
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn handle_opened_urls(app: &tauri::AppHandle, urls: &[tauri::Url]) {
    #[cfg(desktop)]
    {
        let paths: Vec<PathBuf> = urls
            .iter()
            .filter(|url| url.scheme() == "file")
            .filter_map(|url| url.to_file_path().ok())
            .filter_map(validate_book_file)
            .collect();
        let _ = enqueue_paths(app, paths, true);
    }
    #[cfg(not(desktop))]
    let _ = (app, urls);
}

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn resolves_supported_book_paths_and_ignores_flags_and_deep_links() {
        let dir = tempfile::tempdir().unwrap();
        let epub = dir.path().join("Walden.epub");
        let azw = dir.path().join("Kindle.AZW");
        let png = dir.path().join("cover.png");
        std::fs::write(&epub, b"epub").unwrap();
        std::fs::write(&azw, b"azw").unwrap();
        std::fs::write(&png, b"png").unwrap();

        assert_eq!(
            resolve_candidate_path(OsStr::new("Walden.epub"), Some(dir.path())),
            Some(epub.canonicalize().unwrap())
        );
        assert_eq!(
            resolve_candidate_path(OsStr::new("Kindle.AZW"), Some(dir.path())),
            Some(azw.canonicalize().unwrap())
        );
        let file_url = tauri::Url::from_file_path(&epub).unwrap();
        assert_eq!(
            resolve_candidate_path(OsStr::new(file_url.as_str()), None),
            Some(epub.canonicalize().unwrap())
        );
        assert_eq!(
            resolve_candidate_path(OsStr::new("cover.png"), Some(dir.path())),
            None
        );
        assert_eq!(
            resolve_candidate_path(OsStr::new("-psn_0_12345"), Some(dir.path())),
            None
        );
        assert_eq!(
            resolve_candidate_path(
                OsStr::new("leeef-reader://resume/00000000-0000-0000-0000-000000000000"),
                Some(dir.path())
            ),
            None
        );
    }
}
