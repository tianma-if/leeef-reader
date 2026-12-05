use tauri::{command, AppHandle, Runtime};

use crate::models::{
    CaptureWebviewRegionRequest, CoverProgressRequest, ProbeReadyResponse, SaveTextFileRequest,
    SaveTextFileResponse, ScreenBrightnessState, SetScreenBrightnessRequest, SetSystemBarsRequest,
};
use crate::{NativeBridgeExt, Result};

#[command]
pub(crate) async fn capture_webview_region<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    payload: CaptureWebviewRegionRequest,
) -> Result<tauri::ipc::Response> {
    let bytes = app
        .native_bridge()
        .capture_webview_region(&window, payload)
        .await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[command]
pub(crate) async fn set_cover_progress<R: Runtime>(
    app: AppHandle<R>,
    payload: CoverProgressRequest,
) -> Result<()> {
    app.native_bridge().set_cover_progress(payload).await
}

#[command]
pub(crate) async fn uncover_webview<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().uncover_webview().await
}

#[command]
pub(crate) async fn probe_webview_ready<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ProbeReadyResponse> {
    app.native_bridge().probe_webview_ready().await
}

#[command]
pub(crate) async fn pick_books<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Vec<crate::models::PickedBook>> {
    #[cfg(desktop)]
    {
        app.native_bridge().pick_books().await
    }
    #[cfg(mobile)]
    {
        app.native_bridge().pick_books()
    }
}

#[command]
pub(crate) async fn pick_book_folder<R: Runtime>(
    app: AppHandle<R>,
) -> Result<crate::models::PickedBookFolder> {
    #[cfg(desktop)]
    {
        app.native_bridge().pick_book_folder().await
    }
    #[cfg(mobile)]
    {
        app.native_bridge().pick_book_folder().await
    }
}

#[command]
pub(crate) async fn read_staged_import_file<R: Runtime>(
    app: AppHandle<R>,
    token: String,
) -> Result<tauri::ipc::Response> {
    let bytes = app.native_bridge().read_staged_import_file(&token)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[command]
pub(crate) async fn save_text_file<R: Runtime>(
    app: AppHandle<R>,
    payload: SaveTextFileRequest,
) -> Result<SaveTextFileResponse> {
    #[cfg(desktop)]
    {
        app.native_bridge().save_text_file(payload).await
    }
    #[cfg(mobile)]
    {
        app.native_bridge().save_text_file(payload)
    }
}

#[command]
pub(crate) async fn check_mobile_update<R: Runtime>(
    app: AppHandle<R>,
) -> Result<crate::models::MobileUpdateStatus> {
    app.native_bridge().check_mobile_update()
}

#[command]
pub(crate) async fn start_mobile_update<R: Runtime>(
    app: AppHandle<R>,
) -> Result<crate::models::MobileUpdateStatus> {
    app.native_bridge().start_mobile_update()
}

#[command]
pub(crate) async fn complete_mobile_update<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().complete_mobile_update()
}

#[command]
pub(crate) async fn open_mobile_store<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().open_mobile_store()
}

#[command]
pub(crate) async fn set_system_bars<R: Runtime>(
    app: AppHandle<R>,
    payload: SetSystemBarsRequest,
) -> Result<()> {
    app.native_bridge().set_system_bars(payload)
}

#[command]
pub(crate) async fn get_screen_brightness<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ScreenBrightnessState> {
    app.native_bridge().get_screen_brightness()
}

#[command]
pub(crate) async fn set_screen_brightness<R: Runtime>(
    app: AppHandle<R>,
    payload: SetScreenBrightnessRequest,
) -> Result<()> {
    app.native_bridge().set_screen_brightness(payload)
}
