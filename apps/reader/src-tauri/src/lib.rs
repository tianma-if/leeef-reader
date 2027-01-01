mod backup;
mod book_paths;
mod cfi;
mod connectors;
mod custom_fonts;
mod db;
mod epub;
mod excerpt_chapters;
mod export;
mod file_associations;
mod library_sync;
mod mcp;
mod network_library;
mod opened_files;
mod pdf;
mod reading_links;
mod trusted_sync;

use db::AppState;
use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
use tauri::{Emitter, Manager, State};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportPayload {
    name: String,
    data: String,
    title: Option<String>,
    author: Option<String>,
    media_type: String,
    cover: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OpenOrImportPayload {
    name: String,
    data: String,
    source_data: Option<String>,
    title: Option<String>,
    author: Option<String>,
    media_type: String,
    cover: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StagedImportPayload {
    token: String,
    name: String,
    title: Option<String>,
    author: Option<String>,
    media_type: String,
}

struct TempImportFileGuard {
    path: std::path::PathBuf,
    delete_after_import: bool,
}

impl Drop for TempImportFileGuard {
    fn drop(&mut self) {
        if self.delete_after_import {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: String,
    platform: &'static str,
    os_version: Option<String>,
    arch: &'static str,
    debug: bool,
    tauri_version: &'static str,
    webview_version: Option<String>,
}

#[tauri::command]
async fn get_app_info(app: tauri::AppHandle) -> Result<AppInfo, String> {
    // On Android, Wry queries the WebView on the activity's main thread.
    tauri::async_runtime::spawn_blocking(move || {
        let os = os_info::get();
        let os_version = match os.version() {
            os_info::Version::Unknown => None,
            version => Some(version.to_string()),
        };

        AppInfo {
            version: app.package_info().version.to_string(),
            platform: std::env::consts::OS,
            os_version,
            arch: std::env::consts::ARCH,
            debug: cfg!(debug_assertions),
            tauri_version: tauri::VERSION,
            webview_version: tauri::webview_version().ok(),
        }
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
async fn list_books(state: State<'_, AppState>) -> Result<Vec<db::Book>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db::list_books(&state))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_book(
    state: State<'_, AppState>,
    payload: ImportPayload,
) -> Result<db::Book, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.data)
            .map_err(|e| e.to_string())?;
        let cover = payload
            .cover
            .as_ref()
            .map(|c| {
                base64::engine::general_purpose::STANDARD
                    .decode(c)
                    .map_err(|e| e.to_string())
            })
            .transpose()?;
        let mut package = epub::Package::open(&bytes, &payload.media_type);
        let (title, author) = epub::import_metadata(
            package.as_ref(),
            &payload.name,
            payload.title,
            payload.author,
        );
        let cover = cover.or_else(|| package.as_mut()?.cover());
        db::import_book(
            &state,
            &payload.name,
            &bytes,
            &title,
            author.as_deref(),
            &payload.media_type,
            cover.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_staged_book(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    payload: StagedImportPayload,
) -> Result<db::Book, String> {
    use tauri_plugin_native_bridge::NativeBridgeExt;
    let staged = app
        .native_bridge()
        .resolve_staged_import_file(&payload.token)
        .await
        .map_err(|e| e.to_string())?;
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = TempImportFileGuard {
            path: std::path::PathBuf::from(staged.path),
            delete_after_import: staged.delete_after_import,
        };
        let mut package = epub::Package::open_file(&guard.path, &payload.media_type);
        let (title, author) = epub::import_metadata(
            package.as_ref(),
            &payload.name,
            payload.title,
            payload.author,
        );
        let cover = package.as_mut().and_then(|pkg| pkg.cover());
        db::import_book_from_path(
            &state,
            &payload.name,
            &guard.path,
            &title,
            author.as_deref(),
            &payload.media_type,
            cover.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_or_import_staged_book(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    payload: StagedImportPayload,
) -> Result<db::OpenOrImportOutcome, String> {
    use tauri_plugin_native_bridge::NativeBridgeExt;
    let staged = app
        .native_bridge()
        .resolve_staged_import_file(&payload.token)
        .await
        .map_err(|e| e.to_string())?;
    let state = state.inner().clone();
    let runtime = runtime.inner().clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let guard = TempImportFileGuard {
            path: std::path::PathBuf::from(staged.path),
            delete_after_import: staged.delete_after_import,
        };
        let mut package = epub::Package::open_file(&guard.path, &payload.media_type);
        let (title, author) = epub::import_metadata(
            package.as_ref(),
            &payload.name,
            payload.title,
            payload.author,
        );
        let cover = package.as_mut().and_then(|pkg| pkg.cover());
        db::open_or_import_book_from_path(
            &state,
            &payload.name,
            &guard.path,
            &title,
            author.as_deref(),
            &payload.media_type,
            cover.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    if outcome.imported {
        let _ = app.emit("library-synced", ());
        runtime.trigger();
    }
    Ok(outcome)
}

#[tauri::command]
async fn open_or_import_book(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    payload: OpenOrImportPayload,
) -> Result<db::OpenOrImportOutcome, String> {
    let state = state.inner().clone();
    let runtime = runtime.inner().clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.data)
            .map_err(|e| e.to_string())?;
        let source_bytes = payload
            .source_data
            .as_ref()
            .map(|raw| {
                base64::engine::general_purpose::STANDARD
                    .decode(raw)
                    .map_err(|e| e.to_string())
            })
            .transpose()?;
        let cover = payload
            .cover
            .as_ref()
            .map(|c| {
                base64::engine::general_purpose::STANDARD
                    .decode(c)
                    .map_err(|e| e.to_string())
            })
            .transpose()?;
        let mut package = epub::Package::open(&bytes, &payload.media_type);
        let (title, author) = epub::import_metadata(
            package.as_ref(),
            &payload.name,
            payload.title,
            payload.author,
        );
        let cover = cover.or_else(|| package.as_mut()?.cover());
        db::open_or_import_book(
            &state,
            &payload.name,
            &bytes,
            source_bytes.as_deref(),
            &title,
            author.as_deref(),
            &payload.media_type,
            cover.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    if outcome.imported {
        let _ = app.emit("library-synced", ());
        runtime.trigger();
    }
    Ok(outcome)
}

#[tauri::command]
fn delete_book(
    state: State<AppState>,
    epub_cache: State<epub::EpubCache>,
    pdf_cache: State<pdf::PdfCache>,
    id: String,
) -> Result<(), String> {
    epub_cache.close(&id);
    pdf_cache.close(&id);
    db::delete_book(&state, &id)
}

#[tauri::command]
fn update_book(
    state: State<AppState>,
    id: String,
    title: Option<String>,
    author: Option<String>,
    rating: Option<f64>,
) -> Result<(), String> {
    db::update_book(
        &state,
        &id,
        title.as_deref(),
        author.as_deref(),
        rating,
        None,
    )
}

async fn resolve_book_file_for_reading(
    app: &tauri::AppHandle,
    state: &AppState,
    runtime: &trusted_sync::SyncRuntime,
    id: &str,
) -> Result<std::path::PathBuf, String> {
    let state_clone = state.clone();
    let id_clone = id.to_owned();
    let initial = tauri::async_runtime::spawn_blocking(move || db::book_file_path(&state_clone, &id_clone))
        .await
        .map_err(|e| e.to_string())?;
    match initial {
        Ok(path) => Ok(path),
        Err(initial_err) => {
            if trusted_sync::download_book(app, state, runtime, id).await.is_ok() {
                let state_clone = state.clone();
                let id_clone = id.to_owned();
                if let Ok(Ok(path)) =
                    tauri::async_runtime::spawn_blocking(move || db::book_file_path(&state_clone, &id_clone))
                        .await
                {
                    return Ok(path);
                }
            }
            Err(initial_err)
        }
    }
}

#[tauri::command]
async fn book_bytes(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    id: String,
) -> Result<Response, String> {
    let path = resolve_book_file_for_reading(&app, state.inner(), runtime.inner(), &id).await?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(path).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn open_epub(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    epub_cache: State<'_, epub::EpubCache>,
    id: String,
    locator: Option<String>,
) -> Result<Response, String> {
    let path = resolve_book_file_for_reading(&app, state.inner(), runtime.inner(), &id).await?;
    let epub_cache = epub_cache.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let bootstrap = epub_cache.open(&id, &path, locator.as_deref())?;
        serde_json::to_vec(&bootstrap).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn read_epub_entry(
    state: State<'_, AppState>,
    epub_cache: State<'_, epub::EpubCache>,
    id: String,
    name: String,
) -> Result<Response, String> {
    let state = state.inner().clone();
    let epub_cache = epub_cache.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        epub_cache.read_entry(&id, || db::book_file_path(&state, &id), &name)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn close_epub(epub_cache: State<epub::EpubCache>, id: String) {
    epub_cache.close(&id);
}

#[tauri::command]
async fn open_pdf(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    pdf_cache: State<'_, pdf::PdfCache>,
    id: String,
) -> Result<pdf::PdfBootstrap, String> {
    let path = resolve_book_file_for_reading(&app, state.inner(), runtime.inner(), &id).await?;
    let pdf_cache = pdf_cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || pdf_cache.open(&id, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_pdf_range(
    state: State<'_, AppState>,
    pdf_cache: State<'_, pdf::PdfCache>,
    id: String,
    begin: u64,
    end: u64,
) -> Result<Response, String> {
    let state = state.inner().clone();
    let pdf_cache = pdf_cache.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        pdf_cache.read_range(&id, || db::book_file_path(&state, &id), begin, end)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn close_pdf(pdf_cache: State<pdf::PdfCache>, id: String) {
    pdf_cache.close(&id);
}

#[tauri::command]
async fn book_cover(state: State<'_, AppState>, id: String) -> Result<Response, String> {
    let state = state.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || db::book_cover(&state, &id))
        .await
        .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn reveal_book(app: tauri::AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_opener::OpenerExt;
        let path = db::book_file_path(&state, &id)?;
        app.opener()
            .reveal_item_in_dir(path)
            .map_err(|e| e.to_string())
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state, id);
        Err("当前平台不支持在文件管理器中显示".to_string())
    }
}

#[tauri::command]
async fn export_book_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    dialog_title: Option<String>,
    filter_label: Option<String>,
) -> Result<export::BookFileExportResult, String> {
    #[cfg(desktop)]
    {
        let state = state.inner().clone();
        let source =
            tauri::async_runtime::spawn_blocking(move || export::resolve_book_export_source(&state, &id))
                .await
                .map_err(|e| e.to_string())??;
        let window = app.get_webview_window("main");
        let title = dialog_title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("导出电子书文件");
        let filter = filter_label
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("电子书");
        let mut dialog = rfd::AsyncFileDialog::new()
            .set_title(title)
            .set_file_name(&source.suggested_filename)
            .add_filter(filter, &[source.extension.as_str()]);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(target) = dialog.save_file().await else {
            return Ok(export::BookFileExportResult {
                saved: false,
                output_path: None,
            });
        };
        let target_path = target.path().to_path_buf();
        let source_path = source.source_path;
        let output_path = target_path.to_string_lossy().into_owned();
        tauri::async_runtime::spawn_blocking(move || {
            std::fs::copy(&source_path, &target_path).map_err(|e| e.to_string())?;
            Ok::<_, String>(())
        })
        .await
        .map_err(|e| e.to_string())??;
        Ok(export::BookFileExportResult {
            saved: true,
            output_path: Some(output_path),
        })
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state, id, dialog_title, filter_label);
        Err("当前平台暂不支持导出电子书文件".to_string())
    }
}

#[tauri::command]
async fn export_portable_library(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    options: export::PortableExportOptions,
    dialog_title: Option<String>,
) -> Result<export::PortableExportResult, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_opener::OpenerExt;

        let count_state = state.inner().clone();
        let count_options = options.clone();
        let matching = tauri::async_runtime::spawn_blocking(move || {
            export::count_matching_books(&count_state, &count_options)
        })
        .await
        .map_err(|e| e.to_string())??;
        if matching == 0 {
            return Err("书库中暂无可导出的书籍".to_string());
        }

        let window = app.get_webview_window("main");
        let title = dialog_title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("选择可迁移书库导出目录");
        let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        let Some(folder) = dialog.pick_folder().await else {
            return Ok(export::PortableExportResult::cancelled());
        };
        let dest_parent = folder.path().to_path_buf();
        let export_state = state.inner().clone();
        let reveal_after = options.reveal_after;
        let result = tauri::async_runtime::spawn_blocking(move || {
            export::export_portable_library_to_dir(&export_state, &dest_parent, &options)
        })
        .await
        .map_err(|e| e.to_string())??;

        if reveal_after {
            if let Some(output_dir) = result.output_dir.as_deref() {
                let _ = app.opener().reveal_item_in_dir(output_dir);
            }
        }
        Ok(result)
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state, options, dialog_title);
        Err("当前平台暂不支持导出可迁移书库".to_string())
    }
}

#[tauri::command]
async fn save_progress(
    state: State<'_, AppState>,
    book_id: String,
    locator: String,
    progress: f64,
    chapter_title: Option<String>,
) -> Result<(), String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        db::save_progress(
            &state,
            &book_id,
            &locator,
            progress,
            chapter_title.as_deref(),
            None,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_excerpts(
    state: State<AppState>,
    book_id: Option<String>,
) -> Result<Vec<db::Excerpt>, String> {
    db::list_excerpts(&state, book_id.as_deref())
}

#[tauri::command]
fn create_excerpt(
    state: State<AppState>,
    book_id: String,
    locator: String,
    quote: String,
    note: Option<String>,
    color: String,
    chapter: Option<db::ExcerptChapter>,
) -> Result<String, String> {
    if let Some(chapter) = chapter {
        db::save_excerpt_chapters(&state, &book_id, &[(locator.clone(), chapter)])?;
    } else {
        let _ = excerpt_chapters::backfill_book_locators(
            &state,
            &book_id,
            std::slice::from_ref(&locator),
        );
    }
    let id = db::upsert_excerpt(&state, &book_id, &locator, &quote, note.as_deref(), &color)?;
    connectors::schedule_book(state.inner().clone(), book_id);
    Ok(id)
}

#[tauri::command]
fn cache_excerpt_chapters(
    state: State<AppState>,
    book_id: String,
    chapters: Vec<(String, db::ExcerptChapter)>,
    schedule_sync: Option<bool>,
) -> Result<(), String> {
    if db::save_excerpt_chapters(&state, &book_id, &chapters)?
        && schedule_sync.unwrap_or(true)
    {
        connectors::schedule_book(state.inner().clone(), book_id);
    }
    Ok(())
}

#[tauri::command]
fn update_excerpt(
    state: State<AppState>,
    id: String,
    quote: String,
    note: Option<String>,
    color: String,
) -> Result<(), String> {
    let book_id = db::excerpt_book_id(&state, &id)?;
    db::update_excerpt(&state, &id, Some(&quote), note.as_deref(), &color)?;
    connectors::schedule_book(state.inner().clone(), book_id);
    Ok(())
}

#[tauri::command]
fn delete_excerpt(state: State<AppState>, id: String) -> Result<(), String> {
    let book_id = db::excerpt_book_id(&state, &id)?;
    db::delete_excerpt(&state, &id)?;
    connectors::schedule_book(state.inner().clone(), book_id);
    Ok(())
}

#[tauri::command]
fn connector_providers() -> Vec<connectors::types::ProviderCapabilities> {
    connectors::providers()
}

#[tauri::command]
fn connector_status(state: State<AppState>) -> Result<Vec<connectors::types::ConnectorStatus>, String> {
    connectors::ensure_migrated(&state)?;
    connectors::status_all(&state)
}

#[tauri::command]
async fn connector_test(
    draft: connectors::types::ConnectorConfig,
) -> Result<serde_json::Value, String> {
    let message = connectors::test_connector(draft).await?;
    Ok(serde_json::json!({ "ok": true, "message": message }))
}

#[tauri::command]
async fn connector_discover_targets(
    draft: connectors::types::ConnectorConfig,
) -> Result<Vec<connectors::types::ConnectorTarget>, String> {
    connectors::discover_targets(draft).await
}

#[tauri::command]
async fn connector_sync_all(
    state: State<'_, AppState>,
    connector_id: Option<String>,
) -> Result<connectors::types::ConnectorSyncResult, String> {
    connectors::ensure_migrated(&state)?;
    Ok(connectors::sync_all(&state, connector_id.as_deref()).await)
}

#[tauri::command]
async fn connector_pick_directory(
    app: tauri::AppHandle,
    dialog_title: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let window = app.get_webview_window("main");
        let title = dialog_title
            .as_deref()
            .filter(|value| !value.trim().is_empty())
            .unwrap_or("选择 Obsidian Vault 目录");
        let mut dialog = rfd::AsyncFileDialog::new().set_title(title);
        if let Some(window) = window.as_ref() {
            dialog = dialog.set_parent(window);
        }
        Ok(dialog
            .pick_folder()
            .await
            .map(|handle| handle.path().to_string_lossy().into_owned()))
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, dialog_title);
        Err("当前平台不支持本地目录选择".into())
    }
}

#[tauri::command]
fn list_bookmarks(state: State<AppState>, book_id: String) -> Result<Vec<db::Bookmark>, String> {
    db::list_bookmarks(&state, Some(&book_id))
}

#[tauri::command]
fn add_bookmark(
    state: State<AppState>,
    book_id: String,
    locator: String,
    title: Option<String>,
) -> Result<(), String> {
    db::add_bookmark(&state, &book_id, &locator, title.as_deref(), None)?;
    Ok(())
}

#[tauri::command]
fn delete_bookmark(state: State<AppState>, id: String) -> Result<(), String> {
    db::delete_bookmark(&state, &id)
}

#[tauri::command]
async fn list_shelves(state: State<'_, AppState>) -> Result<Vec<db::Shelf>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db::list_shelves(&state))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn create_shelf(
    state: State<AppState>,
    name: String,
    parent_id: Option<String>,
) -> Result<String, String> {
    db::create_shelf(&state, &name, parent_id.as_deref(), 0)
}

#[tauri::command]
fn rename_shelf(state: State<AppState>, id: String, name: String) -> Result<(), String> {
    db::rename_shelf(&state, &id, &name)
}

#[tauri::command]
fn move_shelf(
    state: State<AppState>,
    id: String,
    parent_id: Option<String>,
) -> Result<(), String> {
    db::move_shelf(&state, &id, parent_id.as_deref(), 0)
}

#[tauri::command]
fn delete_shelf(state: State<AppState>, id: String) -> Result<(), String> {
    db::delete_shelf(&state, &id)
}

#[tauri::command]
fn move_book_to_shelf(
    state: State<AppState>,
    book_id: String,
    shelf_id: Option<String>,
) -> Result<(), String> {
    match shelf_id.as_deref() {
        Some(target_id) => db::move_book_to_shelf(&state, &book_id, target_id, 0),
        None => db::remove_book_from_all_shelves(&state, &book_id),
    }
}

#[tauri::command]
fn add_book_to_shelf(
    state: State<AppState>,
    shelf_id: String,
    book_id: String,
) -> Result<(), String> {
    db::add_book_to_shelf(&state, &shelf_id, &book_id, 0)
}

#[tauri::command]
fn remove_book_from_shelf(
    state: State<AppState>,
    shelf_id: String,
    book_id: String,
) -> Result<(), String> {
    db::remove_book_from_shelf(&state, &shelf_id, &book_id)
}

#[tauri::command]
async fn list_tags(state: State<'_, AppState>) -> Result<Vec<db::Tag>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || db::list_tags(&state))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn create_tag(state: State<AppState>, name: String, color: i64) -> Result<(), String> {
    db::create_tag(&state, &name, color)
}

#[tauri::command]
fn set_book_tag(
    state: State<AppState>,
    book_id: String,
    tag_id: String,
    on: bool,
) -> Result<(), String> {
    db::set_book_tag(&state, &book_id, &tag_id, on)
}

#[tauri::command]
fn record_session(state: State<AppState>, book_id: String, seconds: i64) -> Result<(), String> {
    db::record_session(&state, &book_id, seconds)
}

#[tauri::command]
fn list_sessions(state: State<AppState>) -> Result<Vec<db::Session>, String> {
    db::list_sessions(&state)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportCustomFontPayload {
    file_name: String,
    data: String,
    name: Option<String>,
}

#[tauri::command]
async fn list_custom_fonts(state: State<'_, AppState>) -> Result<Vec<custom_fonts::CustomFont>, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || custom_fonts::list_custom_fonts(&state))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_custom_font(
    state: State<'_, AppState>,
    payload: ImportCustomFontPayload,
) -> Result<custom_fonts::CustomFont, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(payload.data)
            .map_err(|e| format!("字体数据解码失败：{e}"))?;
        custom_fonts::import_custom_font(
            &state,
            &payload.file_name,
            &bytes,
            payload.name.as_deref(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_custom_font_bytes(
    state: State<'_, AppState>,
    id: String,
) -> Result<Response, String> {
    let state = state.inner().clone();
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        custom_fonts::read_custom_font_bytes(&state, &id)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn delete_custom_font(state: State<'_, AppState>, id: String) -> Result<bool, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || custom_fonts::delete_custom_font(&state, &id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Result<serde_json::Value, String> {
    connectors::ensure_migrated(&state)?;
    let raw = db::kv_get(&state, "settings")?;
    let value = raw
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    Ok(connectors::normalize_settings_value(value))
}

#[tauri::command]
fn save_settings(
    state: State<AppState>,
    runtime: State<trusted_sync::SyncRuntime>,
    value: serde_json::Value,
) -> Result<(), String> {
    if trusted_sync::save_settings_and_should_sync(&state, value)? {
        runtime.trigger();
    }
    Ok(())
}

#[tauri::command]
fn mcp_start(mcp: State<mcp::McpHandle>, state: State<AppState>) -> Result<mcp::McpStatus, String> {
    mcp.start(&state)
}

#[tauri::command]
fn mcp_stop(mcp: State<mcp::McpHandle>, state: State<AppState>) -> Result<mcp::McpStatus, String> {
    mcp.stop(&state)
}

#[tauri::command]
fn mcp_status(
    mcp: State<mcp::McpHandle>,
    state: State<AppState>,
) -> Result<mcp::McpStatus, String> {
    mcp.status(&state)
}

#[tauri::command]
fn mcp_update_config(
    mcp: State<mcp::McpHandle>,
    state: State<AppState>,
    bind_host: String,
    preferred_port: Option<u16>,
) -> Result<mcp::McpStatus, String> {
    mcp.update_config(&state, bind_host, preferred_port)
}

#[tauri::command]
fn mcp_rotate_token(
    mcp: State<mcp::McpHandle>,
    state: State<AppState>,
) -> Result<mcp::McpStatus, String> {
    mcp.rotate_token(&state)
}

#[tauri::command]
async fn network_library_test(
    draft: network_library::NetworkLibraryConfig,
) -> Result<network_library::NetworkLibraryTestResult, String> {
    network_library::test_connection(draft).await
}

#[tauri::command]
async fn network_library_browse(
    state: State<'_, AppState>,
    source_id: String,
    url: Option<String>,
    query: Option<String>,
) -> Result<network_library::CatalogPage, String> {
    network_library::browse(&state, &source_id, url.as_deref(), query.as_deref()).await
}

#[tauri::command]
async fn network_library_cover(
    state: State<'_, AppState>,
    source_id: String,
    url: String,
) -> Result<Response, String> {
    let bytes = network_library::fetch_cover(&state, &source_id, &url).await?;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn network_library_download_book(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    request: network_library::DownloadNetworkBookRequest,
) -> Result<network_library::NetworkBookDownloadOutcome, String> {
    let outcome = network_library::download_book(&app, &state, request).await?;
    if outcome.imported {
        let _ = app.emit("library-synced", ());
        runtime.trigger();
    }
    Ok(outcome)
}

#[tauri::command]
async fn pairing_start(
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
) -> Result<trusted_sync::PairingOffer, String> {
    trusted_sync::start_pairing(state.inner().clone(), runtime.inner().clone()).await
}

#[tauri::command]
async fn pairing_join(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    code: String,
    replace_existing: bool,
) -> Result<trusted_sync::SyncStatus, String> {
    trusted_sync::join_pairing(&app, &state, &runtime, &code, replace_existing).await
}

#[tauri::command]
async fn pairing_nearby(
    app: tauri::AppHandle,
    runtime: State<'_, trusted_sync::SyncRuntime>,
) -> Result<Vec<trusted_sync::PairingPeer>, String> {
    trusted_sync::nearby_pairing_devices(&app, &runtime).await
}

#[tauri::command]
async fn pairing_join_peer(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    peer: trusted_sync::PairingPeer,
    verification: tauri::ipc::Channel<String>,
    replace_existing: bool,
) -> Result<trusted_sync::SyncStatus, String> {
    trusted_sync::join_pairing_peer(&app, &state, &runtime, peer, verification, replace_existing)
        .await
}

#[tauri::command]
async fn pairing_scan_qr(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    replace_existing: bool,
) -> Result<Option<trusted_sync::SyncStatus>, String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        use tauri_plugin_native_bridge::NativeBridgeExt;

        let text = app
            .native_bridge()
            .scan_pairing_qr()
            .await
            .map_err(|error| error.to_string())?;
        match text {
            Some(text) => {
                trusted_sync::join_pairing_qr(&app, &state, &runtime, &text, replace_existing)
                    .await
                    .map(Some)
            }
            None => Ok(None),
        }
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let _ = (app, state, runtime, replace_existing);
        Err("请在手机或平板上扫描配对二维码。".into())
    }
}

#[tauri::command]
fn pairing_status(
    runtime: State<trusted_sync::SyncRuntime>,
    session_id: String,
) -> Result<trusted_sync::PairingHostStatus, String> {
    trusted_sync::pairing_status(&runtime, &session_id)
}

#[tauri::command]
fn pairing_decide(
    runtime: State<trusted_sync::SyncRuntime>,
    session_id: String,
    approval_id: String,
    approve: bool,
) -> Result<(), String> {
    trusted_sync::decide_pairing(&runtime, &session_id, &approval_id, approve)
}

#[tauri::command]
fn pairing_stop(
    runtime: State<trusted_sync::SyncRuntime>,
    session_id: String,
) -> Result<(), String> {
    trusted_sync::stop_pairing(&runtime, &session_id)
}

#[tauri::command]
fn pairing_cancel_join(runtime: State<trusted_sync::SyncRuntime>) -> Result<(), String> {
    trusted_sync::cancel_pairing_join(&runtime)
}

#[tauri::command]
fn settings_sync_status(
    state: State<AppState>,
    runtime: State<trusted_sync::SyncRuntime>,
) -> trusted_sync::SyncStatus {
    runtime.status(&state)
}

#[tauri::command]
fn set_device_name(
    state: State<AppState>,
    runtime: State<trusted_sync::SyncRuntime>,
    name: Option<String>,
) -> Result<trusted_sync::SyncStatus, String> {
    trusted_sync::set_local_device_name(&state, &runtime, name)
}

#[tauri::command]
async fn settings_sync_now(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
) -> Result<trusted_sync::SyncStatus, String> {
    trusted_sync::sync_now(&app, &state, &runtime).await
}

#[tauri::command]
async fn sync_download_book(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    id: String,
) -> Result<db::Book, String> {
    trusted_sync::download_book(&app, &state, &runtime, &id).await
}

#[tauri::command]
fn library_history(
    state: State<AppState>,
    before_id: Option<i64>,
    kind: Option<String>,
) -> Result<Vec<library_sync::HistoryEntry>, String> {
    library_sync::history(&state, before_id, kind.as_deref())
}

#[tauri::command]
fn library_history_restore(
    app: tauri::AppHandle,
    state: State<AppState>,
    runtime: State<trusted_sync::SyncRuntime>,
    id: i64,
    expected: Option<library_sync::Revision>,
) -> Result<(), String> {
    let outcome = library_sync::restore_history(&state, id, expected)?;
    let _ = app.emit("library-synced", ());
    if outcome.marks_changed {
        let _ = app.emit("library-marks-synced", ());
    }
    if !outcome.updated_progress.is_empty() {
        let _ = app.emit("reading-progress-synced", &outcome.updated_progress);
    }
    runtime.trigger();
    Ok(())
}

#[tauri::command]
fn settings_recovery_export(state: State<AppState>, password: String) -> Result<String, String> {
    trusted_sync::export_recovery(&state, &password)
}

#[tauri::command]
fn settings_recovery_import(
    app: tauri::AppHandle,
    state: State<AppState>,
    runtime: State<trusted_sync::SyncRuntime>,
    package: String,
    password: String,
    replace_existing: bool,
) -> Result<trusted_sync::SyncStatus, String> {
    trusted_sync::import_recovery(&state, &package, &password, replace_existing)?;
    runtime.trigger();
    let _ = app.emit("settings-synced", ());
    Ok(runtime.status(&state))
}

#[tauri::command]
async fn library_backup_export(
    state: State<'_, AppState>,
    password: String,
) -> Result<String, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || backup::export(&state, &password))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn library_backup_export_to_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    password: String,
    filename: String,
    title: Option<String>,
    filter_label: Option<String>,
) -> Result<bool, String> {
    use tauri_plugin_native_bridge::NativeBridgeExt;
    let cache_dir = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| state.root.clone());
    let export_path = cache_dir
        .join("backup-exports")
        .join(format!("{}.leeef-backup.tmp", uuid::Uuid::new_v4()));
    let guard = TempImportFileGuard {
        path: export_path.clone(),
        delete_after_import: true,
    };
    let state = state.inner().clone();
    let export_target = export_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        backup::export_v2_to_path(&state, &password, &export_target)
    })
    .await
    .map_err(|e| e.to_string())??;
    let response = app
        .native_bridge()
        .save_staged_file(tauri_plugin_native_bridge::SaveStagedFileRequest {
            source_path: export_path.to_string_lossy().into_owned(),
            filename,
            title,
            filter_label,
        })
        .await
        .map_err(|e| e.to_string())?;
    drop(guard);
    Ok(response.saved)
}

#[tauri::command]
async fn library_backup_preview(
    state: State<'_, AppState>,
    package: String,
    password: String,
) -> Result<backup::Preview, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || backup::preview(&state, &package, &password))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn library_backup_preview_staged(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    token: String,
    password: String,
) -> Result<backup::Preview, String> {
    use tauri_plugin_native_bridge::NativeBridgeExt;
    let staged = app
        .native_bridge()
        .resolve_staged_import_file(&token)
        .await
        .map_err(|e| e.to_string())?;
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = TempImportFileGuard {
            path: std::path::PathBuf::from(staged.path),
            delete_after_import: staged.delete_after_import,
        };
        backup::preview_path(&state, &guard.path, &password)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn emit_backup_restore_outcome(
    app: &tauri::AppHandle,
    runtime: &trusted_sync::SyncRuntime,
    outcome: &library_sync::MergeOutcome,
) {
    let _ = app.emit("library-synced", ());
    if outcome.marks_changed {
        let _ = app.emit("library-marks-synced", ());
    }
    if !outcome.updated_progress.is_empty() {
        let _ = app.emit("reading-progress-synced", &outcome.updated_progress);
    }
    runtime.trigger();
}

#[tauri::command]
async fn library_backup_restore(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    package: String,
    password: String,
    prefer_backup: bool,
) -> Result<usize, String> {
    let state = state.inner().clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        backup::restore_with_outcome(&state, &package, &password, prefer_backup)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_backup_restore_outcome(&app, &runtime, &outcome);
    Ok(outcome.changed)
}

#[tauri::command]
async fn library_backup_restore_staged(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    runtime: State<'_, trusted_sync::SyncRuntime>,
    token: String,
    password: String,
    prefer_backup: bool,
) -> Result<usize, String> {
    use tauri_plugin_native_bridge::NativeBridgeExt;
    let staged = app
        .native_bridge()
        .resolve_staged_import_file(&token)
        .await
        .map_err(|e| e.to_string())?;
    let state = state.inner().clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let guard = TempImportFileGuard {
            path: std::path::PathBuf::from(staged.path),
            delete_after_import: staged.delete_after_import,
        };
        backup::restore_path_with_outcome(&state, &guard.path, &password, prefer_backup)
    })
    .await
    .map_err(|e| e.to_string())??;
    emit_backup_restore_outcome(&app, &runtime, &outcome);
    Ok(outcome.changed)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(any(windows, target_os = "linux"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        opened_files::handle_single_instance(app, &argv, &cwd);
    }));
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_deep_link::init());
    let runtime = trusted_sync::SyncRuntime::default();
    builder
        .manage(runtime.clone())
        .manage(epub::EpubCache::default())
        .manage(pdf::PdfCache::default())
        .manage(opened_files::PendingOpenedFiles::default())
        .manage(reading_links::PendingReadingLink::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_native_bridge::init())
        .setup(move |app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&root)?;
            #[cfg(mobile)]
            {
                use tauri_plugin_native_bridge::NativeBridgeExt;
                // Do not block the iOS/Android main thread inside `setup()`.
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(info) = handle.native_bridge().device_info().await {
                        trusted_sync::set_native_device_info(
                            info.name,
                            info.model,
                            info.os_version,
                        );
                    }
                });
            }
            let state = db::open(root)?;
            app.manage(mcp::McpHandle::restore(
                &state,
                Some(app.handle().clone()),
                runtime.clone(),
            ));
            #[cfg(desktop)]
            let startup_state = state.clone();
            app.manage(state.clone());
            // Create configured windows only after all managed state is registered so
            // fast WebViews (especially on Android) cannot invoke commands like
            // `list_books` before `AppState` is managed.
            for window_config in &app.config().app.windows {
                tauri::WebviewWindowBuilder::from_config(app.handle(), window_config)?.build()?;
            }
            trusted_sync::start_background(app.handle().clone(), state.clone(), runtime);
            connectors::start_background(state);
            #[cfg(desktop)]
            {
                file_associations::ensure_registered_on_startup(
                    app.handle().clone(),
                    startup_state,
                );
                opened_files::capture_startup_args(app.handle());
                reading_links::listen(app.handle())?;
            }
            Ok(())
        })
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::DragDrop(drag_event) = _event {
                use tauri_plugin_native_bridge::NativeBridgeExt;
                match drag_event {
                    tauri::DragDropEvent::Enter { .. } => {
                        let _ = _window.emit("library-drag-state", true);
                    }
                    tauri::DragDropEvent::Leave => {
                        let _ = _window.emit("library-drag-state", false);
                    }
                    tauri::DragDropEvent::Drop { paths, .. } => {
                        let _ = _window.emit("library-drag-state", false);
                        let paths = paths.clone();
                        let window = _window.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let groups = window
                                .app_handle()
                                .native_bridge()
                                .stage_dropped_paths(paths);
                            if !groups.is_empty() {
                                let _ = window.emit("library-paths-dropped", groups);
                            }
                        });
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            list_books,
            import_book,
            import_staged_book,
            open_or_import_book,
            open_or_import_staged_book,
            delete_book,
            update_book,
            book_bytes,
            open_epub,
            read_epub_entry,
            close_epub,
            open_pdf,
            read_pdf_range,
            close_pdf,
            book_cover,
            reveal_book,
            export_book_file,
            export_portable_library,
            save_progress,
            list_excerpts,
            create_excerpt,
            cache_excerpt_chapters,
            update_excerpt,
            delete_excerpt,
            list_bookmarks,
            add_bookmark,
            delete_bookmark,
            list_shelves,
            create_shelf,
            rename_shelf,
            move_shelf,
            delete_shelf,
            move_book_to_shelf,
            add_book_to_shelf,
            remove_book_from_shelf,
            list_tags,
            create_tag,
            set_book_tag,
            record_session,
            list_sessions,
            get_settings,
            save_settings,
            list_custom_fonts,
            import_custom_font,
            read_custom_font_bytes,
            delete_custom_font,
            connector_providers,
            connector_status,
            connector_test,
            connector_discover_targets,
            connector_sync_all,
            connector_pick_directory,
            mcp_start,
            mcp_stop,
            mcp_status,
            mcp_update_config,
            mcp_rotate_token,
            network_library_test,
            network_library_browse,
            network_library_cover,
            network_library_download_book,
            file_associations::default_reader_status,
            file_associations::set_default_reader,
            file_associations::open_system_default_apps,
            opened_files::take_opened_files,
            reading_links::take_reading_link,
            pairing_start,
            pairing_join,
            pairing_nearby,
            pairing_join_peer,
            pairing_scan_qr,
            pairing_status,
            pairing_decide,
            pairing_stop,
            pairing_cancel_join,
            settings_sync_status,
            set_device_name,
            library_history,
            library_history_restore,
            settings_sync_now,
            sync_download_book,
            settings_recovery_export,
            settings_recovery_import,
            library_backup_export,
            library_backup_export_to_file,
            library_backup_preview,
            library_backup_preview_staged,
            library_backup_restore,
            library_backup_restore_staged
        ])
        .build(tauri::generate_context!())
        .expect("error while building Leeef Reader")
        .run(|_app, _event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                opened_files::handle_opened_urls(_app, &urls);
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn configured_windows_defer_creation_until_setup_manages_state() {
        let raw = include_str!("../tauri.conf.json");
        let conf: serde_json::Value =
            serde_json::from_str(raw).expect("tauri.conf.json should be valid JSON");
        let windows = conf["app"]["windows"]
            .as_array()
            .expect("tauri.conf.json should define app.windows");
        assert!(
            !windows.is_empty(),
            "tauri.conf.json should define at least one window"
        );
        for window in windows {
            assert_eq!(
                window.get("create").and_then(serde_json::Value::as_bool),
                Some(false),
                "configured windows must set create=false so setup() manages AppState before WebView creation"
            );
        }
    }
}
