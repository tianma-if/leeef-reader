use aes_gcm::{
    aead::{Aead, KeyInit, Payload as AeadPayload},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params as Argon2Params, Version as Argon2Version};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use rand::{seq::SliceRandom, RngCore};
use reqwest::{Client, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error as _,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;
#[cfg(test)]
use x25519_dalek::{PublicKey, StaticSecret};

use crate::db::{self, AppState};
use crate::library_sync::{self, CoverAsset, Snapshot};

mod pairing;
mod pairing_transport;

#[cfg(any(target_os = "android", target_os = "ios"))]
pub use pairing::join_pairing_qr;
use pairing::PairingSession;
pub use pairing::{
    cancel_pairing_join, decide_pairing, join_pairing, join_pairing_peer, nearby_pairing_devices,
    pairing_status, start_pairing, stop_pairing, PairingHostStatus, PairingOffer, PairingPeer,
};

const SPACE_KEY: &str = "trusted_sync_space";
const DEVICES_KEY: &str = "trusted_sync_devices";
const REVOKED_DEVICES_KEY: &str = "trusted_sync_revoked_devices";
const DEVICE_NAMES_KEY: &str = "trusted_sync_device_names";
const DEVICE_PROFILES_KEY: &str = "trusted_sync_device_profiles";
const LOCAL_DEVICE_NAME_KEY: &str = "trusted_sync_local_device_name";
const VERSIONS_KEY: &str = "trusted_sync_settings_versions";
const PREVIOUS_BACKEND_KEY: &str = "trusted_sync_previous_backend";
const CONFIG_PUBLISH_STATE_KEY: &str = "trusted_sync_config_published";
const PREVIOUS_CONFIG_PUBLISH_STATE_KEY: &str = "trusted_sync_previous_config_published";
const LIBRARY_PUBLISH_STATE_KEY: &str = "trusted_sync_library_published";
const PEER_ETAGS_KEY: &str = "trusted_sync_peer_etags";
const DISCOVERY_PORT: u16 = 43781;
const PAIRING_TTL: Duration = Duration::from_secs(300);
const PAIRING_ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const RECOVERY_AAD: &[u8] = b"leeef-recovery-v1";
/// Raw library objects start with this magic. Older objects are JSON documents
/// whose plaintext is a base64 string; readers still accept both.
const LIBRARY_OBJECT_MAGIC: &[u8] = b"LEF1";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// Reset after every successful read so a slow transfer can finish.
const READ_IDLE_TIMEOUT: Duration = Duration::from_secs(120);
/// Backstop for a socket that stays open without making progress. Three hours
/// covers an 84 MiB book on a very slow link; the next book is not blocked once
/// this fires.
const OBJECT_TRANSFER_DEADLINE: Duration = Duration::from_secs(3 * 60 * 60);
/// Books this large wait until smaller files are published and remote devices
/// have been merged. A single upload of this size would otherwise hold the round.
const LARGE_BOOK_BYTES: u64 = 100 * 1024 * 1024;
/// Minimum interval between incremental snapshot publishes during an upload batch.
const INCREMENTAL_SNAPSHOT_INTERVAL: Duration = Duration::from_secs(3);
/// Refresh unchanged configuration documents at most once per hour so peers still
/// observe a reasonably fresh `last_seen_at` without burning R2/S3 Class A writes
/// on every 30-second background tick.
const CONFIG_HEARTBEAT_INTERVAL: Duration = Duration::from_secs(60 * 60);

fn request_error(error: reqwest::Error) -> String {
    let mut message = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        message.push_str(": ");
        message.push_str(&cause.to_string());
        source = cause.source();
    }
    message
}

