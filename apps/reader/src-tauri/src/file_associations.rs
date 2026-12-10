use serde::Serialize;

use crate::db::{self, AppState};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FormatAssociationStatus {
    pub format: &'static str,
    pub extensions: &'static [&'static str],
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DefaultReaderStatus {
    pub supported: bool,
    pub platform: &'static str,
    pub all_default: bool,
    pub default_count: usize,
    pub total_count: usize,
    pub formats: Vec<FormatAssociationStatus>,
    pub open_with_only_formats: &'static [&'static str],
    pub can_open_system_settings: bool,
    pub needs_system_settings_confirmation: bool,
}

pub const OPEN_WITH_ONLY_FORMATS: &[&str] = &["PDF", "TXT"];
#[cfg(any(desktop, test))]
const AUTO_REGISTER_KV_KEY: &str = "default_reader_auto_registered_v1";

#[cfg(desktop)]
struct PrimaryFormatSpec {
    format: &'static str,
    extensions: &'static [&'static str],
    #[cfg_attr(not(any(target_os = "linux", windows)), allow(dead_code))]
    mime_type: &'static str,
    #[cfg_attr(not(windows), allow(dead_code))]
    description: &'static str,
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    known_utis: &'static [&'static str],
}

#[cfg(desktop)]
const PRIMARY_FORMATS: &[PrimaryFormatSpec] = &[
    PrimaryFormatSpec {
        format: "EPUB",
        extensions: &["epub"],
        mime_type: "application/epub+zip",
        description: "EPUB E-Book",
        known_utis: &["org.idpf.epub-container"],
    },
    PrimaryFormatSpec {
        format: "MOBI",
        extensions: &["mobi"],
        mime_type: "application/x-mobipocket-ebook",
        description: "MOBI E-Book",
        known_utis: &["org.mobipocket.mobi"],
    },
    PrimaryFormatSpec {
        format: "AZW3",
        extensions: &["azw3", "azw"],
        mime_type: "application/vnd.amazon.ebook",
        description: "Kindle E-Book",
        known_utis: &["com.amazon.azw", "com.amazon.azw3"],
    },
    PrimaryFormatSpec {
        format: "FB2",
        extensions: &["fb2"],
        mime_type: "application/x-fictionbook+xml",
        description: "FictionBook E-Book",
        known_utis: &[
            "org.fictionbook.fb2",
            "com.readest.fb2",
            "ru.gribuser.fb2",
        ],
    },
];

#[cfg(windows)]
const OPEN_WITH_ONLY_SPECS: &[(&str, &str, &str)] = &[
    ("pdf", "application/pdf", "PDF Document"),
    ("txt", "text/plain", "Plain Text Document"),
];

impl DefaultReaderStatus {
    #[cfg_attr(desktop, allow(dead_code))]
    fn unsupported() -> Self {
        Self {
            supported: false,
            platform: std::env::consts::OS,
            all_default: false,
            default_count: 0,
            total_count: 0,
            formats: Vec::new(),
            open_with_only_formats: OPEN_WITH_ONLY_FORMATS,
            can_open_system_settings: false,
            needs_system_settings_confirmation: false,
        }
    }

    #[cfg(desktop)]
    fn from_formats(
        supported: bool,
        formats: Vec<FormatAssociationStatus>,
        can_open_system_settings: bool,
    ) -> Self {
        let total_count = formats.len();
        let default_count = formats.iter().filter(|item| item.is_default).count();
        Self {
            supported,
            platform: std::env::consts::OS,
            all_default: supported && total_count > 0 && default_count == total_count,
            default_count,
            total_count,
            formats,
            open_with_only_formats: OPEN_WITH_ONLY_FORMATS,
            can_open_system_settings,
            needs_system_settings_confirmation: false,
        }
    }
}

#[cfg(any(desktop, test))]
fn should_auto_register_defaults(state: &AppState) -> bool {
    matches!(db::kv_get(state, AUTO_REGISTER_KV_KEY), Ok(None))
}

