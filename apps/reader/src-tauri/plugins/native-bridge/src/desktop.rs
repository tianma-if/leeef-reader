use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;
use tauri::{plugin::PluginApi, AppHandle, Manager, Runtime};

use crate::models::{
    CaptureWebviewRegionRequest, DroppedImportGroup, PickSingleFileResponse, PickedBookFolder,
    PickedFolderFile, SaveStagedFileRequest, SaveTextFileRequest, SaveTextFileResponse,
};

const BOOK_EXTENSIONS: &[&str] = &["epub", "txt", "mobi", "azw3", "azw", "fb2", "pdf"];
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

fn collect_books_recursive(
    dir: &Path,
    relative_path: &[String],
    depth: usize,
    out: &mut Vec<(PathBuf, Vec<String>)>,
) {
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
            let trimmed = name.trim();
            if trimmed.is_empty() {
                continue;
            }
            let mut next_rel = relative_path.to_vec();
            next_rel.push(trimmed.to_string());
            collect_books_recursive(&path, &next_rel, depth + 1, out);
        } else if meta.is_file() && is_supported_book_path(&path) {
            out.push((path, relative_path.to_vec()));
        }
    }
}

pub fn collect_books_with_relative_paths(dir: &Path) -> Vec<(PathBuf, Vec<String>)> {
    let mut files = Vec::new();
    collect_books_recursive(dir, &[], 0, &mut files);
    files
}

#[cfg(test)]
pub fn collect_books_in_folder(dir: &Path) -> Vec<PathBuf> {
    collect_books_with_relative_paths(dir)
        .into_iter()
        .map(|(path, _)| path)
        .collect()
}

impl<R: Runtime> NativeBridge<R> {
    fn stage_paths(&self, paths: Vec<PathBuf>) -> Vec<PickedFolderFile> {
        let entries = paths.into_iter().map(|path| (path, Vec::new())).collect();
        self.stage_paths_with_rel(entries)
    }

    fn stage_paths_with_rel(&self, entries: Vec<(PathBuf, Vec<String>)>) -> Vec<PickedFolderFile> {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or(0);
        let mut staged = match self.staged_files.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };
        if staged.len().saturating_add(entries.len()) > MAX_STAGED_FILES {
            staged.clear();
        }
        let mut result = Vec::with_capacity(entries.len());
        for (path, rel) in entries {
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
                relative_path: if rel.is_empty() { None } else { Some(rel) },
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
                let books = collect_books_with_relative_paths(&path);
                let files = self.stage_paths_with_rel(books);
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

    pub fn stage_open_files(&self, paths: Vec<PathBuf>) -> Vec<PickedFolderFile> {
        let valid: Vec<PathBuf> = paths
            .into_iter()
            .filter(|path| {
                std::fs::metadata(path)
                    .map(|meta| meta.is_file())
                    .unwrap_or(false)
                    && is_supported_book_path(path)
            })
            .collect();
        if valid.is_empty() {
            return Vec::new();
        }
        self.stage_paths(valid)
    }

    pub async fn resolve_staged_import_file(
        &self,
        token: &str,
    ) -> crate::Result<crate::models::StagedImportFilePath> {
        let path = {
            let staged = self.staged_files.lock().map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法访问导入缓存：{error}"))
            })?;
            staged.get(token).cloned()
        }
        .ok_or_else(|| crate::Error::NativeBridgeError("导入文件已失效，请重新选择".into()))?;

