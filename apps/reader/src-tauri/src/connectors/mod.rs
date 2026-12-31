mod edgeever;
mod edgeever_note;
mod edgeever_stats;
mod notion;
mod obsidian;
pub mod snapshot;
pub mod types;

use crate::db::{self, AppState};
use serde_json::{json, Map, Value};
use snapshot::{BookExcerptsSnapshot, ReadingStatsSnapshot, STATS_TITLE};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use time::OffsetDateTime;
use types::{
    ConnectorConfig, ConnectorProvider, ConnectorStatus, ConnectorSyncResult, ConnectorTarget,
    EdgeEverConnectorConfig, ProviderCapabilities, StatsLinkMetadata, SyncAttempt,
    ENTITY_BOOK_EXCERPTS, ENTITY_READING_STATS, LEGACY_EDGEEVER_ID, STATS_ENTITY_ID,
};

const MIGRATED_V1_KEY: &str = "connectors_migrated_v1";
const LEGACY_INITIAL_SYNC_KEY: &str = "edgeever_initial_sync_scheduled";
const STATS_QUIET_WINDOW_SECS: i64 = 5 * 60;
const STATS_SAME_DAY_COOLDOWN_SECS: i64 = 8 * 60 * 60;
const STATS_RETRY_BACKOFF: Duration = Duration::from_secs(2 * 60);

const LEGACY_EDGEEVER_KEYS: &[&str] = &[
    "edgeEverEnabled",
    "edgeEverSyncStats",
    "edgeEverEndpoint",
    "edgeEverToken",
    "edgeEverNotebookId",
    "edgeEverNotebookLabel",
];

static BOOK_LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
static STATS_LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();

