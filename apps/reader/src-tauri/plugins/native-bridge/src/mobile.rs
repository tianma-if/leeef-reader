use serde::de::DeserializeOwned;
use tauri::{
    plugin::{PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::models::{
    CaptureWebviewRegionRequest, CaptureWebviewRegionResponse, CoverProgressRequest,
    LookupExternalDictionaryRequest, LookupExternalDictionaryResponse, PickSingleFileResponse,
    ProbeReadyResponse, SaveStagedFileRequest, SaveTextFileRequest, SaveTextFileResponse,
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_native_bridge);

pub fn init<R: Runtime, C: DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> crate::Result<NativeBridge<R>> {
    #[cfg(target_os = "android")]
    let handle = api.register_android_plugin("dev.leeef.native_bridge", "NativeBridgePlugin")?;
    #[cfg(target_os = "ios")]
    let handle = api.register_ios_plugin(init_plugin_native_bridge)?;
    Ok(NativeBridge(handle))
}

pub struct NativeBridge<R: Runtime>(PluginHandle<R>);

#[cfg(target_os = "android")]
#[derive(Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingLink {
    pub handle: u64,
    pub address: std::net::Ipv4Addr,
    pub prefix_length: u8,
}

#[cfg(target_os = "android")]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingNetworks {
    pub links: Vec<PairingLink>,
    pub vpn_active: bool,
}

impl<R: Runtime> NativeBridge<R> {
    pub async fn device_info(&self) -> crate::Result<crate::models::NativeDeviceInfo> {
        Ok(self.0.run_mobile_plugin_async("device_info", ()).await?)
    }

    pub async fn scan_pairing_qr(&self) -> crate::Result<Option<String>> {
        #[derive(serde::Deserialize)]
        struct ScannedQr {
            text: Option<String>,
        }
        let result: ScannedQr = self
            .0
            .run_mobile_plugin_async("scan_pairing_qr", ())
            .await?;
        Ok(result.text)
    }

    #[cfg(target_os = "ios")]
    pub async fn browse_pairing_devices<T: DeserializeOwned>(&self) -> crate::Result<T> {
        Ok(self
            .0
            .run_mobile_plugin_async("browse_pairing_devices", ())
            .await?)
    }

    #[cfg(target_os = "android")]
    pub async fn pairing_networks(&self) -> crate::Result<PairingNetworks> {
        Ok(self
            .0
            .run_mobile_plugin_async("pairing_networks", ())
            .await?)
    }

    pub async fn capture_webview_region(
        &self,
        _window: &tauri::WebviewWindow<R>,
        payload: CaptureWebviewRegionRequest,
    ) -> crate::Result<Vec<u8>> {
        use base64::Engine as _;
        let response: CaptureWebviewRegionResponse = self
            .0
            .run_mobile_plugin_async("capture_webview_region", payload)
            .await?;
        if response.data.is_empty() {
            return Ok(Vec::new());
        }
        base64::engine::general_purpose::STANDARD
            .decode(response.data)
            .map_err(|e| crate::Error::NativeBridgeError(format!("invalid capture payload: {e}")))
    }

