use crate::db::{self, AppState};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const CUSTOM_FONT_ID_PREFIX: &str = "custom:";
pub const MAX_CUSTOM_FONT_BYTES: usize = 64 * 1024 * 1024;
const MIN_CUSTOM_FONT_BYTES: usize = 16;
const MAX_DISPLAY_NAME_CHARS: usize = 80;
const MANIFEST_VERSION: u32 = 1;

static FONT_STORE_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomFont {
    pub id: String,
    pub name: String,
    pub format: String,
    pub file_name: String,
    pub byte_size: u64,
    pub created_at: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct CustomFontManifest {
    #[serde(default = "default_manifest_version")]
    version: u32,
    #[serde(default)]
    fonts: Vec<CustomFont>,
}

fn default_manifest_version() -> u32 {
    MANIFEST_VERSION
}

pub fn fonts_dir(root: &Path) -> PathBuf {
    root.join("fonts")
}

fn manifest_path(root: &Path) -> PathBuf {
    fonts_dir(root).join("manifest.json")
}

fn load_manifest(root: &Path) -> Result<CustomFontManifest, String> {
    let path = manifest_path(root);
    if !path.exists() {
        return Ok(CustomFontManifest {
            version: MANIFEST_VERSION,
            fonts: Vec::new(),
        });
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("读取自定义字体清单失败：{e}"))?;
    let mut manifest: CustomFontManifest =
        serde_json::from_str(&raw).map_err(|e| format!("解析自定义字体清单失败：{e}"))?;
    let dir = fonts_dir(root);
    manifest
        .fonts
        .retain(|entry| is_safe_file_name(&entry.file_name) && dir.join(&entry.file_name).is_file());
    Ok(manifest)
}

fn save_manifest(root: &Path, manifest: &CustomFontManifest) -> Result<(), String> {
    let dir = fonts_dir(root);
    fs::create_dir_all(&dir).map_err(|e| format!("创建字体目录失败：{e}"))?;
    let path = manifest_path(root);
    let tmp_path = dir.join("manifest.json.tmp");
    let json = serde_json::to_string_pretty(manifest)
        .map_err(|e| format!("序列化自定义字体清单失败：{e}"))?;
    fs::write(&tmp_path, json).map_err(|e| format!("写入自定义字体清单失败：{e}"))?;
    if let Err(err) = fs::rename(&tmp_path, &path) {
        if path.exists() {
            let _ = fs::remove_file(&path);
            fs::rename(&tmp_path, &path)
                .map_err(|e| format!("保存自定义字体清单失败：{e}"))?;
        } else {
            return Err(format!("保存自定义字体清单失败：{err}"));
        }
    }
    Ok(())
}

fn is_safe_file_name(file_name: &str) -> bool {
    !file_name.is_empty()
        && !file_name.contains('/')
        && !file_name.contains('\\')
        && !file_name.contains("..")
}

pub fn validate_custom_font_id(id: &str) -> Result<&str, String> {
    let trimmed = id.trim();
    let hex_part = trimmed
        .strip_prefix(CUSTOM_FONT_ID_PREFIX)
        .ok_or_else(|| "自定义字体标识无效".to_string())?;
    if hex_part.is_empty() || hex_part.len() > 64 || !hex_part.chars().all(|c| c.is_ascii_hexdigit())
    {
        return Err("自定义字体标识无效".to_string());
    }
    Ok(trimmed)
}

fn detect_font_format(file_name: &str, bytes: &[u8]) -> Result<&'static str, String> {
    if bytes.len() < MIN_CUSTOM_FONT_BYTES {
        return Err("字体文件无效或已损坏".to_string());
    }
    if bytes.len() > MAX_CUSTOM_FONT_BYTES {
        return Err("字体文件超过 64 MiB 限制".to_string());
    }
    if bytes.starts_with(b"ttcf") {
        return Err("暂不支持 TTC 字体合集，请使用 TTF、OTF 或 WOFF2 字体文件".to_string());
    }

    let is_woff2 = bytes.starts_with(b"wOF2");
    let is_otto = bytes.starts_with(b"OTTO");
    let is_ttf_sfnt = bytes.starts_with(&[0x00, 0x01, 0x00, 0x00])
        || bytes.starts_with(b"true")
        || bytes.starts_with(b"typ1");

    let ext = Path::new(file_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "woff2" => {
            if is_woff2 {
                Ok("woff2")
            } else {
                Err("字体文件格式无效，仅支持 TTF、OTF、WOFF2 字体".to_string())
            }
        }
        "otf" => {
            if is_otto || is_ttf_sfnt {
                Ok("otf")
            } else {
                Err("字体文件格式无效，仅支持 TTF、OTF、WOFF2 字体".to_string())
            }
        }
        "ttf" => {
            if is_ttf_sfnt || is_otto {
                Ok("ttf")
            } else {
                Err("字体文件格式无效，仅支持 TTF、OTF、WOFF2 字体".to_string())
            }
        }
        "" => {
            if is_woff2 {
                Ok("woff2")
            } else if is_otto {
                Ok("otf")
            } else if is_ttf_sfnt {
                Ok("ttf")
            } else {
                Err("暂不支持该字体格式，仅支持 TTF、OTF、WOFF2".to_string())
            }
        }
        _ => Err("暂不支持该字体格式，仅支持 TTF、OTF、WOFF2".to_string()),
    }
}