fn book_lock(connector_id: &str, book_id: &str) -> Arc<tokio::sync::Mutex<()>> {
    let key = format!("{connector_id}\n{book_id}");
    let locks = BOOK_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut locks = locks
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    locks
        .entry(key)
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

fn stats_lock(connector_id: &str) -> Arc<tokio::sync::Mutex<()>> {
    let locks = STATS_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut locks = locks
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    locks
        .entry(connector_id.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

pub fn providers() -> Vec<ProviderCapabilities> {
    vec![
        ProviderCapabilities {
            provider: ConnectorProvider::Edgeever,
            supports_excerpts: true,
            supports_stats: true,
            supports_target_discovery: true,
            portable: true,
            desktop_only: false,
        },
        ProviderCapabilities {
            provider: ConnectorProvider::Obsidian,
            supports_excerpts: true,
            supports_stats: true,
            supports_target_discovery: false,
            portable: false,
            desktop_only: true,
        },
        ProviderCapabilities {
            provider: ConnectorProvider::Notion,
            supports_excerpts: true,
            supports_stats: true,
            supports_target_discovery: true,
            portable: true,
            desktop_only: false,
        },
    ]
}

fn is_configured(cfg: &ConnectorConfig) -> bool {
    match cfg {
        ConnectorConfig::Edgeever(c) => edgeever::is_configured(c),
        ConnectorConfig::Obsidian(c) => obsidian::is_configured(c),
        ConnectorConfig::Notion(c) => notion::is_configured(c),
    }
}

fn is_runnable_on_current_platform(cfg: &ConnectorConfig) -> bool {
    #[cfg(any(target_os = "ios", target_os = "android"))]
    {
        !cfg.is_desktop_only()
    }
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    {
        let _ = cfg;
        true
    }
}

fn target_summary(cfg: &ConnectorConfig) -> Option<String> {
    match cfg {
        ConnectorConfig::Edgeever(c) => edgeever::target_summary(c),
        ConnectorConfig::Obsidian(c) => obsidian::target_summary(c),
        ConnectorConfig::Notion(c) => notion::target_summary(c),
    }
}

fn stats_format_version(cfg: &ConnectorConfig) -> &'static str {
    match cfg {
        ConnectorConfig::Edgeever(_) => edgeever::stats_format_version(),
        ConnectorConfig::Obsidian(_) => obsidian::STATS_FORMAT_VERSION,
        ConnectorConfig::Notion(_) => notion::STATS_FORMAT_VERSION,
    }
}

fn extract_legacy_edgeever(obj: &Map<String, Value>) -> Option<ConnectorConfig> {
    if obj.contains_key("noteConnectors") {
        return None;
    }
    let sync_excerpts = obj
        .get("edgeEverEnabled")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let sync_stats = obj
        .get("edgeEverSyncStats")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let endpoint = obj
        .get("edgeEverEndpoint")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let token = obj
        .get("edgeEverToken")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let notebook_id = obj
        .get("edgeEverNotebookId")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let notebook_name = obj
        .get("edgeEverNotebookLabel")
        .and_then(|v| v.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if !sync_excerpts
        && !sync_stats
        && endpoint.is_empty()
        && token.is_empty()
        && notebook_id.is_empty()
    {
        return None;
    }

    Some(ConnectorConfig::Edgeever(EdgeEverConnectorConfig {
        id: LEGACY_EDGEEVER_ID.into(),
        name: "EdgeEver".into(),
        sync_excerpts,
        sync_stats,
        endpoint,
        token,
        notebook_id,
        notebook_name,
    }))
}

fn parse_connector_array(value: Option<&Value>) -> Vec<ConnectorConfig> {
    let Some(arr) = value.and_then(Value::as_array) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| serde_json::from_value::<ConnectorConfig>(item.clone()).ok())
        .collect()
}

fn assign_id_if_empty(cfg: &mut ConnectorConfig) {
    let empty = cfg.id().trim().is_empty();
    if !empty {
        return;
    }
    let id = uuid::Uuid::new_v4().to_string();
    match cfg {
        ConnectorConfig::Edgeever(c) => c.id = id,
        ConnectorConfig::Obsidian(c) => c.id = id,
        ConnectorConfig::Notion(c) => c.id = id,
    }
}

fn connectors_from_settings_value(value: &Value) -> Vec<ConnectorConfig> {
    let Some(obj) = value.as_object() else {
        return Vec::new();
    };
    let mut list = Vec::new();
    let mut seen = HashSet::new();

    if obj.contains_key("noteConnectors") {
        for cfg in parse_connector_array(obj.get("noteConnectors")) {
            if seen.insert(cfg.id().to_string()) {
                list.push(cfg);
            }
        }
    } else if let Some(legacy) = extract_legacy_edgeever(obj) {
        seen.insert(legacy.id().to_string());
        list.push(legacy);
    }

    for cfg in parse_connector_array(obj.get("localNoteConnectors")) {
        if seen.insert(cfg.id().to_string()) {
            list.push(cfg);
        }
    }
    list
}

/// Normalizes a Settings JSON object so legacy `edgeEver*` keys are converted into
/// `noteConnectors` and connectors are cleanly partitioned into `noteConnectors` (portable)
/// vs `localNoteConnectors` (device-local).
pub fn normalize_settings_value(mut value: Value) -> Value {
    let Some(obj) = value.as_object_mut() else {
        return value;
    };
    let has_new_key = obj.contains_key("noteConnectors") || obj.contains_key("localNoteConnectors");
    let legacy = extract_legacy_edgeever(obj);
    if !has_new_key && legacy.is_none() {
        return value;
    }

    let mut combined = Vec::new();
    if obj.contains_key("noteConnectors") {
        combined.extend(parse_connector_array(obj.get("noteConnectors")));
    } else if let Some(item) = legacy {
        combined.push(item);
    }
    combined.extend(parse_connector_array(obj.get("localNoteConnectors")));

    let mut seen = HashSet::new();
    let mut portable = Vec::new();
    let mut local = Vec::new();
    for mut cfg in combined {
        assign_id_if_empty(&mut cfg);
        if !seen.insert(cfg.id().to_string()) {
            continue;
        }
        if cfg.is_portable() {
            portable.push(cfg);
        } else {
            local.push(cfg);
        }
    }

    obj.insert(
        "noteConnectors".into(),
        serde_json::to_value(&portable).unwrap_or_else(|_| json!([])),
    );
    if !local.is_empty() || obj.contains_key("localNoteConnectors") {
        obj.insert(
            "localNoteConnectors".into(),
            serde_json::to_value(&local).unwrap_or_else(|_| json!([])),
        );
    }
    for key in LEGACY_EDGEEVER_KEYS {
        obj.remove(*key);
    }
    value
}

fn load_connectors(state: &AppState) -> Result<Vec<ConnectorConfig>, String> {
    let raw = db::kv_get(state, "settings")?.unwrap_or_else(|| "{}".into());
    let value: Value = serde_json::from_str(&raw).unwrap_or_else(|_| json!({}));
    Ok(connectors_from_settings_value(&value))
}

fn initial_sync_key(connector_id: &str) -> String {
    format!("connector_initial_sync:{connector_id}")
}

fn last_attempt_key(connector_id: &str) -> String {
    format!("connector_last_attempt:{connector_id}")
}

pub fn ensure_migrated(state: &AppState) -> Result<(), String> {
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    if db::kv_get_on(&tx, MIGRATED_V1_KEY)?.is_some() {
        return Ok(());
    }

    db::migrate_legacy_edgeever_tables(&tx, LEGACY_EDGEEVER_ID)?;

    if db::kv_get_on(&tx, LEGACY_INITIAL_SYNC_KEY)?.is_some() {
        db::kv_set_on(&tx, &initial_sync_key(LEGACY_EDGEEVER_ID), "1")?;
    }

    if let Some(raw) = db::kv_get_on(&tx, "settings")? {
        if let Ok(parsed) = serde_json::from_str::<Value>(&raw) {
            let had_legacy = parsed
                .as_object()
                .and_then(extract_legacy_edgeever)
                .is_some();
            if had_legacy {
                let normalized = normalize_settings_value(parsed);
                db::kv_set_on(&tx, "settings", &normalized.to_string())?;
            }
        }
    }

    db::kv_set_on(&tx, MIGRATED_V1_KEY, "1")?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn persist_settings(state: &AppState, value: &Value) -> Result<(), String> {
    let normalized = normalize_settings_value(value.clone());
    let raw = normalized.to_string();
    let next_connectors = connectors_from_settings_value(&normalized);

    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let previous_raw = db::kv_get_on(&tx, "settings")?;
    let previous_value: Value = previous_raw
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_else(|| json!({}));
    let previous_connectors = connectors_from_settings_value(&previous_value);
    let previous_by_id: HashMap<String, ConnectorConfig> = previous_connectors
        .iter()
        .map(|c| (c.id().to_string(), c.clone()))
        .collect();
    let next_ids: HashSet<&str> = next_connectors.iter().map(ConnectorConfig::id).collect();

    let mut notify = false;

    for prev in &previous_connectors {
        if !next_ids.contains(prev.id()) {
            db::delete_connector_state_on(&tx, prev.id())?;
            let _ = tx.execute(
                "DELETE FROM kv WHERE key IN (?1, ?2)",
                rusqlite::params![initial_sync_key(prev.id()), last_attempt_key(prev.id())],
            );
        }
    }

    for cfg in &next_connectors {
        let excerpts_ready =
            cfg.sync_excerpts() && is_configured(cfg) && is_runnable_on_current_platform(cfg);
        let stats_ready =
            cfg.sync_stats() && is_configured(cfg) && is_runnable_on_current_platform(cfg);
        let prev = previous_by_id.get(cfg.id());
        let prev_excerpts_ready = prev.is_some_and(|p| {
            p.sync_excerpts() && is_configured(p) && is_runnable_on_current_platform(p)
        });
        let prev_stats_ready = prev.is_some_and(|p| {
            p.sync_stats() && is_configured(p) && is_runnable_on_current_platform(p)
        });

        let init_key = initial_sync_key(cfg.id());
        if db::kv_get_on(&tx, &init_key)?.is_none() && (prev_excerpts_ready || excerpts_ready) {
            if !prev_excerpts_ready && excerpts_ready {
                db::queue_existing_books_for_connector(&tx, cfg.id())?;
                notify = true;
            }
            db::kv_set_on(&tx, &init_key, "1")?;
        }
        if !prev_stats_ready && stats_ready {
            notify = true;
        }
    }

    db::kv_set_on(&tx, "settings", &raw)?;
    tx.commit().map_err(|e| e.to_string())?;
    if notify {
        state.connector_sync_trigger.notify_one();
    }
    Ok(())
}

fn record_attempt(state: &AppState, connector_id: &str, succeeded: bool, error: Option<&str>) {
    let attempt = SyncAttempt {
        finished_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64,
        succeeded,
        error: if succeeded {
            None
        } else {
            error.map(str::to_string)
        },
    };
    if let Ok(value) = serde_json::to_string(&attempt) {
        let _ = db::kv_set(state, &last_attempt_key(connector_id), &value);
    }
}

pub fn status_all(state: &AppState) -> Result<Vec<ConnectorStatus>, String> {
    let connectors = load_connectors(state)?;
    let mut statuses = Vec::with_capacity(connectors.len());
    for cfg in connectors {
        let configured = is_configured(&cfg);
        let last_attempt = db::kv_get(state, &last_attempt_key(cfg.id()))?
            .and_then(|raw| serde_json::from_str::<SyncAttempt>(&raw).ok());
        let pending_books = db::connector_pending_count(state, cfg.id()).unwrap_or(0);
        let error_count = db::connector_error_count(state, cfg.id()).unwrap_or(0);
        statuses.push(ConnectorStatus {
            id: cfg.id().to_string(),
            provider: cfg.provider(),
            name: cfg.name().to_string(),
            portable: cfg.is_portable(),
            desktop_only: cfg.is_desktop_only(),
            enabled: cfg.any_enabled(),
            excerpts_enabled: cfg.sync_excerpts(),
            stats_enabled: cfg.sync_stats(),
            configured,
            target_summary: target_summary(&cfg),
            pending_books,
            error_count,
            last_attempt,
        });
    }
    Ok(statuses)
}

pub async fn test_connector(draft: ConnectorConfig) -> Result<String, String> {
    match &draft {
        ConnectorConfig::Edgeever(cfg) => edgeever::test_connection(cfg).await,
        ConnectorConfig::Obsidian(cfg) => obsidian::test_connection(cfg),
        ConnectorConfig::Notion(cfg) => notion::test_connection(cfg).await,
    }
}

pub async fn discover_targets(draft: ConnectorConfig) -> Result<Vec<ConnectorTarget>, String> {
    match &draft {
        ConnectorConfig::Edgeever(cfg) => edgeever::discover_targets(cfg).await,
        ConnectorConfig::Obsidian(_) => Ok(Vec::new()),
        ConnectorConfig::Notion(cfg) => notion::discover_targets(cfg).await,
    }
}

async fn sync_book_for_connector(
    state: &AppState,
    cfg: &ConnectorConfig,
    book_id: &str,
) -> Result<bool, String> {
    if !cfg.sync_excerpts() || !is_configured(cfg) || !is_runnable_on_current_platform(cfg) {
        return Ok(false);
    }
    let lock = book_lock(cfg.id(), book_id);
    let _guard = lock.lock().await;

    let generation = db::connector_pending_generation(state, cfg.id(), ENTITY_BOOK_EXCERPTS, book_id)?;
    let existing = db::connector_sync_link(state, cfg.id(), ENTITY_BOOK_EXCERPTS, book_id)?;
    let mut excerpts = db::list_excerpts(state, Some(book_id))?;
    if excerpts.is_empty() && existing.is_none() {
        if let Some(gen) = generation {
            db::finish_connector_job(state, cfg.id(), ENTITY_BOOK_EXCERPTS, book_id, gen)?;
        }
        return Ok(false);
    }
    if excerpts.iter().any(|excerpt| {
        excerpt
            .chapter
            .as_ref()
            .is_none_or(|chapter| chapter.title.trim().is_empty())
    }) {
        let state_clone = state.clone();
        let book_id_owned = book_id.to_owned();
        let backfilled = tokio::task::spawn_blocking(move || {
            crate::excerpt_chapters::backfill_book_excerpts(&state_clone, &book_id_owned)
        })
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or(false);
        if backfilled {
            excerpts = db::list_excerpts(state, Some(book_id))?;
            enqueue_other_excerpt_connectors(state, book_id, cfg.id());
        }
    }
    let book = db::list_books(state)?
        .into_iter()
        .find(|item| item.id == book_id)
        .ok_or("book does not exist")?;
    let snapshot = BookExcerptsSnapshot::build(book, &excerpts);
    let now = OffsetDateTime::now_utc();

    let result = match cfg {
        ConnectorConfig::Edgeever(c) => edgeever::sync_book(c, &snapshot, existing.as_ref()).await,
        ConnectorConfig::Obsidian(c) => obsidian::sync_book(c, &snapshot, existing.as_ref(), now),
        ConnectorConfig::Notion(c) => notion::sync_book(c, &snapshot, existing.as_ref()).await,
    };

    match result {
        Ok((link, changed)) => {
            db::save_connector_sync_link(state, &link)?;
            record_attempt(state, cfg.id(), true, None);
            if let Some(gen) = generation {
                db::finish_connector_job(state, cfg.id(), ENTITY_BOOK_EXCERPTS, book_id, gen)?;
            }
            Ok(changed)
        }
        Err(error) => {
            record_attempt(state, cfg.id(), false, Some(&error));
            let _ = db::save_connector_sync_error(
                state,
                cfg.id(),
                ENTITY_BOOK_EXCERPTS,
                book_id,
                &error,
            );
            Err(error)
        }
    }
}

fn stats_sync_due_at(
    state: &AppState,
    cfg: &ConnectorConfig,
    now: OffsetDateTime,
) -> Result<bool, String> {
    let existing = db::connector_sync_link(state, cfg.id(), ENTITY_READING_STATS, STATS_ENTITY_ID)?;
    let probe = snapshot::probe_stats(state, now)?;
    if !probe.has_activity && existing.is_none() {
        return Ok(false);
    }
    if let Some(latest_ended) = probe.latest_session_ended_at {
        let elapsed = probe.now_unix - latest_ended;
        if (0..STATS_QUIET_WINDOW_SECS).contains(&elapsed) {
            return Ok(false);
        }
    }
    if let Some(link) = existing {
        if !link.local_content_hash.starts_with(stats_format_version(cfg)) {
            return Ok(true);
        }
        let meta: StatsLinkMetadata =
            serde_json::from_str(&link.metadata_json).unwrap_or_default();
        if meta.data_fingerprint == probe.data_fingerprint {
            return Ok(false);
        }
        if meta.synced_day != probe.today {
            return Ok(true);
        }
        return Ok(probe.now_unix.saturating_sub(meta.synced_at_unix) >= STATS_SAME_DAY_COOLDOWN_SECS);
    }
    Ok(true)
}

async fn sync_stats_for_connector_at(
    state: &AppState,
    cfg: &ConnectorConfig,
    now: OffsetDateTime,
    require_activity: bool,
) -> Result<Option<bool>, String> {
    if !cfg.sync_stats() || !is_configured(cfg) || !is_runnable_on_current_platform(cfg) {
        return Ok(None);
    }
    let lock = stats_lock(cfg.id());
    let _guard = lock.lock().await;

    let existing = db::connector_sync_link(state, cfg.id(), ENTITY_READING_STATS, STATS_ENTITY_ID)?;
    let probe = snapshot::probe_stats(state, now)?;
    let has_content = if require_activity {
        probe.has_activity
    } else {
        probe.has_any_library_data
    };
    if !has_content && existing.is_none() {
        return Ok(None);
    }

    let snapshot = ReadingStatsSnapshot::from_state(state, now)?;
    let result = match cfg {
        ConnectorConfig::Edgeever(c) => {
            edgeever::sync_stats(c, &snapshot, existing.as_ref(), now).await
        }
        ConnectorConfig::Obsidian(c) => obsidian::sync_stats(c, &snapshot, existing.as_ref(), now),
        ConnectorConfig::Notion(c) => {
            notion::sync_stats(c, &snapshot, existing.as_ref(), now).await
        }
    };

    match result {
        Ok((link, changed)) => {
            db::save_connector_sync_link(state, &link)?;
            record_attempt(state, cfg.id(), true, None);
            Ok(Some(changed))
        }
        Err(error) => {
            record_attempt(state, cfg.id(), false, Some(&error));
            let _ = db::save_connector_sync_error(
                state,
                cfg.id(),
                ENTITY_READING_STATS,
                STATS_ENTITY_ID,
                &error,
            );
            Err(error)
        }
    }
}

fn enqueue_other_excerpt_connectors(
    state: &AppState,
    book_id: &str,
    exclude_connector_id: &str,
) {
    let Ok(connectors) = load_connectors(state) else {
        return;
    };
    let mut queued = false;
    for other in connectors {
        if other.id() == exclude_connector_id
            || !other.sync_excerpts()
            || !is_configured(&other)
            || !is_runnable_on_current_platform(&other)
        {
            continue;
        }
        if db::queue_connector_job(state, other.id(), ENTITY_BOOK_EXCERPTS, book_id).is_ok() {
            queued = true;
        }
    }
    if queued {
        state.connector_sync_trigger.notify_one();
    }
}

pub fn schedule_book(state: AppState, book_id: String) {
    let Ok(connectors) = load_connectors(&state) else {
        return;
    };
    let active: Vec<ConnectorConfig> = connectors
        .into_iter()
        .filter(|cfg| {
            cfg.sync_excerpts() && is_configured(cfg) && is_runnable_on_current_platform(cfg)
        })
        .collect();
    if active.is_empty() {
        return;
    }
    for cfg in active {
        let _ = db::queue_connector_job(&state, cfg.id(), ENTITY_BOOK_EXCERPTS, &book_id);
        let state = state.clone();
        let book_id = book_id.clone();
        tauri::async_runtime::spawn(async move {
            let _ = sync_book_for_connector(&state, &cfg, &book_id).await;
        });
    }
}

pub fn start_background(state: AppState) {
    let _ = ensure_migrated(&state);
    tauri::async_runtime::spawn(async move {
        let mut last_failed_stats: HashMap<String, tokio::time::Instant> = HashMap::new();
        loop {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(30)) => {},
                _ = state.connector_sync_trigger.notified() => {},
            }
            let Ok(connectors) = load_connectors(&state) else {
                continue;
            };
            for cfg in connectors {
                if !is_configured(&cfg) || !is_runnable_on_current_platform(&cfg) {
                    continue;
                }
                if cfg.sync_excerpts() {
                    let pending = db::pending_connector_books(&state, cfg.id()).unwrap_or_default();
                    for book_id in pending {
                        let _ = sync_book_for_connector(&state, &cfg, &book_id).await;
                    }
                }
                if cfg.sync_stats() {
                    let backoff_active = last_failed_stats
                        .get(cfg.id())
                        .is_some_and(|instant| instant.elapsed() < STATS_RETRY_BACKOFF);
                    if !backoff_active {
                        let now = OffsetDateTime::now_utc();
                        let due = stats_sync_due_at(&state, &cfg, now).unwrap_or(false);
                        if due {
                            match sync_stats_for_connector_at(&state, &cfg, now, true).await {
                                Ok(_) => {
                                    last_failed_stats.remove(cfg.id());
                                }
                                Err(_) => {
                                    last_failed_stats
                                        .insert(cfg.id().to_string(), tokio::time::Instant::now());
                                }
                            }
                        }
                    }
                }
            }
        }
    });
}

pub async fn sync_all(state: &AppState, connector_id: Option<&str>) -> ConnectorSyncResult {
    let connectors = load_connectors(state).unwrap_or_default();
    let targets: Vec<ConnectorConfig> = connectors
        .into_iter()
        .filter(|cfg| connector_id.is_none_or(|id| id == cfg.id()))
        .filter(|cfg| cfg.any_enabled() && is_configured(cfg) && is_runnable_on_current_platform(cfg))
        .collect();

    let mut result = ConnectorSyncResult {
        configured: !targets.is_empty(),
        ..ConnectorSyncResult::default()
    };

    if targets.is_empty() {
        result.errors.push("连接器同步尚未完整配置".into());
        return result;
    }

    let multiple = targets.len() > 1;
    let books = db::list_books(state).unwrap_or_default();

    for cfg in &targets {
        if cfg.sync_excerpts() {
            for book in &books {
                let has_excerpts = !db::list_excerpts(state, Some(&book.id))
                    .unwrap_or_default()
                    .is_empty();
                let has_link =
                    db::connector_sync_link(state, cfg.id(), ENTITY_BOOK_EXCERPTS, &book.id)
                        .ok()
                        .flatten()
                        .is_some();
                if !has_excerpts && !has_link {
                    continue;
                }
                match sync_book_for_connector(state, cfg, &book.id).await {
                    Ok(true) => result.synced += 1,
                    Ok(false) => result.skipped += 1,
                    Err(error) => {
                        result.failed += 1;
                        if multiple {
                            result
                                .errors
                                .push(format!("[{}] {}：{error}", cfg.name(), book.title));
                        } else {
                            result.errors.push(format!("{}：{error}", book.title));
                        }
                    }
                }
            }
        }
        if cfg.sync_stats() {
            match sync_stats_for_connector_at(state, cfg, OffsetDateTime::now_utc(), false).await {
                Ok(Some(true)) => result.synced += 1,
                Ok(Some(false)) => result.skipped += 1,
                Ok(None) => {}
                Err(error) => {
                    result.failed += 1;
                    if multiple {
                        result
                            .errors
                            .push(format!("[{}] {STATS_TITLE}：{error}", cfg.name()));
                    } else {
                        result.errors.push(format!("{STATS_TITLE}：{error}"));
                    }
                }
            }
        }
    }

    result
}

#[cfg(test)]
mod tests;