#[cfg(any(desktop, test))]
fn mark_auto_registered(state: &AppState) {
    let _ = db::kv_set(state, AUTO_REGISTER_KV_KEY, "1");
}

#[cfg(any(desktop, test))]
fn run_auto_register_once<F>(state: &AppState, apply: F) -> Option<DefaultReaderStatus>
where
    F: FnOnce() -> Result<DefaultReaderStatus, String>,
{
    if !should_auto_register_defaults(state) {
        return None;
    }
    let status = apply().ok()?;
    mark_auto_registered(state);
    Some(status)
}

#[cfg(desktop)]
pub fn ensure_registered_on_startup(app: tauri::AppHandle, state: AppState) {
    use tauri::Emitter;

    let bundle_id = app.config().identifier.clone();
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        macos::register_current_app_bundle();
        #[cfg(windows)]
        let _ = windows_impl::register_open_with_and_capabilities();

        if let Some(status) =
            run_auto_register_once(&state, || apply_desktop_defaults(&bundle_id))
        {
            let _ = app.emit("default-reader-updated", &status);
        }
    });
}

#[tauri::command]
pub async fn default_reader_status(app: tauri::AppHandle) -> Result<DefaultReaderStatus, String> {
    #[cfg(desktop)]
    {
        let bundle_id = app.config().identifier.clone();
        tauri::async_runtime::spawn_blocking(move || query_desktop_status(&bundle_id))
            .await
            .map_err(|error| error.to_string())?
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Ok(DefaultReaderStatus::unsupported())
    }
}

#[tauri::command]
pub async fn set_default_reader(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<DefaultReaderStatus, String> {
    #[cfg(desktop)]
    {
        let bundle_id = app.config().identifier.clone();
        let state = state.inner().clone();
        tauri::async_runtime::spawn_blocking(move || {
            let status = apply_desktop_defaults(&bundle_id)?;
            mark_auto_registered(&state);
            Ok(status)
        })
        .await
        .map_err(|error| error.to_string())?
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, state);
        Err("当前平台不支持设置系统默认阅读器".into())
    }
}

#[tauri::command]
pub fn open_system_default_apps(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url("ms-settings:defaultapps", None::<&str>)
            .map_err(|error| error.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("当前平台无需跳转系统默认应用设置页".into())
    }
}

#[cfg(target_os = "macos")]
fn query_desktop_status(bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    Ok(macos::query_status(bundle_id))
}

#[cfg(target_os = "macos")]
fn apply_desktop_defaults(bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    macos::set_defaults(bundle_id)
}

#[cfg(windows)]
fn query_desktop_status(_bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    Ok(windows_impl::query_status())
}

#[cfg(windows)]
fn apply_desktop_defaults(_bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    windows_impl::set_defaults()
}

#[cfg(target_os = "linux")]
fn query_desktop_status(_bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    Ok(linux_impl::query_status())
}

#[cfg(target_os = "linux")]
fn apply_desktop_defaults(_bundle_id: &str) -> Result<DefaultReaderStatus, String> {
    linux_impl::set_defaults()
}

#[cfg(target_os = "macos")]
mod macos {
    use std::collections::BTreeSet;
    use std::ffi::c_void;
    use std::os::unix::ffi::OsStrExt;
    use std::path::{Path, PathBuf};

    use super::{DefaultReaderStatus, FormatAssociationStatus, PRIMARY_FORMATS};

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type CFURLRef = *const c_void;
    type CFArrayRef = *const c_void;
    type CFAllocatorRef = *const c_void;
    type CFIndex = isize;
    type CFStringEncoding = u32;
    type Boolean = u8;
    type OSStatus = i32;
    type LSRolesMask = u32;

