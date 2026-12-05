use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Manager, Runtime};

use crate::models::{
    CaptureWebviewRegionRequest, DroppedImportGroup, PickedBookFolder, PickedFolderFile,
    SaveTextFileRequest, SaveTextFileResponse,
};

const BOOK_EXTENSIONS: &[&str] = &["epub", "txt", "mobi", "azw3", "fb2", "pdf"];
const MAX_SCAN_DEPTH: usize = 16;
const MAX_STAGED_FILES: usize = 4096;

pub fn init<R: Runtime, C: DeserializeOwned>(
    app: &AppHandle<R>,
    _api: PluginApi<R, C>,
) -> crate::Result<NativeBridge<R>> {
    Ok(NativeBridge {
        app: app.clone(),
        staged_files: Mutex::new(HashMap::new()),
        next_token: AtomicU64::new(1),
    })
}

pub struct NativeBridge<R: Runtime> {
    app: AppHandle<R>,
    staged_files: Mutex<HashMap<String, PathBuf>>,
    next_token: AtomicU64,
}

fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.')
}

pub fn is_supported_book_path(path: &Path) -> bool {
    let Some(file_name) = path.file_name().and_then(|value| value.to_str()) else {
        return false;
    };
    if is_hidden_name(file_name) {
        return false;
    }
    let Some(ext) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    BOOK_EXTENSIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(ext))
}

fn collect_books_recursive(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > MAX_SCAN_DEPTH {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut children: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok().map(|item| item.path()))
        .collect();
    children.sort();
    for path in children {
        let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        if is_hidden_name(name) {
            continue;
        }
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            collect_books_recursive(&path, depth + 1, out);
        } else if meta.is_file() && is_supported_book_path(&path) {
            out.push(path);
        }
    }
}

pub fn collect_books_in_folder(dir: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    collect_books_recursive(dir, 0, &mut files);
    files
}

impl<R: Runtime> NativeBridge<R> {
    fn stage_paths(&self, paths: Vec<PathBuf>) -> Vec<PickedFolderFile> {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or(0);
        let mut staged = match self.staged_files.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if staged.len().saturating_add(paths.len()) > MAX_STAGED_FILES {
            staged.clear();
        }
        let mut result = Vec::with_capacity(paths.len());
        for path in paths {
            let Some(name) = path
                .file_name()
                .and_then(|value| value.to_str())
                .map(|value| value.to_string())
            else {
                continue;
            };
            let seq = self.next_token.fetch_add(1, Ordering::Relaxed);
            let token = format!("import-{ts}-{seq}");
            staged.insert(token.clone(), path);
            result.push(PickedFolderFile {
                name,
                data: None,
                token: Some(token),
            });
        }
        result
    }