async fn send_webdav_request(
    request: reqwest::RequestBuilder,
) -> Result<reqwest::Response, String> {
    let retry = request.try_clone();
    match request.send().await {
        Ok(response) => Ok(response),
        Err(first_error) => {
            let first_error = request_error(first_error);
            let retry = retry.ok_or(first_error.clone())?;
            retry.send().await.map_err(|retry_error| {
                format!("{first_error}; 重试失败：{}", request_error(retry_error))
            })
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PublishedState {
    scope: String,
    digest: String,
    published_at: u64,
}

#[derive(Debug)]
enum ConditionalGet {
    NotModified,
    NotFound,
    Data {
        bytes: Vec<u8>,
        etag: Option<String>,
    },
}

fn publish_scope(space_id: &str, fingerprint: &str) -> String {
    format!("{space_id}:{fingerprint}")
}

fn peer_etag_key(kind: &str, space_id: &str, fingerprint: &str, device_id: &str) -> String {
    format!("{kind}:{space_id}:{fingerprint}:{device_id}")
}

fn load_published_state(state: &AppState, key: &str) -> Result<Option<PublishedState>, String> {
    Ok(db::kv_get(state, key)?.and_then(|raw| serde_json::from_str(&raw).ok()))
}

fn record_published_state(
    state: &AppState,
    key: &str,
    scope: &str,
    digest: &str,
) -> Result<(), String> {
    let entry = PublishedState {
        scope: scope.to_owned(),
        digest: digest.to_owned(),
        published_at: now_millis(),
    };
    let json = serde_json::to_string(&entry).map_err(|e| e.to_string())?;
    db::kv_set(state, key, &json)
}

fn should_publish_digest(
    state: &AppState,
    key: &str,
    scope: &str,
    digest: &str,
    heartbeat: Option<Duration>,
) -> Result<bool, String> {
    let Some(previous) = load_published_state(state, key)? else {
        return Ok(true);
    };
    if previous.scope != scope || previous.digest != digest {
        return Ok(true);
    }
    if let Some(interval) = heartbeat {
        let elapsed_ms = now_millis().saturating_sub(previous.published_at);
        if elapsed_ms >= interval.as_millis() as u64 {
            return Ok(true);
        }
    }
    Ok(false)
}

fn configuration_publish_digest(doc: &ConfigurationDocument) -> Result<String, String> {
    let mut normalized = doc.clone();
    for profile in normalized.device_profiles.values_mut() {
        profile.last_seen_at = None;
    }
    let json = serde_json::to_value(&normalized).map_err(|e| e.to_string())?;
    Ok(value_digest(&json))
}

fn load_peer_etags(state: &AppState) -> Result<BTreeMap<String, String>, String> {
    Ok(db::kv_get(state, PEER_ETAGS_KEY)?
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default())
}

fn save_peer_etags(state: &AppState, etags: &BTreeMap<String, String>) -> Result<(), String> {
    let json = serde_json::to_string(etags).map_err(|e| e.to_string())?;
    db::kv_set(state, PEER_ETAGS_KEY, &json)
}

fn response_etag(response: &reqwest::Response) -> Option<String> {
    response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SpaceState {
    id: String,
    key: String,
}

impl SpaceState {
    fn key_bytes(&self) -> Result<[u8; 32], String> {
        let bytes = URL_SAFE_NO_PAD
            .decode(&self.key)
            .map_err(|e| e.to_string())?;
        bytes
            .try_into()
            .map_err(|_| "同步空间密钥格式无效".to_string())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigurationEntry {
    value: Value,
    modified_at: u64,
    modified_by: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceProfile {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigurationDocument {
    version: u8,
    space_id: String,
    device_id: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    device_names: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    device_profiles: BTreeMap<String, DeviceProfile>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    revoked_devices: BTreeMap<String, u64>,
    entries: BTreeMap<String, ConfigurationEntry>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConfigurationVersion {
    digest: String,
    modified_at: u64,
    modified_by: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedDocument {
    version: u8,
    nonce: String,
    ciphertext: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryEnvelope {
    format: String,
    version: u8,
    kdf: String,
    salt: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryPayload {
    version: u8,
    created_at: u64,
    space: SpaceState,
    devices: Vec<String>,
    configuration: ConfigurationDocument,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub paired: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_device: Option<PairedDevice>,
    #[serde(default)]
    pub paired_devices: Vec<PairedDevice>,
    pub configured: bool,
    pub auto_sync: bool,
    pub running: bool,
    pub last_success_at: Option<u64>,
    pub last_error: Option<String>,
    pub applied_values: usize,
    pub last_attempt_at: Option<u64>,
    pub library_enabled: bool,
    pub pending_records: Option<usize>,
    pub progress: SyncProgress,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedDevice {
    pub id: String,
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_seen_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncConnectionTestResult {
    pub ok: bool,
    pub backend: String,
    pub endpoint: String,
    pub can_write: bool,
    pub can_read: bool,
    pub cleaned_up: bool,
    pub latency_ms: u64,
    pub message: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncProgress {
    pub phase: String,
    pub completed: usize,
    pub total: usize,
    pub current_item: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_book_hash: Option<String>,
}

type ProgressReporter<'a> = &'a (dyn Fn(SyncProgress) + Send + Sync);

fn progress(
    report: ProgressReporter<'_>,
    phase: &str,
    completed: usize,
    total: usize,
    item: Option<String>,
    book_hash: Option<String>,
) {
    report(SyncProgress {
        phase: phase.into(),
        completed,
        total,
        current_item: item,
        current_book_hash: book_hash,
    });
}

fn book_label(records: &[library_sync::Record], hash: &str, cover: bool) -> String {
    let title = records
        .iter()
        .find(|r| r.table == "books" && r.data["sha256"].as_str() == Some(hash))
        .and_then(|r| r.data["title"].as_str())
        .unwrap_or("未命名书籍");
    if cover {
        format!("{title} · 封面")
    } else {
        title.to_owned()
    }
}

#[derive(Clone)]
pub struct SyncRuntime {
    notify: Arc<Notify>,
    status: Arc<Mutex<SyncStatus>>,
    pairing: Arc<Mutex<Option<Arc<PairingSession>>>>,
    pairing_join: Arc<Mutex<Option<CancellationToken>>>,
}

impl Default for SyncRuntime {
    fn default() -> Self {
        Self {
            notify: Arc::new(Notify::new()),
            status: Arc::new(Mutex::new(SyncStatus::default())),
            pairing: Arc::new(Mutex::new(None)),
            pairing_join: Arc::new(Mutex::new(None)),
        }
    }
}

impl SyncRuntime {
    pub fn trigger(&self) {
        self.notify.notify_one();
    }

    pub fn status(&self, state: &AppState) -> SyncStatus {
        let mut status = self
            .status
            .lock()
            .map(|value| value.clone())
            .unwrap_or_default();
        if status.last_attempt_at.is_none() {
            if let Ok(Some(saved)) = db::kv_get(state, "sync_last_outcome") {
                if let Ok(previous) = serde_json::from_str::<SyncStatus>(&saved) {
                    status = previous;
                }
            }
        }
        status.library_enabled = settings_object(state)
            .ok()
            .and_then(|s| s.get("syncLibrary").and_then(Value::as_bool))
            .unwrap_or(false);
        status.pending_records = library_sync::pending_count(state).ok();
        refresh_paired_devices(state, &mut status);
        status.configured = configured_backend(state).is_ok();
        status.auto_sync = auto_sync_enabled(state);
        status
    }
}

pub fn start_background(app: AppHandle, state: AppState, runtime: SyncRuntime) {
    tauri::async_runtime::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(30));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        tokio::time::sleep(Duration::from_secs(2)).await;
        loop {
            if auto_sync_enabled(&state) {
                run_and_publish(Some(&app), &state, &runtime).await;
            }
            tokio::select! {
                _ = runtime.notify.notified() => {
                    tokio::time::sleep(Duration::from_millis(800)).await;
                }
                _ = interval.tick() => {}
            }
        }
    });
}

pub async fn sync_now(
    app: &AppHandle,
    state: &AppState,
    runtime: &SyncRuntime,
) -> Result<SyncStatus, String> {
    sync_now_optional_app(Some(app), state, runtime).await
}

pub async fn sync_now_optional_app(
    app: Option<&AppHandle>,
    state: &AppState,
    runtime: &SyncRuntime,
) -> Result<SyncStatus, String> {
    run_and_publish(app, state, runtime).await;
    let status = runtime.status(state);
    if let Some(error) = &status.last_error {
        Err(error.clone())
    } else {
        Ok(status)
    }
}

pub fn load_settings_object(state: &AppState) -> Result<Map<String, Value>, String> {
    settings_object(state)
}

pub fn validate_backend_settings(settings: &Map<String, Value>) -> Result<(), String> {
    configured_backend_from(settings).map(|_| ())
}

pub async fn test_backend_connection(
    settings: &Map<String, Value>,
) -> Result<SyncConnectionTestResult, String> {
    const CONNECTION_CHECK_PATH: &str = "trusted/.leeef-connection-check";
    const CONNECTION_CHECK_TIMEOUT: Duration = Duration::from_secs(30);

    let backend = configured_backend_from(settings)?;
    let (backend_name, endpoint) = match &backend {
        RemoteBackend::WebDav { endpoint, .. } => ("webdav".to_string(), sanitize_endpoint_url(endpoint)),
        RemoteBackend::S3 { endpoint, .. } => ("s3".to_string(), sanitize_endpoint_url(endpoint)),
    };
    let probe = format!("leeef-connection-check:{}", uuid::Uuid::new_v4()).into_bytes();
    let started = Instant::now();

    let work = async {
        if let Err(error) = backend.write(CONNECTION_CHECK_PATH, probe.clone()).await {
            return SyncConnectionTestResult {
                ok: false,
                backend: backend_name.clone(),
                endpoint: endpoint.clone(),
                can_write: false,
                can_read: false,
                cleaned_up: false,
                latency_ms: started.elapsed().as_millis() as u64,
                message: error,
            };
        }

        match backend.read(CONNECTION_CHECK_PATH).await {
            Ok(Some(bytes)) if bytes == probe => {}
            Ok(Some(_)) => {
                let cleaned_up = backend.delete(CONNECTION_CHECK_PATH).await.is_ok();
                return SyncConnectionTestResult {
                    ok: false,
                    backend: backend_name.clone(),
                    endpoint: endpoint.clone(),
                    can_write: true,
                    can_read: false,
                    cleaned_up,
                    latency_ms: started.elapsed().as_millis() as u64,
                    message: "同步后端读取回校验内容不一致".into(),
                };
            }
            Ok(None) => {
                return SyncConnectionTestResult {
                    ok: false,
                    backend: backend_name.clone(),
                    endpoint: endpoint.clone(),
                    can_write: true,
                    can_read: false,
                    cleaned_up: false,
                    latency_ms: started.elapsed().as_millis() as u64,
                    message: "同步后端写入后无法读取测试对象".into(),
                };
            }
            Err(error) => {
                let cleaned_up = backend.delete(CONNECTION_CHECK_PATH).await.is_ok();
                return SyncConnectionTestResult {
                    ok: false,
                    backend: backend_name.clone(),
                    endpoint: endpoint.clone(),
                    can_write: true,
                    can_read: false,
                    cleaned_up,
                    latency_ms: started.elapsed().as_millis() as u64,
                    message: error,
                };
            }
        }

        let cleaned_up = backend.delete(CONNECTION_CHECK_PATH).await.is_ok();
        let message = if cleaned_up {
            "Connected and verified read/write access.".into()
        } else {
            "Connected and verified read/write access (probe cleanup skipped; delete permission not granted).".into()
        };
        SyncConnectionTestResult {
            ok: true,
            backend: backend_name.clone(),
            endpoint: endpoint.clone(),
            can_write: true,
            can_read: true,
            cleaned_up,
            latency_ms: started.elapsed().as_millis() as u64,
            message,
        }
    };

    match tokio::time::timeout(CONNECTION_CHECK_TIMEOUT, work).await {
        Ok(result) => Ok(result),
        Err(_) => Ok(SyncConnectionTestResult {
            ok: false,
            backend: backend_name,
            endpoint,
            can_write: false,
            can_read: false,
            cleaned_up: false,
            latency_ms: started.elapsed().as_millis() as u64,
            message: "连接测试超时（超过 30 秒）".into(),
        }),
    }
}

#[cfg(test)]
pub(crate) fn ensure_space_for_test(state: &AppState) -> Result<(), String> {
    ensure_space(state).map(|_| ())
}

pub async fn download_book(
    app: &AppHandle,
    state: &AppState,
    runtime: &SyncRuntime,
    book_id: &str,
) -> Result<db::Book, String> {
    download_book_optional_app(Some(app), state, runtime, book_id).await
}

pub async fn download_book_optional_app(
    app: Option<&AppHandle>,
    state: &AppState,
    runtime: &SyncRuntime,
    book_id: &str,
) -> Result<db::Book, String> {
    match download_book_file(state, book_id).await {
        Ok((book, changed)) => {
            if changed {
                if let Some(app) = app {
                    let _ = app.emit("library-synced", ());
                }
            }
            Ok(book)
        }
        Err((message, trigger_sync)) => {
            if trigger_sync {
                runtime.trigger();
            }
            Err(message)
        }
    }
}

async fn download_book_file(state: &AppState, book_id: &str) -> Result<(db::Book, bool), (String, bool)> {
    let book = db::list_books(state)
        .map_err(|e| (e, false))?
        .into_iter()
        .find(|item| item.id == book_id)
        .ok_or_else(|| ("未找到该书籍".to_string(), false))?;
    if book.is_available_locally
        && book
            .file_path
            .as_deref()
            .is_some_and(|path| std::path::Path::new(path).is_file())
    {
        return Ok((book, false));
    }
    let asset_file = library_sync::asset_path(state, &book.sha256).map_err(|e| (e, false))?;
    if !asset_file.is_file() {
        let space = load_space(state)
            .map_err(|e| (e, false))?
            .ok_or_else(|| ("同步空间尚未配置，无法下载书籍文件".to_string(), false))?;
        let backend = configured_backend(state).map_err(|e| (e, false))?;
        let key = space.key_bytes().map_err(|e| (e, false))?;
        let fingerprint =
            backend_fingerprint(&settings_object(state).map_err(|e| (e, false))?);
        let path = format!("trusted/{}/library/objects/{}", space.id, book.sha256);
        match backend.get(&path).await {
            Ok(Some(encrypted)) => {
                let bytes = decrypt_library_object(&encrypted, &key).map_err(|e| (e, false))?;
                library_sync::store_asset(state, &book.sha256, &bytes).map_err(|e| (e, false))?;
                let cache_key =
                    format!("library-upload:{}:{fingerprint}:{}", space.id, book.sha256);
                let _ = db::kv_set(state, &cache_key, "1");
            }
            Ok(None) => {
                return Err((
                    format!(
                        "《{}》的书籍文件仍在从其他设备上传，完成后将自动同步到本机",
                        book.title
                    ),
                    true,
                ));
            }
            Err(error) => {
                return Err((format!("下载《{}》失败：{error}", book.title), false));
            }
        }
    }
    let changed =
        library_sync::attach_book_asset(state, &book.sha256, None).map_err(|e| (e, false))?;
    let updated = db::list_books(state)
        .map_err(|e| (e, false))?
        .into_iter()
        .find(|item| item.id == book_id)
        .ok_or_else(|| ("未找到该书籍".to_string(), false))?;
    Ok((updated, changed > 0))
}

async fn run_and_publish(app: Option<&AppHandle>, state: &AppState, runtime: &SyncRuntime) {
    {
        if let Ok(mut status) = runtime.status.lock() {
            if status.running {
                return;
            }
            if load_space(state).ok().flatten().is_none() {
                return;
            }
            if status.last_attempt_at.is_none() {
                if let Ok(Some(saved)) = db::kv_get(state, "sync_last_outcome") {
                    if let Ok(previous) = serde_json::from_str::<SyncStatus>(&saved) {
                        *status = previous;
                    }
                }
            }
            status.running = true;
            status.last_error = None;
            status.applied_values = 0;
            status.last_attempt_at = Some(now_millis());
            status.progress = SyncProgress {
                phase: "configuration".into(),
                ..Default::default()
            };
        }
    }

    if let Some(app) = app {
        let _ = app.emit("settings-sync-status", runtime.status(state));
    }
    let report = |progress: SyncProgress| {
        if let Ok(mut status) = runtime.status.lock() {
            status.progress = progress;
        }
        if let Some(app) = app {
            let _ = app.emit("settings-sync-status", runtime.status(state));
        }
    };
    let configuration = synchronize(state).await;
    let configuration_changed = configuration.as_ref().is_ok_and(|count| *count > 0);
    let on_library = |notice: LibrarySyncNotice| {
        if let Some(app) = app {
            let _ = app.emit("library-synced", ());
            if notice.marks_changed {
                let _ = app.emit("library-marks-synced", ());
            }
            if !notice.updated_progress.is_empty() {
                let _ = app.emit("reading-progress-synced", &notice.updated_progress);
            }
        }
    };
    let library = if configuration.is_ok() {
        synchronize_library_with_progress(state, &report, &on_library).await
    } else {
        Ok(0)
    };
    let library_changed = library.as_ref().is_ok_and(|count| *count > 0);
    let result = configuration.and_then(|count| library.map(|applied| count + applied));
    if let Ok(mut status) = runtime.status.lock() {
        status.running = false;
        refresh_paired_devices(state, &mut status);
        status.configured = configured_backend(state).is_ok();
        status.auto_sync = auto_sync_enabled(state);
        match result {
            Ok(applied) => {
                status.last_success_at = Some(now_millis());
                status.last_error = None;
                status.applied_values = applied;
                status.progress = SyncProgress {
                    phase: "complete".into(),
                    ..Default::default()
                };
            }
            Err(error) => status.last_error = Some(error),
        }
        status.library_enabled = settings_object(state)
            .ok()
            .and_then(|s| s.get("syncLibrary").and_then(Value::as_bool))
            .unwrap_or(false);
        status.pending_records = library_sync::pending_count(state).ok();
        // Publish the finished run before allowing another caller to start. Otherwise
        // a racing run could be persisted as running and block a future app launch.
        if let Ok(saved) = serde_json::to_string(&*status) {
            let _ = db::kv_set(state, "sync_last_outcome", &saved);
        }
        if let Some(app) = app {
            let _ = app.emit("settings-sync-status", status.clone());
        }
    }
    if let Some(app) = app {
        if configuration_changed {
            let _ = app.emit("settings-synced", ());
        }
        if library_changed {
            let _ = app.emit("library-synced", ());
        }
    }
}

pub fn save_settings(state: &AppState, value: Value) -> Result<(), String> {
    save_settings_and_should_sync(state, value).map(|_| ())
}

pub fn save_settings_and_should_sync(state: &AppState, value: Value) -> Result<bool, String> {
    let previous = settings_object(state)?;
    let next = value.as_object().cloned().unwrap_or_default();
    let should_sync = should_trigger_sync_after_settings_change(&previous, &next);
    if load_space(state)?.is_some()
        && backend_fingerprint(&previous) != backend_fingerprint(&next)
        && configured_backend_from(&previous).is_ok()
    {
        db::kv_set(
            state,
            PREVIOUS_BACKEND_KEY,
            &Value::Object(previous).to_string(),
        )?;
    }
    crate::connectors::persist_settings(state, &value)?;
    let _ = capture_configuration(state)?;
    Ok(should_sync)
}

fn portable_key(key: &str) -> bool {
    !matches!(
        key,
        "autoSync"
            | "syncLastError"
            | "syncLastSuccessAt"
            | "opdsCatalogs"
            | "uiLocale"
            | "locale"
            | "theme"
            | "einkMode"
            | "volumeKeyPageTurn"
            | "volumeKeyPageTurnReversed"
            | "externalDictionaryEnabled"
            | "externalDictionaryMode"
            | "externalDictionaryUrlTemplate"
            | "localNoteConnectors"
    )
}

fn should_trigger_sync_after_settings_change(
    previous: &Map<String, Value>,
    next: &Map<String, Value>,
) -> bool {
    let auto_sync_enabled_now = next
        .get("autoSync")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    if !auto_sync_enabled_now {
        return false;
    }
    let was_auto_sync_enabled = previous
        .get("autoSync")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    if !was_auto_sync_enabled {
        return true;
    }
    previous
        .keys()
        .chain(next.keys())
        .filter(|key| portable_key(key))
        .any(|key| {
            let prev_val = previous.get(key).unwrap_or(&Value::Null);
            let next_val = next.get(key).unwrap_or(&Value::Null);
            value_digest(prev_val) != value_digest(next_val)
        })
}

fn auto_sync_enabled(state: &AppState) -> bool {
    settings_object(state)
        .ok()
        .and_then(|settings| settings.get("autoSync").and_then(Value::as_bool))
        .unwrap_or(true)
}

fn capture_configuration(state: &AppState) -> Result<BTreeMap<String, ConfigurationEntry>, String> {
    let settings = settings_object(state)?;
    let mut versions = load_versions(state)?;
    versions.retain(|key, _| portable_key(key));
    let keys: BTreeSet<String> = settings
        .keys()
        .filter(|key| portable_key(key))
        .cloned()
        .chain(versions.keys().cloned())
        .collect();
    let mut result = BTreeMap::new();
    let mut logical_now = now_millis();
    for key in keys {
        if !portable_key(&key) {
            continue;
        }
        let value = settings.get(&key).cloned().unwrap_or(Value::Null);
        let digest = value_digest(&value);
        let previous = versions.get(&key);
        let changed = previous.map(|item| item.digest.as_str()) != Some(digest.as_str());
        if changed {
            if let Some(previous) = previous {
                logical_now = logical_now.max(previous.modified_at.saturating_add(1));
            }
        }
        let version = if changed {
            ConfigurationVersion {
                digest,
                modified_at: logical_now,
                modified_by: state.device_id.clone(),
            }
        } else {
            previous
                .cloned()
                .expect("unchanged configuration has a version")
        };
        result.insert(
            key.clone(),
            ConfigurationEntry {
                value,
                modified_at: version.modified_at,
                modified_by: version.modified_by.clone(),
            },
        );
        versions.insert(key, version);
    }
    save_versions(state, &versions)?;
    Ok(result)
}

fn merge_configuration(
    state: &AppState,
    candidates: impl IntoIterator<Item = ConfigurationDocument>,
) -> Result<usize, String> {
    let local = capture_configuration(state)?;
    let mut winners = local;
    for document in candidates {
        for (key, entry) in document.entries {
            if !portable_key(&key) {
                continue;
            }
            let replace = winners.get(&key).is_none_or(|current| {
                (entry.modified_at, &entry.modified_by)
                    > (current.modified_at, &current.modified_by)
            });
            if replace {
                winners.insert(key, entry);
            }
        }
    }

    let mut settings = settings_object(state)?;
    let mut versions = load_versions(state)?;
    let mut changed = 0;
    for (key, entry) in winners {
        let current = settings.get(&key).cloned().unwrap_or(Value::Null);
        if value_digest(&current) != value_digest(&entry.value) {
            if entry.value.is_null() {
                settings.remove(&key);
            } else {
                settings.insert(key.clone(), entry.value.clone());
            }
            changed += 1;
        }
        versions.insert(
            key,
            ConfigurationVersion {
                digest: value_digest(&entry.value),
                modified_at: entry.modified_at,
                modified_by: entry.modified_by,
            },
        );
    }
    db::kv_set(state, "settings", &Value::Object(settings).to_string())?;
    save_versions(state, &versions)?;
    if changed > 0 {
        state.connector_sync_trigger.notify_one();
    }
    Ok(changed)
}

fn pairing_configuration(
    mut settings: Map<String, Value>,
    document: ConfigurationDocument,
) -> (
    Map<String, Value>,
    BTreeMap<String, ConfigurationVersion>,
    usize,
) {
    settings.retain(|key, _| !portable_key(key));
    let mut versions = BTreeMap::new();
    let mut changed = 0;
    for (key, entry) in document.entries {
        if !portable_key(&key) {
            continue;
        }
        if !entry.value.is_null() {
            settings.insert(key.clone(), entry.value.clone());
        }
        versions.insert(
            key,
            ConfigurationVersion {
                digest: value_digest(&entry.value),
                modified_at: entry.modified_at,
                modified_by: entry.modified_by,
            },
        );
        changed += 1;
    }
    (settings, versions, changed)
}

#[cfg(test)]
fn apply_pairing_configuration(
    state: &AppState,
    document: ConfigurationDocument,
) -> Result<usize, String> {
    let (settings, versions, changed) = pairing_configuration(settings_object(state)?, document);
    db::kv_set(state, "settings", &Value::Object(settings).to_string())?;
    save_versions(state, &versions)?;
    if changed > 0 {
        state.connector_sync_trigger.notify_one();
    }
    Ok(changed)
}

fn apply_trusted_snapshot(
    state: &AppState,
    snapshot: PairingSnapshot,
    replace_existing: bool,
) -> Result<usize, String> {
    if snapshot.configuration.version != 1 || snapshot.configuration.space_id != snapshot.space.id {
        return Err("同步配置与同步空间不匹配。".into());
    }
    snapshot.space.key_bytes()?;
    let mut db = state.db.lock().map_err(|error| error.to_string())?;
    let tx = db.transaction().map_err(|error| error.to_string())?;
    let existing = decode_space(db::kv_get_on(&tx, SPACE_KEY)?)?;
    let same_space = existing
        .as_ref()
        .is_some_and(|space| space.id == snapshot.space.id);
    if existing.is_some() && !same_space {
        if !replace_existing {
            return Err("当前设备已加入另一个同步空间，请确认替换后重试。".into());
        }
        db::kv_delete_on(&tx, PREVIOUS_BACKEND_KEY)?;
        db::kv_delete_on(&tx, REVOKED_DEVICES_KEY)?;
    }
    let mut revoked = if same_space {
        load_revoked_devices_on(&tx)?
    } else {
        BTreeMap::new()
    };
    for (id, &ts) in &snapshot.configuration.revoked_devices {
        if uuid::Uuid::parse_str(id).is_err() {
            continue;
        }
        let entry = revoked.entry(id.clone()).or_insert(ts);
        if ts > *entry {
            *entry = ts;
        }
    }
    revoked.remove(&state.device_id);
    let mut devices = if same_space {
        load_devices_on(&tx)?
    } else {
        BTreeSet::new()
    };
    devices.extend(
        snapshot
            .devices
            .into_iter()
            .filter(|id| !revoked.contains_key(id)),
    );
    devices.retain(|id| id == &state.device_id || !revoked.contains_key(id));
    devices.insert(state.device_id.clone());
    let mut names = if same_space {
        load_device_names(&tx)?
    } else {
        BTreeMap::new()
    };
    let mut profiles = if same_space {
        load_device_profiles(&tx)?
    } else {
        BTreeMap::new()
    };
    names.retain(|id, _| id == &state.device_id || !revoked.contains_key(id));
    profiles.retain(|id, _| id == &state.device_id || !revoked.contains_key(id));
    for (id, name) in &snapshot.configuration.device_names {
        if devices.contains(id) && !revoked.contains_key(id) {
            if let Some(name) = clean_device_name(name) {
                names.insert(id.clone(), name.clone());
                profiles.entry(id.clone()).or_default().name = Some(name);
            }
        }
    }
    for (id, profile) in &snapshot.configuration.device_profiles {
        if devices.contains(id) && !revoked.contains_key(id) {
            let cleaned = clean_device_profile(profile);
            let entry = profiles.entry(id.clone()).or_default();
            merge_device_profile(entry, &cleaned, id == &snapshot.configuration.device_id);
            if let Some(name) = &entry.name {
                names.insert(id.clone(), name.clone());
            }
        }
    }
    let current = decode_settings(db::kv_get_on(&tx, "settings")?);
    let (settings, versions, changed) = pairing_configuration(current, snapshot.configuration);
    db::kv_set_on(
        &tx,
        SPACE_KEY,
        &serde_json::to_string(&snapshot.space).map_err(|error| error.to_string())?,
    )?;
    write_revoked_devices_on(&tx, &revoked)?;
    write_roster(&tx, &devices, &names, &profiles)?;
    db::kv_set_on(&tx, "settings", &Value::Object(settings).to_string())?;
    db::kv_set_on(
        &tx,
        VERSIONS_KEY,
        &serde_json::to_string(&versions).map_err(|error| error.to_string())?,
    )?;
    db::kv_delete_on(&tx, PEER_ETAGS_KEY)?;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(changed)
}

async fn synchronize(state: &AppState) -> Result<usize, String> {
    let Some(space) = load_space(state)? else {
        return Ok(0);
    };
    let settings = settings_object(state)?;
    let fingerprint = backend_fingerprint(&settings);
    let backend = configured_backend_from(&settings)?;
    let key = space.key_bytes()?;
    let own = configuration_document(state, &space)?;
    let own_digest = configuration_publish_digest(&own)?;
    let own_path = configuration_path(&space.id, &state.device_id);
    if let Some((previous_backend, prev_fingerprint)) = previous_backend_with_fingerprint(state) {
        // Devices still polling the old backend must see the new endpoint and
        // credentials before they can follow this device to the new backend.
        let prev_scope = publish_scope(&space.id, &prev_fingerprint);
        if should_publish_digest(
            state,
            PREVIOUS_CONFIG_PUBLISH_STATE_KEY,
            &prev_scope,
            &own_digest,
            None,
        )? && previous_backend
            .put(&own_path, encrypt_document(&own, &key)?)
            .await
            .is_ok()
        {
            let _ = record_published_state(
                state,
                PREVIOUS_CONFIG_PUBLISH_STATE_KEY,
                &prev_scope,
                &own_digest,
            );
        }
    }

    let known_devices: BTreeSet<String> = load_devices(state)?.into_iter().collect();
    let mut revoked = load_revoked_devices(state)?;
    let discovered = backend
        .list_device_ids(&format!("trusted/{}/config/", space.id))
        .await?;
    let mut candidates: BTreeSet<String> = known_devices.clone();
    candidates.extend(discovered);

    let mut peer_etags = load_peer_etags(state)?;
    let mut etags_dirty = false;
    let mut pending_etags = Vec::new();
    let mut documents = Vec::new();
    for device_id in candidates {
        if device_id == state.device_id
            || uuid::Uuid::parse_str(&device_id).is_err()
            || revoked.contains_key(&device_id)
        {
            continue;
        }
        let is_known = known_devices.contains(&device_id);
        let path = configuration_path(&space.id, &device_id);
        let etag_key = peer_etag_key("config", &space.id, &fingerprint, &device_id);
        let cached_etag = peer_etags.get(&etag_key).map(String::as_str);
        match backend.get_conditional(&path, cached_etag).await? {
            ConditionalGet::NotModified => continue,
            ConditionalGet::NotFound => {
                if peer_etags.remove(&etag_key).is_some() {
                    etags_dirty = true;
                }
            }
            ConditionalGet::Data { bytes, etag } => {
                let document: ConfigurationDocument = match decrypt_document(&bytes, &key) {
                    Ok(doc) => doc,
                    Err(err) if is_known => return Err(err),
                    Err(_) => continue,
                };
                if document.version == 1
                    && document.space_id == space.id
                    && document.device_id == device_id
                {
                    merge_revoked_map(&mut revoked, &document.revoked_devices, &state.device_id);
                    if revoked.contains_key(&device_id) {
                        if peer_etags.remove(&etag_key).is_some() {
                            etags_dirty = true;
                        }
                        continue;
                    }
                    documents.push(document);
                    if let Some(etag) = etag {
                        pending_etags.push((etag_key, etag));
                    }
                }
            }
        }
    }
    documents.retain(|document| !revoked.contains_key(&document.device_id));
    if !revoked.is_empty() {
        merge_revoked_devices(state, &space, &revoked)?;
    }
    let had_documents = !documents.is_empty();
    let changed = if had_documents {
        remember_configuration_devices(state, &space, &documents, &revoked)?;
        merge_configuration(state, documents)?
    } else {
        0
    };
    for (etag_key, etag) in pending_etags {
        if peer_etags.get(&etag_key) != Some(&etag) {
            peer_etags.insert(etag_key, etag);
            etags_dirty = true;
        }
    }
    for revoked_id in revoked.keys() {
        let etag_key = peer_etag_key("config", &space.id, &fingerprint, revoked_id);
        if peer_etags.remove(&etag_key).is_some() {
            etags_dirty = true;
        }
    }
    if etags_dirty {
        save_peer_etags(state, &peer_etags)?;
    }

    // Publish the merged view only when content changed or the presence heartbeat is due.
    let (publish_doc, publish_digest) = if had_documents {
        let merged = configuration_document(state, &space)?;
        let digest = configuration_publish_digest(&merged)?;
        (merged, digest)
    } else {
        (own, own_digest)
    };
    let scope = publish_scope(&space.id, &fingerprint);
    if should_publish_digest(
        state,
        CONFIG_PUBLISH_STATE_KEY,
        &scope,
        &publish_digest,
        Some(CONFIG_HEARTBEAT_INTERVAL),
    )? {
        backend
            .put(&own_path, encrypt_document(&publish_doc, &key)?)
            .await?;
        record_published_state(state, CONFIG_PUBLISH_STATE_KEY, &scope, &publish_digest)?;
    }
    Ok(changed)
}

struct ObjectUpload {
    size: u64,
    hash: String,
    book_hash: String,
    is_cover: bool,
    path: std::path::PathBuf,
    cache_key: String,
    label: String,
}

struct LibraryQueue {
    fingerprint: String,
    records: Vec<library_sync::Record>,
    assets: Vec<library_sync::Asset>,
    uploaded: BTreeSet<String>,
    /// Books that are locally available on this device (excluding cloud placeholders).
    local_owned_hashes: BTreeSet<String>,
    pending_covers: usize,
    pending_ordinary: usize,
    deferred: Vec<ObjectUpload>,
    failures: Vec<(String, String)>,
    done: usize,
    total: usize,
}

async fn publish_library(
    state: &AppState,
    space: &SpaceState,
    backend: &RemoteBackend,
    report: ProgressReporter<'_>,
) -> Result<LibraryQueue, String> {
    let key = space.key_bytes()?;
    let fingerprint = backend_fingerprint(&settings_object(state)?);
    // Capture records before enumerating files. Metadata is published immediately so
    // paired devices show book titles and placeholders right away, before file transfers finish.
    let records = library_sync::records(state)?;
    let local_owned_hashes = library_sync::local_owned_book_hashes(state)?;
    progress(report, "preparing", 0, 0, None, None);
    let local_assets = library_sync::local_assets(state)?;
    let mut covers = Vec::new();
    let mut book_uploads = Vec::new();
    let mut assets = Vec::new();
    let mut uploaded = BTreeSet::new();
    for (asset, objects) in local_assets {
        for (hash, path) in objects {
            let cache_key = format!("library-upload:{}:{fingerprint}:{hash}", space.id);
            if db::kv_get(state, &cache_key)?.is_some() {
                uploaded.insert(hash);
                continue;
            }
            let size = std::fs::metadata(&path).map(|info| info.len()).unwrap_or(0);
            let is_cover = hash != asset.book_hash;
            let label = book_label(&records, &asset.book_hash, is_cover);
            let upload = ObjectUpload {
                size,
                hash,
                book_hash: asset.book_hash.clone(),
                is_cover,
                path,
                cache_key,
                label,
            };
            if is_cover {
                covers.push(upload);
            } else {
                book_uploads.push(upload);
            }
        }
        assets.push(asset);
    }
    sort_uploads(&mut covers);
    // Under 100 MiB, smallest first. Larger books wait until smaller files and remote pulls finish.
    let (ordinary, deferred) = split_uploads(book_uploads);
    let total = covers.len() + ordinary.len() + deferred.len();
    let present_local_hashes: BTreeSet<_> =
        assets.iter().map(|asset| asset.book_hash.clone()).collect();
    let mut queue = LibraryQueue {
        fingerprint,
        records,
        assets,
        uploaded,
        local_owned_hashes,
        pending_covers: covers.len(),
        pending_ordinary: ordinary.len(),
        deferred,
        failures: Vec::new(),
        done: 0,
        total,
    };
    // Only locally-owned books whose files vanished from disk count as missing-file failures.
    // Cloud placeholders (is_available_locally = 0) are legitimately waiting for download.
    if queue
        .local_owned_hashes
        .iter()
        .any(|hash| !present_local_hashes.contains(hash))
    {
        queue.failures.push((
            "书库".into(),
            "书库文件尚未齐全，补全文件后将继续同步".into(),
        ));
    }

    // 1. Publish metadata snapshot immediately so paired devices display titles & folders first.
    put_library_snapshot(state, space, backend, &key, report, &queue).await?;

    // 2. Upload tiny cover images next so placeholders quickly get their covers.
    if !covers.is_empty() {
        progress(report, "uploading", queue.done, queue.total, None, None);
        let covers_uploaded =
            upload_batch(state, backend, space, &key, report, covers, &mut queue, None).await?;
        queue.pending_covers = 0;
        if covers_uploaded > 0 || queue.pending_ordinary == 0 {
            put_library_snapshot(state, space, backend, &key, report, &queue).await?;
        }
    }

    // 3. Upload ordinary book files (< 100 MiB) smallest-first, publishing incrementally
    // so peers can start downloading completed books without waiting for the entire batch.
    if !ordinary.is_empty() {
        progress(report, "uploading", queue.done, queue.total, None, None);
        let books_uploaded = upload_batch(
            state,
            backend,
            space,
            &key,
            report,
            ordinary,
            &mut queue,
            Some(INCREMENTAL_SNAPSHOT_INTERVAL),
        )
        .await?;
        queue.pending_ordinary = 0;
        if books_uploaded > 0 || (queue.failures.is_empty() && queue.deferred.is_empty()) {
            put_library_snapshot(state, space, backend, &key, report, &queue).await?;
        }
    }
    Ok(queue)
}

fn split_uploads(uploads: Vec<ObjectUpload>) -> (Vec<ObjectUpload>, Vec<ObjectUpload>) {
    let (mut ordinary, mut deferred) = (Vec::new(), Vec::new());
    for upload in uploads {
        if upload.size >= LARGE_BOOK_BYTES {
            deferred.push(upload);
        } else {
            ordinary.push(upload);
        }
    }
    sort_uploads(&mut ordinary);
    sort_uploads(&mut deferred);
    (ordinary, deferred)
}

fn sort_uploads(uploads: &mut [ObjectUpload]) {
    uploads.sort_by(|left, right| {
        left.size
            .cmp(&right.size)
            .then_with(|| left.hash.cmp(&right.hash))
    });
}

async fn upload_batch(
    state: &AppState,
    backend: &RemoteBackend,
    space: &SpaceState,
    key: &[u8; 32],
    report: ProgressReporter<'_>,
    uploads: Vec<ObjectUpload>,
    queue: &mut LibraryQueue,
    incremental_publish: Option<Duration>,
) -> Result<usize, String> {
    let mut succeeded = 0;
    let mut last_publish = Instant::now();
    for upload in uploads {
        progress(
            report,
            "uploading",
            queue.done,
            queue.total,
            Some(upload.label.clone()),
            Some(upload.book_hash.clone()),
        );
        let is_cover = upload.is_cover;
        match upload_library_object(state, backend, space, key, &upload).await {
            Ok(()) => {
                queue.uploaded.insert(upload.hash);
                queue.done += 1;
                succeeded += 1;
                if is_cover {
                    queue.pending_covers = queue.pending_covers.saturating_sub(1);
                } else {
                    queue.pending_ordinary = queue.pending_ordinary.saturating_sub(1);
                }
                progress(report, "uploading", queue.done, queue.total, None, None);
                if let Some(interval) = incremental_publish {
                    if last_publish.elapsed() >= interval {
                        put_library_snapshot(state, space, backend, key, report, queue).await?;
                        last_publish = Instant::now();
                    }
                }
            }
            Err(error) => {
                if is_cover {
                    queue.pending_covers = queue.pending_covers.saturating_sub(1);
                } else {
                    queue.pending_ordinary = queue.pending_ordinary.saturating_sub(1);
                }
                queue.failures.push((upload.label, error));
            }
        }
    }
    Ok(succeeded)
}

async fn upload_deferred_books(
    state: &AppState,
    space: &SpaceState,
    backend: &RemoteBackend,
    key: &[u8; 32],
    report: ProgressReporter<'_>,
    queue: &mut LibraryQueue,
) -> Result<(), String> {
    if queue.deferred.is_empty() {
        return Ok(());
    }
    let deferred = std::mem::take(&mut queue.deferred);
    progress(report, "uploading", queue.done, queue.total, None, None);
    let mut remaining = deferred.len();
    for upload in deferred {
        remaining -= 1;
        progress(
            report,
            "uploading",
            queue.done,
            queue.total,
            Some(upload.label.clone()),
            Some(upload.book_hash.clone()),
        );
        match upload_library_object(state, backend, space, key, &upload).await {
            Ok(()) => {
                queue.uploaded.insert(upload.hash);
                queue.done += 1;
                progress(report, "uploading", queue.done, queue.total, None, None);
                if remaining > 0 {
                    // Temporarily keep deferred non-empty semantics by publishing without advancing
                    // revision until the final deferred book completes.
                    put_library_snapshot_inner(state, space, backend, key, report, queue, false)
                        .await?;
                }
            }
            Err(error) => queue.failures.push((upload.label, error)),
        }
    }
    put_library_snapshot(state, space, backend, key, report, queue).await
}

async fn put_library_snapshot(
    state: &AppState,
    space: &SpaceState,
    backend: &RemoteBackend,
    key: &[u8; 32],
    report: ProgressReporter<'_>,
    queue: &LibraryQueue,
) -> Result<(), String> {
    let may_advance_revision = queue.failures.is_empty()
        && queue.pending_covers == 0
        && queue.pending_ordinary == 0
        && queue.deferred.is_empty();
    put_library_snapshot_inner(
        state,
        space,
        backend,
        key,
        report,
        queue,
        may_advance_revision,
    )
    .await
}

async fn put_library_snapshot_inner(
    state: &AppState,
    space: &SpaceState,
    backend: &RemoteBackend,
    key: &[u8; 32],
    report: ProgressReporter<'_>,
    queue: &LibraryQueue,
    may_advance_revision: bool,
) -> Result<(), String> {
    let mut published_assets = Vec::new();
    let mut published_covers = Vec::new();
    for asset in &queue.assets {
        if let Some(cover_hash) = asset.cover_hash.as_ref() {
            if queue.uploaded.contains(cover_hash) {
                published_covers.push(CoverAsset {
                    book_hash: asset.book_hash.clone(),
                    cover_hash: cover_hash.clone(),
                    cover_bytes: asset.cover_bytes.unwrap_or(0),
                });
            }
        }
        if !queue.uploaded.contains(&asset.book_hash) {
            continue;
        }
        let mut asset = asset.clone();
        if asset
            .cover_hash
            .as_ref()
            .is_some_and(|hash| !queue.uploaded.contains(hash))
        {
            asset.cover_hash = None;
            asset.cover_bytes = None;
        }
        published_assets.push(asset);
    }
    published_assets.sort_by(|left, right| left.book_hash.cmp(&right.book_hash));
    published_covers.sort_by(|left, right| left.book_hash.cmp(&right.book_hash));
    let snapshot = Snapshot {
        version: 1,
        space_id: space.id.clone(),
        device_id: state.device_id.clone(),
        devices: load_devices(state)?,
        records: queue.records.clone(),
        assets: published_assets.clone(),
        cover_assets: published_covers,
        revoked_devices: load_revoked_devices(state)?,
    };
    let plaintext = serde_json::to_vec(&snapshot).map_err(|e| e.to_string())?;
    let snapshot_digest = db::sha256_hex(&plaintext);
    let scope = publish_scope(&space.id, &queue.fingerprint);
    if should_publish_digest(
        state,
        LIBRARY_PUBLISH_STATE_KEY,
        &scope,
        &snapshot_digest,
        None,
    )? {
        progress(report, "publishing", queue.done, queue.total, None, None);
        backend
            .put(
                &format!(
                    "trusted/{}/library/devices/{}.json",
                    space.id, state.device_id
                ),
                encrypt_document_bytes(&plaintext, key)?,
            )
            .await?;
        record_published_state(state, LIBRARY_PUBLISH_STATE_KEY, &scope, &snapshot_digest)?;
    }
    if may_advance_revision {
        let mut ready: BTreeSet<String> = published_assets
            .iter()
            .map(|asset| asset.book_hash.clone())
            .collect();
        // Cloud placeholders owned by other devices should not pin this device's uploaded revision.
        for record in &queue.records {
            if live_book(record) {
                if let Some(hash) = linked_book_hash(record) {
                    if !queue.local_owned_hashes.contains(hash) {
                        ready.insert(hash.to_owned());
                    }
                }
            }
        }
        let ready_records = records_with_ready_books(&queue.records, &ready);
        if let Some(revision) = uploaded_revision(&queue.records, &ready_records) {
            db::kv_set(
                state,
                "library_last_uploaded_revision",
                &revision.to_string(),
            )?;
        }
    }
    Ok(())
}

async fn upload_library_object(
    state: &AppState,
    backend: &RemoteBackend,
    space: &SpaceState,
    key: &[u8; 32],
    upload: &ObjectUpload,
) -> Result<(), String> {
    let encrypted = {
        let bytes = std::fs::read(&upload.path).map_err(|e| e.to_string())?;
        if db::sha256_hex(&bytes) != upload.hash {
            return Err("本地书籍文件已变化，请重新导入后同步".into());
        }
        encrypt_library_object(&bytes, key)?
    };
    backend
        .put(
            &format!("trusted/{}/library/objects/{}", space.id, upload.hash),
            encrypted,
        )
        .await?;
    db::kv_set(state, &upload.cache_key, "1")
}

#[cfg(test)]
async fn synchronize_library(state: &AppState) -> Result<usize, String> {
    synchronize_library_with_progress(state, &|_| {}, &|_| {}).await
}

#[derive(Clone, Debug, Default, PartialEq)]
struct LibrarySyncNotice {
    marks_changed: bool,
    updated_progress: Vec<library_sync::SyncedProgressUpdate>,
}

type LibraryChanged<'a> = &'a (dyn Fn(LibrarySyncNotice) + Send + Sync);

async fn synchronize_library_with_progress(
    state: &AppState,
    report: ProgressReporter<'_>,
    on_library: LibraryChanged<'_>,
) -> Result<usize, String> {
    if settings_object(state)?
        .get("syncLibrary")
        .and_then(Value::as_bool)
        != Some(true)
    {
        return Ok(0);
    }
    let Some(space) = load_space(state)? else {
        return Ok(0);
    };
    let backend = configured_backend(state)?;
    let key = space.key_bytes()?;
    let fingerprint = backend_fingerprint(&settings_object(state)?);
    let mut queue = publish_library(state, &space, &backend, report).await?;
    let mut remote_failures = Vec::new();
    progress(report, "discovering", 0, 0, None, None);
    let known_devices: BTreeSet<String> = load_devices(state)?.into_iter().collect();
    let mut revoked = load_revoked_devices(state)?;
    let discovered = backend
        .list_device_ids(&format!("trusted/{}/library/devices/", space.id))
        .await?;
    let mut devices: BTreeSet<String> = known_devices.clone();
    devices.extend(discovered);
    devices.insert(state.device_id.clone());
    let mut vouched_devices: BTreeSet<String> = known_devices.clone();
    vouched_devices.insert(state.device_id.clone());
    let mut visited = BTreeSet::new();
    let mut snapshots = Vec::new();
    let mut peer_etags = load_peer_etags(state)?;
    let mut etags_dirty = false;
    let mut pending_etags = Vec::new();
    while let Some(device) = devices
        .iter()
        .find(|device| !visited.contains(*device))
        .cloned()
    {
        visited.insert(device.clone());
        if uuid::Uuid::parse_str(&device).is_err() {
            if known_devices.contains(&device) {
                return Err("同步设备标识无效".into());
            }
            continue;
        }
        if device == state.device_id || revoked.contains_key(&device) {
            continue;
        }
        let is_known = known_devices.contains(&device) || vouched_devices.contains(&device);
        let path = format!("trusted/{}/library/devices/{device}.json", space.id);
        let etag_key = peer_etag_key("library", &space.id, &fingerprint, &device);
        let cached_etag = peer_etags.get(&etag_key).map(String::as_str);
        match backend.get_conditional(&path, cached_etag).await? {
            ConditionalGet::NotModified => continue,
            ConditionalGet::NotFound => {
                if peer_etags.remove(&etag_key).is_some() {
                    etags_dirty = true;
                }
                continue;
            }
            ConditionalGet::Data { bytes, etag } => {
                let snapshot: Snapshot = match decrypt_document(&bytes, &key) {
                    Ok(snapshot) => snapshot,
                    Err(err) if is_known => return Err(err),
                    Err(_) => continue,
                };
                if snapshot.version != 1
                    || snapshot.space_id != space.id
                    || snapshot.device_id != device
                {
                    if is_known {
                        return Err("书库同步文档版本或身份不匹配".into());
                    }
                    continue;
                }
                merge_revoked_map(&mut revoked, &snapshot.revoked_devices, &state.device_id);
                if revoked.contains_key(&device) {
                    if peer_etags.remove(&etag_key).is_some() {
                        etags_dirty = true;
                    }
                    continue;
                }
                vouched_devices.insert(device.clone());
                for peer_id in &snapshot.devices {
                    if uuid::Uuid::parse_str(peer_id).is_ok() && !revoked.contains_key(peer_id) {
                        devices.insert(peer_id.clone());
                        vouched_devices.insert(peer_id.clone());
                    }
                }
                if vouched_devices.len() > 256 {
                    return Err("同步设备数量超出支持范围".into());
                }
                if let Some(etag) = etag {
                    pending_etags.push((etag_key, etag));
                }
                snapshots.push(snapshot);
            }
        }
    }
    snapshots.retain(|snapshot| !revoked.contains_key(&snapshot.device_id));
    if !revoked.is_empty() {
        merge_revoked_devices(state, &space, &revoked)?;
    }
    for revoked_id in revoked.keys() {
        let etag_key = peer_etag_key("library", &space.id, &fingerprint, revoked_id);
        if peer_etags.remove(&etag_key).is_some() {
            etags_dirty = true;
        }
    }
    update_roster(state, &space, |known, _, _| {
        known.extend(
            vouched_devices
                .into_iter()
                .filter(|id| id == &state.device_id || !revoked.contains_key(id)),
        );
        known.retain(|id| id == &state.device_id || !revoked.contains_key(id));
        Ok(())
    })?;

    // Preserve losing remote versions as well as the winning version.
    let records: Vec<_> = snapshots
        .iter()
        .flat_map(|s| s.records.iter().cloned())
        .collect();
    let mut assets: BTreeMap<String, library_sync::Asset> = BTreeMap::new();
    let mut covers: BTreeMap<String, CoverAsset> = BTreeMap::new();
    for snapshot in &snapshots {
        for cover in &snapshot.cover_assets {
            covers
                .entry(cover.book_hash.clone())
                .or_insert_with(|| cover.clone());
        }
        for asset in &snapshot.assets {
            if let Some(cover_hash) = &asset.cover_hash {
                covers
                    .entry(asset.book_hash.clone())
                    .or_insert_with(|| CoverAsset {
                        book_hash: asset.book_hash.clone(),
                        cover_hash: cover_hash.clone(),
                        cover_bytes: asset.cover_bytes.unwrap_or(0),
                    });
            }
            assets
                .entry(asset.book_hash.clone())
                .and_modify(|existing| {
                    if existing.cover_hash.is_none() && asset.cover_hash.is_some() {
                        existing.cover_hash = asset.cover_hash.clone();
                        existing.cover_bytes = asset.cover_bytes;
                    }
                    if existing.book_bytes == 0 && asset.book_bytes > 0 {
                        existing.book_bytes = asset.book_bytes;
                    }
                })
                .or_insert_with(|| asset.clone());
        }
    }

    // 1. Merge ALL metadata records FIRST so book titles, folders, reading progress and notes
    // appear immediately on the bookshelf as placeholders before downloading book files.
    let mut applied = 0;
    if !records.is_empty() || !assets.is_empty() || !covers.is_empty() {
        progress(report, "merging", 0, 0, None, None);
        let mut initial_assets: Vec<library_sync::Asset> = assets.values().cloned().collect();
        for cover in covers.values() {
            if !assets.contains_key(&cover.book_hash) {
                initial_assets.push(library_sync::Asset {
                    book_hash: cover.book_hash.clone(),
                    cover_hash: Some(cover.cover_hash.clone()),
                    book_bytes: 0,
                    cover_bytes: (cover.cover_bytes > 0).then_some(cover.cover_bytes),
                });
            }
        }
        let outcome = library_sync::merge_with_outcome(state, &records, &initial_assets)?;
        if outcome.changed > 0 {
            applied += outcome.changed;
            on_library(LibrarySyncNotice {
                marks_changed: outcome.marks_changed,
                updated_progress: outcome.updated_progress,
            });
        }
    }

    // Only download covers and book files for books that are currently live on the bookshelf.
    let live_books = library_sync::live_book_hashes(state)?;
    // Existing locally imported copies are reused rather than downloaded again.
    let local_hashes: BTreeSet<String> = library_sync::local_assets(state)?
        .into_iter()
        .flat_map(|(_, objects)| objects.into_iter().map(|(hash, _)| hash))
        .collect();

    let mut ordered_covers: Vec<_> = covers
        .into_values()
        .filter(|cover| live_books.contains(&cover.book_hash))
        .collect();
    ordered_covers.sort_by(|left, right| {
        transfer_rank(left.cover_bytes)
            .cmp(&transfer_rank(right.cover_bytes))
            .then_with(|| left.book_hash.cmp(&right.book_hash))
    });

    let mut ordered_books: Vec<_> = assets
        .into_values()
        .filter(|asset| live_books.contains(&asset.book_hash))
        .collect();
    ordered_books.sort_by(|left, right| {
        transfer_rank(left.book_bytes)
            .cmp(&transfer_rank(right.book_bytes))
            .then_with(|| left.book_hash.cmp(&right.book_hash))
    });

    let missing_cover_count = ordered_covers
        .iter()
        .filter(|cover| object_missing(state, &cover.cover_hash, &local_hashes).unwrap_or(true))
        .count();
    let missing_book_count = ordered_books
        .iter()
        .filter(|asset| object_missing(state, &asset.book_hash, &local_hashes).unwrap_or(true))
        .count();
    let total = missing_cover_count + missing_book_count;
    progress(report, "downloading", 0, total, None, None);
    let mut done = 0;

    // 2. Download missing covers first (tiny files) so placeholder cards get real covers quickly.
    for cover in &ordered_covers {
        let label = book_label(&records, &cover.book_hash, true);
        if download_object(
            state,
            &backend,
            &space,
            &fingerprint,
            &key,
            &cover.cover_hash,
            &cover.book_hash,
            &label,
            &local_hashes,
            report,
            &mut done,
            total,
            &mut remote_failures,
        )
        .await?
        {
            let changed =
                library_sync::attach_cover_asset(state, &cover.book_hash, &cover.cover_hash)?;
            if changed > 0 {
                applied += changed;
                on_library(LibrarySyncNotice::default());
            }
        }
    }

    // 3. Download actual book files (smallest first), marking each book locally available as it completes.
    for asset in &ordered_books {
        let label = book_label(&records, &asset.book_hash, false);
        if !download_object(
            state,
            &backend,
            &space,
            &fingerprint,
            &key,
            &asset.book_hash,
            &asset.book_hash,
            &label,
            &local_hashes,
            report,
            &mut done,
            total,
            &mut remote_failures,
        )
        .await?
        {
            continue;
        }
        let changed = library_sync::attach_book_asset(
            state,
            &asset.book_hash,
            asset.cover_hash.as_deref(),
        )?;
        if changed > 0 {
            applied += changed;
            on_library(LibrarySyncNotice::default());
        }
    }

    // Books of 100 MiB or more start only after the rest of this round is public.
    let deferred = upload_deferred_books(state, &space, &backend, &key, report, &mut queue).await;
    if remote_failures.is_empty() {
        for (etag_key, etag) in pending_etags {
            if peer_etags.get(&etag_key) != Some(&etag) {
                peer_etags.insert(etag_key, etag);
                etags_dirty = true;
            }
        }
    }
    if etags_dirty {
        save_peer_etags(state, &peer_etags)?;
    }
    queue.failures.append(&mut remote_failures);
    deferred?;
    if !queue.failures.is_empty() {
        return Err(transfer_failure_summary(&queue.failures));
    }
    Ok(applied)
}

fn transfer_rank(bytes: u64) -> u64 {
    if bytes == 0 {
        u64::MAX
    } else {
        bytes
    }
}

fn object_missing(
    state: &AppState,
    hash: &str,
    local_hashes: &BTreeSet<String>,
) -> Result<bool, String> {
    let path = library_sync::asset_path(state, hash)?;
    Ok(!path.is_file() && !local_hashes.contains(hash))
}

/// Returns true when the object is stored locally. A missing or failed object
/// is recorded and does not stop the rest of the round.
#[allow(clippy::too_many_arguments)]
async fn download_object(
    state: &AppState,
    backend: &RemoteBackend,
    space: &SpaceState,
    fingerprint: &str,
    key: &[u8; 32],
    hash: &str,
    book_hash: &str,
    label: &str,
    local_hashes: &BTreeSet<String>,
    report: ProgressReporter<'_>,
    done: &mut usize,
    total: usize,
    failures: &mut Vec<(String, String)>,
) -> Result<bool, String> {
    if !object_missing(state, hash, local_hashes)? {
        return Ok(true);
    }
    progress(
        report,
        "downloading",
        *done,
        total,
        Some(label.to_owned()),
        Some(book_hash.to_owned()),
    );
    let path = format!("trusted/{}/library/objects/{hash}", space.id);
    match backend.get(&path).await {
        Ok(Some(encrypted)) => match decrypt_library_object(&encrypted, key) {
            Ok(bytes) => match library_sync::store_asset(state, hash, &bytes) {
                Ok(()) => {
                    let cache_key = format!("library-upload:{}:{fingerprint}:{hash}", space.id);
                    let _ = db::kv_set(state, &cache_key, "1");
                    *done += 1;
                    progress(report, "downloading", *done, total, None, None);
                    Ok(true)
                }
                Err(error) => {
                    failures.push((label.to_owned(), error));
                    Ok(false)
                }
            },
            Err(error) => {
                failures.push((label.to_owned(), error));
                Ok(false)
            }
        },
        Ok(None) => {
            failures.push((
                label.to_owned(),
                "远端书籍文件尚未上传完成，请稍后重试".into(),
            ));
            Ok(false)
        }
        Err(error) => {
            failures.push((label.to_owned(), error));
            Ok(false)
        }
    }
}

fn live_book(record: &library_sync::Record) -> bool {
    record.table == "books"
        && !record.deleted
        && record.data.get("is_deleted").and_then(Value::as_i64) != Some(1)
}

fn linked_book_hash(record: &library_sync::Record) -> Option<&str> {
    let field = match record.table.as_str() {
        "books" => "id",
        "excerpts" | "bookmarks" | "reading_progresses" | "reading_sessions"
        | "bookshelf_entries" | "book_tag_entries" => "book_id",
        _ => return None,
    };
    record.data.get(field).and_then(Value::as_str)
}

/// Filter out live books whose file is not yet ready when advancing the uploaded
/// revision cursor. Snapshots themselves always publish all metadata records first.
fn records_with_ready_books(
    records: &[library_sync::Record],
    ready: &BTreeSet<String>,
) -> Vec<library_sync::Record> {
    let blocked: BTreeSet<&str> = records
        .iter()
        .filter(|record| live_book(record))
        .filter_map(linked_book_hash)
        .filter(|hash| !ready.contains(*hash))
        .collect();
    records
        .iter()
        .filter(|record| match linked_book_hash(record) {
            Some(hash) if blocked.contains(hash) => record.deleted,
            _ => true,
        })
        .cloned()
        .collect()
}

fn uploaded_revision(
    records: &[library_sync::Record],
    published: &[library_sync::Record],
) -> Option<i64> {
    let published_keys: BTreeSet<_> = published
        .iter()
        .map(|record| (record.table.as_str(), record.key.as_str()))
        .collect();
    let oldest_withheld = records
        .iter()
        .filter(|record| !published_keys.contains(&(record.table.as_str(), record.key.as_str())))
        .map(|record| record.modified_at)
        .min();
    match oldest_withheld {
        None => records.iter().map(|record| record.modified_at).max(),
        Some(limit) => records
            .iter()
            .filter(|record| record.modified_at < limit)
            .map(|record| record.modified_at)
            .max(),
    }
}

fn transfer_failure_summary(failures: &[(String, String)]) -> String {
    let preview = failures
        .iter()
        .take(3)
        .map(|(name, error)| format!("{name}：{error}"))
        .collect::<Vec<_>>()
        .join("；");
    let extra = if failures.len() > 3 {
        format!("，另有 {} 个", failures.len() - 3)
    } else {
        String::new()
    };
    format!("已完成的书籍会先同步，失败项将在下一轮重试{extra}。{preview}")
}

fn configuration_path(space_id: &str, device_id: &str) -> String {
    format!("trusted/{space_id}/config/{device_id}.json")
}

fn encrypt_library_object(bytes: &[u8], key: &[u8; 32]) -> Result<Vec<u8>, String> {
    let mut nonce = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), bytes)
        .map_err(|_| "无法加密书库文件".to_string())?;
    let mut blob = Vec::with_capacity(LIBRARY_OBJECT_MAGIC.len() + nonce.len() + ciphertext.len());
    blob.extend_from_slice(LIBRARY_OBJECT_MAGIC);
    blob.extend_from_slice(&nonce);
    blob.extend_from_slice(&ciphertext);
    Ok(blob)
}

fn decrypt_library_object(bytes: &[u8], key: &[u8; 32]) -> Result<Vec<u8>, String> {
    if bytes.starts_with(LIBRARY_OBJECT_MAGIC) {
        if bytes.len() < LIBRARY_OBJECT_MAGIC.len() + 12 + 16 {
            return Err("书库文件已损坏".into());
        }
        let nonce = &bytes[LIBRARY_OBJECT_MAGIC.len()..LIBRARY_OBJECT_MAGIC.len() + 12];
        let ciphertext = &bytes[LIBRARY_OBJECT_MAGIC.len() + 12..];
        let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
        return cipher
            .decrypt(Nonce::from_slice(nonce), ciphertext)
            .map_err(|_| "书库文件校验失败".to_string());
    }
    let encoded: String = decrypt_document(bytes, key)?;
    URL_SAFE_NO_PAD.decode(encoded).map_err(|e| e.to_string())
}

fn encrypt_document<T: Serialize>(value: &T, key: &[u8; 32]) -> Result<Vec<u8>, String> {
    let plaintext = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    encrypt_document_bytes(&plaintext, key)
}

fn encrypt_document_bytes(plaintext: &[u8], key: &[u8; 32]) -> Result<Vec<u8>, String> {
    let mut nonce = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), plaintext)
        .map_err(|_| "无法加密同步配置".to_string())?;
    serde_json::to_vec(&EncryptedDocument {
        version: 1,
        nonce: URL_SAFE_NO_PAD.encode(nonce),
        ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
    })
    .map_err(|e| e.to_string())
}

fn decrypt_document<T: for<'de> Deserialize<'de>>(
    bytes: &[u8],
    key: &[u8; 32],
) -> Result<T, String> {
    let document: EncryptedDocument = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if document.version != 1 {
        return Err("不支持的配置文档版本".into());
    }
    let nonce = URL_SAFE_NO_PAD
        .decode(document.nonce)
        .map_err(|e| e.to_string())?;
    if nonce.len() != 12 {
        return Err("配置文档 nonce 无效".into());
    }
    let ciphertext = URL_SAFE_NO_PAD
        .decode(document.ciphertext)
        .map_err(|e| e.to_string())?;
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|_| "配置文档校验失败".to_string())?;
    serde_json::from_slice(&plaintext).map_err(|e| e.to_string())
}

pub fn export_recovery(state: &AppState, password: &str) -> Result<String, String> {
    validate_recovery_password(password)?;
    let space = match load_space(state)? {
        Some(space) => space,
        None => {
            configured_backend(state)?;
            ensure_space(state)?
        }
    };
    let mut devices = load_devices(state)?;
    if !devices.contains(&state.device_id) {
        devices.push(state.device_id.clone());
    }
    devices.sort();
    devices.dedup();
    let payload = RecoveryPayload {
        version: 1,
        created_at: now_millis(),
        configuration: configuration_document(state, &space)?,
        space,
        devices,
    };
    let mut salt = [0_u8; 16];
    let mut nonce = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce);
    let key = recovery_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let plaintext = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            AeadPayload {
                msg: &plaintext,
                aad: RECOVERY_AAD,
            },
        )
        .map_err(|_| "无法加密恢复包".to_string())?;
    serde_json::to_string_pretty(&RecoveryEnvelope {
        format: "leeef-recovery".into(),
        version: 1,
        kdf: "argon2id-v1".into(),
        salt: URL_SAFE_NO_PAD.encode(salt),
        nonce: URL_SAFE_NO_PAD.encode(nonce),
        ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
    })
    .map_err(|e| e.to_string())
}

pub fn import_recovery(
    state: &AppState,
    package: &str,
    password: &str,
    replace_existing: bool,
) -> Result<usize, String> {
    validate_recovery_password(password)?;
    let envelope: RecoveryEnvelope =
        serde_json::from_str(package.trim()).map_err(|_| "恢复包格式无效".to_string())?;
    if envelope.format != "leeef-recovery" || envelope.version != 1 || envelope.kdf != "argon2id-v1"
    {
        return Err("不支持的恢复包版本".into());
    }
    let salt = URL_SAFE_NO_PAD
        .decode(envelope.salt)
        .map_err(|_| "恢复包格式无效".to_string())?;
    let nonce = URL_SAFE_NO_PAD
        .decode(envelope.nonce)
        .map_err(|_| "恢复包格式无效".to_string())?;
    let ciphertext = URL_SAFE_NO_PAD
        .decode(envelope.ciphertext)
        .map_err(|_| "恢复包格式无效".to_string())?;
    if salt.len() != 16 || nonce.len() != 12 {
        return Err("恢复包格式无效".into());
    }
    let key = recovery_key(password, &salt)?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            AeadPayload {
                msg: &ciphertext,
                aad: RECOVERY_AAD,
            },
        )
        .map_err(|_| "恢复密码错误或恢复包已损坏".to_string())?;
    let payload: RecoveryPayload =
        serde_json::from_slice(&plaintext).map_err(|_| "恢复包内容无效".to_string())?;
    if payload.version != 1 || payload.configuration.space_id != payload.space.id {
        return Err("恢复包内容无效".into());
    }
    apply_trusted_snapshot(
        state,
        PairingSnapshot {
            space: payload.space,
            devices: payload.devices,
            configuration: payload.configuration,
        },
        replace_existing,
    )
}

fn validate_recovery_password(password: &str) -> Result<(), String> {
    if password.chars().count() < 12 {
        return Err("恢复密码至少需要 12 个字符".into());
    }
    Ok(())
}

fn recovery_key(password: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let params = Argon2Params::new(32 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Argon2Version::V0x13, params);
    let mut key = [0_u8; 32];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Ok(key)
}

#[derive(Clone)]
enum RemoteBackend {
    WebDav {
        client: Client,
        endpoint: Url,
        username: Option<String>,
        password: Option<String>,
    },
    S3 {
        client: Client,
        endpoint: Url,
        bucket: String,
        region: String,
        access_key: String,
        secret_key: String,
        prefix: String,
    },
}

impl RemoteBackend {
    async fn get(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
        within_transfer_deadline(self.read(path)).await
    }

    async fn get_conditional(
        &self,
        path: &str,
        if_none_match: Option<&str>,
    ) -> Result<ConditionalGet, String> {
        within_transfer_deadline(self.read_conditional(path, if_none_match)).await
    }

    async fn read(&self, path: &str) -> Result<Option<Vec<u8>>, String> {
        match self.read_conditional(path, None).await? {
            ConditionalGet::Data { bytes, .. } => Ok(Some(bytes)),
            ConditionalGet::NotFound | ConditionalGet::NotModified => Ok(None),
        }
    }

    async fn read_conditional(
        &self,
        path: &str,
        if_none_match: Option<&str>,
    ) -> Result<ConditionalGet, String> {
        match self {
            Self::WebDav {
                client,
                endpoint,
                username,
                password,
            } => {
                let url = join_url(endpoint, path)?;
                let mut request = client.get(url);
                if let Some(username) = username {
                    request = request.basic_auth(username, password.as_deref());
                }
                if let Some(etag) = if_none_match {
                    request = request.header(reqwest::header::IF_NONE_MATCH, etag);
                }
                let response = send_webdav_request(request).await?;
                if if_none_match.is_some() && response.status() == StatusCode::NOT_MODIFIED {
                    return Ok(ConditionalGet::NotModified);
                }
                if response.status() == StatusCode::NOT_FOUND {
                    return Ok(ConditionalGet::NotFound);
                }
                if !response.status().is_success() {
                    return Err(format!("WebDAV 读取失败：{}", response.status()));
                }
                let etag = response_etag(&response);
                let bytes = response.bytes().await.map_err(request_error)?.to_vec();
                Ok(ConditionalGet::Data { bytes, etag })
            }
            Self::S3 { .. } => self.s3_get(path, if_none_match).await,
        }
    }

    async fn put(&self, path: &str, bytes: Vec<u8>) -> Result<(), String> {
        within_transfer_deadline(self.write(path, bytes)).await
    }

    async fn write(&self, path: &str, bytes: Vec<u8>) -> Result<(), String> {
        match self {
            Self::WebDav {
                client,
                endpoint,
                username,
                password,
            } => {
                ensure_webdav_parents(
                    client,
                    endpoint,
                    path,
                    username.as_deref(),
                    password.as_deref(),
                )
                .await?;
                let url = join_url(endpoint, path)?;
                let mut request = client.put(url).body(bytes);
                if let Some(username) = username {
                    request = request.basic_auth(username, password.as_deref());
                }
                let response = send_webdav_request(request).await?;
                if !response.status().is_success() {
                    return Err(format!("WebDAV 写入失败：{}", response.status()));
                }
                Ok(())
            }
            Self::S3 { .. } => {
                let _ = self.s3_request(Method::PUT, path, bytes).await?;
                Ok(())
            }
        }
    }

    async fn delete(&self, path: &str) -> Result<(), String> {
        match self {
            Self::WebDav {
                client,
                endpoint,
                username,
                password,
            } => {
                let url = join_url(endpoint, path)?;
                let mut request = client.delete(url);
                if let Some(username) = username {
                    request = request.basic_auth(username, password.as_deref());
                }
                let response = send_webdav_request(request).await?;
                if response.status().is_success() || response.status() == StatusCode::NOT_FOUND {
                    Ok(())
                } else {
                    Err(format!("WebDAV 删除失败：{}", response.status()))
                }
            }
            Self::S3 { .. } => {
                let _ = self.s3_request(Method::DELETE, path, Vec::new()).await?;
                Ok(())
            }
        }
    }

    async fn s3_get(
        &self,
        path: &str,
        if_none_match: Option<&str>,
    ) -> Result<ConditionalGet, String> {
        let Self::S3 {
            client,
            endpoint,
            bucket,
            region,
            access_key,
            secret_key,
            prefix,
        } = self
        else {
            return Err("内部同步后端错误".into());
        };
        let object_key = [prefix.trim_matches('/'), path]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("/");
        let relative = format!("{}/{}", bucket.trim_matches('/'), object_key);
        let url = join_url(endpoint, &relative)?;
        let (authorization, amz_date, payload_hash) =
            sign_s3(&Method::GET, &url, &[], region, access_key, secret_key)?;
        let mut request = client
            .request(Method::GET, url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", authorization);
        if let Some(etag) = if_none_match {
            request = request.header(reqwest::header::IF_NONE_MATCH, etag);
        }
        let response = request.send().await.map_err(request_error)?;
        if if_none_match.is_some() && response.status() == StatusCode::NOT_MODIFIED {
            return Ok(ConditionalGet::NotModified);
        }
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(ConditionalGet::NotFound);
        }
        if !response.status().is_success() {
            let status = response.status();
            let body_text = response.text().await.unwrap_or_default();
            return match extract_s3_error_code(&body_text) {
                Some(code) => Err(format!("S3 请求失败：{status} ({code})")),
                None => Err(format!("S3 请求失败：{status}")),
            };
        }
        let etag = response_etag(&response);
        let bytes = response.bytes().await.map_err(request_error)?.to_vec();
        Ok(ConditionalGet::Data { bytes, etag })
    }

    async fn s3_request(
        &self,
        method: Method,
        path: &str,
        body: Vec<u8>,
    ) -> Result<Option<Vec<u8>>, String> {
        let Self::S3 {
            client,
            endpoint,
            bucket,
            region,
            access_key,
            secret_key,
            prefix,
        } = self
        else {
            return Err("内部同步后端错误".into());
        };
        let object_key = [prefix.trim_matches('/'), path]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join("/");
        let relative = format!("{}/{}", bucket.trim_matches('/'), object_key);
        let url = join_url(endpoint, &relative)?;
        let (authorization, amz_date, payload_hash) =
            sign_s3(&method, &url, &body, region, access_key, secret_key)?;
        let response = client
            .request(method.clone(), url)
            .header("x-amz-date", amz_date)
            .header("x-amz-content-sha256", payload_hash)
            .header("authorization", authorization)
            .body(body)
            .send()
            .await
            .map_err(request_error)?;
        if (method == Method::GET || method == Method::DELETE)
            && response.status() == StatusCode::NOT_FOUND
        {
            return Ok(None);
        }
        if !response.status().is_success() {
            let status = response.status();
            let body_text = response.text().await.unwrap_or_default();
            return match extract_s3_error_code(&body_text) {
                Some(code) => Err(format!("S3 请求失败：{status} ({code})")),
                None => Err(format!("S3 请求失败：{status}")),
            };
        }
        if method == Method::GET {
            Ok(Some(
                response.bytes().await.map_err(request_error)?.to_vec(),
            ))
        } else {
            Ok(Some(Vec::new()))
        }
    }

    async fn list_device_ids(&self, dir_prefix: &str) -> Result<Vec<String>, String> {
        within_transfer_deadline(self.list_device_ids_inner(dir_prefix)).await
    }

    async fn list_device_ids_inner(&self, dir_prefix: &str) -> Result<Vec<String>, String> {
        let normalized_dir = format!("{}/", dir_prefix.trim_matches('/'));
        match self {
            Self::WebDav {
                client,
                endpoint,
                username,
                password,
            } => {
                let url = join_url(endpoint, &normalized_dir)?;
                let method = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;
                let mut request = client
                    .request(method, url)
                    .header("Depth", "1")
                    .header("Content-Type", "application/xml; charset=utf-8")
                    .body(
                        r#"<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>"#,
                    );
                if let Some(username) = username {
                    request = request.basic_auth(username, password.as_deref());
                }
                let response = send_webdav_request(request).await?;
                let status = response.status();
                if matches!(
                    status,
                    StatusCode::NOT_FOUND | StatusCode::METHOD_NOT_ALLOWED | StatusCode::NOT_IMPLEMENTED
                ) {
                    return Ok(Vec::new());
                }
                if !(status == StatusCode::MULTI_STATUS || status.is_success()) {
                    return Err(format!("WebDAV 列举目录失败：{status}"));
                }
                let xml = response.text().await.map_err(request_error)?;
                parse_webdav_device_listing(&xml)
            }
            Self::S3 {
                client,
                endpoint,
                bucket,
                region,
                access_key,
                secret_key,
                prefix,
            } => {
                let object_prefix = [prefix.trim_matches('/'), normalized_dir.trim_start_matches('/')]
                    .into_iter()
                    .filter(|part| !part.is_empty())
                    .collect::<Vec<_>>()
                    .join("/");
                let mut all_ids = BTreeSet::new();
                let mut continuation_token: Option<String> = None;
                for _ in 0..20 {
                    let mut url = join_url(endpoint, bucket.trim_matches('/'))?;
                    let mut params = Vec::new();
                    if let Some(token) = continuation_token.as_deref() {
                        params.push(("continuation-token", token));
                    }
                    params.push(("list-type", "2"));
                    params.push(("prefix", &object_prefix));
                    let query = encode_sigv4_query(&params);
                    url.set_query(Some(&query));

                    let (authorization, amz_date, payload_hash) =
                        sign_s3(&Method::GET, &url, &[], region, access_key, secret_key)?;
                    let response = client
                        .request(Method::GET, url)
                        .header("x-amz-date", amz_date)
                        .header("x-amz-content-sha256", payload_hash)
                        .header("authorization", authorization)
                        .send()
                        .await
                        .map_err(request_error)?;
                    let status = response.status();
                    let body_text = response.text().await.map_err(request_error)?;
                    if status == StatusCode::NOT_FOUND && extract_s3_error_code(&body_text).is_none()
                    {
                        return Ok(Vec::new());
                    }
                    if !status.is_success() {
                        return match extract_s3_error_code(&body_text) {
                            Some(code) => Err(format!("S3 请求失败：{status} ({code})")),
                            None => Err(format!("S3 请求失败：{status}")),
                        };
                    }
                    let (page_ids, next_token) =
                        parse_s3_list_objects_v2(&body_text, &object_prefix)?;
                    all_ids.extend(page_ids);
                    match next_token {
                        Some(token) => continuation_token = Some(token),
                        None => break,
                    }
                }
                Ok(all_ids.into_iter().collect())
            }
        }
    }
}

fn encode_sigv4_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char);
            }
            _ => {
                encoded.push('%');
                encoded.push_str(&format!("{byte:02X}"));
            }
        }
    }
    encoded
}