    const K_CF_STRING_ENCODING_UTF8: CFStringEncoding = 0x0800_0100;
    const K_LS_ROLES_VIEWER: LSRolesMask = 0x0000_0002;
    const K_LS_ROLES_ALL: LSRolesMask = 0xFFFF_FFFF;
    const K_LS_APPLICATION_NOT_FOUND_ERR: OSStatus = -10814;
    const UT_TAG_CLASS_FILENAME_EXTENSION: &str = "public.filename-extension";

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFStringCreateWithBytes(
            alloc: CFAllocatorRef,
            bytes: *const u8,
            num_bytes: CFIndex,
            encoding: CFStringEncoding,
            is_external_representation: Boolean,
        ) -> CFStringRef;
        fn CFStringGetLength(the_string: CFStringRef) -> CFIndex;
        fn CFStringGetMaximumSizeForEncoding(
            length: CFIndex,
            encoding: CFStringEncoding,
        ) -> CFIndex;
        fn CFStringGetCString(
            the_string: CFStringRef,
            buffer: *mut u8,
            buffer_size: CFIndex,
            encoding: CFStringEncoding,
        ) -> Boolean;
        fn CFURLCreateFromFileSystemRepresentation(
            allocator: CFAllocatorRef,
            buffer: *const u8,
            buf_len: CFIndex,
            is_directory: Boolean,
        ) -> CFURLRef;
        fn CFArrayGetCount(the_array: CFArrayRef) -> CFIndex;
        fn CFArrayGetValueAtIndex(the_array: CFArrayRef, idx: CFIndex) -> *const c_void;
        fn CFRelease(cf: CFTypeRef);
    }

    #[link(name = "CoreServices", kind = "framework")]
    extern "C" {
        fn UTTypeCreatePreferredIdentifierForTag(
            in_tag_class: CFStringRef,
            in_tag: CFStringRef,
            in_conforming_to_uti: CFStringRef,
        ) -> CFStringRef;
        fn UTTypeCreateAllIdentifiersForTag(
            in_tag_class: CFStringRef,
            in_tag: CFStringRef,
            in_conforming_to_uti: CFStringRef,
        ) -> CFArrayRef;
        fn LSCopyDefaultRoleHandlerForContentType(
            in_content_type: CFStringRef,
            in_role: LSRolesMask,
        ) -> CFStringRef;
        fn LSSetDefaultRoleHandlerForContentType(
            in_content_type: CFStringRef,
            in_role: LSRolesMask,
            in_handler_bundle_id: CFStringRef,
        ) -> OSStatus;
        fn LSRegisterURL(in_url: CFURLRef, in_update: Boolean) -> OSStatus;
    }

    struct CfString(CFStringRef);

    impl CfString {
        fn new(value: &str) -> Option<Self> {
            let ptr = unsafe {
                CFStringCreateWithBytes(
                    std::ptr::null(),
                    value.as_ptr(),
                    value.len() as CFIndex,
                    K_CF_STRING_ENCODING_UTF8,
                    0,
                )
            };
            (!ptr.is_null()).then_some(Self(ptr))
        }

        fn as_ref(&self) -> CFStringRef {
            self.0
        }
    }

    impl Drop for CfString {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CFRelease(self.0) };
            }
        }
    }

    unsafe fn cf_string_to_rust(cf_str: CFStringRef) -> Option<String> {
        if cf_str.is_null() {
            return None;
        }
        let len = unsafe { CFStringGetLength(cf_str) };
        if len < 0 {
            return None;
        }
        let max_bytes =
            unsafe { CFStringGetMaximumSizeForEncoding(len, K_CF_STRING_ENCODING_UTF8) };
        let capacity = (max_bytes.max(0) as usize).saturating_add(1);
        let mut buf = vec![0u8; capacity];
        let ok = unsafe {
            CFStringGetCString(
                cf_str,
                buf.as_mut_ptr(),
                capacity as CFIndex,
                K_CF_STRING_ENCODING_UTF8,
            )
        };
        if ok == 0 {
            return None;
        }
        let nul_pos = buf.iter().position(|&byte| byte == 0).unwrap_or(buf.len());
        String::from_utf8(buf[..nul_pos].to_vec()).ok()
    }

    fn enclosing_app_bundle(exe_path: &Path) -> Option<PathBuf> {
        exe_path
            .ancestors()
            .find(|ancestor| {
                ancestor
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("app"))
            })
            .map(Path::to_path_buf)
    }

    pub fn register_current_app_bundle() {
        let Ok(exe) = std::env::current_exe() else {
            return;
        };
        let Some(bundle) = enclosing_app_bundle(&exe) else {
            return;
        };
        let raw = bundle.as_os_str().as_bytes();
        let url = unsafe {
            CFURLCreateFromFileSystemRepresentation(
                std::ptr::null(),
                raw.as_ptr(),
                raw.len() as CFIndex,
                1,
            )
        };
        if !url.is_null() {
            let _ = unsafe { LSRegisterURL(url, 1) };
            unsafe { CFRelease(url) };
        }
    }

    fn preferred_uti_for_extension(ext: &str) -> Option<String> {
        let tag_class = CfString::new(UT_TAG_CLASS_FILENAME_EXTENSION)?;
        let tag = CfString::new(ext)?;
        let raw = unsafe {
            UTTypeCreatePreferredIdentifierForTag(
                tag_class.as_ref(),
                tag.as_ref(),
                std::ptr::null(),
            )
        };
        if raw.is_null() {
            return None;
        }
        let result = unsafe { cf_string_to_rust(raw) };
        unsafe { CFRelease(raw) };
        result.filter(|value| !value.is_empty())
    }

    fn all_utis_for_extension(ext: &str) -> Vec<String> {
        let (Some(tag_class), Some(tag)) = (
            CfString::new(UT_TAG_CLASS_FILENAME_EXTENSION),
            CfString::new(ext),
        ) else {
            return Vec::new();
        };
        let arr = unsafe {
            UTTypeCreateAllIdentifiersForTag(tag_class.as_ref(), tag.as_ref(), std::ptr::null())
        };
        if arr.is_null() {
            return Vec::new();
        }
        let count = unsafe { CFArrayGetCount(arr) };
        let mut out = Vec::new();
        for idx in 0..count {
            let item = unsafe { CFArrayGetValueAtIndex(arr, idx) };
            if let Some(uti) = unsafe { cf_string_to_rust(item) }.filter(|s| !s.is_empty()) {
                out.push(uti);
            }
        }
        unsafe { CFRelease(arr) };
        out
    }

    fn default_handler_for_uti(uti: &str) -> Option<String> {
        let uti_cf = CfString::new(uti)?;
        for role in [K_LS_ROLES_ALL, K_LS_ROLES_VIEWER] {
            let raw = unsafe { LSCopyDefaultRoleHandlerForContentType(uti_cf.as_ref(), role) };
            if !raw.is_null() {
                let value = unsafe { cf_string_to_rust(raw) };
                unsafe { CFRelease(raw) };
                if let Some(handler) = value.filter(|s| !s.is_empty()) {
                    return Some(handler);
                }
            }
        }
        None
    }

    fn is_extension_default_for_bundle(
        ext: &str,
        fallback_utis: &[&str],
        bundle_id: &str,
    ) -> bool {
        let primary_uti = preferred_uti_for_extension(ext)
            .filter(|uti| !uti.starts_with("dyn."))
            .or_else(|| fallback_utis.first().map(|s| (*s).to_string()))
            .or_else(|| preferred_uti_for_extension(ext));
        let Some(uti) = primary_uti else {
            return false;
        };
        default_handler_for_uti(&uti)
            .is_some_and(|handler| handler.eq_ignore_ascii_case(bundle_id))
    }

    pub fn query_status(bundle_id: &str) -> DefaultReaderStatus {
        let formats = PRIMARY_FORMATS
            .iter()
            .map(|spec| {
                let is_default = spec
                    .extensions
                    .iter()
                    .all(|ext| is_extension_default_for_bundle(ext, spec.known_utis, bundle_id));
                FormatAssociationStatus {
                    format: spec.format,
                    extensions: spec.extensions,
                    is_default,
                }
            })
            .collect();
        DefaultReaderStatus::from_formats(true, formats, false)
    }

    pub fn set_defaults(bundle_id: &str) -> Result<DefaultReaderStatus, String> {
        register_current_app_bundle();
        let bundle_cf = CfString::new(bundle_id).ok_or("无效的应用 Bundle Identifier")?;

        let mut target_utis = BTreeSet::new();
        for spec in PRIMARY_FORMATS {
            for &uti in spec.known_utis {
                target_utis.insert(uti.to_string());
            }
            for &ext in spec.extensions {
                if let Some(preferred) = preferred_uti_for_extension(ext) {
                    target_utis.insert(preferred);
                }
                for discovered in all_utis_for_extension(ext) {
                    target_utis.insert(discovered);
                }
            }
        }

        let mut succeeded_any = false;
        let mut saw_app_not_found = false;
        let mut last_err: OSStatus = 0;

        for uti in &target_utis {
            let Some(uti_cf) = CfString::new(uti) else {
                continue;
            };
            let mut status = unsafe {
                LSSetDefaultRoleHandlerForContentType(
                    uti_cf.as_ref(),
                    K_LS_ROLES_ALL,
                    bundle_cf.as_ref(),
                )
            };
            if status != 0 {
                status = unsafe {
                    LSSetDefaultRoleHandlerForContentType(
                        uti_cf.as_ref(),
                        K_LS_ROLES_VIEWER,
                        bundle_cf.as_ref(),
                    )
                };
            }
            if status == 0 {
                succeeded_any = true;
            } else {
                last_err = status;
                if status == K_LS_APPLICATION_NOT_FOUND_ERR {
                    saw_app_not_found = true;
                }
            }
        }

        if !succeeded_any {
            if saw_app_not_found {
                return Err(
                    "未找到已安装的 Leeef Reader 应用包，请先将应用安装到「应用程序」目录后再设为默认阅读器"
                        .into(),
                );
            }
            return Err(format!("设置默认阅读器失败（LaunchServices 错误码 {last_err}）"));
        }

        Ok(query_status(bundle_id))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn detects_enclosing_macos_app_bundle_path() {
            let exe = Path::new("/Applications/Leeef Reader.app/Contents/MacOS/leeef_reader");
            assert_eq!(
                enclosing_app_bundle(exe),
                Some(PathBuf::from("/Applications/Leeef Reader.app"))
            );
            let dev_exe = Path::new("/Users/dev/leeef-reader/target/debug/leeef_reader");
            assert_eq!(enclosing_app_bundle(dev_exe), None);
        }

        #[test]
        fn queries_status_for_all_four_primary_ebook_formats() {
            let status = query_status("dev.leeef.nonexistent-test-bundle");
            assert!(status.supported);
            assert!(!status.all_default);
            assert_eq!(status.total_count, 4);
            assert_eq!(status.default_count, 0);
            let names: Vec<&str> = status.formats.iter().map(|item| item.format).collect();
            assert_eq!(names, vec!["EPUB", "MOBI", "AZW3", "FB2"]);
            assert_eq!(status.open_with_only_formats, &["PDF", "TXT"]);
        }
    }
}