    pub fn stage_dropped_paths(&self, paths: Vec<PathBuf>) -> Vec<DroppedImportGroup> {
        let mut groups = Vec::new();
        let mut loose_files = Vec::new();
        for path in paths {
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            if meta.is_dir() {
                let folder_name = path
                    .file_name()
                    .and_then(|value| value.to_str())
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty());
                let books = collect_books_in_folder(&path);
                let files = self.stage_paths(books);
                groups.push(DroppedImportGroup { folder_name, files });
            } else if meta.is_file() && is_supported_book_path(&path) {
                loose_files.push(path);
            }
        }
        if !loose_files.is_empty() {
            groups.push(DroppedImportGroup {
                folder_name: None,
                files: self.stage_paths(loose_files),
            });
        }
        groups
    }

    pub fn read_staged_import_file(&self, token: &str) -> crate::Result<Vec<u8>> {
        let path = {
            let staged = self.staged_files.lock().map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法访问导入缓存：{error}"))
            })?;
            staged.get(token).cloned()
        }
        .ok_or_else(|| crate::Error::NativeBridgeError("导入文件已失效，请重新选择".into()))?;

        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("book");
        std::fs::read(&path)
            .map_err(|error| crate::Error::NativeBridgeError(format!("无法读取 {name}：{error}")))
    }

    pub async fn capture_webview_region(
        &self,
        _window: &tauri::WebviewWindow<R>,
        _payload: CaptureWebviewRegionRequest,
    ) -> crate::Result<Vec<u8>> {
        // Desktop falls back to foliate's own paginator animation.
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn set_cover_progress(
        &self,
        _payload: crate::models::CoverProgressRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn uncover_webview(&self) -> crate::Result<()> {
        Ok(())
    }

    pub async fn probe_webview_ready(&self) -> crate::Result<crate::models::ProbeReadyResponse> {
        Ok(crate::models::ProbeReadyResponse { ready: true })
    }

    pub async fn pick_books(&self) -> crate::Result<Vec<crate::models::PickedBook>> {
        let window = self.app.get_webview_window("main");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title("导入电子书")
            .add_filter("电子书", BOOK_EXTENSIONS);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(files) = dialog.pick_files().await else {
            return Ok(Vec::new());
        };
        let mut picked = Vec::with_capacity(files.len());
        for file in files {
            let name = file.file_name();
            let bytes = std::fs::read(file.path()).map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法读取 {name}：{error}"))
            })?;
            picked.push(crate::models::PickedBook {
                name,
                data: base64::engine::general_purpose::STANDARD.encode(bytes),
            });
        }
        Ok(picked)
    }

    pub async fn pick_book_folder(&self) -> crate::Result<PickedBookFolder> {
        let window = self.app.get_webview_window("main");
        let mut dialog = rfd::AsyncFileDialog::new().set_title("导入电子书目录");
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(folder) = dialog.pick_folder().await else {
            return Ok(PickedBookFolder {
                folder_name: None,
                files: Vec::new(),
            });
        };
        let folder_path = folder.path().to_path_buf();
        let folder_name = folder_path
            .file_name()
            .and_then(|value| value.to_str())
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let book_paths = tauri::async_runtime::spawn_blocking(move || {
            collect_books_in_folder(&folder_path)
        })
        .await
        .map_err(|error| crate::Error::NativeBridgeError(format!("扫描目录失败：{error}")))?;
        let files = self.stage_paths(book_paths);
        Ok(PickedBookFolder { folder_name, files })
    }

    pub async fn save_text_file(
        &self,
        payload: SaveTextFileRequest,
    ) -> crate::Result<SaveTextFileResponse> {
        let window = self.app.get_webview_window("main");
        let extension = std::path::Path::new(&payload.filename)
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("txt");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title("保存导出文件")
            .set_file_name(&payload.filename)
            .add_filter("文本文件", &[extension]);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(file) = dialog.save_file().await else {
            return Ok(SaveTextFileResponse { saved: false });
        };
        std::fs::write(file.path(), payload.content.as_bytes()).map_err(|error| {
            crate::Error::NativeBridgeError(format!("无法保存导出文件：{error}"))
        })?;
        Ok(SaveTextFileResponse { saved: true })
    }

    pub fn check_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub fn start_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub fn complete_mobile_update(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub fn open_mobile_store(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub fn set_system_bars(
        &self,
        _payload: crate::models::SetSystemBarsRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub fn get_screen_brightness(&self) -> crate::Result<crate::models::ScreenBrightnessState> {
        Ok(crate::models::ScreenBrightnessState {
            brightness: 1.0,
            supported: false,
        })
    }

    pub fn set_screen_brightness(
        &self,
        _payload: crate::models::SetScreenBrightnessRequest,
    ) -> crate::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collect_books_in_folder_scans_recursively_and_skips_hidden_and_unsupported_files() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("leeef-folder-scan-{nonce}"));
        std::fs::create_dir_all(root.join("nested")).unwrap();
        std::fs::create_dir_all(root.join(".hidden")).unwrap();

        std::fs::write(root.join("a.epub"), b"epub").unwrap();
        std::fs::write(root.join("b.PDF"), b"pdf").unwrap();
        std::fs::write(root.join("._a.epub"), b"appledouble").unwrap();
        std::fs::write(root.join("cover.png"), b"png").unwrap();
        std::fs::write(root.join("nested/c.txt"), b"txt").unwrap();
        std::fs::write(root.join(".hidden/secret.epub"), b"hidden").unwrap();

        let collected = collect_books_in_folder(&root);
        let names: Vec<String> = collected
            .iter()
            .filter_map(|path| path.file_name().and_then(|v| v.to_str()).map(String::from))
            .collect();
        assert_eq!(names, vec!["a.epub", "b.PDF", "c.txt"]);

        let _ = std::fs::remove_dir_all(&root);
    }
}