fn encode_sigv4_query(params: &[(&str, &str)]) -> String {
    params
        .iter()
        .map(|(k, v)| format!("{}={}", encode_sigv4_component(k), encode_sigv4_component(v)))
        .collect::<Vec<_>>()
        .join("&")
}

fn extract_uuid_json_stem(name: &str) -> Option<String> {
    let stem = name.strip_suffix(".json")?;
    uuid::Uuid::parse_str(stem).ok()?;
    Some(stem.to_string())
}

fn parse_s3_list_objects_v2(
    xml: &str,
    expected_prefix: &str,
) -> Result<(Vec<String>, Option<String>), String> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    let doc = roxmltree::Document::parse(trimmed)
        .map_err(|_| "无法解析 S3 对象列表响应（XML 格式无效）".to_string())?;
    let mut ids = Vec::new();
    for node in doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "Contents")
    {
        let Some(key) = node
            .children()
            .find(|c| c.is_element() && c.tag_name().name() == "Key")
            .and_then(|c| c.text())
            .map(str::trim)
        else {
            continue;
        };
        let Some(rel) = key.strip_prefix(expected_prefix) else {
            continue;
        };
        if rel.contains('/') {
            continue;
        }
        if let Some(stem) = extract_uuid_json_stem(rel) {
            ids.push(stem);
        }
    }
    let truncated = doc
        .descendants()
        .find(|n| n.is_element() && n.tag_name().name() == "IsTruncated")
        .and_then(|n| n.text())
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("true"));
    let next_token = if truncated {
        doc.descendants()
            .find(|n| n.is_element() && n.tag_name().name() == "NextContinuationToken")
            .and_then(|n| n.text())
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned)
    } else {
        None
    };
    Ok((ids, next_token))
}