fn read_u16_be(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset + 2)?;
    Some(u16::from_be_bytes([slice[0], slice[1]]))
}

fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Extract a readable family name from an uncompressed SFNT (`ttf`/`otf`) `name` table.
pub fn extract_sfnt_family_name(bytes: &[u8]) -> Option<String> {
    if bytes.len() < 12 {
        return None;
    }
    let is_sfnt = bytes.starts_with(&[0x00, 0x01, 0x00, 0x00])
        || bytes.starts_with(b"OTTO")
        || bytes.starts_with(b"true");
    if !is_sfnt {
        return None;
    }

    let num_tables = read_u16_be(bytes, 4)? as usize;
    if num_tables == 0 || num_tables > 128 {
        return None;
    }
    let table_dir_end = 12usize.checked_add(num_tables.checked_mul(16)?)?;
    if table_dir_end > bytes.len() {
        return None;
    }

    let mut name_table: Option<(usize, usize)> = None;
    for idx in 0..num_tables {
        let rec = 12 + idx * 16;
        if &bytes[rec..rec + 4] == b"name" {
            let offset = read_u32_be(bytes, rec + 8)? as usize;
            let length = read_u32_be(bytes, rec + 12)? as usize;
            let end = offset.checked_add(length)?;
            if end <= bytes.len() && length >= 6 {
                name_table = Some((offset, end));
            }
            break;
        }
    }

    let (name_start, name_end) = name_table?;
    let count = read_u16_be(bytes, name_start + 2)? as usize;
    let string_offset = read_u16_be(bytes, name_start + 4)? as usize;
    let records_end = name_start + 6usize.checked_add(count.checked_mul(12)?)?;
    let storage_start = name_start.checked_add(string_offset)?;
    if records_end > name_end || storage_start > name_end {
        return None;
    }

    let mut best: Option<(u8, String)> = None;
    for idx in 0..count {
        let rec = name_start + 6 + idx * 12;
        let platform_id = read_u16_be(bytes, rec)?;
        let encoding_id = read_u16_be(bytes, rec + 2)?;
        let language_id = read_u16_be(bytes, rec + 4)?;
        let name_id = read_u16_be(bytes, rec + 6)?;
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let rec_len = read_u16_be(bytes, rec + 8)? as usize;
        let rec_offset = read_u16_be(bytes, rec + 10)? as usize;
        let str_start = storage_start.checked_add(rec_offset)?;
        let str_end = str_start.checked_add(rec_len)?;
        if str_end > name_end || rec_len == 0 {
            continue;
        }
        let raw = &bytes[str_start..str_end];
        let decoded = if platform_id == 0 || (platform_id == 3 && (encoding_id == 1 || encoding_id == 10)) {
            if raw.len() % 2 != 0 {
                continue;
            }
            let units: Vec<u16> = raw
                .chunks_exact(2)
                .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
                .collect();
            String::from_utf16(&units).ok()
        } else if platform_id == 1 && encoding_id == 0 && raw.iter().all(|b| (0x20..=0x7E).contains(b)) {
            String::from_utf8(raw.to_vec()).ok()
        } else {
            None
        };

        let Some(text) = decoded.map(|s| sanitize_display_name(&s)).filter(|s| !s.is_empty()) else {
            continue;
        };

        let mut score: u8 = if name_id == 16 { 40 } else { 20 };
        if platform_id == 3 {
            score += match language_id {
                0x0804 | 0x0404 | 0x0C04 | 0x1004 | 0x1404 => 15,
                0x0409 => 10,
                _ => 5,
            };
        } else if platform_id == 0 {
            score += 8;
        }

        if best.as_ref().is_none_or(|(best_score, _)| score > *best_score) {
            best = Some((score, text));
        }
    }

    best.map(|(_, name)| name)
}

fn sanitize_display_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    cleaned.chars().take(MAX_DISPLAY_NAME_CHARS).collect()
}

