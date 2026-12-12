use reqwest::Url;
use rmcp::schemars;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::db::AppState;
use crate::trusted_sync::{self, PairedDevice, SyncConnectionTestResult, SyncRuntime, SyncStatus};

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfigSummary {
    /// Active storage backend: "s3", "webdav", or "" when unconfigured.
    pub backend: String,
    pub endpoint: Option<String>,
    pub bucket: Option<String>,
    pub region: Option<String>,
    pub prefix: Option<String>,
    pub access_key_configured: bool,
    pub secret_key_configured: bool,
    pub username: Option<String>,
    pub password_configured: bool,
    pub sync_library: bool,
    pub auto_sync: bool,
}

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct SyncDeviceSummary {
    pub id: String,
    pub name: Option<String>,
    pub platform: Option<String>,
    pub os_version: Option<String>,
    pub model: Option<String>,
    pub last_seen_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct SyncProgressSummary {
    pub phase: String,
    pub completed: usize,
    pub total: usize,
    pub current_item: Option<String>,
}

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatusOutput {
    pub paired: bool,
    pub configured: bool,
    pub auto_sync: bool,
    pub library_enabled: bool,
    pub running: bool,
    pub last_attempt_at: Option<u64>,
    pub last_success_at: Option<u64>,
    pub last_error: Option<String>,
    pub pending_records: Option<usize>,
    pub progress: SyncProgressSummary,
    pub current_device: Option<SyncDeviceSummary>,
    pub paired_devices: Vec<SyncDeviceSummary>,
    pub config: SyncConfigSummary,
    pub hint: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TestSyncConnectionInput {
    /// Storage protocol: "s3" or "webdav". Omit all fields to test the currently saved sync backend.
    pub backend: Option<String>,
    /// S3-compatible endpoint URL (path-style, e.g. https://<account-id>.r2.cloudflarestorage.com) or WebDAV base URL.
    pub endpoint: Option<String>,
    /// S3 bucket name (required when backend is "s3").
    pub bucket: Option<String>,
    /// S3 region (defaults to "us-east-1"; Cloudflare R2 accepts "auto" or "us-east-1").
    pub region: Option<String>,
    /// S3 access key ID.
    pub access_key: Option<String>,
    /// S3 secret access key.
    pub secret_key: Option<String>,
    /// S3 object key prefix (defaults to "leeef").
    pub prefix: Option<String>,
    /// WebDAV username.
    pub username: Option<String>,
    /// WebDAV password.
    pub password: Option<String>,
}

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TestSyncConnectionOutput {
    pub ok: bool,
    pub backend: String,
    pub endpoint: String,
    pub can_write: bool,
    pub can_read: bool,
    pub cleaned_up: bool,
    pub latency_ms: u64,
    pub message: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSyncConfigInput {
    /// Storage protocol: "s3", "webdav", or "" to unconfigure the cloud sync backend. Omit to keep current backend.
    pub backend: Option<String>,
    /// S3-compatible endpoint URL (path-style, e.g. https://<account-id>.r2.cloudflarestorage.com) or WebDAV base URL.
    pub endpoint: Option<String>,
    /// S3 bucket name (required when backend is "s3").
    pub bucket: Option<String>,
    /// S3 region (defaults to "us-east-1"; Cloudflare R2 accepts "auto" or "us-east-1").
    pub region: Option<String>,
    /// S3 access key ID.
    pub access_key: Option<String>,
    /// S3 secret access key.
    pub secret_key: Option<String>,
    /// S3 object key prefix (defaults to "leeef").
    pub prefix: Option<String>,
    /// WebDAV username.
    pub username: Option<String>,
    /// WebDAV password.
    pub password: Option<String>,
    /// Sync scope: false = settings only, true = settings, books, covers, excerpts, bookmarks, and reading progress.
    pub sync_library: Option<bool>,
    /// Whether automatic background sync is enabled on this device.
    pub auto_sync: Option<bool>,
}

#[derive(Clone, Debug, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct TriggerSyncOutput {
    pub ok: bool,
    pub triggered: bool,
    pub message: String,
    pub status: SyncStatusOutput,
}

impl UpdateSyncConfigInput {
    pub fn is_empty(&self) -> bool {
        self.backend.is_none()
            && self.endpoint.is_none()
            && self.bucket.is_none()
            && self.region.is_none()
            && self.access_key.is_none()
            && self.secret_key.is_none()
            && self.prefix.is_none()
            && self.username.is_none()
            && self.password.is_none()
            && self.sync_library.is_none()
            && self.auto_sync.is_none()
    }

    pub fn touches_backend_credentials(&self) -> bool {
        self.backend.is_some()
            || self.endpoint.is_some()
            || self.bucket.is_some()
            || self.region.is_some()
            || self.access_key.is_some()
            || self.secret_key.is_some()
            || self.prefix.is_some()
            || self.username.is_some()
            || self.password.is_some()
    }
}

impl TestSyncConnectionInput {
    fn is_empty(&self) -> bool {
        self.backend.is_none()
            && self.endpoint.is_none()
            && self.bucket.is_none()
            && self.region.is_none()
            && self.access_key.is_none()
            && self.secret_key.is_none()
            && self.prefix.is_none()
            && self.username.is_none()
            && self.password.is_none()
    }
}

impl From<PairedDevice> for SyncDeviceSummary {
    fn from(device: PairedDevice) -> Self {
        Self {
            id: device.id,
            name: device.name,
            platform: device.platform,
            os_version: device.os_version,
            model: device.model,
            last_seen_at: device.last_seen_at,
        }
    }
}

impl From<SyncConnectionTestResult> for TestSyncConnectionOutput {
    fn from(result: SyncConnectionTestResult) -> Self {
        Self {
            ok: result.ok,
            backend: result.backend,
            endpoint: result.endpoint,
            can_write: result.can_write,
            can_read: result.can_read,
            cleaned_up: result.cleaned_up,
            latency_ms: result.latency_ms,
            message: result.message,
        }
    }
}

pub fn status_output(state: &AppState, runtime: &SyncRuntime) -> Result<SyncStatusOutput, String> {
    let settings = trusted_sync::load_settings_object(state)?;
    let status = runtime.status(state);
    Ok(build_status_output(status, &settings))
}

pub fn build_status_output(status: SyncStatus, settings: &Map<String, Value>) -> SyncStatusOutput {
    let config = summarize_config(settings);
    let hint = if !status.configured {
        Some(
            "No cloud sync backend is configured yet. Use test_sync_connection and update_sync_config to configure S3-compatible storage (such as Cloudflare R2, AWS S3, or MinIO) or WebDAV."
                .into(),
        )
    } else if !status.paired {
        Some(
            "Cloud sync backend is configured, but the E2EE sync space is not initialized yet. Open Settings -> Sync in Leeef Reader to pair another device or export a recovery package to start syncing."
                .into(),
        )
    } else {
        None
    };

    SyncStatusOutput {
        paired: status.paired,
        configured: status.configured,
        auto_sync: status.auto_sync,
        library_enabled: status.library_enabled,
        running: status.running,
        last_attempt_at: status.last_attempt_at,
        last_success_at: status.last_success_at,
        last_error: status.last_error,
        pending_records: status.pending_records,
        progress: SyncProgressSummary {
            phase: status.progress.phase,
            completed: status.progress.completed,
            total: status.progress.total,
            current_item: status.progress.current_item,
        },
        current_device: status.current_device.map(Into::into),
        paired_devices: status.paired_devices.into_iter().map(Into::into).collect(),
        config,
        hint,
    }
}

pub fn summarize_config(settings: &Map<String, Value>) -> SyncConfigSummary {
    let backend = non_empty_string(settings, "syncBackend").unwrap_or_default();
    let endpoint = non_empty_string(settings, "syncEndpoint").map(|value| sanitize_url(&value));
    let bucket = non_empty_string(settings, "syncBucket");
    let region = non_empty_string(settings, "syncRegion");
    let prefix = non_empty_string(settings, "syncPrefix");
    let username = non_empty_string(settings, "syncUsername");
    let access_key_configured = non_empty_string(settings, "syncAccessKey").is_some();
    let secret_key_configured = non_empty_string(settings, "syncSecretKey").is_some();
    let password_configured = non_empty_string(settings, "syncPassword").is_some();
    let sync_library = settings
        .get("syncLibrary")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let auto_sync = settings
        .get("autoSync")
        .and_then(Value::as_bool)
        .unwrap_or(true);

    SyncConfigSummary {
        backend,
        endpoint,
        bucket,
        region,
        prefix,
        access_key_configured,
        secret_key_configured,
        username,
        password_configured,
        sync_library,
        auto_sync,
    }
}

/// Build settings map for connection testing without ever leaking saved credentials
/// to a different candidate endpoint or backend.
pub fn resolve_test_settings(
    state: &AppState,
    input: &TestSyncConnectionInput,
) -> Result<Map<String, Value>, String> {
    let saved = trusted_sync::load_settings_object(state)?;
    if input.is_empty() {
        return Ok(saved);
    }

    let saved_backend = non_empty_string(&saved, "syncBackend").unwrap_or_default();
    let saved_endpoint = non_empty_string(&saved, "syncEndpoint").map(|s| normalize_endpoint(&s));

    let candidate_backend = match &input.backend {
        Some(value) => normalize_backend(value)?,
        None => saved_backend.clone(),
    };
    if candidate_backend.is_empty() {
        return Err("backend must be \"s3\" or \"webdav\"".into());
    }

    let candidate_endpoint = match &input.endpoint {
        Some(value) => value.trim().to_string(),
        None => non_empty_string(&saved, "syncEndpoint").unwrap_or_default(),
    };
    if candidate_endpoint.is_empty() {
        return Err("endpoint is required".into());
    }

    let same_target = !saved_backend.is_empty()
        && candidate_backend == saved_backend
        && saved_endpoint.as_deref() == Some(normalize_endpoint(&candidate_endpoint).as_str());
    let empty = Map::new();
    let fallback = if same_target { &saved } else { &empty };

    let mut target = Map::new();
    target.insert("syncBackend".into(), Value::String(candidate_backend.clone()));
    target.insert("syncEndpoint".into(), Value::String(candidate_endpoint));

    match candidate_backend.as_str() {
        "s3" => {
            set_candidate_trimmed(&mut target, "syncBucket", input.bucket.as_deref(), fallback);
            set_candidate_trimmed(&mut target, "syncRegion", input.region.as_deref(), fallback);
            set_candidate_trimmed(&mut target, "syncPrefix", input.prefix.as_deref(), fallback);
            set_candidate_trimmed(
                &mut target,
                "syncAccessKey",
                input.access_key.as_deref(),
                fallback,
            );
            set_candidate_raw(
                &mut target,
                "syncSecretKey",
                input.secret_key.as_deref(),
                fallback,
            );
        }
        "webdav" => {
            set_candidate_trimmed(
                &mut target,
                "syncUsername",
                input.username.as_deref(),
                fallback,
            );
            set_candidate_raw(
                &mut target,
                "syncPassword",
                input.password.as_deref(),
                fallback,
            );
        }
        _ => return Err("backend must be \"s3\" or \"webdav\"".into()),
    }

    Ok(target)
}

pub fn merge_sync_settings(
    current: &Map<String, Value>,
    input: &UpdateSyncConfigInput,
) -> Result<Map<String, Value>, String> {
    if input.is_empty() {
        return Err("at least one sync config field is required".into());
    }

    #[cfg(any(target_os = "android", target_os = "ios"))]
    if input.touches_backend_credentials() {
        return Err(
            "Cloud sync backend and credentials can only be configured on desktop; mobile devices receive them via trusted device pairing."
                .into(),
        );
    }

    let previous_endpoint =
        non_empty_string(current, "syncEndpoint").map(|value| normalize_endpoint(&value));
    let mut next = current.clone();

    if let Some(backend) = &input.backend {
        let normalized = normalize_backend(backend)?;
        next.insert("syncBackend".into(), Value::String(normalized));
    }
    if let Some(endpoint) = &input.endpoint {
        next.insert("syncEndpoint".into(), Value::String(endpoint.trim().into()));
    }

    let next_endpoint =
        non_empty_string(&next, "syncEndpoint").map(|value| normalize_endpoint(&value));
    let endpoint_changed = previous_endpoint.is_some()
        && next_endpoint.is_some()
        && previous_endpoint != next_endpoint;

    if let Some(bucket) = &input.bucket {
        next.insert("syncBucket".into(), Value::String(bucket.trim().into()));
    }
    if let Some(region) = &input.region {
        next.insert("syncRegion".into(), Value::String(region.trim().into()));
    }
    if let Some(access_key) = &input.access_key {
        next.insert(
            "syncAccessKey".into(),
            Value::String(access_key.trim().into()),
        );
    }
    if let Some(secret_key) = &input.secret_key {
        next.insert("syncSecretKey".into(), Value::String(secret_key.clone()));
    }
    if let Some(prefix) = &input.prefix {
        next.insert("syncPrefix".into(), Value::String(prefix.trim().into()));
    }
    if let Some(username) = &input.username {
        next.insert("syncUsername".into(), Value::String(username.trim().into()));
    }
    if let Some(password) = &input.password {
        next.insert("syncPassword".into(), Value::String(password.clone()));
    }
    if let Some(sync_library) = input.sync_library {
        next.insert("syncLibrary".into(), Value::Bool(sync_library));
    }
    if let Some(auto_sync) = input.auto_sync {
        next.insert("autoSync".into(), Value::Bool(auto_sync));
    }

    let effective_backend = non_empty_string(&next, "syncBackend").unwrap_or_default();
    if endpoint_changed {
        match effective_backend.as_str() {
            "s3" => {
                if input.access_key.is_none() || input.secret_key.is_none() {
                    return Err(
                        "changing sync endpoint requires explicitly providing accessKey and secretKey for the new endpoint"
                            .into(),
                    );
                }
            }
            "webdav" => {
                if input.username.is_none() {
                    next.remove("syncUsername");
                }
                if input.password.is_none() {
                    next.remove("syncPassword");
                }
            }
            _ => {}
        }
    }

    if effective_backend == "s3" {
        if non_empty_string(&next, "syncRegion").is_none() {
            next.insert("syncRegion".into(), Value::String("us-east-1".into()));
        }
        if !next.contains_key("syncPrefix") {
            next.insert("syncPrefix".into(), Value::String("leeef".into()));
        }
    }

    if !effective_backend.is_empty() {
        trusted_sync::validate_backend_settings(&next)?;
    }

    Ok(next)
}

pub fn plan_summary(
    current: &Map<String, Value>,
    next: &Map<String, Value>,
    input: &UpdateSyncConfigInput,
) -> String {
    let mut parts = vec!["update_sync_config".to_string()];
    let backend = non_empty_string(next, "syncBackend").unwrap_or_default();
    if input.backend.is_some() || input.touches_backend_credentials() {
        if backend.is_empty() {
            parts.push("backend=unconfigured".into());
        } else {
            parts.push(format!("backend={backend}"));
            if let Some(endpoint) = non_empty_string(next, "syncEndpoint") {
                parts.push(format!("endpoint={}", sanitize_url(&endpoint)));
            }
            if backend == "s3" {
                if let Some(bucket) = non_empty_string(next, "syncBucket") {
                    parts.push(format!("bucket={bucket}"));
                }
                if let Some(region) = non_empty_string(next, "syncRegion") {
                    parts.push(format!("region={region}"));
                }
                if let Some(prefix) = non_empty_string(next, "syncPrefix") {
                    parts.push(format!("prefix={prefix}"));
                }
            } else if backend == "webdav" {
                if let Some(username) = non_empty_string(next, "syncUsername") {
                    parts.push(format!("username={username}"));
                }
            }
        }
    }
    if let Some(sync_library) = input.sync_library {
        parts.push(format!("syncLibrary={sync_library}"));
    }
    if let Some(auto_sync) = input.auto_sync {
        parts.push(format!("autoSync={auto_sync}"));
    }

    let previous_configured = trusted_sync::validate_backend_settings(current).is_ok();
    let previous_backend = non_empty_string(current, "syncBackend").unwrap_or_default();
    let previous_endpoint = non_empty_string(current, "syncEndpoint").map(|s| normalize_endpoint(&s));
    let next_endpoint = non_empty_string(next, "syncEndpoint").map(|s| normalize_endpoint(&s));
    if previous_configured
        && (previous_backend != backend || previous_endpoint != next_endpoint)
    {
        parts.push("(replaces existing sync backend)".into());
    }

    parts.join(" ")
}

/// Remove sensitive credential fields before persisting a write payload to the audit log.
pub fn redact_audit_payload(payload: &Value) -> Value {
    const SENSITIVE_KEYS: &[&str] = &[
        "secretKey",
        "password",
        "syncSecretKey",
        "syncPassword",
        "accessKey",
        "syncAccessKey",
    ];
    match payload {
        Value::Object(map) => {
            let mut clean = Map::with_capacity(map.len());
            for (key, value) in map {
                if SENSITIVE_KEYS.contains(&key.as_str()) && !value.is_null() {
                    clean.insert(key.clone(), Value::String("[REDACTED]".into()));
                } else if key == "endpoint" || key == "syncEndpoint" {
                    let sanitized = value
                        .as_str()
                        .map(sanitize_url)
                        .map(Value::String)
                        .unwrap_or_else(|| value.clone());
                    clean.insert(key.clone(), sanitized);
                } else {
                    clean.insert(key.clone(), redact_audit_payload(value));
                }
            }
            Value::Object(clean)
        }
        Value::Array(items) => Value::Array(items.iter().map(redact_audit_payload).collect()),
        other => other.clone(),
    }
}

fn normalize_backend(value: &str) -> Result<String, String> {
    let trimmed = value.trim().to_ascii_lowercase();
    match trimmed.as_str() {
        "" | "s3" | "webdav" => Ok(trimmed),
        _ => Err("backend must be \"s3\", \"webdav\", or \"\"".into()),
    }
}

fn normalize_endpoint(value: &str) -> String {
    value.trim().trim_end_matches('/').to_string()
}

fn sanitize_url(raw: &str) -> String {
    match Url::parse(raw.trim()) {
        Ok(mut url) => {
            let _ = url.set_username("");
            let _ = url.set_password(None);
            url.to_string()
        }
        Err(_) => raw.trim().to_string(),
    }
}

fn non_empty_string(map: &Map<String, Value>, key: &str) -> Option<String> {
    map.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

fn set_candidate_trimmed(
    target: &mut Map<String, Value>,
    key: &str,
    candidate: Option<&str>,
    fallback: &Map<String, Value>,
) {
    if let Some(value) = candidate {
        target.insert(key.into(), Value::String(value.trim().into()));
    } else if let Some(value) = fallback.get(key) {
        target.insert(key.into(), value.clone());
    }
}

fn set_candidate_raw(
    target: &mut Map<String, Value>,
    key: &str,
    candidate: Option<&str>,
    fallback: &Map<String, Value>,
) {
    if let Some(value) = candidate {
        target.insert(key.into(), Value::String(value.to_string()));
    } else if let Some(value) = fallback.get(key) {
        target.insert(key.into(), value.clone());
    }
}