fn parse_webdav_device_listing(xml: &str) -> Result<Vec<String>, String> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    let doc = roxmltree::Document::parse(trimmed)
        .map_err(|_| "无法解析 WebDAV 目录响应（XML 格式无效）".to_string())?;
    let mut ids = BTreeSet::new();
    for response in doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "response")
    {
        let Some(raw_href) = response
            .children()
            .find(|c| c.is_element() && c.tag_name().name() == "href")
            .and_then(|c| c.text())
            .map(str::trim)
            .filter(|v| !v.is_empty())
        else {
            continue;
        };
        let path_part = raw_href
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .trim_end_matches('/');
        let Some(segment) = path_part.rsplit('/').next().filter(|s| !s.is_empty()) else {
            continue;
        };
        let decoded = urlencoding::decode(segment)
            .map(|v| v.into_owned())
            .unwrap_or_else(|_| segment.to_string());
        if let Some(stem) = extract_uuid_json_stem(&decoded) {
            ids.insert(stem);
        }
    }
    Ok(ids.into_iter().collect())
}

fn extract_s3_error_code(xml: &str) -> Option<String> {
    let start = xml.find("<Code>")? + "<Code>".len();
    let end = xml[start..].find("</Code>")?;
    let code = xml[start..start + end].trim();
    if code.is_empty() || code.len() > 64 {
        return None;
    }
    Some(code.to_string())
}

fn sanitize_endpoint_url(url: &Url) -> String {
    let mut sanitized = url.clone();
    let _ = sanitized.set_username("");
    let _ = sanitized.set_password(None);
    sanitized.to_string()
}

async fn within_transfer_deadline<T>(
    work: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    match tokio::time::timeout(OBJECT_TRANSFER_DEADLINE, work).await {
        Ok(result) => result,
        Err(_) => Err("书库文件传输超过 3 小时，将在下一轮重试".into()),
    }
}

fn http_client() -> Result<Client, String> {
    let builder = Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(READ_IDLE_TIMEOUT);
    #[cfg(any(target_os = "android", target_os = "fuchsia", target_os = "linux"))]
    // The crate default closes a socket after 30 seconds of unacknowledged
    // data, which drops a large upload on a slow link.
    let builder = builder.tcp_user_timeout(Some(Duration::from_secs(180)));
    builder.build().map_err(|error| error.to_string())
}

fn configured_backend(state: &AppState) -> Result<RemoteBackend, String> {
    let settings = settings_object(state)?;
    configured_backend_from(&settings)
}

fn configured_backend_from(settings: &Map<String, Value>) -> Result<RemoteBackend, String> {
    let backend = string_setting(settings, "syncBackend").unwrap_or_default();
    let endpoint = string_setting(settings, "syncEndpoint")
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "请先在桌面端配置同步地址".to_string())?;
    let endpoint = Url::parse(&endpoint).map_err(|e| format!("同步地址无效：{e}"))?;
    if !matches!(endpoint.scheme(), "http" | "https") || !endpoint.has_host() {
        return Err("同步地址必须使用 http 或 https 协议".into());
    }
    let client = http_client()?;
    match backend.as_str() {
        "webdav" => Ok(RemoteBackend::WebDav {
            client,
            endpoint,
            username: string_setting(settings, "syncUsername"),
            password: string_setting(settings, "syncPassword"),
        }),
        "s3" => Ok(RemoteBackend::S3 {
            client,
            endpoint,
            bucket: required_setting(settings, "syncBucket", "S3 Bucket")?,
            region: string_setting(settings, "syncRegion")
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| "us-east-1".into()),
            access_key: required_setting(settings, "syncAccessKey", "S3 Access Key")?,
            secret_key: required_setting(settings, "syncSecretKey", "S3 Secret Key")?,
            prefix: string_setting(settings, "syncPrefix").unwrap_or_else(|| "leeef".into()),
        }),
        _ => Err("请先选择 S3 或 WebDAV 同步后端".into()),
    }
}

fn previous_backend_with_fingerprint(state: &AppState) -> Option<(RemoteBackend, String)> {
    let settings = db::kv_get(state, PREVIOUS_BACKEND_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())?;
    let object = settings.as_object()?;
    let backend = configured_backend_from(object).ok()?;
    Some((backend, backend_fingerprint(object)))
}

fn backend_fingerprint(settings: &Map<String, Value>) -> String {
    const KEYS: &[&str] = &[
        "syncBackend",
        "syncEndpoint",
        "syncUsername",
        "syncPassword",
        "syncBucket",
        "syncRegion",
        "syncAccessKey",
        "syncSecretKey",
        "syncPrefix",
    ];
    let values: BTreeMap<_, _> = KEYS
        .iter()
        .map(|key| (*key, settings.get(*key).cloned().unwrap_or(Value::Null)))
        .collect();
    value_digest(&serde_json::to_value(values).unwrap_or(Value::Null))
}

fn required_setting(
    settings: &Map<String, Value>,
    key: &str,
    label: &str,
) -> Result<String, String> {
    string_setting(settings, key)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| format!("请填写 {label}"))
}

fn string_setting(settings: &Map<String, Value>, key: &str) -> Option<String> {
    settings.get(key)?.as_str().map(ToOwned::to_owned)
}

fn join_url(base: &Url, relative: &str) -> Result<Url, String> {
    let mut value = base.as_str().trim_end_matches('/').to_string();
    value.push('/');
    value.push_str(relative.trim_start_matches('/'));
    Url::parse(&value).map_err(|e| e.to_string())
}

async fn ensure_webdav_parents(
    client: &Client,
    endpoint: &Url,
    path: &str,
    username: Option<&str>,
    password: Option<&str>,
) -> Result<(), String> {
    let parts: Vec<_> = path.split('/').collect();
    for end in 1..parts.len() {
        let url = join_url(endpoint, &parts[..end].join("/"))?;
        let mut request = client.request(Method::from_bytes(b"MKCOL").unwrap(), url);
        if let Some(username) = username {
            request = request.basic_auth(username, password);
        }
        let response = send_webdav_request(request).await?;
        let status = response.status();
        response.bytes().await.map_err(request_error)?;
        if !(status.is_success()
            || status == StatusCode::METHOD_NOT_ALLOWED
            || status == StatusCode::CONFLICT)
        {
            return Err(format!("WebDAV 创建目录失败：{status}"));
        }
    }
    Ok(())
}