fn resolve_display_name(explicit_name: Option<&str>, file_name: &str, bytes: &[u8]) -> String {
    if let Some(custom) = explicit_name.map(sanitize_display_name).filter(|s| !s.is_empty()) {
        return custom;
    }

    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(sanitize_display_name)
        .unwrap_or_default();

    let generic_stem = stem.is_empty() || stem.eq_ignore_ascii_case("font");
    if !generic_stem {
        return stem;
    }

    extract_sfnt_family_name(bytes).unwrap_or_else(|| "Custom Font".to_string())
}

pub fn list_custom_fonts(state: &AppState) -> Result<Vec<CustomFont>, String> {
    let _guard = FONT_STORE_LOCK
        .lock()
        .map_err(|_| "字体存储锁异常".to_string())?;
    let manifest = load_manifest(&state.root)?;
    Ok(manifest.fonts)
}

pub fn import_custom_font(
    state: &AppState,
    file_name: &str,
    bytes: &[u8],
    explicit_name: Option<&str>,
) -> Result<CustomFont, String> {
    let format = detect_font_format(file_name, bytes)?;
    let hash = db::sha256_hex(bytes);
    let hex_id = &hash[..24];
    let id = format!("{CUSTOM_FONT_ID_PREFIX}{hex_id}");
    let stored_file_name = format!("{hex_id}.{format}");
    let display_name = resolve_display_name(explicit_name, file_name, bytes);

    let _guard = FONT_STORE_LOCK
        .lock()
        .map_err(|_| "字体存储锁异常".to_string())?;
    let dir = fonts_dir(&state.root);
    fs::create_dir_all(&dir).map_err(|e| format!("创建字体目录失败：{e}"))?;
    let mut manifest = load_manifest(&state.root)?;

    let target_path = dir.join(&stored_file_name);
    if !target_path.is_file() {
        let tmp_path = dir.join(format!("{stored_file_name}.tmp"));
        fs::write(&tmp_path, bytes).map_err(|e| format!("保存字体文件失败：{e}"))?;
        fs::rename(&tmp_path, &target_path).map_err(|e| format!("保存字体文件失败：{e}"))?;
    }

    if let Some(existing) = manifest.fonts.iter().find(|entry| entry.id == id).cloned() {
        return Ok(existing);
    }

    let entry = CustomFont {
        id,
        name: display_name,
        format: format.to_string(),
        file_name: stored_file_name,
        byte_size: bytes.len() as u64,
        created_at: db::now(),
    };
    manifest.fonts.push(entry.clone());
    save_manifest(&state.root, &manifest)?;
    Ok(entry)
}

pub fn read_custom_font_bytes(state: &AppState, id: &str) -> Result<Vec<u8>, String> {
    let id = validate_custom_font_id(id)?;
    let _guard = FONT_STORE_LOCK
        .lock()
        .map_err(|_| "字体存储锁异常".to_string())?;
    let manifest = load_manifest(&state.root)?;
    let entry = manifest
        .fonts
        .iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "未找到该自定义字体".to_string())?;
    if !is_safe_file_name(&entry.file_name) {
        return Err("自定义字体文件路径无效".to_string());
    }
    let path = fonts_dir(&state.root).join(&entry.file_name);
    fs::read(&path).map_err(|_| "未找到该自定义字体".to_string())
}