        Ok(crate::models::StagedImportFilePath {
            path: path.to_string_lossy().into_owned(),
            delete_after_import: false,
        })
    }

    pub async fn read_staged_import_file(&self, token: &str) -> crate::Result<Vec<u8>> {
        let path = {
            let staged = self.staged_files.lock().map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法访问导入缓存：{error}"))
            })?;
            staged.get(token).cloned()
        }
        .ok_or_else(|| crate::Error::NativeBridgeError("导入文件已失效，请重新选择".into()))?;

        tauri::async_runtime::spawn_blocking(move || {
            let name = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("book");
            std::fs::read(&path).map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法读取 {name}：{error}"))
            })
        })
        .await
        .map_err(|error| crate::Error::NativeBridgeError(format!("读取导入文件失败：{error}")))?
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

    pub async fn pick_books(
        &self,
        options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<Vec<PickedFolderFile>> {
        let window = self.app.get_webview_window("main");
        let title = options
            .as_ref()
            .and_then(|item| item.title.as_deref())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("导入电子书");
        let filter_label = options
            .as_ref()
            .and_then(|item| item.filter_label.as_deref())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("电子书");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title(title)
            .add_filter(filter_label, BOOK_EXTENSIONS);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(files) = dialog.pick_files().await else {
            return Ok(Vec::new());
        };
        let paths: Vec<PathBuf> = files
            .into_iter()
            .map(|file| file.path().to_path_buf())
            .filter(|path| is_supported_book_path(path))
            .collect();
        Ok(self.stage_paths(paths))
    }

    pub async fn pick_backup_file(
        &self,
        options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<PickSingleFileResponse> {
        let window = self.app.get_webview_window("main");
        let title = options
            .as_ref()
            .and_then(|item| item.title.as_deref())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("选择备份文件");
        let filter_label = options
            .as_ref()
            .and_then(|item| item.filter_label.as_deref())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("Leeef 备份文件");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title(title)
            .add_filter(filter_label, &["leeef-backup"]);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(file) = dialog.pick_file().await else {
            return Ok(PickSingleFileResponse { file: None });
        };
        let mut staged = self.stage_paths(vec![file.path().to_path_buf()]);
        Ok(PickSingleFileResponse {
            file: staged.pop(),
        })
    }

    pub async fn pick_book_folder(
        &self,
        options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<PickedBookFolder> {
        let window = self.app.get_webview_window("main");
        let title = options
            .as_ref()
            .and_then(|item| item.title.as_deref())
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("导入电子书目录");
        let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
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
        let book_entries = tauri::async_runtime::spawn_blocking(move || {
            collect_books_with_relative_paths(&folder_path)
        })
        .await
        .map_err(|error| crate::Error::NativeBridgeError(format!("扫描目录失败：{error}")))?;
        let files = self.stage_paths_with_rel(book_entries);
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
        let title = payload
            .title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("保存导出文件");
        let filter_label = payload
            .filter_label
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("文本文件");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title(title)
            .set_file_name(&payload.filename)
            .add_filter(filter_label, &[extension]);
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

    pub async fn save_staged_file(
        &self,
        payload: SaveStagedFileRequest,
    ) -> crate::Result<SaveTextFileResponse> {
        let window = self.app.get_webview_window("main");
        let extension = std::path::Path::new(&payload.filename)
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("bin");
        let title = payload
            .title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("保存导出文件");
        let filter_label = payload
            .filter_label
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("备份文件");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title(title)
            .set_file_name(&payload.filename)
            .add_filter(filter_label, &[extension]);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(file) = dialog.save_file().await else {
            return Ok(SaveTextFileResponse { saved: false });
        };
        let source_path = PathBuf::from(&payload.source_path);
        let dest_path = file.path().to_path_buf();
        tauri::async_runtime::spawn_blocking(move || -> std::io::Result<()> {
            let mut src = std::io::BufReader::new(std::fs::File::open(&source_path)?);
            let mut dst = std::io::BufWriter::new(std::fs::File::create(&dest_path)?);
            std::io::copy(&mut src, &mut dst)?;
            std::io::Write::flush(&mut dst)?;
            Ok(())
        })
        .await
        .map_err(|error| crate::Error::NativeBridgeError(format!("无法保存导出文件：{error}")))?
        .map_err(|error| crate::Error::NativeBridgeError(format!("无法保存导出文件：{error}")))?;
        Ok(SaveTextFileResponse { saved: true })
    }

    pub async fn check_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn start_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn complete_mobile_update(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn open_mobile_store(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn set_system_bars(
        &self,
        _payload: crate::models::SetSystemBarsRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn get_screen_brightness(
        &self,
    ) -> crate::Result<crate::models::ScreenBrightnessState> {
        Ok(crate::models::ScreenBrightnessState {
            brightness: 1.0,
            supported: false,
        })
    }

    pub async fn set_screen_brightness(
        &self,
        _payload: crate::models::SetScreenBrightnessRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn register_listener(
        &self,
        _event: String,
        _handler: tauri::ipc::Channel<serde_json::Value>,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn remove_listener(&self, _event: String, _channel_id: u64) -> crate::Result<()> {
        Ok(())
    }

    pub async fn tts_list_voices(&self) -> crate::Result<crate::models::TtsVoicesResponse> {
        Ok(crate::models::TtsVoicesResponse {
            voices: Vec::new(),
            supported: false,
        })
    }

    pub async fn tts_speak(&self, _payload: crate::models::TtsSpeakRequest) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn tts_pause(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn tts_resume(&self) -> crate::Result<()> {
        Err(crate::Error::UnsupportedPlatformError)
    }

    pub async fn tts_stop(&self) -> crate::Result<()> {
        Ok(())
    }

    pub async fn tts_update_metadata(
        &self,
        _payload: crate::models::TtsMetadataRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn set_volume_key_paging(
        &self,
        _payload: crate::models::SetVolumeKeyPagingRequest,
    ) -> crate::Result<()> {
        Ok(())
    }

    pub async fn lookup_external_dictionary(
        &self,
        payload: crate::models::LookupExternalDictionaryRequest,
    ) -> crate::Result<crate::models::LookupExternalDictionaryResponse> {
        let mode = payload
            .mode
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .unwrap_or("url");
        if !matches!(mode, "auto" | "url")
            && payload
                .url_template
                .as_deref()
                .unwrap_or("")
                .trim()
                .is_empty()
        {
            return Err(crate::Error::NativeBridgeError(
                "桌面端查词需在阅读设置中选择「自定义 URL 模板」并填写词典链接".into(),
            ));
        }
        let url = crate::dictionary::build_dictionary_url(
            &payload.word,
            payload.url_template.as_deref(),
        )?;
        use tauri_plugin_opener::OpenerExt;
        self.app
            .opener()
            .open_url(&url, None::<&str>)
            .map_err(|error| {
                crate::Error::NativeBridgeError(format!("无法打开外部词典：{error}"))
            })?;
        Ok(crate::models::LookupExternalDictionaryResponse {
            launched: true,
            provider: Some("url".to_string()),
        })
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
        std::fs::create_dir_all(root.join("nested/deep")).unwrap();
        std::fs::create_dir_all(root.join(".hidden")).unwrap();

        std::fs::write(root.join("a.epub"), b"epub").unwrap();
        std::fs::write(root.join("b.PDF"), b"pdf").unwrap();
        std::fs::write(root.join("._a.epub"), b"appledouble").unwrap();
        std::fs::write(root.join("cover.png"), b"png").unwrap();
        std::fs::write(root.join("nested/c.txt"), b"txt").unwrap();
        std::fs::write(root.join("nested/deep/d.mobi"), b"mobi").unwrap();
        std::fs::write(root.join(".hidden/secret.epub"), b"hidden").unwrap();

        let collected = collect_books_with_relative_paths(&root);
        let summary: Vec<(String, Vec<String>)> = collected
            .iter()
            .map(|(path, rel)| {
                (
                    path.file_name().unwrap().to_string_lossy().into_owned(),
                    rel.clone(),
                )
            })
            .collect();
        assert_eq!(
            summary,
            vec![
                ("a.epub".to_string(), vec![]),
                ("b.PDF".to_string(), vec![]),
                ("c.txt".to_string(), vec!["nested".to_string()]),
                (
                    "d.mobi".to_string(),
                    vec!["nested".to_string(), "deep".to_string()]
                ),
            ]
        );
        assert_eq!(collect_books_in_folder(&root).len(), 4);

        let _ = std::fs::remove_dir_all(&root);
    }
}
