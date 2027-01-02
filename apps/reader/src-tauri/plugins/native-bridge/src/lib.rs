use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

mod commands;
mod dictionary;
mod error;
mod models;

pub use error::{Error, Result};
pub use models::*;

#[cfg(desktop)]
mod desktop;
#[cfg(mobile)]
mod mobile;

#[cfg(desktop)]
pub use desktop::is_supported_book_path;
#[cfg(desktop)]
use desktop::NativeBridge;
#[cfg(mobile)]
use mobile::NativeBridge;
#[cfg(target_os = "android")]
pub use mobile::{PairingLink, PairingNetworks};

pub trait NativeBridgeExt<R: Runtime> {
    fn native_bridge(&self) -> &NativeBridge<R>;
}

impl<R: Runtime, T: Manager<R>> NativeBridgeExt<R> for T {
    fn native_bridge(&self) -> &NativeBridge<R> {
        self.state::<NativeBridge<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("native-bridge")
        .invoke_handler(tauri::generate_handler![
            commands::capture_webview_region,
            commands::set_cover_progress,
            commands::uncover_webview,
            commands::probe_webview_ready,
            commands::pick_books,
            commands::pick_backup_file,
            commands::pick_book_folder,
            commands::read_staged_import_file,
            commands::save_text_file,
            commands::check_mobile_update,
            commands::start_mobile_update,
            commands::complete_mobile_update,
            commands::open_mobile_store,
            commands::set_system_bars,
            commands::get_screen_brightness,
            commands::set_screen_brightness,
            commands::register_listener,
            commands::remove_listener,
            commands::tts_list_voices,
            commands::tts_speak,
            commands::tts_pause,
            commands::tts_resume,
            commands::tts_stop,
            commands::tts_update_metadata,
            commands::set_volume_key_paging,
            commands::lookup_external_dictionary
        ])
        .setup(|app, api| {
            #[cfg(mobile)]
            let native_bridge = mobile::init(app, api)?;
            #[cfg(desktop)]
            let native_bridge = desktop::init(app, api)?;
            app.manage(native_bridge);
            Ok(())
        })
        .build()
}