fn sign_s3(
    method: &Method,
    url: &Url,
    body: &[u8],
    region: &str,
    access_key: &str,
    secret_key: &str,
) -> Result<(String, String, String), String> {
    let now = time::OffsetDateTime::now_utc();
    let month = u8::from(now.month());
    let date = format!("{:04}{:02}{:02}", now.year(), month, now.day());
    let amz_date = format!(
        "{}T{:02}{:02}{:02}Z",
        date,
        now.hour(),
        now.minute(),
        now.second()
    );
    let payload_hash = hex::encode(Sha256::digest(body));
    let host = match url.port() {
        Some(port) => format!("{}:{port}", url.host_str().ok_or("S3 地址缺少主机名")?),
        None => url.host_str().ok_or("S3 地址缺少主机名")?.to_string(),
    };
    let canonical_headers =
        format!("host:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n");
    let signed_headers = "host;x-amz-content-sha256;x-amz-date";
    let canonical_request = format!(
        "{}\n{}\n{}\n{}\n{}\n{}",
        method.as_str(),
        url.path(),
        url.query().unwrap_or(""),
        canonical_headers,
        signed_headers,
        payload_hash
    );
    let scope = format!("{date}/{region}/s3/aws4_request");
    let string_to_sign = format!(
        "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
        hex::encode(Sha256::digest(canonical_request.as_bytes()))
    );
    let date_key = hmac_sha256(format!("AWS4{secret_key}").as_bytes(), date.as_bytes())?;
    let region_key = hmac_sha256(&date_key, region.as_bytes())?;
    let service_key = hmac_sha256(&region_key, b"s3")?;
    let signing_key = hmac_sha256(&service_key, b"aws4_request")?;
    let signature = hex::encode(hmac_sha256(&signing_key, string_to_sign.as_bytes())?);
    let authorization = format!(
        "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={signature}"
    );
    Ok((authorization, amz_date, payload_hash))
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).map_err(|e| e.to_string())?;
    mac.update(data);
    Ok(mac.finalize().into_bytes().to_vec())
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairResponse {
    nonce: String,
    ciphertext: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PairingSnapshot {
    space: SpaceState,
    devices: Vec<String>,
    configuration: ConfigurationDocument,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryRequest {
    kind: String,
    code_hash: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryResponse {
    kind: String,
    session_id: String,
    port: u16,
    host_public_key: String,
}

fn pairing_proof(
    code: &str,
    session_id: &str,
    device_id: &str,
    public_key: &[u8; 32],
) -> Result<String, String> {
    let mut mac =
        <Hmac<Sha256> as Mac>::new_from_slice(code.as_bytes()).map_err(|e| e.to_string())?;
    mac.update(session_id.as_bytes());
    mac.update(device_id.as_bytes());
    mac.update(public_key);
    Ok(URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes()))
}

fn derive_pairing_key(
    shared_secret: &[u8],
    code: &str,
    session_id: &str,
) -> Result<[u8; 32], String> {
    let hkdf = Hkdf::<Sha256>::new(Some(code.as_bytes()), shared_secret);
    let mut key = [0_u8; 32];
    hkdf.expand(session_id.as_bytes(), &mut key)
        .map_err(|_| "无法派生配对密钥".to_string())?;
    Ok(key)
}

fn encrypt_pairing_snapshot(
    snapshot: &PairingSnapshot,
    key: &[u8; 32],
) -> Result<PairResponse, String> {
    let mut nonce = [0_u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let plaintext = serde_json::to_vec(snapshot).map_err(|e| e.to_string())?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&nonce), plaintext.as_ref())
        .map_err(|_| "无法加密配对快照".to_string())?;
    Ok(PairResponse {
        nonce: URL_SAFE_NO_PAD.encode(nonce),
        ciphertext: URL_SAFE_NO_PAD.encode(ciphertext),
    })
}

fn decrypt_pairing_snapshot(
    response: &PairResponse,
    key: &[u8; 32],
) -> Result<PairingSnapshot, String> {
    let nonce = URL_SAFE_NO_PAD
        .decode(&response.nonce)
        .map_err(|e| e.to_string())?;
    if nonce.len() != 12 {
        return Err("配对快照 nonce 无效".into());
    }
    let ciphertext = URL_SAFE_NO_PAD
        .decode(&response.ciphertext)
        .map_err(|e| e.to_string())?;
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| e.to_string())?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(&nonce), ciphertext.as_ref())
        .map_err(|_| "配对快照校验失败".to_string())?;
    serde_json::from_slice(&plaintext).map_err(|e| e.to_string())
}

fn pairing_code() -> String {
    let mut rng = rand::thread_rng();
    (0..12)
        .map(|_| *PAIRING_ALPHABET.choose(&mut rng).unwrap() as char)
        .collect()
}

fn ensure_space(state: &AppState) -> Result<SpaceState, String> {
    let mut db = state.db.lock().map_err(|error| error.to_string())?;
    let tx = db.transaction().map_err(|error| error.to_string())?;
    if let Some(space) = decode_space(db::kv_get_on(&tx, SPACE_KEY)?)? {
        return Ok(space);
    }
    let mut key = [0_u8; 32];
    rand::thread_rng().fill_bytes(&mut key);
    let space = SpaceState {
        id: uuid::Uuid::new_v4().to_string(),
        key: URL_SAFE_NO_PAD.encode(key),
    };
    db::kv_set_on(
        &tx,
        SPACE_KEY,
        &serde_json::to_string(&space).map_err(|error| error.to_string())?,
    )?;
    write_roster(
        &tx,
        &BTreeSet::from([state.device_id.clone()]),
        &BTreeMap::new(),
        &BTreeMap::new(),
    )?;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(space)
}

fn load_space(state: &AppState) -> Result<Option<SpaceState>, String> {
    decode_space(db::kv_get(state, SPACE_KEY)?)
}

fn decode_space(value: Option<String>) -> Result<Option<SpaceState>, String> {
    value
        .map(|value| serde_json::from_str(&value).map_err(|error| error.to_string()))
        .transpose()
}

fn load_devices(state: &AppState) -> Result<Vec<String>, String> {
    Ok(db::kv_get(state, DEVICES_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_else(|| vec![state.device_id.clone()]))
}

fn load_devices_on(db: &rusqlite::Connection) -> Result<BTreeSet<String>, String> {
    Ok(db::kv_get_on(db, DEVICES_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default())
}

static NATIVE_DEVICE_INFO: std::sync::OnceLock<DeviceProfile> = std::sync::OnceLock::new();
static DETECTED_DEVICE_INFO: std::sync::OnceLock<DeviceProfile> = std::sync::OnceLock::new();

#[cfg_attr(not(mobile), allow(dead_code))]
pub fn set_native_device_info(
    name: Option<String>,
    model: Option<String>,
    os_version: Option<String>,
) {
    let _ = NATIVE_DEVICE_INFO.set(clean_device_profile(&DeviceProfile {
        name,
        platform: Some(std::env::consts::OS.into()),
        os_version,
        model,
        last_seen_at: None,
    }));
}

fn detected_os_version() -> Option<String> {
    match os_info::get().version() {
        os_info::Version::Unknown => None,
        version => clean_device_field(&version.to_string(), 32),
    }
}

fn detected_hardware_model() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("sysctl")
            .args(["-n", "hw.model"])
            .output()
        {
            if output.status.success() {
                if let Ok(text) = String::from_utf8(output.stdout) {
                    if let Some(model) = clean_device_field(&text, 60) {
                        return Some(model);
                    }
                }
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(text) = std::fs::read_to_string("/sys/devices/virtual/dmi/id/product_name") {
            if let Some(model) = clean_device_field(&text, 60).filter(|value| {
                !matches!(
                    value.to_ascii_lowercase().as_str(),
                    "system product name" | "to be filled by o.e.m." | "default string" | "none"
                )
            }) {
                return Some(model);
            }
        }
    }
    None
}

fn detected_host_name() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("scutil")
            .args(["--get", "ComputerName"])
            .output()
        {
            if output.status.success() {
                if let Ok(text) = String::from_utf8(output.stdout) {
                    if let Some(name) = clean_device_name(&text) {
                        return Some(name);
                    }
                }
            }
        }
    }
    hostname::get()
        .ok()
        .and_then(|name| name.into_string().ok())
        .and_then(|name| clean_device_name(name.trim().trim_end_matches(".local")))
        .filter(|name| {
            !matches!(
                name.to_ascii_lowercase().as_str(),
                "localhost" | "localhost.localdomain"
            )
        })
}

fn platform_fallback_name() -> String {
    match std::env::consts::OS {
        "android" => "Android",
        "ios" => "iPhone / iPad",
        "macos" => "Mac",
        "windows" => "Windows",
        "linux" => "Linux",
        _ => "Leeef Reader",
    }
    .into()
}

pub(super) fn detected_device_profile() -> DeviceProfile {
    let base = DETECTED_DEVICE_INFO.get_or_init(|| DeviceProfile {
        name: detected_host_name(),
        platform: Some(std::env::consts::OS.into()),
        os_version: detected_os_version(),
        model: detected_hardware_model(),
        last_seen_at: None,
    });
    let mut profile = base.clone();
    if let Some(native) = NATIVE_DEVICE_INFO.get() {
        if native.model.is_some() {
            profile.model = native.model.clone();
        }
        if native.os_version.is_some() {
            profile.os_version = native.os_version.clone();
        }
        if native.name.is_some() {
            profile.name = native.name.clone();
        }
    }
    if profile.name.is_none() {
        profile.name = profile
            .model
            .clone()
            .or_else(|| Some(platform_fallback_name()));
    }
    profile
}

pub(super) fn local_device_profile(state: &AppState) -> DeviceProfile {
    let mut profile = detected_device_profile();
    if let Ok(Some(custom)) = db::kv_get(state, LOCAL_DEVICE_NAME_KEY) {
        if let Some(clean) = clean_device_name(&custom) {
            profile.name = Some(clean);
        }
    }
    profile
}

pub(super) fn local_device_name(state: &AppState) -> String {
    local_device_profile(state)
        .name
        .unwrap_or_else(platform_fallback_name)
}

pub fn set_local_device_name(
    state: &AppState,
    runtime: &SyncRuntime,
    name: Option<String>,
) -> Result<SyncStatus, String> {
    let cleaned = name.as_deref().and_then(clean_device_name);
    if let Some(custom) = &cleaned {
        db::kv_set(state, LOCAL_DEVICE_NAME_KEY, custom)?;
    } else {
        let db = state.db.lock().map_err(|error| error.to_string())?;
        db::kv_delete_on(&db, LOCAL_DEVICE_NAME_KEY)?;
    }
    if let Some(space) = load_space(state)? {
        let mut profile = local_device_profile(state);
        profile.last_seen_at = Some(now_millis());
        let display_name = profile.name.clone().unwrap_or_else(platform_fallback_name);
        let _ = update_roster(state, &space, |devices, names, profiles| {
            devices.insert(state.device_id.clone());
            names.insert(state.device_id.clone(), display_name);
            profiles.insert(state.device_id.clone(), profile);
            Ok(())
        });
        runtime.trigger();
    }
    Ok(runtime.status(state))
}