    pub async fn set_cover_progress(&self, payload: CoverProgressRequest) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("set_cover_progress", payload)
            .await?;
        Ok(())
    }

    pub async fn uncover_webview(&self) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("uncover_webview", ())
            .await?;
        Ok(())
    }

    pub async fn probe_webview_ready(&self) -> crate::Result<ProbeReadyResponse> {
        Ok(self
            .0
            .run_mobile_plugin_async("probe_webview_ready", ())
            .await?)
    }

    pub async fn pick_books(
        &self,
        _options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<Vec<crate::models::PickedFolderFile>> {
        let response: crate::models::PickBooksResponse = self
            .0
            .run_mobile_plugin_async("pick_books", ())
            .await?;
        Ok(response.files)
    }

    pub async fn pick_backup_file(
        &self,
        _options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<PickSingleFileResponse> {
        Ok(self
            .0
            .run_mobile_plugin_async("pick_backup_file", ())
            .await?)
    }

    pub async fn pick_book_folder(
        &self,
        _options: Option<crate::models::PickDialogOptions>,
    ) -> crate::Result<crate::models::PickedBookFolder> {
        Ok(self.0.run_mobile_plugin_async("pick_book_folder", ()).await?)
    }

    #[cfg(target_os = "android")]
    pub async fn take_opened_files(&self) -> crate::Result<Vec<crate::models::PickedFolderFile>> {
        let response: crate::models::PickBooksResponse = self
            .0
            .run_mobile_plugin_async("take_opened_files", ())
            .await?;
        Ok(response.files)
    }

    pub async fn resolve_staged_import_file(
        &self,
        token: &str,
    ) -> crate::Result<crate::models::StagedImportFilePath> {
        Ok(self
            .0
            .run_mobile_plugin_async(
                "resolve_staged_import_file",
                crate::models::ReadStagedFileRequest {
                    token: token.to_string(),
                },
            )
            .await?)
    }

    pub async fn read_staged_import_file(&self, token: &str) -> crate::Result<Vec<u8>> {
        use base64::Engine as _;
        let response: crate::models::ReadStagedFileResponse = self
            .0
            .run_mobile_plugin_async(
                "read_staged_import_file",
                crate::models::ReadStagedFileRequest {
                    token: token.to_string(),
                },
            )
            .await?;
        base64::engine::general_purpose::STANDARD
            .decode(response.data)
            .map_err(|e| crate::Error::NativeBridgeError(format!("读取导入文件失败：{e}")))
    }

    pub async fn save_text_file(
        &self,
        payload: SaveTextFileRequest,
    ) -> crate::Result<SaveTextFileResponse> {
        Ok(self
            .0
            .run_mobile_plugin_async("save_text_file", payload)
            .await?)
    }

    pub async fn save_staged_file(
        &self,
        payload: SaveStagedFileRequest,
    ) -> crate::Result<SaveTextFileResponse> {
        Ok(self
            .0
            .run_mobile_plugin_async("save_staged_file", payload)
            .await?)
    }

    pub async fn check_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Ok(self
            .0
            .run_mobile_plugin_async("check_mobile_update", ())
            .await?)
    }

    pub async fn start_mobile_update(&self) -> crate::Result<crate::models::MobileUpdateStatus> {
        Ok(self
            .0
            .run_mobile_plugin_async("start_mobile_update", ())
            .await?)
    }

    pub async fn complete_mobile_update(&self) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("complete_mobile_update", ())
            .await?;
        Ok(())
    }

    pub async fn open_mobile_store(&self) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("open_mobile_store", ())
            .await?;
        Ok(())
    }

    pub async fn set_system_bars(
        &self,
        payload: crate::models::SetSystemBarsRequest,
    ) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("set_system_bars", payload)
            .await?;
        Ok(())
    }

    pub async fn get_screen_brightness(
        &self,
    ) -> crate::Result<crate::models::ScreenBrightnessState> {
        Ok(self
            .0
            .run_mobile_plugin_async("get_screen_brightness", ())
            .await?)
    }

    pub async fn set_screen_brightness(
        &self,
        payload: crate::models::SetScreenBrightnessRequest,
    ) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("set_screen_brightness", payload)
            .await?;
        Ok(())
    }

    pub async fn register_listener(
        &self,
        event: String,
        handler: tauri::ipc::Channel<serde_json::Value>,
    ) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>(
                "registerListener",
                crate::models::RegisterListenerPayload { event, handler },
            )
            .await?;
        Ok(())
    }

    pub async fn remove_listener(&self, event: String, channel_id: u64) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>(
                "removeListener",
                crate::models::RemoveListenerPayload { event, channel_id },
            )
            .await?;
        Ok(())
    }

    pub async fn tts_list_voices(&self) -> crate::Result<crate::models::TtsVoicesResponse> {
        Ok(self.0.run_mobile_plugin_async("tts_list_voices", ()).await?)
    }

    pub async fn tts_speak(&self, payload: crate::models::TtsSpeakRequest) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("tts_speak", payload)
            .await?;
        Ok(())
    }

    pub async fn tts_pause(&self) -> crate::Result<()> {
        self.0.run_mobile_plugin_async::<()>("tts_pause", ()).await?;
        Ok(())
    }

    pub async fn tts_resume(&self) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("tts_resume", ())
            .await?;
        Ok(())
    }

    pub async fn tts_stop(&self) -> crate::Result<()> {
        self.0.run_mobile_plugin_async::<()>("tts_stop", ()).await?;
        Ok(())
    }

    pub async fn tts_update_metadata(
        &self,
        payload: crate::models::TtsMetadataRequest,
    ) -> crate::Result<()> {
        self.0
            .run_mobile_plugin_async::<()>("tts_update_metadata", payload)
            .await?;
        Ok(())
    }

    pub async fn set_volume_key_paging(
        &self,
        payload: crate::models::SetVolumeKeyPagingRequest,
    ) -> crate::Result<()> {
        #[cfg(target_os = "android")]
        {
            self.0
                .run_mobile_plugin_async::<()>("set_volume_key_paging", payload)
                .await?;
        }
        #[cfg(not(target_os = "android"))]
        let _ = payload;
        Ok(())
    }

    pub async fn lookup_external_dictionary(
        &self,
        payload: LookupExternalDictionaryRequest,
    ) -> crate::Result<LookupExternalDictionaryResponse> {
        let word = crate::dictionary::normalize_lookup_word(&payload.word)?;
        let mode = payload
            .mode
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        let url_template = payload
            .url_template
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string);
        if mode.as_deref() == Some("url") {
            crate::dictionary::build_dictionary_url(&word, url_template.as_deref())?;
        }
        Ok(self
            .0
            .run_mobile_plugin_async(
                "lookup_external_dictionary",
                LookupExternalDictionaryRequest {
                    word,
                    mode,
                    url_template,
                },
            )
            .await?)
    }
}