#[cfg(windows)]
mod windows_impl {
    use std::ffi::c_void;

    use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER};
    use winreg::RegKey;

    use super::{
        DefaultReaderStatus, FormatAssociationStatus, OPEN_WITH_ONLY_SPECS, PRIMARY_FORMATS,
    };

    const SHCNE_ASSOCCHANGED: i32 = 0x0800_0000;
    const SHCNF_IDLIST: u32 = 0x0000;
    const CAPABILITIES_REL_PATH: &str = "Software\\Leeef\\Leeef Reader\\Capabilities";

    #[link(name = "shell32")]
    extern "system" {
        fn SHChangeNotify(
            w_event_id: i32,
            u_flags: u32,
            dw_item1: *const c_void,
            dw_item2: *const c_void,
        );
    }

    fn prog_id_for(ext: &str) -> String {
        format!("LeeefReader.{ext}")
    }

    fn register_prog_id(
        classes: &RegKey,
        exe_str: &str,
        ext: &str,
        description: &str,
    ) -> Result<String, String> {
        let prog_id = prog_id_for(ext);
        let (prog_key, _) = classes
            .create_subkey(&prog_id)
            .map_err(|error| error.to_string())?;
        prog_key
            .set_value("", &description)
            .map_err(|error| error.to_string())?;
        prog_key
            .set_value("FriendlyTypeName", &description)
            .map_err(|error| error.to_string())?;

        let (icon_key, _) = prog_key
            .create_subkey("DefaultIcon")
            .map_err(|error| error.to_string())?;
        icon_key
            .set_value("", &format!("\"{exe_str}\",0"))
            .map_err(|error| error.to_string())?;

        let (open_key, _) = prog_key
            .create_subkey("shell\\open")
            .map_err(|error| error.to_string())?;
        open_key
            .set_value("", &"Open with Leeef Reader")
            .map_err(|error| error.to_string())?;

        let (cmd_key, _) = open_key
            .create_subkey("command")
            .map_err(|error| error.to_string())?;
        cmd_key
            .set_value("", &format!("\"{exe_str}\" \"%1\""))
            .map_err(|error| error.to_string())?;

        let (open_with_key, _) = classes
            .create_subkey(format!(".{ext}\\OpenWithProgids"))
            .map_err(|error| error.to_string())?;
        open_with_key
            .set_value(&prog_id, &"")
            .map_err(|error| error.to_string())?;

        Ok(prog_id)
    }

    pub fn register_open_with_and_capabilities() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|error| error.to_string())?;
        let exe_str = exe.to_string_lossy().into_owned();
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (classes, _) = hkcu
            .create_subkey("Software\\Classes")
            .map_err(|error| error.to_string())?;

        let (caps_key, _) = hkcu
            .create_subkey(CAPABILITIES_REL_PATH)
            .map_err(|error| error.to_string())?;
        caps_key
            .set_value("ApplicationName", &"Leeef Reader")
            .map_err(|error| error.to_string())?;
        caps_key
            .set_value(
                "ApplicationDescription",
                &"Open-source, cross-platform ebook reader",
            )
            .map_err(|error| error.to_string())?;
        let (caps_assoc, _) = caps_key
            .create_subkey("FileAssociations")
            .map_err(|error| error.to_string())?;

        for spec in PRIMARY_FORMATS {
            for &ext in spec.extensions {
                let prog_id = register_prog_id(&classes, &exe_str, ext, spec.description)?;
                caps_assoc
                    .set_value(format!(".{ext}"), &prog_id)
                    .map_err(|error| error.to_string())?;
            }
        }

        // PDF & TXT: strictly register ProgID + OpenWithProgids so Leeef Reader appears in
        // Explorer's right-click "Open with" menu without touching default associations.
        for &(ext, _mime, description) in OPEN_WITH_ONLY_SPECS {
            let _ = register_prog_id(&classes, &exe_str, ext, description)?;
        }

        let (reg_apps, _) = hkcu
            .create_subkey("Software\\RegisteredApplications")
            .map_err(|error| error.to_string())?;
        reg_apps
            .set_value("Leeef Reader", &CAPABILITIES_REL_PATH)
            .map_err(|error| error.to_string())?;

        Ok(())
    }

    fn prog_id_points_to_leeef(prog_id: &str) -> bool {
        let trimmed = prog_id.trim();
        if trimmed.is_empty() {
            return false;
        }
        if trimmed
            .to_ascii_lowercase()
            .starts_with("leeefreader.")
        {
            return true;
        }
        let exe_name = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().and_then(|n| n.to_str()).map(str::to_ascii_lowercase))
            .unwrap_or_else(|| "leeef_reader.exe".to_string());

        for root in [
            RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey("Software\\Classes")
                .ok(),
            Some(RegKey::predef(HKEY_CLASSES_ROOT)),
        ]
        .into_iter()
        .flatten()
        {
            if let Ok(cmd_key) = root.open_subkey(format!("{trimmed}\\shell\\open\\command")) {
                if let Ok(command) = cmd_key.get_value::<String, _>("") {
                    if command.to_ascii_lowercase().contains(&exe_name) {
                        return true;
                    }
                }
            }
        }
        false
    }

    fn is_extension_default(ext: &str) -> bool {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let user_choice_path = format!(
            "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.{ext}\\UserChoice"
        );
        if let Ok(choice_key) = hkcu.open_subkey(&user_choice_path) {
            if let Ok(prog_id) = choice_key.get_value::<String, _>("ProgId") {
                if !prog_id.trim().is_empty() {
                    return prog_id_points_to_leeef(&prog_id);
                }
            }
        }

        if let Ok(ext_key) = hkcu.open_subkey(format!("Software\\Classes\\.{ext}")) {
            if let Ok(prog_id) = ext_key.get_value::<String, _>("") {
                if !prog_id.trim().is_empty() {
                    return prog_id_points_to_leeef(&prog_id);
                }
            }
        }

        let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
        if let Ok(ext_key) = hkcr.open_subkey(format!(".{ext}")) {
            if let Ok(prog_id) = ext_key.get_value::<String, _>("") {
                if !prog_id.trim().is_empty() {
                    return prog_id_points_to_leeef(&prog_id);
                }
            }
        }

        false
    }

    pub fn query_status() -> DefaultReaderStatus {
        let formats = PRIMARY_FORMATS
            .iter()
            .map(|spec| {
                let is_default = spec
                    .extensions
                    .iter()
                    .all(|ext| is_extension_default(ext));
                FormatAssociationStatus {
                    format: spec.format,
                    extensions: spec.extensions,
                    is_default,
                }
            })
            .collect();
        DefaultReaderStatus::from_formats(true, formats, true)
    }

    pub fn set_defaults() -> Result<DefaultReaderStatus, String> {
        register_open_with_and_capabilities()?;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (classes, _) = hkcu
            .create_subkey("Software\\Classes")
            .map_err(|error| error.to_string())?;

        for spec in PRIMARY_FORMATS {
            for &ext in spec.extensions {
                let prog_id = prog_id_for(ext);
                let (ext_key, _) = classes
                    .create_subkey(format!(".{ext}"))
                    .map_err(|error| error.to_string())?;
                ext_key
                    .set_value("", &prog_id)
                    .map_err(|error| error.to_string())?;
                ext_key
                    .set_value("Content Type", &spec.mime_type)
                    .map_err(|error| error.to_string())?;
            }
        }

        unsafe {
            SHChangeNotify(
                SHCNE_ASSOCCHANGED,
                SHCNF_IDLIST,
                std::ptr::null(),
                std::ptr::null(),
            );
        }

        let mut status = query_status();
        if !status.all_default {
            status.needs_system_settings_confirmation = true;
        }
        Ok(status)
    }
}