fn load_device_names(db: &rusqlite::Connection) -> Result<BTreeMap<String, String>, String> {
    Ok(db::kv_get_on(db, DEVICE_NAMES_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default())
}

fn load_device_profiles(
    db: &rusqlite::Connection,
) -> Result<BTreeMap<String, DeviceProfile>, String> {
    Ok(db::kv_get_on(db, DEVICE_PROFILES_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default())
}

fn clean_device_field(text: &str, max_len: usize) -> Option<String> {
    let value: String = text
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(max_len)
        .collect();
    (!value.is_empty()).then_some(value)
}

fn clean_device_name(name: &str) -> Option<String> {
    clean_device_field(name, 60)
}

fn clean_device_profile(profile: &DeviceProfile) -> DeviceProfile {
    DeviceProfile {
        name: profile.name.as_deref().and_then(clean_device_name),
        platform: profile
            .platform
            .as_deref()
            .and_then(|value| clean_device_field(value, 32)),
        os_version: profile
            .os_version
            .as_deref()
            .and_then(|value| clean_device_field(value, 32)),
        model: profile
            .model
            .as_deref()
            .and_then(|value| clean_device_field(value, 60)),
        last_seen_at: profile.last_seen_at,
    }
}

fn merge_device_profile(
    existing: &mut DeviceProfile,
    incoming: &DeviceProfile,
    authoritative: bool,
) {
    let prefer_incoming = authoritative || incoming.last_seen_at > existing.last_seen_at;
    if incoming.name.is_some() && (prefer_incoming || existing.name.is_none()) {
        existing.name = incoming.name.clone();
    }
    if incoming.platform.is_some() && (prefer_incoming || existing.platform.is_none()) {
        existing.platform = incoming.platform.clone();
    }
    if incoming.os_version.is_some() && (prefer_incoming || existing.os_version.is_none()) {
        existing.os_version = incoming.os_version.clone();
    }
    if incoming.model.is_some() && (prefer_incoming || existing.model.is_none()) {
        existing.model = incoming.model.clone();
    }
    existing.last_seen_at = match (existing.last_seen_at, incoming.last_seen_at) {
        (Some(a), Some(b)) => Some(a.max(b)),
        (a, b) => a.or(b),
    };
}

fn check_roster_space(db: &rusqlite::Connection, space: &SpaceState) -> Result<(), String> {
    if decode_space(db::kv_get_on(db, SPACE_KEY)?)?.is_some_and(|current| current.id == space.id) {
        Ok(())
    } else {
        Err("同步空间已更换，请重试。".into())
    }
}

fn configuration_document(
    state: &AppState,
    space: &SpaceState,
) -> Result<ConfigurationDocument, String> {
    let (mut device_names, mut device_profiles) = {
        let db = state.db.lock().map_err(|error| error.to_string())?;
        check_roster_space(&db, space)?;
        (load_device_names(&db)?, load_device_profiles(&db)?)
    };
    let mut own_profile = local_device_profile(state);
    own_profile.last_seen_at = Some(now_millis());
    let own_name = own_profile
        .name
        .clone()
        .unwrap_or_else(platform_fallback_name);
    device_names.insert(state.device_id.clone(), own_name);
    device_profiles.insert(state.device_id.clone(), own_profile);
    Ok(ConfigurationDocument {
        version: 1,
        space_id: space.id.clone(),
        device_id: state.device_id.clone(),
        device_names,
        device_profiles,
        revoked_devices: load_revoked_devices(state)?,
        entries: capture_configuration(state)?,
    })
}

fn refresh_paired_devices(state: &AppState, status: &mut SyncStatus) {
    let local_profile = local_device_profile(state);
    status.current_device = Some(PairedDevice {
        id: state.device_id.clone(),
        name: local_profile.name,
        platform: local_profile.platform,
        os_version: local_profile.os_version,
        model: local_profile.model,
        last_seen_at: status.last_success_at,
    });
    status.paired = false;
    status.paired_devices.clear();
    let Ok(db) = state.db.lock() else { return };
    status.paired = decode_space(db::kv_get_on(&db, SPACE_KEY).ok().flatten())
        .ok()
        .flatten()
        .is_some();
    if !status.paired {
        return;
    }
    let names = load_device_names(&db).unwrap_or_default();
    let profiles = load_device_profiles(&db).unwrap_or_default();
    status.paired_devices = load_devices_on(&db)
        .unwrap_or_default()
        .into_iter()
        .filter(|id| id != &state.device_id)
        .map(|id| {
            let profile = profiles.get(&id);
            PairedDevice {
                name: profile
                    .and_then(|item| item.name.clone())
                    .or_else(|| names.get(&id).cloned()),
                platform: profile.and_then(|item| item.platform.clone()),
                os_version: profile.and_then(|item| item.os_version.clone()),
                model: profile.and_then(|item| item.model.clone()),
                last_seen_at: profile.and_then(|item| item.last_seen_at),
                id,
            }
        })
        .collect();
    status.paired_devices.sort_by(|a, b| {
        a.name
            .is_none()
            .cmp(&b.name.is_none())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });
}

fn load_revoked_devices_on(
    db: &rusqlite::Connection,
) -> Result<BTreeMap<String, u64>, String> {
    Ok(db::kv_get_on(db, REVOKED_DEVICES_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default())
}

pub(in crate::trusted_sync) fn load_revoked_devices(state: &AppState) -> Result<BTreeMap<String, u64>, String> {
    let db = state.db.lock().map_err(|error| error.to_string())?;
    load_revoked_devices_on(&db)
}

fn write_revoked_devices_on(
    db: &rusqlite::Connection,
    revoked: &BTreeMap<String, u64>,
) -> Result<(), String> {
    db::kv_set_on(
        db,
        REVOKED_DEVICES_KEY,
        &serde_json::to_string(revoked).map_err(|e| e.to_string())?,
    )
}

fn merge_revoked_map(
    target: &mut BTreeMap<String, u64>,
    incoming: &BTreeMap<String, u64>,
    own_device_id: &str,
) {
    for (id, &ts) in incoming {
        if id == own_device_id || uuid::Uuid::parse_str(id).is_err() {
            continue;
        }
        let entry = target.entry(id.clone()).or_insert(ts);
        if ts > *entry {
            *entry = ts;
        }
    }
}

fn merge_revoked_devices(
    state: &AppState,
    space: &SpaceState,
    incoming: &BTreeMap<String, u64>,
) -> Result<(), String> {
    if incoming.is_empty() {
        return Ok(());
    }
    let mut db = state.db.lock().map_err(|error| error.to_string())?;
    let tx = db.transaction().map_err(|error| error.to_string())?;
    check_roster_space(&tx, space)?;
    let mut revoked = load_revoked_devices_on(&tx)?;
    let before = revoked.clone();
    merge_revoked_map(&mut revoked, incoming, &state.device_id);
    if revoked != before {
        write_revoked_devices_on(&tx, &revoked)?;
    }
    let mut devices = load_devices_on(&tx)?;
    let mut names = load_device_names(&tx)?;
    let mut profiles = load_device_profiles(&tx)?;
    devices.retain(|id| id == &state.device_id || !revoked.contains_key(id));
    names.retain(|id, _| id == &state.device_id || !revoked.contains_key(id));
    profiles.retain(|id, _| id == &state.device_id || !revoked.contains_key(id));
    write_roster(&tx, &devices, &names, &profiles)?;
    tx.commit().map_err(|error| error.to_string())
}

pub(in crate::trusted_sync) fn unrevoke_device(
    state: &AppState,
    space: &SpaceState,
    device_id: &str,
) -> Result<(), String> {
    let mut db = state.db.lock().map_err(|error| error.to_string())?;
    let tx = db.transaction().map_err(|error| error.to_string())?;
    check_roster_space(&tx, space)?;
    let mut revoked = load_revoked_devices_on(&tx)?;
    if revoked.remove(device_id).is_some() {
        write_revoked_devices_on(&tx, &revoked)?;
    }
    tx.commit().map_err(|error| error.to_string())
}

#[cfg(test)]
pub(crate) fn revoke_device(state: &AppState, device_id: &str) -> Result<(), String> {
    if device_id == state.device_id || uuid::Uuid::parse_str(device_id).is_err() {
        return Err("同步设备标识无效".into());
    }
    let Some(space) = load_space(state)? else {
        return Err("尚未加入同步空间".into());
    };
    let incoming = BTreeMap::from([(device_id.to_string(), now_millis())]);
    merge_revoked_devices(state, &space, &incoming)
}

fn write_roster(
    db: &rusqlite::Connection,
    devices: &BTreeSet<String>,
    names: &BTreeMap<String, String>,
    profiles: &BTreeMap<String, DeviceProfile>,
) -> Result<(), String> {
    db::kv_set_on(
        db,
        DEVICES_KEY,
        &serde_json::to_string(devices).map_err(|e| e.to_string())?,
    )?;
    db::kv_set_on(
        db,
        DEVICE_NAMES_KEY,
        &serde_json::to_string(names).map_err(|e| e.to_string())?,
    )?;
    db::kv_set_on(
        db,
        DEVICE_PROFILES_KEY,
        &serde_json::to_string(profiles).map_err(|e| e.to_string())?,
    )
}

fn update_roster<T>(
    state: &AppState,
    space: &SpaceState,
    update: impl FnOnce(
        &mut BTreeSet<String>,
        &mut BTreeMap<String, String>,
        &mut BTreeMap<String, DeviceProfile>,
    ) -> Result<T, String>,
) -> Result<T, String> {
    let mut db = state.db.lock().map_err(|error| error.to_string())?;
    let tx = db.transaction().map_err(|error| error.to_string())?;
    check_roster_space(&tx, space)?;
    let mut devices = load_devices_on(&tx)?;
    let mut names = load_device_names(&tx)?;
    let mut profiles = load_device_profiles(&tx)?;
    let result = update(&mut devices, &mut names, &mut profiles)?;
    if devices.len() > 256 {
        return Err("同步设备数量超出支持范围".into());
    }
    write_roster(&tx, &devices, &names, &profiles)?;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(result)
}

fn remember_configuration_devices(
    state: &AppState,
    space: &SpaceState,
    documents: &[ConfigurationDocument],
    revoked: &BTreeMap<String, u64>,
) -> Result<(), String> {
    update_roster(state, space, |devices, names, profiles| {
        for document in documents {
            if document.device_id != state.device_id
                && uuid::Uuid::parse_str(&document.device_id).is_ok()
                && !revoked.contains_key(&document.device_id)
            {
                devices.insert(document.device_id.clone());
            }
            for (id, name) in &document.device_names {
                if id == &state.device_id
                    || uuid::Uuid::parse_str(id).is_err()
                    || revoked.contains_key(id)
                {
                    continue;
                }
                if let Some(name) = clean_device_name(name) {
                    devices.insert(id.clone());
                    if id == &document.device_id {
                        names.insert(id.clone(), name.clone());
                        profiles.entry(id.clone()).or_default().name = Some(name);
                    } else {
                        names.entry(id.clone()).or_insert_with(|| name.clone());
                        let entry = profiles.entry(id.clone()).or_default();
                        if entry.name.is_none() {
                            entry.name = Some(name);
                        }
                    }
                }
            }
            for (id, profile) in &document.device_profiles {
                if id == &state.device_id
                    || uuid::Uuid::parse_str(id).is_err()
                    || revoked.contains_key(id)
                {
                    continue;
                }
                let cleaned = clean_device_profile(profile);
                devices.insert(id.clone());
                let entry = profiles.entry(id.clone()).or_default();
                merge_device_profile(entry, &cleaned, id == &document.device_id);
                if let Some(name) = &entry.name {
                    if id == &document.device_id {
                        names.insert(id.clone(), name.clone());
                    } else {
                        names.entry(id.clone()).or_insert_with(|| name.clone());
                    }
                }
            }
        }
        Ok(())
    })
}

fn settings_object(state: &AppState) -> Result<Map<String, Value>, String> {
    Ok(decode_settings(db::kv_get(state, "settings")?))
}

fn decode_settings(value: Option<String>) -> Map<String, Value> {
    value
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn load_versions(state: &AppState) -> Result<BTreeMap<String, ConfigurationVersion>, String> {
    Ok(db::kv_get(state, VERSIONS_KEY)?
        .and_then(|value| serde_json::from_str(&value).ok())
        .unwrap_or_default())
}

fn save_versions(
    state: &AppState,
    versions: &BTreeMap<String, ConfigurationVersion>,
) -> Result<(), String> {
    db::kv_set(
        state,
        VERSIONS_KEY,
        &serde_json::to_string(versions).map_err(|e| e.to_string())?,
    )
}

fn value_digest(value: &Value) -> String {
    hex::encode(Sha256::digest(value.to_string().as_bytes()))
}

fn sha256_text(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Bytes,
        extract::{Path, State as AxumState},
        http::StatusCode,
        routing::get,
        Router,
    };
    use std::collections::HashMap;
    use std::net::Ipv4Addr;
    use std::ops::Deref;
    use tempfile::{tempdir, TempDir};

    struct TestState {
        app: AppState,
        _dir: TempDir,
    }

    impl Deref for TestState {
        type Target = AppState;

        fn deref(&self) -> &Self::Target {
            &self.app
        }
    }

    fn state(name: &str) -> TestState {
        let dir = tempdir().unwrap();
        let app = db::open(dir.path().join(name)).unwrap();
        TestState { app, _dir: dir }
    }

    #[test]
    fn last_outcome_survives_restart_but_scope_and_pending_count_are_live() {
        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().into()).unwrap();
        let saved = SyncStatus {
            last_attempt_at: Some(123),
            last_success_at: Some(100),
            last_error: Some("offline".into()),
            progress: SyncProgress {
                phase: "downloading".into(),
                completed: 1,
                total: 2,
                current_item: Some("Book".into()),
                current_book_hash: None,
            },
            ..Default::default()
        };
        db::kv_set(
            &state,
            "sync_last_outcome",
            &serde_json::to_string(&saved).unwrap(),
        )
        .unwrap();
        db::kv_set(
            &state,
            "settings",
            r#"{"syncLibrary":true,"autoSync":false}"#,
        )
        .unwrap();
        db::import_book(
            &state,
            "test.txt",
            b"pending",
            "Pending",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        let status = SyncRuntime::default().status(&state);
        assert_eq!(status.last_success_at, Some(100));
        assert_eq!(status.last_error.as_deref(), Some("offline"));
        assert_eq!(status.progress.current_item.as_deref(), Some("Book"));
        assert!(!status.running);
        assert!(status.library_enabled);
        assert!(!status.auto_sync);
        assert_eq!(status.pending_records, Some(1));
    }

    #[test]
    fn configuration_merge_uses_latest_value_per_field() {
        let state = state("merge");
        save_settings(
            &state,
            serde_json::json!({
                "theme": "paper", "fontFamily": "serif", "fontSize": 18, "autoSync": true, "opdsCatalogs": []
            }),
        )
        .unwrap();
        let local = capture_configuration(&state).unwrap();
        assert!(!local.contains_key("theme"));
        assert!(!local.contains_key("opdsCatalogs"));
        let timestamp = local["fontSize"].modified_at + 10;
        let remote = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "remote".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::from([
                (
                    "theme".into(),
                    ConfigurationEntry {
                        value: Value::String("night".into()),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "fontFamily".into(),
                    ConfigurationEntry {
                        value: Value::String("sans".into()),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "fontSize".into(),
                    ConfigurationEntry {
                        value: Value::from(22),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "autoSync".into(),
                    ConfigurationEntry {
                        value: Value::Bool(false),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "opdsCatalogs".into(),
                    ConfigurationEntry {
                        value: serde_json::json!([{"name": "Legacy", "url": "https://example.com"}]),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
            ]),
        };
        assert_eq!(merge_configuration(&state, [remote]).unwrap(), 2);
        let settings = settings_object(&state).unwrap();
        assert_eq!(settings["theme"], "paper");
        assert_eq!(settings["fontFamily"], "sans");
        assert_eq!(settings["fontSize"], 22);
        assert_eq!(settings["autoSync"], true);
        assert_eq!(settings["opdsCatalogs"], serde_json::json!([]));
    }

    #[test]
    fn network_libraries_sync_across_trusted_devices() {
        let state = state("network-libraries-sync");
        save_settings(
            &state,
            serde_json::json!({
                "networkLibraries": [{
                    "id": "src-1",
                    "name": "Home Calibre",
                    "kind": "opds",
                    "url": "https://books.example.com/opds",
                    "authType": "basic",
                    "username": "alice",
                    "password": "secret"
                }]
            }),
        )
        .unwrap();
        let local = capture_configuration(&state).unwrap();
        assert!(local.contains_key("networkLibraries"));

        let timestamp = local["networkLibraries"].modified_at + 10;
        let remote = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "desktop".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::from([(
                "networkLibraries".into(),
                ConfigurationEntry {
                    value: serde_json::json!([
                        {
                            "id": "src-1",
                            "name": "Home Calibre",
                            "kind": "opds",
                            "url": "https://books.example.com/opds",
                            "authType": "basic",
                            "username": "alice",
                            "password": "rotated"
                        },
                        {
                            "id": "src-2",
                            "name": "NAS WebDAV",
                            "kind": "webdav",
                            "url": "https://nas.example.com/dav/books/",
                            "authType": "basic",
                            "username": "bob",
                            "password": "dav-secret"
                        }
                    ]),
                    modified_at: timestamp,
                    modified_by: "desktop".into(),
                },
            )]),
        };
        assert_eq!(merge_configuration(&state, [remote]).unwrap(), 1);
        let settings = settings_object(&state).unwrap();
        let libs = settings["networkLibraries"].as_array().unwrap();
        assert_eq!(libs.len(), 2);
        assert_eq!(libs[0]["password"], "rotated");
        assert_eq!(libs[1]["kind"], "webdav");
    }

    #[test]
    fn encrypted_configuration_rejects_wrong_key() {
        let document = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "device".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::new(),
        };
        let bytes = encrypt_document(&document, &[7; 32]).unwrap();
        let decoded: ConfigurationDocument = decrypt_document(&bytes, &[7; 32]).unwrap();
        assert_eq!(decoded.device_id, "device");
        assert!(decrypt_document::<ConfigurationDocument>(&bytes, &[8; 32]).is_err());
    }

    #[test]
    fn pairing_snapshot_uses_shared_secret_and_code() {
        let left = StaticSecret::random_from_rng(rand::rngs::OsRng);
        let right = StaticSecret::random_from_rng(rand::rngs::OsRng);
        let left_shared = left.diffie_hellman(&PublicKey::from(&right));
        let right_shared = right.diffie_hellman(&PublicKey::from(&left));
        let left_key =
            derive_pairing_key(left_shared.as_bytes(), "23456789ABCD", "session").unwrap();
        let right_key =
            derive_pairing_key(right_shared.as_bytes(), "23456789ABCD", "session").unwrap();
        assert_eq!(left_key, right_key);
    }

    #[test]
    fn encrypted_recovery_package_restores_space_and_configuration() {
        let source = state("recovery-source");
        save_settings(
            &source,
            serde_json::json!({
                "theme": "night",
                "fontSize": 20,
                "aiKey": "secret-key",
                "syncBackend": "webdav",
                "syncEndpoint": "https://dav.example.com/leeef"
            }),
        )
        .unwrap();
        let source_space = ensure_space(&source).unwrap();
        let package = export_recovery(&source, "correct horse battery staple").unwrap();
        assert!(!package.contains("secret-key"));

        let restored = state("recovery-target");
        save_settings(
            &restored,
            serde_json::json!({"theme": "paper", "autoSync": false}),
        )
        .unwrap();
        assert!(
            import_recovery(&restored, &package, "wrong password but long enough", false,).is_err()
        );
        import_recovery(&restored, &package, "correct horse battery staple", false).unwrap();
        assert_eq!(load_space(&restored).unwrap().unwrap().id, source_space.id);
        let settings = settings_object(&restored).unwrap();
        assert_eq!(settings["theme"], "paper");
        assert_eq!(settings["fontSize"], 20);
        assert_eq!(settings["aiKey"], "secret-key");
        assert_eq!(settings["autoSync"], false);
    }

    #[test]
    fn recovery_does_not_replace_another_space_without_confirmation() {
        let source = state("recovery-replace-source");
        save_settings(&source, serde_json::json!({"fontSize": 20})).unwrap();
        ensure_space(&source).unwrap();
        let package = export_recovery(&source, "twelve-character-password").unwrap();

        let target = state("recovery-replace-target");
        let old_space = ensure_space(&target).unwrap();
        let old_peer = uuid::Uuid::new_v4().to_string();
        update_roster(&target, &old_space, |devices, names, _| {
            devices.insert(old_peer.clone());
            names.insert(old_peer.clone(), "Old peer".into());
            Ok(())
        })
        .unwrap();
        assert!(import_recovery(&target, &package, "twelve-character-password", false,).is_err());
        assert_eq!(
            SyncRuntime::default().status(&target).paired_devices[0].id,
            old_peer
        );
        assert!(import_recovery(&target, &package, "twelve-character-password", true,).is_ok());
        let restored = SyncRuntime::default().status(&target);
        assert_eq!(restored.paired_devices.len(), 1);
        assert_eq!(restored.paired_devices[0].id, source.device_id);
        assert!(restored.paired_devices[0].name.is_some());
    }

    #[tokio::test]
    async fn desktop_change_reaches_paired_device_on_next_sync() {
        type Documents = Arc<Mutex<HashMap<String, Vec<u8>>>>;
        async fn read(
            AxumState(documents): AxumState<Documents>,
            Path(path): Path<String>,
        ) -> Result<Vec<u8>, StatusCode> {
            documents
                .lock()
                .unwrap()
                .get(&path)
                .cloned()
                .ok_or(StatusCode::NOT_FOUND)
        }
        async fn write(
            AxumState(documents): AxumState<Documents>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> StatusCode {
            documents.lock().unwrap().insert(path, body.to_vec());
            StatusCode::NO_CONTENT
        }

        let documents: Documents = Arc::new(Mutex::new(HashMap::new()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .with_state(documents.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let desktop = state("desktop-sync");
        let phone = state("phone-sync");
        let endpoint = format!("http://{address}");
        save_settings(
            &desktop,
            serde_json::json!({
                "theme": "paper",
                "fontSize": 18,
                "syncBackend": "webdav",
                "syncEndpoint": endpoint
            }),
        )
        .unwrap();
        save_settings(&phone, serde_json::json!({"theme": "sepia"})).unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        let legacy = SyncRuntime::default().status(&phone);
        assert_eq!(legacy.paired_devices.len(), 1);
        assert_eq!(legacy.paired_devices[0].id, desktop.device_id);
        assert!(legacy.paired_devices[0].name.is_none());
        apply_pairing_configuration(
            &phone,
            ConfigurationDocument {
                version: 1,
                space_id: space.id.clone(),
                device_id: desktop.device_id.clone(),
                device_names: BTreeMap::new(),
                device_profiles: BTreeMap::new(),
                revoked_devices: BTreeMap::new(),
                entries: capture_configuration(&desktop).unwrap(),
            },
        )
        .unwrap();
        assert_eq!(settings_object(&phone).unwrap()["theme"], "sepia");

        let tablet_id = uuid::Uuid::new_v4().to_string();
        update_roster(&desktop, &space, |ids, names, _| {
            ids.insert(tablet_id.clone());
            names.insert(tablet_id.clone(), "Test tablet".into());
            Ok(())
        })
        .unwrap();
        synchronize(&desktop).await.unwrap();
        let mut updated = settings_object(&desktop).unwrap();
        updated.insert("theme".into(), Value::String("night".into()));
        updated.insert("fontSize".into(), Value::from(20));
        save_settings(&desktop, Value::Object(updated)).unwrap();
        synchronize(&desktop).await.unwrap();
        assert_eq!(synchronize(&phone).await.unwrap(), 1);
        assert_eq!(settings_object(&phone).unwrap()["fontSize"], 20);
        assert_eq!(settings_object(&phone).unwrap()["theme"], "sepia");
        let synced = SyncRuntime::default().status(&phone);
        assert_eq!(synced.paired_devices.len(), 2);
        assert!(synced
            .paired_devices
            .iter()
            .any(|device| device.id == desktop.device_id && device.name.is_some()));
        assert!(synced
            .paired_devices
            .iter()
            .any(|device| device.id == tablet_id && device.name.as_deref() == Some("Test tablet")));

        let mut migrated = settings_object(&desktop).unwrap();
        migrated.insert("fontSize".into(), Value::from(22));
        migrated.insert(
            "syncEndpoint".into(),
            Value::String(format!("{endpoint}/next")),
        );
        save_settings(&desktop, Value::Object(migrated)).unwrap();
        synchronize(&desktop).await.unwrap();
        assert!(synchronize(&phone).await.unwrap() >= 2);
        let phone_settings = settings_object(&phone).unwrap();
        assert_eq!(phone_settings["fontSize"], 22);
        assert_eq!(phone_settings["theme"], "sepia");
        assert_eq!(phone_settings["syncEndpoint"], format!("{endpoint}/next"));
        synchronize(&phone).await.unwrap();

        let mut settings = settings_object(&desktop).unwrap();
        settings.insert("syncLibrary".into(), Value::Bool(true));
        save_settings(&desktop, Value::Object(settings)).unwrap();
        let book = db::import_book(
            &desktop,
            "test.txt",
            b"private book content",
            "Book",
            None,
            "text/plain",
            Some(b"cover bytes"),
        )
        .unwrap();
        db::save_progress(&desktop, &book.id, "chapter-3", 0.3, None, None).unwrap();
        synchronize(&desktop).await.unwrap();
        let reports = Mutex::new(Vec::<SyncProgress>::new());
        let report = |p| reports.lock().unwrap().push(p);
        synchronize_library_with_progress(&desktop, &report, &|_| {})
            .await
            .unwrap();
        assert!(reports
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.phase == "uploading" && p.completed == 2 && p.total == 2));
        assert!(reports
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.current_item.as_deref() == Some("Book")));
        assert_eq!(library_sync::pending_count(&desktop).unwrap(), 0);
        reports.lock().unwrap().clear();
        synchronize(&phone).await.unwrap();
        let object_path = format!(
            "next/trusted/{}/library/objects/{}",
            load_space(&desktop).unwrap().unwrap().id,
            book.sha256
        );
        let ciphertext = documents.lock().unwrap().remove(&object_path).unwrap();
        assert!(!String::from_utf8_lossy(&ciphertext).contains("private book content"));
        assert!(synchronize_library_with_progress(&phone, &report, &|_| {})
            .await
            .is_err());
        assert_eq!(reports.lock().unwrap().last().unwrap().phase, "downloading");
        assert!(reports
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .current_item
            .is_some());
        let placeholder_books = db::list_books(&phone).unwrap();
        assert_eq!(placeholder_books.len(), 1);
        assert_eq!(placeholder_books[0].title, "Book");
        assert!(!placeholder_books[0].is_available_locally);
        assert_eq!(
            db::book_cover(&phone, &placeholder_books[0].id).unwrap(),
            b"cover bytes"
        );
        documents.lock().unwrap().insert(object_path, ciphertext);
        reports.lock().unwrap().clear();
        assert!(
            synchronize_library_with_progress(&phone, &report, &|_| {})
                .await
                .unwrap()
                > 0
        );
        let phases: Vec<_> = reports
            .lock()
            .unwrap()
            .iter()
            .map(|p| p.phase.clone())
            .collect();
        let merge_at = phases.iter().position(|phase| phase == "merging").unwrap();
        let download_at = phases
            .iter()
            .position(|phase| phase == "downloading")
            .unwrap();
        assert!(merge_at < download_at, "{phases:?}");
        assert!(reports
            .lock()
            .unwrap()
            .iter()
            .any(|p| p.phase == "downloading" && p.completed == p.total && p.total > 0));
        let phone_book = db::list_books(&phone).unwrap().remove(0);
        assert!(phone_book.is_available_locally);
        assert_eq!(
            db::book_bytes(&phone, &phone_book.id).unwrap(),
            b"private book content"
        );
        assert_eq!(
            db::book_cover(&phone, &phone_book.id).unwrap(),
            b"cover bytes"
        );
        assert_eq!(phone_book.locator.as_deref(), Some("chapter-3"));
        let excerpt = db::upsert_excerpt(
            &phone,
            &phone_book.id,
            "chapter-3",
            "quote",
            Some("offline note"),
            "yellow",
        )
        .unwrap();
        db::save_progress(&phone, &phone_book.id, "chapter-1", 0.1, None, None).unwrap();
        synchronize_library(&phone).await.unwrap();
        synchronize_library(&desktop).await.unwrap();
        assert_eq!(
            db::list_excerpts(&desktop, Some(&book.id)).unwrap()[0]
                .note
                .as_deref(),
            Some("offline note")
        );
        assert_eq!(
            db::list_books(&desktop).unwrap()[0].locator.as_deref(),
            Some("chapter-1")
        );
        db::delete_excerpt(&phone, &excerpt).unwrap();
        synchronize_library(&phone).await.unwrap();
        synchronize_library(&desktop).await.unwrap();
        assert!(db::list_excerpts(&desktop, Some(&book.id))
            .unwrap()
            .is_empty());
        assert_eq!(synchronize_library(&desktop).await.unwrap(), 0);
    }

    fn sample_record(
        table: &str,
        key: &str,
        modified_at: i64,
        deleted: bool,
        data: Value,
    ) -> library_sync::Record {
        library_sync::Record {
            table: table.into(),
            key: key.into(),
            modified_at,
            device_id: "device".into(),
            deleted,
            data,
        }
    }

    #[test]
    fn library_objects_round_trip_raw_bytes_and_legacy_json() {
        let key = [3_u8; 32];
        let raw = encrypt_library_object(b"raw-book-bytes", &key).unwrap();
        assert!(raw.starts_with(LIBRARY_OBJECT_MAGIC));
        assert!(!raw
            .windows(b"raw-book-bytes".len())
            .any(|window| window == b"raw-book-bytes"));
        assert_eq!(
            decrypt_library_object(&raw, &key).unwrap(),
            b"raw-book-bytes"
        );
        let legacy = encrypt_document(&URL_SAFE_NO_PAD.encode(b"legacy-book"), &key).unwrap();
        assert_eq!(
            decrypt_library_object(&legacy, &key).unwrap(),
            b"legacy-book"
        );
        assert!(decrypt_library_object(&raw, &[4_u8; 32]).is_err());
    }

    #[test]
    fn ready_snapshot_omits_books_whose_file_is_not_uploaded() {
        let ready_hash = "a".repeat(64);
        let waiting_hash = "b".repeat(64);
        let records = vec![
            sample_record(
                "books",
                "1",
                1,
                false,
                serde_json::json!({"id": ready_hash, "sha256": ready_hash, "is_deleted": 0}),
            ),
            sample_record(
                "excerpts",
                "2",
                2,
                false,
                serde_json::json!({"book_id": ready_hash}),
            ),
            sample_record(
                "books",
                "3",
                3,
                false,
                serde_json::json!({"id": waiting_hash, "sha256": waiting_hash, "is_deleted": 0}),
            ),
            sample_record(
                "excerpts",
                "4",
                4,
                false,
                serde_json::json!({"book_id": waiting_hash}),
            ),
            sample_record(
                "excerpts",
                "5",
                5,
                true,
                serde_json::json!({"book_id": waiting_hash}),
            ),
            sample_record(
                "bookshelves",
                "6",
                6,
                false,
                serde_json::json!({"id": "shelf"}),
            ),
        ];
        let ready = BTreeSet::from([ready_hash]);
        let published = records_with_ready_books(&records, &ready);
        let keys: Vec<_> = published.iter().map(|record| record.key.as_str()).collect();
        assert_eq!(keys, ["1", "2", "5", "6"]);
        assert_eq!(uploaded_revision(&records, &published), Some(2));
        assert_eq!(uploaded_revision(&records, &records), Some(6));
    }

    #[tokio::test]
    async fn one_failed_upload_still_publishes_the_smaller_book() {
        type Documents = Arc<Mutex<HashMap<String, Vec<u8>>>>;
        type Blocked = Arc<Mutex<String>>;
        async fn read(
            AxumState((documents, _)): AxumState<(Documents, Blocked)>,
            Path(path): Path<String>,
        ) -> Result<Vec<u8>, StatusCode> {
            documents
                .lock()
                .unwrap()
                .get(&path)
                .cloned()
                .ok_or(StatusCode::NOT_FOUND)
        }
        async fn write(
            AxumState((documents, blocked)): AxumState<(Documents, Blocked)>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> StatusCode {
            let blocked = blocked.lock().unwrap().clone();
            if !blocked.is_empty() && path.ends_with(&blocked) {
                return StatusCode::INTERNAL_SERVER_ERROR;
            }
            documents.lock().unwrap().insert(path, body.to_vec());
            StatusCode::NO_CONTENT
        }

        let documents: Documents = Arc::new(Mutex::new(HashMap::new()));
        let blocked: Blocked = Arc::new(Mutex::new(String::new()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .with_state((documents.clone(), blocked.clone()));
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let desktop = state("partial-desktop");
        let phone = state("partial-phone");
        let endpoint = format!("http://{address}");
        save_settings(
            &desktop,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        save_settings(
            &phone,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();
        let small = db::import_book(
            &desktop,
            "small.txt",
            b"small-book-content",
            "Small",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        let large_bytes = vec![9_u8; 8192];
        let large = db::import_book(
            &desktop,
            "large.txt",
            &large_bytes,
            "Large",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        *blocked.lock().unwrap() = large.sha256.clone();

        let reports = Mutex::new(Vec::<SyncProgress>::new());
        let report = |progress| reports.lock().unwrap().push(progress);
        let error = synchronize_library_with_progress(&desktop, &report, &|_| {})
            .await
            .unwrap_err();
        assert!(error.contains("Large"), "{error}");
        let labels: Vec<_> = reports
            .lock()
            .unwrap()
            .iter()
            .filter_map(|progress| progress.current_item.clone())
            .collect();
        let small_at = labels.iter().position(|label| label == "Small").unwrap();
        let large_at = labels.iter().position(|label| label == "Large").unwrap();
        assert!(small_at < large_at);
        let stored = documents.lock().unwrap().clone();
        assert!(stored.keys().any(|path| path.ends_with(&small.sha256)));
        assert!(!stored.keys().any(|path| path.ends_with(&large.sha256)));
        let snapshot_bytes = stored
            .iter()
            .find(|(path, _)| path.ends_with(&format!("{}.json", desktop.device_id)))
            .map(|(_, bytes)| bytes.clone())
            .unwrap();
        let snapshot: Snapshot =
            decrypt_document(&snapshot_bytes, &space.key_bytes().unwrap()).unwrap();
        assert!(snapshot
            .assets
            .iter()
            .any(|asset| asset.book_hash == small.sha256 && asset.book_bytes > 0));
        assert!(snapshot
            .assets
            .iter()
            .all(|asset| asset.book_hash != large.sha256));
        let small_object = stored
            .iter()
            .find(|(path, _)| path.ends_with(&small.sha256))
            .map(|(_, bytes)| bytes.clone())
            .unwrap();
        assert!(small_object.starts_with(LIBRARY_OBJECT_MAGIC));
        assert!(library_sync::pending_count(&desktop).unwrap() > 0);

        synchronize_library(&phone).await.unwrap();
        let phone_books = db::list_books(&phone).unwrap();
        assert_eq!(phone_books.len(), 2);
        let phone_small = phone_books
            .iter()
            .find(|book| book.title == "Small")
            .unwrap();
        let phone_large = phone_books
            .iter()
            .find(|book| book.title == "Large")
            .unwrap();
        assert!(phone_small.is_available_locally);
        assert!(!phone_large.is_available_locally);
        assert_eq!(
            db::book_bytes(&phone, &phone_small.id).unwrap(),
            b"small-book-content"
        );
        // Phone's placeholder book must not trigger a false missing-file error on subsequent syncs.
        synchronize_library(&phone).await.unwrap();
        assert_eq!(library_sync::pending_count(&phone).unwrap(), 0);
        let (wait_msg, trigger_sync) = download_book_file(&phone, &phone_large.id)
            .await
            .err()
            .unwrap();
        assert!(wait_msg.contains("仍在从其他设备上传"), "{wait_msg}");
        assert!(trigger_sync);

        *blocked.lock().unwrap() = String::new();
        synchronize_library(&desktop).await.unwrap();
        assert_eq!(library_sync::pending_count(&desktop).unwrap(), 0);
        synchronize_library(&phone).await.unwrap();
        let mut titles: Vec<_> = db::list_books(&phone)
            .unwrap()
            .into_iter()
            .map(|book| book.title)
            .collect();
        titles.sort();
        assert_eq!(titles, ["Large", "Small"]);
        let large_book = db::list_books(&phone)
            .unwrap()
            .into_iter()
            .find(|book| book.title == "Large")
            .unwrap();
        assert!(large_book.is_available_locally);
        assert_eq!(db::book_bytes(&phone, &large_book.id).unwrap(), large_bytes);
    }

    fn queued_upload(size: u64, hash: &str) -> ObjectUpload {
        ObjectUpload {
            size,
            hash: hash.into(),
            book_hash: hash.into(),
            is_cover: false,
            path: std::path::PathBuf::new(),
            cache_key: String::new(),
            label: hash.into(),
        }
    }

    #[test]
    fn books_at_least_100_mib_wait_behind_smaller_uploads() {
        let (ordinary, deferred) = split_uploads(vec![
            queued_upload(LARGE_BOOK_BYTES + 10, "c"),
            queued_upload(50, "b"),
            queued_upload(LARGE_BOOK_BYTES, "a"),
            queued_upload(1024, "d"),
        ]);
        let ordinary_sizes: Vec<_> = ordinary.iter().map(|item| item.size).collect();
        let deferred_hashes: Vec<_> = deferred.iter().map(|item| item.hash.as_str()).collect();
        assert_eq!(ordinary_sizes, [50, 1024]);
        assert_eq!(deferred_hashes, ["a", "c"]);
    }

    #[tokio::test]
    async fn hundred_mebibyte_book_is_published_after_smaller_books() {
        type Documents = Arc<Mutex<HashMap<String, Vec<u8>>>>;
        #[derive(Default)]
        struct Trace {
            order: Vec<String>,
            snapshots: Vec<Vec<u8>>,
        }
        type Traces = Arc<Mutex<Trace>>;
        async fn read(
            AxumState((documents, _)): AxumState<(Documents, Traces)>,
            Path(path): Path<String>,
        ) -> Result<Vec<u8>, StatusCode> {
            documents
                .lock()
                .unwrap()
                .get(&path)
                .cloned()
                .ok_or(StatusCode::NOT_FOUND)
        }
        async fn write(
            AxumState((documents, trace)): AxumState<(Documents, Traces)>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> StatusCode {
            let mut trace = trace.lock().unwrap();
            if path.ends_with(".json") {
                trace.snapshots.push(body.to_vec());
            }
            trace.order.push(path.clone());
            drop(trace);
            documents.lock().unwrap().insert(path, body.to_vec());
            StatusCode::NO_CONTENT
        }

        let documents: Documents = Arc::new(Mutex::new(HashMap::new()));
        let trace: Traces = Arc::new(Mutex::new(Trace::default()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .layer(axum::extract::DefaultBodyLimit::disable())
            .with_state((documents.clone(), trace.clone()));
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let desktop = state("large-queue-desktop");
        save_settings(
            &desktop,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": format!("http://{address}"),
                "syncLibrary": true
            }),
        )
        .unwrap();
        let space = ensure_space(&desktop).unwrap();
        let small = db::import_book(
            &desktop,
            "small.txt",
            b"small-book-content",
            "Small",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        let large = db::import_book(
            &desktop,
            "large.bin",
            &vec![7_u8; LARGE_BOOK_BYTES as usize],
            "Huge",
            None,
            "application/octet-stream",
            None,
        )
        .unwrap();
        synchronize_library(&desktop).await.unwrap();

        let trace = trace.lock().unwrap();
        let snapshot_positions: Vec<_> = trace
            .order
            .iter()
            .enumerate()
            .filter_map(|(index, path)| path.ends_with(".json").then_some(index))
            .collect();
        let small_at = trace
            .order
            .iter()
            .position(|path| path.ends_with(&small.sha256))
            .unwrap();
        let large_at = trace
            .order
            .iter()
            .position(|path| path.ends_with(&large.sha256))
            .unwrap();
        // Metadata snapshot goes first (before any book file), then small book + snapshot, then huge book.
        assert!(snapshot_positions.len() >= 3, "{snapshot_positions:?}");
        assert!(snapshot_positions[0] < small_at);
        assert!(small_at < snapshot_positions[1]);
        assert!(snapshot_positions[1] < large_at);

        let initial_snapshot: Snapshot =
            decrypt_document(&trace.snapshots[0], &space.key_bytes().unwrap()).unwrap();
        let initial_records = serde_json::to_string(&initial_snapshot.records).unwrap();
        assert!(initial_records.contains(&small.sha256));
        assert!(initial_records.contains(&large.sha256));
        assert!(initial_snapshot.assets.is_empty());

        let mid_snapshot: Snapshot =
            decrypt_document(&trace.snapshots[1], &space.key_bytes().unwrap()).unwrap();
        assert!(mid_snapshot
            .assets
            .iter()
            .any(|asset| asset.book_hash == small.sha256));
        assert!(mid_snapshot
            .assets
            .iter()
            .all(|asset| asset.book_hash != large.sha256));
        assert_eq!(library_sync::pending_count(&desktop).unwrap(), 0);
    }

    #[tokio::test]
    async fn receiver_shows_placeholders_and_covers_before_downloading_book_files() {
        type Documents = Arc<Mutex<HashMap<String, Vec<u8>>>>;
        type BlockedGet = Arc<Mutex<String>>;
        async fn read(
            AxumState((documents, blocked_get)): AxumState<(Documents, BlockedGet)>,
            Path(path): Path<String>,
        ) -> Result<Vec<u8>, StatusCode> {
            let blocked = blocked_get.lock().unwrap().clone();
            if !blocked.is_empty() && path.ends_with(&blocked) {
                return Err(StatusCode::INTERNAL_SERVER_ERROR);
            }
            documents
                .lock()
                .unwrap()
                .get(&path)
                .cloned()
                .ok_or(StatusCode::NOT_FOUND)
        }
        async fn write(
            AxumState((documents, _)): AxumState<(Documents, BlockedGet)>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> StatusCode {
            documents.lock().unwrap().insert(path, body.to_vec());
            StatusCode::NO_CONTENT
        }

        let documents: Documents = Arc::new(Mutex::new(HashMap::new()));
        let blocked_get: BlockedGet = Arc::new(Mutex::new(String::new()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .with_state((documents.clone(), blocked_get.clone()));
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let desktop = state("placeholder-desktop");
        let phone = state("placeholder-phone");
        let endpoint = format!("http://{address}");
        save_settings(
            &desktop,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        save_settings(
            &phone,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();

        let imported = db::import_book(
            &desktop,
            "novel.txt",
            b"full-novel-contents",
            "三体",
            Some("刘慈欣"),
            "text/plain",
            Some(b"fake-cover-png-bytes"),
        )
        .unwrap();
        synchronize_library(&desktop).await.unwrap();

        // Block downloading the actual book file while allowing snapshot and cover download.
        *blocked_get.lock().unwrap() = imported.sha256.clone();
        let observed_states = Mutex::new(Vec::<(String, bool, bool)>::new());
        let on_library = |_notice: LibrarySyncNotice| {
            let books = db::list_books(&phone).unwrap();
            if let Some(book) = books.first() {
                observed_states.lock().unwrap().push((
                    book.title.clone(),
                    book.is_available_locally,
                    book.cover_path.is_some(),
                ));
            }
        };
        let err = synchronize_library_with_progress(&phone, &|_| {}, &on_library)
            .await
            .unwrap_err();
        assert!(err.contains("三体"), "{err}");

        let states = observed_states.lock().unwrap().clone();
        // First notification: book title appears immediately as placeholder before cover/file download.
        assert_eq!(states[0], ("三体".into(), false, false));
        // Second notification: cover attaches to placeholder even though book file download failed.
        assert!(states.contains(&("三体".into(), false, true)), "{states:?}");

        let placeholder = db::list_books(&phone).unwrap().remove(0);
        assert_eq!(placeholder.title, "三体");
        assert!(!placeholder.is_available_locally);
        assert!(placeholder.cover_path.is_some());

        // Now unblock and trigger on-demand download for this specific book.
        *blocked_get.lock().unwrap() = String::new();
        let (downloaded, changed) = download_book_file(&phone, &placeholder.id).await.unwrap();
        assert!(changed);
        assert!(downloaded.is_available_locally);
        assert_eq!(
            db::book_bytes(&phone, &downloaded.id).unwrap(),
            b"full-novel-contents"
        );
    }

    #[test]
    fn custom_device_name_updates_current_device_and_syncs_in_configuration() {
        let local = state("custom-name-local");
        let peer = state("custom-name-peer");
        let space = ensure_space(&local).unwrap();
        let runtime = SyncRuntime::default();

        let renamed = set_local_device_name(&local, &runtime, Some("书房的 MacBook".into())).unwrap();
        let current = renamed.current_device.expect("current device present");
        assert_eq!(current.id, local.device_id);
        assert_eq!(current.name.as_deref(), Some("书房的 MacBook"));
        assert_eq!(current.platform.as_deref(), Some(std::env::consts::OS));

        let doc = configuration_document(&local, &space).unwrap();
        assert_eq!(
            doc.device_names.get(&local.device_id).map(String::as_str),
            Some("书房的 MacBook")
        );
        let published_profile = doc.device_profiles.get(&local.device_id).unwrap();
        assert_eq!(published_profile.name.as_deref(), Some("书房的 MacBook"));
        assert_eq!(
            published_profile.platform.as_deref(),
            Some(std::env::consts::OS)
        );
        assert!(published_profile.last_seen_at.is_some());

        db::kv_set(&peer, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        remember_configuration_devices(&peer, &space, &[doc], &BTreeMap::new()).unwrap();
        let peer_status = SyncRuntime::default().status(&peer);
        assert_eq!(peer_status.paired_devices.len(), 1);
        assert_eq!(peer_status.paired_devices[0].id, local.device_id);
        assert_eq!(
            peer_status.paired_devices[0].name.as_deref(),
            Some("书房的 MacBook")
        );
        assert_eq!(
            peer_status.paired_devices[0].platform.as_deref(),
            Some(std::env::consts::OS)
        );
        assert!(peer_status.paired_devices[0].last_seen_at.is_some());

        let reset = set_local_device_name(&local, &runtime, Some("   ".into())).unwrap();
        assert_ne!(
            reset.current_device.as_ref().and_then(|d| d.name.as_deref()),
            Some("书房的 MacBook")
        );
    }

    #[tokio::test]
    async fn downloading_other_books_does_not_emit_reading_progress_updates() {
        type Documents = Arc<Mutex<HashMap<String, Vec<u8>>>>;
        async fn read(
            AxumState(documents): AxumState<Documents>,
            Path(path): Path<String>,
        ) -> Result<Vec<u8>, StatusCode> {
            documents
                .lock()
                .unwrap()
                .get(&path)
                .cloned()
                .ok_or(StatusCode::NOT_FOUND)
        }
        async fn write(
            AxumState(documents): AxumState<Documents>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> StatusCode {
            documents.lock().unwrap().insert(path, body.to_vec());
            StatusCode::NO_CONTENT
        }

        let documents: Documents = Arc::new(Mutex::new(HashMap::new()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .with_state(documents.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let desktop = state("notice-desktop");
        let phone = state("notice-phone");
        let endpoint = format!("http://{address}");
        save_settings(
            &desktop,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        save_settings(
            &phone,
            serde_json::json!({
                "syncBackend": "webdav",
                "syncEndpoint": endpoint,
                "syncLibrary": true
            }),
        )
        .unwrap();

        let active_book = db::import_book(
            &phone,
            "jiuliu.txt",
            b"active book content",
            "九流闲人",
            Some("九城君"),
            "text/plain",
            None,
        )
        .unwrap();
        db::save_progress(
            &phone,
            &active_book.id,
            "epubcfi(/6/2!/4/2)",
            0.001,
            Some("第1章 义庄主人"),
            None,
        )
        .unwrap();

        db::import_book(
            &desktop,
            "shangjunshu.txt",
            b"another book content",
            "商君书",
            None,
            "text/plain",
            Some(b"cover-bytes"),
        )
        .unwrap();
        synchronize_library(&desktop).await.unwrap();

        let notices = Mutex::new(Vec::<LibrarySyncNotice>::new());
        let on_library = |notice: LibrarySyncNotice| notices.lock().unwrap().push(notice);
        synchronize_library_with_progress(&phone, &|_| {}, &on_library)
            .await
            .unwrap();

        let captured = notices.lock().unwrap().clone();
        assert!(
            captured.len() >= 3,
            "expected metadata + cover + book download notices, got {captured:?}"
        );
        assert!(
            captured.iter().all(|n| n.updated_progress.is_empty()),
            "downloading other books must not emit reading progress updates: {captured:?}"
        );
        assert!(
            captured.iter().all(|n| !n.marks_changed),
            "downloading other books must not emit marks updates: {captured:?}"
        );

        // Now desktop advances reading progress on the active book -> phone receives one targeted update.
        synchronize_library(&desktop).await.unwrap();
        let desktop_active = db::list_books(&desktop)
            .unwrap()
            .into_iter()
            .find(|b| b.sha256 == active_book.sha256)
            .unwrap();
        db::save_progress(
            &desktop,
            &desktop_active.id,
            "epubcfi(/6/20!/4/2)",
            0.42,
            Some("第10章"),
            None,
        )
        .unwrap();
        synchronize_library(&desktop).await.unwrap();

        notices.lock().unwrap().clear();
        synchronize_library_with_progress(&phone, &|_| {}, &on_library)
            .await
            .unwrap();
        let progress_updates: Vec<_> = notices
            .lock()
            .unwrap()
            .iter()
            .flat_map(|n| n.updated_progress.clone())
            .collect();
        assert_eq!(
            progress_updates,
            vec![library_sync::SyncedProgressUpdate {
                book_id: active_book.id,
                locator: "epubcfi(/6/20!/4/2)".into(),
                progress: 0.42,
                chapter_title: Some("第10章".into()),
            }]
        );
    }

    #[test]
    fn ui_locale_keys_never_sync_across_devices() {
        let state = state("ui-locale-local-only");
        save_settings(
            &state,
            serde_json::json!({
                "fontSize": 18,
                "uiLocale": "ja",
                "locale": "ja"
            }),
        )
        .unwrap();

        let captured = capture_configuration(&state).unwrap();
        assert!(!captured.contains_key("uiLocale"));
        assert!(!captured.contains_key("locale"));

        let timestamp = captured["fontSize"].modified_at + 100;
        let remote = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "remote".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::from([
                (
                    "fontSize".into(),
                    ConfigurationEntry {
                        value: Value::from(22),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "uiLocale".into(),
                    ConfigurationEntry {
                        value: Value::String("de".into()),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
                (
                    "locale".into(),
                    ConfigurationEntry {
                        value: Value::String("de".into()),
                        modified_at: timestamp,
                        modified_by: "remote".into(),
                    },
                ),
            ]),
        };

        merge_configuration(&state, [remote.clone()]).unwrap();
        let merged = settings_object(&state).unwrap();
        assert_eq!(merged.get("fontSize"), Some(&Value::from(22)));
        assert_eq!(merged.get("uiLocale"), Some(&Value::String("ja".into())));
        assert_eq!(merged.get("locale"), Some(&Value::String("ja".into())));

        let (paired, versions, _) = pairing_configuration(merged, remote);
        assert_eq!(paired.get("uiLocale"), Some(&Value::String("ja".into())));
        assert_eq!(paired.get("locale"), Some(&Value::String("ja".into())));
        assert!(!versions.contains_key("uiLocale"));
        assert!(!versions.contains_key("locale"));
    }

    #[test]
    fn theme_key_never_syncs_across_devices_or_triggers_sync() {
        let state = state("theme-local-only");
        save_settings(
            &state,
            serde_json::json!({
                "theme": "paper",
                "fontSize": 18
            }),
        )
        .unwrap();

        // Simulate a legacy device that previously stored a version entry for "theme".
        let mut legacy_versions = load_versions(&state).unwrap();
        legacy_versions.insert(
            "theme".into(),
            ConfigurationVersion {
                digest: value_digest(&Value::String("paper".into())),
                modified_at: 1,
                modified_by: state.device_id.clone(),
            },
        );
        save_versions(&state, &legacy_versions).unwrap();

        let captured = capture_configuration(&state).unwrap();
        assert!(!captured.contains_key("theme"));
        assert!(!load_versions(&state).unwrap().contains_key("theme"));

        // Changing only local theme does not trigger background sync.
        let trigger_on_theme = save_settings_and_should_sync(
            &state,
            serde_json::json!({
                "theme": "sepia",
                "fontSize": 18
            }),
        )
        .unwrap();
        assert!(!trigger_on_theme);

        // Changing a portable setting still triggers sync.
        let trigger_on_font = save_settings_and_should_sync(
            &state,
            serde_json::json!({
                "theme": "sepia",
                "fontSize": 20
            }),
        )
        .unwrap();
        assert!(trigger_on_font);

        let captured = capture_configuration(&state).unwrap();
        let timestamp = captured["fontSize"].modified_at + 100;
        let remote = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "mobile".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::from([
                (
                    "theme".into(),
                    ConfigurationEntry {
                        value: Value::String("night".into()),
                        modified_at: timestamp,
                        modified_by: "mobile".into(),
                    },
                ),
                (
                    "fontSize".into(),
                    ConfigurationEntry {
                        value: Value::from(24),
                        modified_at: timestamp,
                        modified_by: "mobile".into(),
                    },
                ),
            ]),
        };

        assert_eq!(merge_configuration(&state, [remote.clone()]).unwrap(), 1);
        let merged = settings_object(&state).unwrap();
        assert_eq!(merged.get("theme"), Some(&Value::String("sepia".into())));
        assert_eq!(merged.get("fontSize"), Some(&Value::from(24)));

        let (paired, versions, _) = pairing_configuration(merged, remote);
        assert_eq!(paired.get("theme"), Some(&Value::String("sepia".into())));
        assert!(!versions.contains_key("theme"));
    }

    #[test]
    fn eink_mode_never_syncs_across_devices_or_triggers_sync() {
        let state = state("eink-local-only");
        save_settings(
            &state,
            serde_json::json!({
                "einkMode": true,
                "volumeKeyPageTurn": true,
                "volumeKeyPageTurnReversed": true,
                "externalDictionaryEnabled": true,
                "externalDictionaryMode": "colordict",
                "externalDictionaryUrlTemplate": "eudic://dict/{word}",
                "fontSize": 18
            }),
        )
        .unwrap();

        let captured = capture_configuration(&state).unwrap();
        assert!(!captured.contains_key("einkMode"));
        assert!(!captured.contains_key("volumeKeyPageTurn"));
        assert!(!captured.contains_key("volumeKeyPageTurnReversed"));
        assert!(!captured.contains_key("externalDictionaryEnabled"));
        assert!(!captured.contains_key("externalDictionaryMode"));
        assert!(!captured.contains_key("externalDictionaryUrlTemplate"));

        let trigger_on_eink = save_settings_and_should_sync(
            &state,
            serde_json::json!({
                "einkMode": false,
                "volumeKeyPageTurn": false,
                "volumeKeyPageTurnReversed": false,
                "externalDictionaryEnabled": false,
                "externalDictionaryMode": "auto",
                "externalDictionaryUrlTemplate": "",
                "fontSize": 18
            }),
        )
        .unwrap();
        assert!(!trigger_on_eink);

        let timestamp = captured["fontSize"].modified_at + 100;
        let remote = ConfigurationDocument {
            version: 1,
            space_id: "space".into(),
            device_id: "desktop".into(),
            device_names: BTreeMap::new(),
            device_profiles: BTreeMap::new(),
            revoked_devices: BTreeMap::new(),
            entries: BTreeMap::from([
                (
                    "einkMode".into(),
                    ConfigurationEntry {
                        value: Value::Bool(true),
                        modified_at: timestamp,
                        modified_by: "desktop".into(),
                    },
                ),
                (
                    "volumeKeyPageTurn".into(),
                    ConfigurationEntry {
                        value: Value::Bool(true),
                        modified_at: timestamp,
                        modified_by: "desktop".into(),
                    },
                ),
                (
                    "volumeKeyPageTurnReversed".into(),
                    ConfigurationEntry {
                        value: Value::Bool(true),
                        modified_at: timestamp,
                        modified_by: "desktop".into(),
                    },
                ),
                (
                    "externalDictionaryEnabled".into(),
                    ConfigurationEntry {
                        value: Value::Bool(true),
                        modified_at: timestamp,
                        modified_by: "desktop".into(),
                    },
                ),
                (
                    "fontSize".into(),
                    ConfigurationEntry {
                        value: Value::from(22),
                        modified_at: timestamp,
                        modified_by: "desktop".into(),
                    },
                ),
            ]),
        };

        assert_eq!(merge_configuration(&state, [remote.clone()]).unwrap(), 1);
        let merged = settings_object(&state).unwrap();
        assert_eq!(merged.get("einkMode"), Some(&Value::Bool(false)));
        assert_eq!(merged.get("volumeKeyPageTurn"), Some(&Value::Bool(false)));
        assert_eq!(
            merged.get("volumeKeyPageTurnReversed"),
            Some(&Value::Bool(false))
        );
        assert_eq!(merged.get("fontSize"), Some(&Value::from(22)));

        let (paired, versions, _) = pairing_configuration(merged, remote);
        assert_eq!(paired.get("einkMode"), Some(&Value::Bool(false)));
        assert_eq!(paired.get("volumeKeyPageTurn"), Some(&Value::Bool(false)));
        assert_eq!(
            paired.get("volumeKeyPageTurnReversed"),
            Some(&Value::Bool(false))
        );
        assert!(!versions.contains_key("einkMode"));
        assert!(!versions.contains_key("volumeKeyPageTurn"));
        assert!(!versions.contains_key("volumeKeyPageTurnReversed"));
        assert!(!versions.contains_key("externalDictionaryEnabled"));
    }

    #[derive(Default)]
    struct CountingStore {
        objects: HashMap<String, (Vec<u8>, String)>,
        puts: Vec<String>,
        gets_ok: Vec<String>,
        gets_not_modified: Vec<String>,
    }

    async fn spawn_etag_server() -> (String, Arc<Mutex<CountingStore>>) {
        use axum::{
            http::{header, HeaderMap},
            response::{IntoResponse, Response},
        };

        async fn read(
            AxumState(store): AxumState<Arc<Mutex<CountingStore>>>,
            Path(path): Path<String>,
            headers: HeaderMap,
        ) -> Response {
            let mut guard = store.lock().unwrap();
            let Some((bytes, etag)) = guard.objects.get(&path).cloned() else {
                return StatusCode::NOT_FOUND.into_response();
            };
            let matched = headers
                .get(header::IF_NONE_MATCH)
                .and_then(|value| value.to_str().ok())
                .is_some_and(|value| value.trim() == etag);
            if matched {
                guard.gets_not_modified.push(path);
                return (StatusCode::NOT_MODIFIED, [(header::ETAG, etag)]).into_response();
            }
            guard.gets_ok.push(path);
            ([(header::ETAG, etag)], bytes).into_response()
        }

        async fn write(
            AxumState(store): AxumState<Arc<Mutex<CountingStore>>>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> Response {
            let bytes = body.to_vec();
            let etag = format!("\"{}\"", db::sha256_hex(&bytes));
            let mut guard = store.lock().unwrap();
            guard.puts.push(path.clone());
            guard.objects.insert(path, (bytes, etag.clone()));
            (StatusCode::OK, [(header::ETAG, etag)]).into_response()
        }

        let store = Arc::new(Mutex::new(CountingStore::default()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read).put(write))
            .with_state(store.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        (format!("http://{address}"), store)
    }

    #[tokio::test]
    async fn idle_sync_skips_redundant_puts_and_uses_etag_conditional_gets() {
        let (endpoint, store) = spawn_etag_server().await;
        let desktop = state("idle-s3-desktop");
        let phone = state("idle-s3-phone");
        let base_settings = serde_json::json!({
            "theme": "paper",
            "fontSize": 18,
            "syncBackend": "s3",
            "syncEndpoint": endpoint,
            "syncBucket": "books",
            "syncRegion": "auto",
            "syncAccessKey": "ak",
            "syncSecretKey": "sk",
            "syncPrefix": "v1",
            "syncLibrary": true
        });
        save_settings(&desktop, base_settings.clone()).unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        save_settings(&phone, base_settings).unwrap();

        let book = db::import_book(
            &desktop,
            "essay.txt",
            b"concise book content",
            "Essay",
            None,
            "text/plain",
            None,
        )
        .unwrap();

        // Initial convergence: desktop publishes config (1 PUT) + book object + library snapshot,
        // then phone pulls and publishes its own converged docs once.
        synchronize(&desktop).await.unwrap();
        assert_eq!(store.lock().unwrap().puts.len(), 1);
        synchronize_library(&desktop).await.unwrap();
        synchronize(&phone).await.unwrap();
        synchronize_library(&phone).await.unwrap();
        // Desktop pulls phone's docs once so both sides converge completely.
        synchronize(&desktop).await.unwrap();
        synchronize_library(&desktop).await.unwrap();
        // Phone publishes its updated snapshot after attaching the book, then desktop observes it once.
        synchronize(&phone).await.unwrap();
        synchronize_library(&phone).await.unwrap();
        synchronize(&desktop).await.unwrap();
        synchronize_library(&desktop).await.unwrap();

        // Now both devices are idle: repeated rounds must emit 0 PUTs and hit 304 on peer GETs.
        {
            let mut guard = store.lock().unwrap();
            guard.puts.clear();
            guard.gets_ok.clear();
            guard.gets_not_modified.clear();
        }
        for _ in 0..3 {
            assert_eq!(synchronize(&desktop).await.unwrap(), 0);
            assert_eq!(synchronize_library(&desktop).await.unwrap(), 0);
            assert_eq!(synchronize(&phone).await.unwrap(), 0);
            assert_eq!(synchronize_library(&phone).await.unwrap(), 0);
        }
        {
            let guard = store.lock().unwrap();
            assert!(
                guard.puts.is_empty(),
                "idle sync must not issue PUTs, got {:?}",
                guard.puts
            );
            assert!(
                guard.gets_ok.is_empty(),
                "idle sync must not re-download unchanged peer docs, got {:?}",
                guard.gets_ok
            );
            assert_eq!(
                guard.gets_not_modified.len(),
                12,
                "expected 3 rounds * 2 devices * 2 conditional GETs = 12 304 responses"
            );
        }

        // Local-only theme change must emit 0 PUTs and leave peer's theme untouched.
        {
            let mut guard = store.lock().unwrap();
            guard.puts.clear();
            guard.gets_ok.clear();
            guard.gets_not_modified.clear();
        }
        let mut theme_only = settings_object(&desktop).unwrap();
        theme_only.insert("theme".into(), Value::String("night".into()));
        save_settings(&desktop, Value::Object(theme_only)).unwrap();
        synchronize(&desktop).await.unwrap();
        assert!(store.lock().unwrap().puts.is_empty());
        assert_eq!(synchronize(&phone).await.unwrap(), 0);
        assert_eq!(settings_object(&phone).unwrap()["theme"], "paper");

        // Portable setting change triggers exactly 1 config PUT and breaks peer's 304 cache.
        {
            let mut guard = store.lock().unwrap();
            guard.puts.clear();
            guard.gets_ok.clear();
            guard.gets_not_modified.clear();
        }
        let mut updated = settings_object(&desktop).unwrap();
        updated.insert("fontSize".into(), Value::from(21));
        save_settings(&desktop, Value::Object(updated)).unwrap();
        synchronize(&desktop).await.unwrap();
        synchronize_library(&desktop).await.unwrap();
        assert_eq!(store.lock().unwrap().puts.len(), 1);
        assert!(store.lock().unwrap().puts[0].contains("/config/"));
        assert_eq!(synchronize(&phone).await.unwrap(), 1);
        assert_eq!(settings_object(&phone).unwrap()["fontSize"], 21);
        assert_eq!(settings_object(&phone).unwrap()["theme"], "paper");

        // Reading progress + excerpt change triggers exactly 1 library snapshot PUT (0 config PUTs).
        {
            let mut guard = store.lock().unwrap();
            guard.puts.clear();
            guard.gets_ok.clear();
            guard.gets_not_modified.clear();
        }
        db::save_progress(&desktop, &book.id, "chapter-2", 0.5, Some("Ch 2"), None).unwrap();
        db::upsert_excerpt(&desktop, &book.id, "chapter-2", "quote", Some("note"), "gold")
            .unwrap();
        synchronize(&desktop).await.unwrap();
        synchronize_library(&desktop).await.unwrap();
        {
            let guard = store.lock().unwrap();
            assert_eq!(guard.puts.len(), 1, "expected single library snapshot PUT");
            assert!(guard.puts[0].contains("/library/devices/"));
        }
        assert!(synchronize_library(&phone).await.unwrap() > 0);
        let phone_book = db::list_books(&phone).unwrap().remove(0);
        assert_eq!(phone_book.locator.as_deref(), Some("chapter-2"));
        assert_eq!(db::list_excerpts(&phone, Some(&phone_book.id)).unwrap().len(), 1);

        // Heartbeat triggers a single config refresh once CONFIG_HEARTBEAT_INTERVAL elapses.
        {
            let mut published = load_published_state(&desktop, CONFIG_PUBLISH_STATE_KEY)
                .unwrap()
                .unwrap();
            published.published_at =
                published.published_at.saturating_sub(CONFIG_HEARTBEAT_INTERVAL.as_millis() as u64 + 1);
            db::kv_set(
                &desktop,
                CONFIG_PUBLISH_STATE_KEY,
                &serde_json::to_string(&published).unwrap(),
            )
            .unwrap();
            store.lock().unwrap().puts.clear();
        }
        synchronize(&desktop).await.unwrap();
        assert_eq!(store.lock().unwrap().puts.len(), 1);
        store.lock().unwrap().puts.clear();
        synchronize(&desktop).await.unwrap();
        assert!(store.lock().unwrap().puts.is_empty());

        // Switching backend prefix publishes to previous_backend only once across idle rounds.
        let mut migrated = settings_object(&desktop).unwrap();
        migrated.insert("syncPrefix".into(), Value::String("v2".into()));
        save_settings(&desktop, Value::Object(migrated)).unwrap();
        store.lock().unwrap().puts.clear();
        synchronize(&desktop).await.unwrap();
        assert_eq!(
            store.lock().unwrap().puts.len(),
            2,
            "expected 1 PUT to previous prefix + 1 PUT to new prefix"
        );
        store.lock().unwrap().puts.clear();
        synchronize(&desktop).await.unwrap();
        assert!(
            store.lock().unwrap().puts.is_empty(),
            "subsequent idle sync must not repeat previous_backend PUTs"
        );
    }

    #[tokio::test]
    async fn failed_book_download_does_not_cache_peer_snapshot_etag() {
        let (endpoint, store) = spawn_etag_server().await;
        let desktop = state("retry-etag-desktop");
        let phone = state("retry-etag-phone");
        let settings = serde_json::json!({
            "syncBackend": "s3",
            "syncEndpoint": endpoint,
            "syncBucket": "books",
            "syncRegion": "auto",
            "syncAccessKey": "ak",
            "syncSecretKey": "sk",
            "syncPrefix": "retry",
            "syncLibrary": true
        });
        save_settings(&desktop, settings.clone()).unwrap();
        let space = ensure_space(&desktop).unwrap();
        let devices = serde_json::to_string(&[&desktop.device_id, &phone.device_id]).unwrap();
        db::kv_set(&desktop, DEVICES_KEY, &devices).unwrap();
        db::kv_set(&phone, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&phone, DEVICES_KEY, &devices).unwrap();
        save_settings(&phone, settings).unwrap();

        let book = db::import_book(
            &desktop,
            "pending.txt",
            b"book bytes",
            "Pending Book",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        synchronize_library(&desktop).await.unwrap();

        let object_path = format!(
            "books/retry/trusted/{}/library/objects/{}",
            space.id, book.sha256
        );
        let removed = store
            .lock()
            .unwrap()
            .objects
            .remove(&object_path)
            .expect("uploaded book object");

        // Round 1 fails to download the missing object; peer snapshot ETag must not be cached.
        assert!(synchronize_library(&phone).await.is_err());
        assert!(!db::list_books(&phone).unwrap()[0].is_available_locally);

        // Restore the object without changing desktop's snapshot ETag.
        store.lock().unwrap().objects.insert(object_path, removed);
        assert!(synchronize_library(&phone).await.unwrap() > 0);
        assert!(db::list_books(&phone).unwrap()[0].is_available_locally);

        // Now that the download succeeded, peer snapshot ETag is cached and next sync gets 304.
        {
            let mut guard = store.lock().unwrap();
            guard.gets_ok.clear();
            guard.gets_not_modified.clear();
            guard.puts.clear();
        }
        assert_eq!(synchronize_library(&phone).await.unwrap(), 0);
        let guard = store.lock().unwrap();
        assert!(guard.gets_ok.is_empty());
        assert_eq!(guard.gets_not_modified.len(), 1);
    }

    #[tokio::test]
    async fn s3_list_objects_discovers_device_joined_via_recovery_and_pulls_new_books() {
        use axum::{
            extract::Query,
            http::{header, HeaderMap},
            response::{IntoResponse, Response},
        };
        use std::collections::HashMap;

        #[derive(Default)]
        struct S3Store {
            objects: HashMap<String, (Vec<u8>, String)>,
        }

        async fn read_or_list(
            AxumState(store): AxumState<Arc<Mutex<S3Store>>>,
            Path(path): Path<String>,
            Query(params): Query<HashMap<String, String>>,
            headers: HeaderMap,
        ) -> Response {
            let guard = store.lock().unwrap();
            if params.get("list-type").map(String::as_str) == Some("2") {
                let bucket_prefix = format!("{}/", path.trim_matches('/'));
                let req_prefix = params.get("prefix").cloned().unwrap_or_default();
                let mut matching: Vec<String> = guard
                    .objects
                    .keys()
                    .filter_map(|full_path| {
                        let key = full_path.strip_prefix(&bucket_prefix)?;
                        key.starts_with(&req_prefix).then(|| key.to_string())
                    })
                    .collect();
                matching.sort();
                // Paginate with 1 item per page to verify continuation-token handling.
                let start: usize = params
                    .get("continuation-token")
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0);
                let end = (start + 1).min(matching.len());
                let is_truncated = end < matching.len();
                let mut xml = String::from(
                    r#"<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">"#,
                );
                xml.push_str(&format!(
                    "<IsTruncated>{}</IsTruncated>",
                    if is_truncated { "true" } else { "false" }
                ));
                if is_truncated {
                    xml.push_str(&format!("<NextContinuationToken>{end}</NextContinuationToken>"));
                }
                for key in &matching[start..end] {
                    xml.push_str(&format!("<Contents><Key>{key}</Key></Contents>"));
                }
                xml.push_str("</ListBucketResult>");
                return (StatusCode::OK, xml).into_response();
            }
            let Some((bytes, etag)) = guard.objects.get(&path).cloned() else {
                return StatusCode::NOT_FOUND.into_response();
            };
            if headers
                .get(header::IF_NONE_MATCH)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.trim() == etag)
            {
                return (StatusCode::NOT_MODIFIED, [(header::ETAG, etag)]).into_response();
            }
            ([(header::ETAG, etag)], bytes).into_response()
        }

        async fn write_obj(
            AxumState(store): AxumState<Arc<Mutex<S3Store>>>,
            Path(path): Path<String>,
            body: Bytes,
        ) -> Response {
            let bytes = body.to_vec();
            let etag = format!("\"{}\"", db::sha256_hex(&bytes));
            store.lock().unwrap().objects.insert(path, (bytes, etag.clone()));
            (StatusCode::OK, [(header::ETAG, etag)]).into_response()
        }

        let store = Arc::new(Mutex::new(S3Store::default()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", get(read_or_list).put(write_obj))
            .with_state(store.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let endpoint = format!("http://{address}");
        let device_a = state("s3-discovery-a");
        let device_b = state("s3-discovery-b");
        let device_c = state("s3-discovery-c");
        let base_settings = serde_json::json!({
            "syncBackend": "s3",
            "syncEndpoint": endpoint,
            "syncBucket": "bucket",
            "syncRegion": "auto",
            "syncAccessKey": "ak",
            "syncSecretKey": "sk",
            "syncPrefix": "leeef",
            "syncLibrary": true
        });
        save_settings(&device_a, base_settings.clone()).unwrap();
        let space = ensure_space(&device_a).unwrap();
        let initial_devices =
            serde_json::to_string(&[&device_a.device_id, &device_b.device_id]).unwrap();
        db::kv_set(&device_a, DEVICES_KEY, &initial_devices).unwrap();
        let recovery = export_recovery(&device_a, "recovery password long").unwrap();

        import_recovery(&device_c, &recovery, "recovery password long", false).unwrap();
        save_settings(&device_c, base_settings).unwrap();
        db::import_book(
            &device_c,
            "recovered.txt",
            b"book from device c",
            "Recovered Book",
            Some("Author C"),
            "text/plain",
            None,
        )
        .unwrap();
        synchronize(&device_c).await.unwrap();
        synchronize_library(&device_c).await.unwrap();

        // Inject a bogus/unauthenticated UUID file in both config and library prefixes:
        // discovery must ignore it and never admit it to trusted_sync_devices.
        let rogue_id = uuid::Uuid::new_v4().to_string();
        {
            let mut guard = store.lock().unwrap();
            guard.objects.insert(
                format!("bucket/leeef/trusted/{}/config/{rogue_id}.json", space.id),
                (b"not-valid-ciphertext".to_vec(), "\"bad1\"".into()),
            );
            guard.objects.insert(
                format!(
                    "bucket/leeef/trusted/{}/library/devices/{rogue_id}.json",
                    space.id
                ),
                (b"not-valid-ciphertext".to_vec(), "\"bad2\"".into()),
            );
        }

        // Device A has never seen device_c in its local DEVICES_KEY yet.
        assert!(!load_devices(&device_a).unwrap().contains(&device_c.device_id));
        synchronize(&device_a).await.unwrap();
        assert!(synchronize_library(&device_a).await.unwrap() > 0);

        let devices_a = load_devices(&device_a).unwrap();
        assert!(devices_a.contains(&device_c.device_id));
        assert!(!devices_a.contains(&rogue_id));
        let books_a = db::list_books(&device_a).unwrap();
        assert_eq!(books_a.len(), 1);
        assert_eq!(books_a[0].title, "Recovered Book");
        assert!(books_a[0].is_available_locally);
    }

    #[tokio::test]
    async fn webdav_propfind_discovers_device_joined_via_recovery_and_revocation_prevents_reflow() {
        use axum::{extract::Request, http::Method as HttpMethod, response::{IntoResponse, Response}};
        use std::collections::HashMap;

        #[derive(Default)]
        struct DavStore {
            objects: HashMap<String, Vec<u8>>,
        }

        async fn handle_dav(
            AxumState(store): AxumState<Arc<Mutex<DavStore>>>,
            req: Request,
        ) -> Response {
            let path = req.uri().path().trim_start_matches('/').to_string();
            let method = req.method().clone();
            if method.as_str() == "MKCOL" {
                return StatusCode::CREATED.into_response();
            }
            if method.as_str() == "PROPFIND" {
                let prefix = if path.is_empty() || path.ends_with('/') {
                    path.clone()
                } else {
                    format!("{path}/")
                };
                let guard = store.lock().unwrap();
                let mut xml = String::from(
                    r#"<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">"#,
                );
                xml.push_str(&format!("<d:response><d:href>/{prefix}</d:href></d:response>"));
                for key in guard.objects.keys() {
                    if let Some(rest) = key.strip_prefix(&prefix) {
                        if !rest.contains('/') {
                            xml.push_str(&format!("<d:response><d:href>/{key}</d:href></d:response>"));
                        }
                    }
                }
                xml.push_str("</d:multistatus>");
                return (StatusCode::MULTI_STATUS, xml).into_response();
            }
            if method == HttpMethod::GET {
                let guard = store.lock().unwrap();
                return match guard.objects.get(&path) {
                    Some(bytes) => (StatusCode::OK, bytes.clone()).into_response(),
                    None => StatusCode::NOT_FOUND.into_response(),
                };
            }
            if method == HttpMethod::PUT {
                let body = axum::body::to_bytes(req.into_body(), usize::MAX)
                    .await
                    .unwrap()
                    .to_vec();
                store.lock().unwrap().objects.insert(path, body);
                return StatusCode::NO_CONTENT.into_response();
            }
            StatusCode::METHOD_NOT_ALLOWED.into_response()
        }

        let store = Arc::new(Mutex::new(DavStore::default()));
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let router = Router::new()
            .fallback(handle_dav)
            .with_state(store.clone());
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });

        let endpoint = format!("http://{address}/dav");
        let device_a = state("dav-discovery-a");
        let device_b = state("dav-discovery-b");
        let device_c = state("dav-discovery-c");
        let base_settings = serde_json::json!({
            "syncBackend": "webdav",
            "syncEndpoint": endpoint,
            "syncLibrary": true
        });
        save_settings(&device_a, base_settings.clone()).unwrap();
        let space = ensure_space(&device_a).unwrap();
        let ab = serde_json::to_string(&[&device_a.device_id, &device_b.device_id]).unwrap();
        db::kv_set(&device_a, DEVICES_KEY, &ab).unwrap();
        db::kv_set(&device_b, SPACE_KEY, &serde_json::to_string(&space).unwrap()).unwrap();
        db::kv_set(&device_b, DEVICES_KEY, &ab).unwrap();
        save_settings(&device_b, base_settings.clone()).unwrap();

        // Device B uploads config and library snapshots, so stale files remain on WebDAV.
        synchronize(&device_b).await.unwrap();
        synchronize_library(&device_b).await.unwrap();

        // Device C joins via recovery package from Device A and uploads a book.
        let recovery = export_recovery(&device_a, "recovery password long").unwrap();
        import_recovery(&device_c, &recovery, "recovery password long", false).unwrap();
        save_settings(&device_c, base_settings).unwrap();
        db::import_book(
            &device_c,
            "dav.txt",
            b"webdav recovered content",
            "WebDAV Book",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        synchronize(&device_c).await.unwrap();
        synchronize_library(&device_c).await.unwrap();

        // Device A discovers Device C over WebDAV PROPFIND and pulls its book.
        synchronize(&device_a).await.unwrap();
        assert!(synchronize_library(&device_a).await.unwrap() > 0);
        assert!(load_devices(&device_a).unwrap().contains(&device_c.device_id));
        assert_eq!(db::list_books(&device_a).unwrap()[0].title, "WebDAV Book");

        // Now Device A revokes Device B while Device B's objects linger on WebDAV.
        revoke_device(&device_a, &device_b.device_id).unwrap();
        synchronize(&device_a).await.unwrap();
        synchronize_library(&device_a).await.unwrap();
        assert!(!load_devices(&device_a).unwrap().contains(&device_b.device_id));

        // Device C syncs, receives the revocation tombstone, removes Device B, and never
        // re-admits Device B during subsequent PROPFIND discovery.
        synchronize(&device_c).await.unwrap();
        synchronize_library(&device_c).await.unwrap();
        assert!(!load_devices(&device_c).unwrap().contains(&device_b.device_id));
        assert!(load_revoked_devices(&device_c)
            .unwrap()
            .contains_key(&device_b.device_id));
    }
}