pub fn delete_custom_font(state: &AppState, id: &str) -> Result<bool, String> {
    let id = validate_custom_font_id(id)?;
    let _guard = FONT_STORE_LOCK
        .lock()
        .map_err(|_| "字体存储锁异常".to_string())?;
    let mut manifest = load_manifest(&state.root)?;
    let Some(pos) = manifest.fonts.iter().position(|item| item.id == id) else {
        return Ok(false);
    };
    let removed = manifest.fonts.remove(pos);
    save_manifest(&state.root, &manifest)?;
    if is_safe_file_name(&removed.file_name) {
        let path = fonts_dir(&state.root).join(&removed.file_name);
        if path.exists() {
            let _ = fs::remove_file(&path);
        }
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn minimal_sfnt_with_name(family: &str) -> Vec<u8> {
        let utf16: Vec<u8> = family
            .encode_utf16()
            .flat_map(|u| u.to_be_bytes())
            .collect();
        let name_header_and_record_len = 6 + 12;
        let name_table_len = name_header_and_record_len + utf16.len();
        let name_offset = 12 + 16;

        let mut bytes = Vec::new();
        // SFNT header: 1 table
        bytes.extend_from_slice(&[0x00, 0x01, 0x00, 0x00]);
        bytes.extend_from_slice(&1u16.to_be_bytes());
        bytes.extend_from_slice(&16u16.to_be_bytes());
        bytes.extend_from_slice(&0u16.to_be_bytes());
        bytes.extend_from_slice(&0u16.to_be_bytes());
        // Table record for 'name'
        bytes.extend_from_slice(b"name");
        bytes.extend_from_slice(&0u32.to_be_bytes());
        bytes.extend_from_slice(&(name_offset as u32).to_be_bytes());
        bytes.extend_from_slice(&(name_table_len as u32).to_be_bytes());
        // name table header: format 0, count 1, stringOffset 18
        bytes.extend_from_slice(&0u16.to_be_bytes());
        bytes.extend_from_slice(&1u16.to_be_bytes());
        bytes.extend_from_slice(&(name_header_and_record_len as u16).to_be_bytes());
        // NameRecord: platform 3 (Windows), encoding 1 (Unicode BMP), lang 0x0804 (zh-CN), nameID 1
        bytes.extend_from_slice(&3u16.to_be_bytes());
        bytes.extend_from_slice(&1u16.to_be_bytes());
        bytes.extend_from_slice(&0x0804u16.to_be_bytes());
        bytes.extend_from_slice(&1u16.to_be_bytes());
        bytes.extend_from_slice(&(utf16.len() as u16).to_be_bytes());
        bytes.extend_from_slice(&0u16.to_be_bytes());
        bytes.extend_from_slice(&utf16);
        bytes
    }

    #[test]
    fn imports_lists_reads_and_deletes_ttf_otf_woff2() {
        let dir = TempDir::new().unwrap();
        let state = db::open(dir.path().to_path_buf()).unwrap();

        let ttf = minimal_sfnt_with_name("落霞文楷");
        let imported_ttf = import_custom_font(&state, "MyWenKai.ttf", &ttf, None).unwrap();
        assert!(imported_ttf.id.starts_with("custom:"));
        assert_eq!(imported_ttf.name, "MyWenKai");
        assert_eq!(imported_ttf.format, "ttf");
        assert_eq!(imported_ttf.byte_size, ttf.len() as u64);

        // Deduplicates identical bytes
        let dup = import_custom_font(&state, "AnotherName.ttf", &ttf, None).unwrap();
        assert_eq!(dup.id, imported_ttf.id);

        // WOFF2 magic
        let mut woff2 = b"wOF2".to_vec();
        woff2.resize(32, 0x11);
        let imported_woff2 = import_custom_font(&state, "LiterataCustom.woff2", &woff2, None).unwrap();
        assert_eq!(imported_woff2.format, "woff2");

        // OTF magic
        let mut otf = b"OTTO".to_vec();
        otf.resize(32, 0x22);
        let imported_otf = import_custom_font(&state, "SourceHan.otf", &otf, None).unwrap();
        assert_eq!(imported_otf.format, "otf");

        let list = list_custom_fonts(&state).unwrap();
        assert_eq!(list.len(), 3);

        let bytes = read_custom_font_bytes(&state, &imported_ttf.id).unwrap();
        assert_eq!(bytes, ttf);

        assert!(delete_custom_font(&state, &imported_ttf.id).unwrap());
        assert!(!delete_custom_font(&state, &imported_ttf.id).unwrap());
        assert!(read_custom_font_bytes(&state, &imported_ttf.id).is_err());
        assert_eq!(list_custom_fonts(&state).unwrap().len(), 2);
    }

    #[test]
    fn falls_back_to_sfnt_family_name_when_filename_is_generic() {
        let dir = TempDir::new().unwrap();
        let state = db::open(dir.path().to_path_buf()).unwrap();
        let ttf = minimal_sfnt_with_name("朱雀仿宋");
        let imported = import_custom_font(&state, "font.ttf", &ttf, None).unwrap();
        assert_eq!(imported.name, "朱雀仿宋");
    }

    #[test]
    fn rejects_invalid_formats_ttc_and_path_traversal() {
        let dir = TempDir::new().unwrap();
        let state = db::open(dir.path().to_path_buf()).unwrap();

        assert!(import_custom_font(&state, "bad.txt", b"hello world 123456", None).is_err());
        assert!(import_custom_font(&state, "fake.ttf", b"not-a-font-file-at-all", None).is_err());
        assert!(import_custom_font(&state, "tiny.ttf", &[0, 1, 0, 0], None).is_err());

        let mut ttc = b"ttcf".to_vec();
        ttc.resize(32, 0);
        assert!(import_custom_font(&state, "collection.ttf", &ttc, None).is_err());

        assert!(read_custom_font_bytes(&state, "custom:../etc/passwd").is_err());
        assert!(delete_custom_font(&state, "invalid-id").is_err());
    }
}