#[cfg(target_os = "linux")]
mod linux_impl {
    use std::path::PathBuf;
    use std::process::Command;

    use super::{DefaultReaderStatus, FormatAssociationStatus, PRIMARY_FORMATS};

    const CANDIDATE_DESKTOP_IDS: &[&str] = &[
        "leeef-reader.desktop",
        "Leeef Reader.desktop",
        "leeef_reader.desktop",
    ];

    fn application_dirs() -> Vec<PathBuf> {
        let mut dirs = Vec::new();
        if let Ok(xdg_data_home) = std::env::var("XDG_DATA_HOME") {
            if !xdg_data_home.trim().is_empty() {
                dirs.push(PathBuf::from(xdg_data_home).join("applications"));
            }
        } else if let Ok(home) = std::env::var("HOME") {
            if !home.trim().is_empty() {
                dirs.push(PathBuf::from(home).join(".local/share/applications"));
            }
        }
        dirs.push(PathBuf::from("/usr/local/share/applications"));
        dirs.push(PathBuf::from("/usr/share/applications"));
        dirs
    }

    fn locate_desktop_id() -> Option<&'static str> {
        let dirs = application_dirs();
        CANDIDATE_DESKTOP_IDS.iter().copied().find(|candidate| {
            dirs.iter()
                .any(|dir| dir.join(candidate).is_file())
        })
    }

    fn has_xdg_mime() -> bool {
        Command::new("xdg-mime")
            .arg("--version")
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false)
    }

    fn is_mime_default(mime_type: &str) -> bool {
        let Ok(output) = Command::new("xdg-mime")
            .args(["query", "default", mime_type])
            .output()
        else {
            return false;
        };
        if !output.status.success() {
            return false;
        }
        let current = String::from_utf8_lossy(&output.stdout).trim().to_ascii_lowercase();
        CANDIDATE_DESKTOP_IDS
            .iter()
            .any(|id| id.to_ascii_lowercase() == current)
    }

    pub fn query_status() -> DefaultReaderStatus {
        let supported = has_xdg_mime() && locate_desktop_id().is_some();
        let formats = PRIMARY_FORMATS
            .iter()
            .map(|spec| FormatAssociationStatus {
                format: spec.format,
                extensions: spec.extensions,
                is_default: supported && is_mime_default(spec.mime_type),
            })
            .collect();
        DefaultReaderStatus::from_formats(supported, formats, false)
    }

    pub fn set_defaults() -> Result<DefaultReaderStatus, String> {
        let Some(desktop_id) = locate_desktop_id() else {
            return Err("未找到已安装的 Leeef Reader 桌面入口文件（.desktop）".into());
        };
        for spec in PRIMARY_FORMATS {
            let output = Command::new("xdg-mime")
                .args(["default", desktop_id, spec.mime_type])
                .output()
                .map_err(|error| error.to_string())?;
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                return Err(if stderr.is_empty() {
                    "调用 xdg-mime 设置默认阅读器失败".into()
                } else {
                    format!("调用 xdg-mime 设置默认阅读器失败：{stderr}")
                });
            }
        }
        Ok(query_status())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_auto_register_runs_once_after_success_and_retries_if_initial_attempt_failed() {
        let dir = tempfile::tempdir().expect("tempdir");
        let state = db::open(dir.path().to_path_buf()).expect("open db");

        assert!(should_auto_register_defaults(&state));

        // Failed attempt (e.g. bundle not installed yet) must not burn the one-time marker.
        let failed = run_auto_register_once(&state, || Err("bundle not installed".into()));
        assert!(failed.is_none());
        assert!(should_auto_register_defaults(&state));

        // First successful launch records the device-local marker.
        let mut calls = 0usize;
        let first = run_auto_register_once(&state, || {
            calls += 1;
            Ok(DefaultReaderStatus::unsupported())
        });
        assert!(first.is_some());
        assert_eq!(calls, 1);
        assert!(!should_auto_register_defaults(&state));

        // Subsequent startups must not re-run automatic default takeover.
        let second = run_auto_register_once(&state, || {
            calls += 1;
            Ok(DefaultReaderStatus::unsupported())
        });
        assert!(second.is_none());
        assert_eq!(calls, 1);
    }
}
