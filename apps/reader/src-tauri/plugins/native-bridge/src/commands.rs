use tauri::{command, AppHandle, Runtime};

use crate::models::{
    CaptureWebviewRegionRequest, CoverProgressRequest, LookupExternalDictionaryRequest,
    LookupExternalDictionaryResponse, ProbeReadyResponse, SaveTextFileRequest,
    SaveTextFileResponse, ScreenBrightnessState, SetScreenBrightnessRequest, SetSystemBarsRequest,
    SetVolumeKeyPagingRequest, TtsMetadataRequest, TtsSpeakRequest, TtsVoicesResponse,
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
    payload: Option<crate::models::PickDialogOptions>,
) -> Result<Vec<crate::models::PickedFolderFile>> {
    app.native_bridge().pick_books(payload).await
}

#[command]
pub(crate) async fn pick_backup_file<R: Runtime>(
    app: AppHandle<R>,
    payload: Option<crate::models::PickDialogOptions>,
) -> Result<crate::models::PickSingleFileResponse> {
    app.native_bridge().pick_backup_file(payload).await
}

#[command]
pub(crate) async fn pick_book_folder<R: Runtime>(
    app: AppHandle<R>,
    payload: Option<crate::models::PickDialogOptions>,
) -> Result<crate::models::PickedBookFolder> {
    app.native_bridge().pick_book_folder(payload).await
}

#[command]
pub(crate) async fn read_staged_import_file<R: Runtime>(
    app: AppHandle<R>,
    token: String,
) -> Result<tauri::ipc::Response> {
    let bytes = app.native_bridge().read_staged_import_file(&token).await?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[command]
pub(crate) async fn save_text_file<R: Runtime>(
    app: AppHandle<R>,
    payload: SaveTextFileRequest,
) -> Result<SaveTextFileResponse> {
    app.native_bridge().save_text_file(payload).await
}

#[command]
pub(crate) async fn check_mobile_update<R: Runtime>(
    app: AppHandle<R>,
) -> Result<crate::models::MobileUpdateStatus> {
    app.native_bridge().check_mobile_update().await
}

#[command]
pub(crate) async fn start_mobile_update<R: Runtime>(
    app: AppHandle<R>,
) -> Result<crate::models::MobileUpdateStatus> {
    app.native_bridge().start_mobile_update().await
}

#[command]
pub(crate) async fn complete_mobile_update<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().complete_mobile_update().await
}

#[command]
pub(crate) async fn open_mobile_store<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().open_mobile_store().await
}

#[command]
pub(crate) async fn set_system_bars<R: Runtime>(
    app: AppHandle<R>,
    payload: SetSystemBarsRequest,
) -> Result<()> {
    app.native_bridge().set_system_bars(payload).await
}

#[command]
pub(crate) async fn get_screen_brightness<R: Runtime>(
    app: AppHandle<R>,
) -> Result<ScreenBrightnessState> {
    app.native_bridge().get_screen_brightness().await
}

#[command]
pub(crate) async fn set_screen_brightness<R: Runtime>(
    app: AppHandle<R>,
    payload: SetScreenBrightnessRequest,
) -> Result<()> {
    app.native_bridge().set_screen_brightness(payload).await
}

#[command]
pub(crate) async fn register_listener<R: Runtime>(
    app: AppHandle<R>,
    event: String,
    handler: tauri::ipc::Channel<serde_json::Value>,
) -> Result<()> {
    app.native_bridge().register_listener(event, handler).await
}

#[command]
pub(crate) async fn remove_listener<R: Runtime>(
    app: AppHandle<R>,
    event: String,
    channel_id: u64,
) -> Result<()> {
    app.native_bridge().remove_listener(event, channel_id).await
}

#[command]
pub(crate) async fn tts_list_voices<R: Runtime>(app: AppHandle<R>) -> Result<TtsVoicesResponse> {
    app.native_bridge().tts_list_voices().await
}

#[command]
pub(crate) async fn tts_speak<R: Runtime>(
    app: AppHandle<R>,
    payload: TtsSpeakRequest,
) -> Result<()> {
    app.native_bridge().tts_speak(payload).await
}

#[command]
pub(crate) async fn tts_pause<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().tts_pause().await
}

#[command]
pub(crate) async fn tts_resume<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().tts_resume().await
}

#[command]
pub(crate) async fn tts_stop<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    app.native_bridge().tts_stop().await
}

#[command]
pub(crate) async fn tts_update_metadata<R: Runtime>(
    app: AppHandle<R>,
    payload: TtsMetadataRequest,
) -> Result<()> {
    app.native_bridge().tts_update_metadata(payload).await
}

#[command]
pub(crate) async fn set_volume_key_paging<R: Runtime>(
    app: AppHandle<R>,
    payload: SetVolumeKeyPagingRequest,
) -> Result<()> {
    app.native_bridge().set_volume_key_paging(payload).await
}

#[command]
pub(crate) async fn lookup_external_dictionary<R: Runtime>(
    app: AppHandle<R>,
    payload: LookupExternalDictionaryRequest,
) -> Result<LookupExternalDictionaryResponse> {
    app.native_bridge().lookup_external_dictionary(payload).await
}
