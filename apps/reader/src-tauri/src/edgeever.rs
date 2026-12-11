mod note;
mod stats;

use crate::db::{self, AppState, EdgeEverExcerptNote, EdgeEverStatsNote};
use note::{ExcerptNote, LegacyBody};
use reqwest::{Client, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use stats::StatsNote;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use time::OffsetDateTime;
const IMPORT_ID: &str = "b87b6dfa-1284-4382-9bb5-cea4e59e0ed4";
const FORMAT_VERSION: &str = "v2:";
const INITIAL_SYNC_KEY: &str = "edgeever_initial_sync_scheduled";
const STATS_QUIET_WINDOW_SECS: i64 = 5 * 60;
const STATS_SAME_DAY_COOLDOWN_SECS: i64 = 8 * 60 * 60;
const STATS_RETRY_BACKOFF: Duration = Duration::from_secs(2 * 60);

static SYNC_LOCKS: OnceLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = OnceLock::new();
static STATS_SYNC_LOCK: OnceLock<Arc<tokio::sync::Mutex<()>>> = OnceLock::new();

fn stats_sync_lock() -> Arc<tokio::sync::Mutex<()>> {
    STATS_SYNC_LOCK
        .get_or_init(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

fn sync_lock(book_id: &str) -> Arc<tokio::sync::Mutex<()>> {
    let locks = SYNC_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut locks = locks
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    locks
        .entry(book_id.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EdgeEverSettings {
    #[serde(default)]
    edge_ever_enabled: bool,
    #[serde(default)]
    edge_ever_sync_stats: bool,
    #[serde(default)]
    edge_ever_endpoint: String,
    #[serde(default)]
    edge_ever_token: String,
    #[serde(default)]
    edge_ever_notebook_id: String,
    #[serde(default)]
    edge_ever_notebook_label: Option<Notebook>,
}

#[derive(Clone)]
struct Config {
    base_url: Url,
    instance_url: String,
    token: String,
    notebook_id: String,
    sync_excerpts: bool,
    sync_stats: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncResult {
    pub configured: bool,
    pub synced: usize,
    pub skipped: usize,
    pub failed: usize,
    pub errors: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Notebook {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    slug: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    enabled: bool,
    excerpts_enabled: bool,
    stats_enabled: bool,
    configured: bool,
    notebook_selected: bool,
    notebook_name: Option<String>,
    target_key: Option<String>,
    last_attempt: Option<SyncAttempt>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SyncAttempt {
    finished_at: u64,
    succeeded: bool,
}

#[derive(Deserialize)]
struct NotebookEnvelope {
    notebooks: Vec<Notebook>,
}

#[derive(Deserialize)]
struct MemoEnvelope {
    memo: Memo,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Memo {
    id: String,
    revision: i64,
    content_hash: String,
    content_json: Value,
    content_markdown: String,
    #[serde(default)]
    is_deleted: bool,
}

#[derive(Deserialize)]
struct ImportEnvelope {
    results: Vec<ImportResult>,
}

#[derive(Deserialize)]
struct ImportResult {
    status: String,
    memo: Option<Memo>,
    error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditSession {
    id: String,
    base_revision: i64,
    base_content_hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EditSessionEnvelope {
    edit_session: EditSession,
}

fn load_settings(state: &AppState) -> Result<EdgeEverSettings, String> {
    let raw = db::kv_get(state, "settings")?.unwrap_or_else(|| "{}".into());
    serde_json::from_str(&raw).map_err(|e| e.to_string())
}

fn config(state: &AppState) -> Result<Option<Config>, String> {
    config_from_settings(&load_settings(state)?)
}

fn config_from_settings(settings: &EdgeEverSettings) -> Result<Option<Config>, String> {
    if !settings.edge_ever_enabled && !settings.edge_ever_sync_stats {
        return Ok(None);
    }
    if settings.edge_ever_endpoint.trim().is_empty() || settings.edge_ever_token.trim().is_empty() {
        return Err("EdgeEver 已启用，但实例地址或 API Token 未填写完整".into());
    }
    let base_url = instance_base_url(&settings.edge_ever_endpoint)?;
    let instance_url = base_url.as_str().trim_end_matches('/').to_string();
    Ok(Some(Config {
        base_url,
        instance_url,
        token: settings.edge_ever_token.trim().to_string(),
        notebook_id: settings.edge_ever_notebook_id.trim().to_string(),
        sync_excerpts: settings.edge_ever_enabled,
        sync_stats: settings.edge_ever_sync_stats,
    }))
}

pub(crate) fn persist_settings(state: &AppState, value: &Value) -> Result<(), String> {
    let raw = value.to_string();
    let excerpts_configured = |raw: &str| {
        serde_json::from_str::<EdgeEverSettings>(raw).is_ok_and(|settings| {
            matches!(
                config_from_settings(&settings),
                Ok(Some(Config {
                    sync_excerpts: true,
                    ..
                }))
            )
        })
    };
    let stats_configured = |raw: &str| {
        serde_json::from_str::<EdgeEverSettings>(raw).is_ok_and(|settings| {
            matches!(
                config_from_settings(&settings),
                Ok(Some(Config {
                    sync_stats: true,
                    ..
                }))
            )
        })
    };

    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    let previous_raw = db::kv_get_on(&tx, "settings")?;
    let mut notify = false;
    if db::kv_get_on(&tx, INITIAL_SYNC_KEY)?.is_none() {
        // Treat an already enabled installation as initialized when upgrading.
        let was_configured = previous_raw.as_deref().is_some_and(excerpts_configured);
        if was_configured || excerpts_configured(&raw) {
            if !was_configured {
                db::queue_existing_edgeever_books(&tx)?;
                notify = true;
            }
            db::kv_set_on(&tx, INITIAL_SYNC_KEY, "1")?;
        }
    }
    if !previous_raw.as_deref().is_some_and(stats_configured) && stats_configured(&raw) {
        notify = true;
    }
    db::kv_set_on(&tx, "settings", &raw)?;
    tx.commit().map_err(|e| e.to_string())?;
    if notify {
        state.edgeever_sync_trigger.notify_one();
    }
    Ok(())
}

fn instance_base_url(value: &str) -> Result<Url, String> {
    let mut base_url = Url::parse(value.trim()).map_err(|_| "EdgeEver 实例地址无效".to_string())?;
    let local_http = base_url.scheme() == "http"
        && matches!(base_url.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
    if base_url.scheme() != "https" && !local_http {
        return Err("EdgeEver 实例必须使用 HTTPS（本机 localhost 除外）".into());
    }
    base_url.set_path("/");
    base_url.set_query(None);
    base_url.set_fragment(None);
    Ok(base_url)
}

fn target_key(base_url: &Url, notebook_id: &str) -> String {
    digest(&format!("{base_url}\n{notebook_id}"))
}

pub fn status(state: &AppState) -> Result<SyncStatus, String> {
    let settings = load_settings(state)?;
    let notebook_id = settings.edge_ever_notebook_id.trim();
    let notebook_selected = !notebook_id.is_empty();
    let target_key = instance_base_url(&settings.edge_ever_endpoint)
        .ok()
        .map(|base_url| target_key(&base_url, notebook_id));
    let configured = target_key.is_some() && !settings.edge_ever_token.trim().is_empty();
    let (cached_name, last_attempt) = if let Some(key) = &target_key {
        (
            db::kv_get(state, &format!("edgeever_notebook_name:{key}"))?,
            db::kv_get(state, &format!("edgeever_last_attempt:{key}"))?
                .and_then(|value| serde_json::from_str(&value).ok()),
        )
    } else {
        (None, None)
    };
    let notebook_name = if notebook_selected {
        cached_name.or_else(|| {
            settings
                .edge_ever_notebook_label
                .filter(|notebook| notebook.id == notebook_id && !notebook.name.trim().is_empty())
                .map(|notebook| notebook.name)
        })
    } else {
        Some("等待分类".into())
    };
    let excerpts_enabled = settings.edge_ever_enabled;
    let stats_enabled = settings.edge_ever_sync_stats;
    let enabled = excerpts_enabled || stats_enabled;
    Ok(SyncStatus {
        enabled,
        excerpts_enabled,
        stats_enabled,
        configured,
        notebook_selected,
        notebook_name,
        target_key: target_key.filter(|_| configured && enabled),
        last_attempt,
    })
}

fn client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Leeef-Reader/2")
        .build()
        .map_err(|e| e.to_string())
}

struct RequestError {
    status: Option<StatusCode>,
    message: String,
}

impl From<String> for RequestError {
    fn from(message: String) -> Self {
        Self {
            status: None,
            message,
        }
    }
}

impl From<RequestError> for String {
    fn from(error: RequestError) -> Self {
        error.message
    }
}

async fn request_json<T: for<'de> Deserialize<'de>>(
    client: &Client,
    config: &Config,
    method: Method,
    path: &str,
    body: Option<Value>,
) -> Result<T, RequestError> {
    let url = config.base_url.join(path).map_err(|e| e.to_string())?;
    let mut request = client
        .request(method, url)
        .bearer_auth(&config.token)
        .header("Accept", "application/json");
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request
        .send()
        .await
        .map_err(|e| format!("EdgeEver 连接失败：{e}"))?;
    let status = response.status();
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        let detail = serde_json::from_slice::<Value>(&bytes)
            .ok()
            .and_then(|value| {
                value
                    .pointer("/error/message")
                    .or_else(|| value.get("message"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_else(|| status.to_string());
        return Err(RequestError {
            status: Some(status),
            message: format!("EdgeEver 请求失败（{}）：{detail}", status.as_u16()),
        });
    }
    serde_json::from_slice(&bytes).map_err(|e| format!("EdgeEver 响应无效：{e}").into())
}

fn digest(value: &str) -> String {
    hex::encode(Sha256::digest(value.as_bytes()))
}

async fn list_notebooks(client: &Client, config: &Config) -> Result<Vec<Notebook>, String> {
    let response: NotebookEnvelope =
        request_json(client, config, Method::GET, "api/v1/notebooks", None).await?;
    Ok(response.notebooks)
}

fn inbox_notebook_id(notebooks: &[Notebook]) -> Result<&str, String> {
    notebooks
        .iter()
        .find(|notebook| {
            notebook.id == "nb_inbox"
                || (notebook.id.starts_with("ws_") && notebook.id.ends_with("_inbox"))
        })
        .or_else(|| {
            notebooks
                .iter()
                .find(|notebook| notebook.slug.as_deref() == Some("inbox"))
        })
        .map(|notebook| notebook.id.as_str())
        .ok_or_else(|| {
            "无法访问 EdgeEver 的「等待分类」，请检查 Token 的笔记本权限或选择其他笔记本".into()
        })
}

fn command_config(state: &AppState, draft: Option<EdgeEverSettings>) -> Result<Config, String> {
    match draft {
        Some(settings) => config_from_settings(&settings),
        None => config(state),
    }?
    .ok_or_else(|| "EdgeEver 同步尚未启用".to_string())
}

pub(crate) async fn test(
    state: &AppState,
    draft: Option<EdgeEverSettings>,
) -> Result<String, String> {
    let config = command_config(state, draft)?;
    let client = client()?;
    let notebooks = list_notebooks(&client, &config).await?;
    let notebook_id = if config.notebook_id.is_empty() {
        inbox_notebook_id(&notebooks)?
    } else {
        &config.notebook_id
    };
    let path = format!(
        "api/v1/memos?notebookId={}&limit=1",
        urlencoding::encode(notebook_id)
    );
    let _: Value = request_json(&client, &config, Method::GET, &path, None).await?;
    Ok("连接成功，Token 具备 read:notebooks 与 read:memos 权限".into())
}

pub(crate) async fn notebooks(
    state: &AppState,
    draft: Option<EdgeEverSettings>,
) -> Result<Vec<Notebook>, String> {
    let config = command_config(state, draft)?;
    let notebooks = list_notebooks(&client()?, &config).await?;
    if let Some(notebook) = notebooks
        .iter()
        .find(|notebook| notebook.id == config.notebook_id)
    {
        let key = target_key(&config.base_url, &config.notebook_id);
        let _ = db::kv_set(
            state,
            &format!("edgeever_notebook_name:{key}"),
            &notebook.name,
        );
    }
    Ok(notebooks)
}

fn record_attempt(state: &AppState, config: &Config, succeeded: bool) {
    let key = target_key(&config.base_url, &config.notebook_id);
    let attempt = SyncAttempt {
        finished_at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64,
        succeeded,
    };
    if let Ok(value) = serde_json::to_string(&attempt) {
        let _ = db::kv_set(state, &format!("edgeever_last_attempt:{key}"), &value);
    }
}

pub async fn sync_book(state: &AppState, book_id: &str) -> Result<bool, String> {
    let lock = sync_lock(book_id);
    let _guard = lock.lock().await;
    let Some(config) = config(state)? else {
        return Ok(false);
    };
    if !config.sync_excerpts {
        return Ok(false);
    }
    let generation = db::edgeever_pending_generation(state, book_id)?;
    let result = sync_book_unlocked(state, book_id, &config).await;
    if !matches!(result, Ok(None)) {
        record_attempt(state, &config, result.is_ok());
    }
    let changed = result?.unwrap_or(false);
    if let Some(generation) = generation {
        db::finish_edgeever_book(state, book_id, generation)?;
    }
    Ok(changed)
}

async fn sync_book_unlocked(
    state: &AppState,
    book_id: &str,
    config: &Config,
) -> Result<Option<bool>, String> {
    let existing = db::edgeever_excerpt_note(state, book_id, &config.instance_url)?;
    let excerpts = db::list_excerpts(state, Some(book_id))?;
    if excerpts.is_empty() && existing.is_none() {
        return Ok(None);
    }
    let book = db::list_books(state)?
        .into_iter()
        .find(|book| book.id == book_id)
        .ok_or("book does not exist")?;
    let note = ExcerptNote::new(book.author.as_deref(), &excerpts);
    let local_hash = format!("{FORMAT_VERSION}{}", digest(&note.markdown));
    let client = client()?;
    let (memo, changed) = if let Some(link) = &existing {
        update_memo(
            &client,
            config,
            &link.memo_id,
            &note,
            &local_hash,
            Some(link),
        )
        .await?
    } else {
        let notebook_id = if config.notebook_id.is_empty() {
            let notebooks = list_notebooks(&client, config).await?;
            inbox_notebook_id(&notebooks)?.to_string()
        } else {
            config.notebook_id.clone()
        };
        let title: String = book
            .title
            .trim()
            .chars()
            .scan(0, |length, ch| {
                *length += ch.len_utf16();
                (*length <= 160).then_some(ch)
            })
            .collect();
        let response: ImportEnvelope = request_json(
            &client,
            config,
            Method::POST,
            "api/v1/imports/memos",
            Some(json!({
                "importId": IMPORT_ID,
                "format": "markdown",
                "notebookId": notebook_id,
                "items": [{
                    "externalId": book.sha256,
                    "title": title,
                    "contentMarkdown": note.markdown,
                    "tags": ["Leeef Reader", "书摘"]
                }]
            })),
        )
        .await?;
        let result = response
            .results
            .into_iter()
            .next()
            .ok_or("EdgeEver 未返回导入结果")?;
        let memo = result.memo.ok_or_else(|| {
            result
                .error
                .unwrap_or_else(|| "EdgeEver 未返回可同步的笔记".into())
        })?;
        if memo.is_deleted {
            return Err("EdgeEver 中的书摘笔记已移到废纸篓".into());
        }
        if result.status == "created" {
            (memo, true)
        } else {
            update_memo(&client, config, &memo.id, &note, &local_hash, None).await?
        }
    };
    db::save_edgeever_excerpt_note(
        state,
        &EdgeEverExcerptNote {
            book_id: book_id.to_string(),
            instance_url: config.instance_url.clone(),
            memo_id: memo.id,
            revision: memo.revision,
            remote_content_hash: memo.content_hash,
            local_content_hash: local_hash,
        },
    )?;
    Ok(Some(changed))
}

async fn update_memo(
    client: &Client,
    config: &Config,
    memo_id: &str,
    note: &ExcerptNote,
    local_hash: &str,
    link: Option<&EdgeEverExcerptNote>,
) -> Result<(Memo, bool), String> {
    let prior = link.map(|item| {
        (
            item.remote_content_hash.as_str(),
            item.local_content_hash.as_str(),
        )
    });
    patch_memo_with_merge(
        client,
        config,
        memo_id,
        local_hash,
        prior,
        None,
        |remote_json, remote_md, prior_body_matches| {
            let legacy = match link {
                Some(link) if !link.local_content_hash.starts_with(FORMAT_VERSION) => {
                    if prior_body_matches {
                        LegacyBody::Unchanged
                    } else {
                        LegacyBody::Edited
                    }
                }
                _ => LegacyBody::Unknown,
            };
            note.merge(remote_json, remote_md, legacy)
        },
    )
    .await
}

async fn update_stats_memo(
    client: &Client,
    config: &Config,
    memo_id: &str,
    note: &StatsNote,
    local_hash: &str,
    link: Option<&EdgeEverStatsNote>,
) -> Result<(Memo, bool), String> {
    let path = format!("api/v1/memos/{}", urlencoding::encode(memo_id));
    let edit_path = format!("{path}/edit-sessions");
    for _ in 0..4 {
        let remote: MemoEnvelope = request_json(client, config, Method::GET, &path, None).await?;
        let remote = remote.memo;
        if remote.is_deleted {
            return Err("EdgeEver 中的阅读统计笔记已移到废纸篓".into());
        }
        let prior_matches = link.is_some_and(|item| {
            item.remote_content_hash == remote.content_hash
                && item.local_content_hash == local_hash
        });
        if prior_matches || note.matches_remote_poster(&remote.content_markdown) {
            return Ok((remote, false));
        }

        let session: EditSessionEnvelope =
            request_json(client, config, Method::POST, &edit_path, Some(json!({}))).await?;
        let session = session.edit_session;
        if session.base_revision != remote.revision
            || session.base_content_hash != remote.content_hash
        {
            continue;
        }
        let body = json!({
            "expectedRevision": session.base_revision,
            "expectedContentHash": session.base_content_hash,
            "editSessionId": session.id,
            "contentMarkdown": note.markdown
        });
        let updated =
            request_json::<MemoEnvelope>(client, config, Method::PATCH, &path, Some(body)).await;
        match updated {
            Ok(updated) => return Ok((updated.memo, true)),
            Err(error) if error.status == Some(StatusCode::CONFLICT) => continue,
            Err(error) => return Err(error.into()),
        }
    }
    Err("EdgeEver 笔记在同步期间连续变动，请稍后重试".into())
}

async fn patch_memo_with_merge(
    client: &Client,
    config: &Config,
    memo_id: &str,
    local_hash: &str,
    prior_hashes: Option<(&str, &str)>,
    trashed_error: Option<&str>,
    mut merge_fn: impl FnMut(&Value, &str, bool) -> Result<(Value, Option<String>), String>,
) -> Result<(Memo, bool), String> {
    let path = format!("api/v1/memos/{}", urlencoding::encode(memo_id));
    let edit_path = format!("{path}/edit-sessions");
    for _ in 0..4 {
        let remote: MemoEnvelope = request_json(client, config, Method::GET, &path, None).await?;
        let remote = remote.memo;
        if remote.is_deleted {
            if let Some(msg) = trashed_error {
                return Err(msg.into());
            }
        }
        let prior_body_matches =
            prior_hashes.is_some_and(|(remote_hash, _)| remote_hash == remote.content_hash);
        if prior_body_matches
            && prior_hashes.is_some_and(|(_, saved_local)| saved_local == local_hash)
        {
            return Ok((remote, false));
        }
        let (merged, markdown) =
            merge_fn(&remote.content_json, &remote.content_markdown, prior_body_matches)?;
        if merged == remote.content_json
            && markdown
                .as_deref()
                .is_none_or(|markdown| markdown == remote.content_markdown)
        {
            return Ok((remote, false));
        }

        let session: EditSessionEnvelope =
            request_json(client, config, Method::POST, &edit_path, Some(json!({}))).await?;
        let session = session.edit_session;
        if session.base_revision != remote.revision
            || session.base_content_hash != remote.content_hash
        {
            continue;
        }
        let mut body = json!({
            "expectedRevision": session.base_revision,
            "expectedContentHash": session.base_content_hash,
            "editSessionId": session.id,
            "contentJson": merged
        });
        if let Some(markdown) = markdown {
            body["contentMarkdown"] = json!(markdown);
        }
        let updated =
            request_json::<MemoEnvelope>(client, config, Method::PATCH, &path, Some(body)).await;
        match updated {
            Ok(updated) => return Ok((updated.memo, true)),
            Err(error) if error.status == Some(StatusCode::CONFLICT) => continue,
            Err(error) => return Err(error.into()),
        }
    }
    Err("EdgeEver 笔记在同步期间连续变动，请稍后重试".into())
}

fn stats_sync_due_at(
    state: &AppState,
    config: &Config,
    now: OffsetDateTime,
) -> Result<bool, String> {
    let existing = db::edgeever_stats_note(state, &config.instance_url)?;
    let probe = stats::probe(state, now)?;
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
        if !link.local_content_hash.starts_with(stats::FORMAT_VERSION) {
            return Ok(true);
        }
        if link.data_fingerprint == probe.data_fingerprint {
            return Ok(false);
        }
        if link.synced_day != probe.today {
            return Ok(true);
        }
        return Ok(probe.now_unix.saturating_sub(link.synced_at) >= STATS_SAME_DAY_COOLDOWN_SECS);
    }
    Ok(true)
}

async fn sync_stats_at(
    state: &AppState,
    now: OffsetDateTime,
    require_activity: bool,
) -> Result<Option<bool>, String> {
    let lock = stats_sync_lock();
    let _guard = lock.lock().await;
    let Some(config) = config(state)? else {
        return Ok(None);
    };
    if !config.sync_stats {
        return Ok(None);
    }
    let result = sync_stats_unlocked(state, &config, now, require_activity).await;
    if !matches!(result, Ok(None)) {
        record_attempt(state, &config, result.is_ok());
    }
    if let Err(error) = &result {
        let _ = db::save_edgeever_stats_error(state, &config.instance_url, error);
    }
    result
}

async fn sync_stats_unlocked(
    state: &AppState,
    config: &Config,
    now: OffsetDateTime,
    require_activity: bool,
) -> Result<Option<bool>, String> {
    let existing = db::edgeever_stats_note(state, &config.instance_url)?;
    let probe = stats::probe(state, now)?;
    let has_content = if require_activity {
        probe.has_activity
    } else {
        probe.has_any_library_data
    };
    if !has_content && existing.is_none() {
        return Ok(None);
    }

    let note = StatsNote::from_state(state, now)?;
    let local_hash = format!("{}{}", stats::FORMAT_VERSION, digest(&note.markdown));
    let client = client()?;
    let (memo, changed) = if let Some(link) = &existing {
        update_stats_memo(
            &client,
            config,
            &link.memo_id,
            &note,
            &local_hash,
            Some(link),
        )
        .await?
    } else {
        let notebook_id = if config.notebook_id.is_empty() {
            let notebooks = list_notebooks(&client, config).await?;
            inbox_notebook_id(&notebooks)?.to_string()
        } else {
            config.notebook_id.clone()
        };
        let response: ImportEnvelope = request_json(
            &client,
            config,
            Method::POST,
            "api/v1/imports/memos",
            Some(json!({
                "importId": IMPORT_ID,
                "format": "markdown",
                "notebookId": notebook_id,
                "items": [{
                    "externalId": stats::EXTERNAL_ID,
                    "title": stats::TITLE,
                    "contentMarkdown": note.markdown,
                    "tags": ["Leeef Reader", "阅读统计"]
                }]
            })),
        )
        .await?;
        let result = response
            .results
            .into_iter()
            .next()
            .ok_or("EdgeEver 未返回导入结果")?;
        let memo = result.memo.ok_or_else(|| {
            result
                .error
                .unwrap_or_else(|| "EdgeEver 未返回可同步的笔记".into())
        })?;
        if memo.is_deleted {
            return Err("EdgeEver 中的阅读统计笔记已移到废纸篓".into());
        }
        if result.status == "created" {
            (memo, true)
        } else {
            update_stats_memo(&client, config, &memo.id, &note, &local_hash, None).await?
        }
    };

    db::save_edgeever_stats_note(
        state,
        &EdgeEverStatsNote {
            instance_url: config.instance_url.clone(),
            memo_id: memo.id,
            revision: memo.revision,
            remote_content_hash: memo.content_hash,
            local_content_hash: local_hash,
            data_fingerprint: note.data_fingerprint,
            synced_day: note.synced_day,
            synced_at: now.unix_timestamp(),
        },
    )?;
    Ok(Some(changed))
}

async fn sync_stats_if_due_at(state: &AppState, now: OffsetDateTime) -> Result<bool, String> {
    let Some(cfg) = config(state)? else {
        return Ok(false);
    };
    if !cfg.sync_stats {
        return Ok(false);
    }
    if !stats_sync_due_at(state, &cfg, now)? {
        return Ok(false);
    }
    Ok(sync_stats_at(state, now, true).await?.unwrap_or(false))
}

pub fn schedule(state: AppState, book_id: String) {
    if !matches!(
        config(&state),
        Ok(Some(Config {
            sync_excerpts: true,
            ..
        }))
    ) {
        return;
    }
    let _ = db::queue_edgeever_book(&state, &book_id);
    tauri::async_runtime::spawn(async move {
        if let Err(error) = sync_book(&state, &book_id).await {
            let _ = db::save_edgeever_sync_error(&state, &book_id, &error);
        }
    });
}

pub fn start_background(state: AppState) {
    tauri::async_runtime::spawn(async move {
        let mut last_failed_stats_attempt: Option<tokio::time::Instant> = None;
        loop {
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(30)) => {},
                _ = state.edgeever_sync_trigger.notified() => {},
            }
            let Ok(Some(cfg)) = config(&state) else {
                continue;
            };
            if cfg.sync_excerpts {
                for book_id in db::pending_edgeever_books(&state).unwrap_or_default() {
                    if let Err(error) = sync_book(&state, &book_id).await {
                        let _ = db::save_edgeever_sync_error(&state, &book_id, &error);
                    }
                }
            }
            if cfg.sync_stats {
                let backoff_active = last_failed_stats_attempt
                    .is_some_and(|instant| instant.elapsed() < STATS_RETRY_BACKOFF);
                if !backoff_active {
                    match sync_stats_if_due_at(&state, OffsetDateTime::now_utc()).await {
                        Ok(_) => last_failed_stats_attempt = None,
                        Err(_) => last_failed_stats_attempt = Some(tokio::time::Instant::now()),
                    }
                }
            }
        }
    });
}

pub async fn sync_all(state: &AppState) -> SyncResult {
    let configured_value = config(state).ok().flatten();
    let configured = configured_value.is_some();
    let mut result = SyncResult {
        configured,
        synced: 0,
        skipped: 0,
        failed: 0,
        errors: Vec::new(),
    };
    let Some(cfg) = configured_value else {
        result.errors.push("EdgeEver 同步尚未完整配置".into());
        return result;
    };
    if cfg.sync_excerpts {
        let instance_url = cfg.instance_url.as_str();
        for book in db::list_books(state).unwrap_or_default() {
            let has_excerpts = !db::list_excerpts(state, Some(&book.id))
                .unwrap_or_default()
                .is_empty();
            let has_remote_note = db::edgeever_excerpt_note(state, &book.id, instance_url)
                .ok()
                .flatten()
                .is_some();
            if !has_excerpts && !has_remote_note {
                continue;
            }
            match sync_book(state, &book.id).await {
                Ok(true) => result.synced += 1,
                Ok(false) => result.skipped += 1,
                Err(error) => {
                    result.failed += 1;
                    let _ = db::save_edgeever_sync_error(state, &book.id, &error);
                    result.errors.push(format!("{}：{error}", book.title));
                }
            }
        }
    }
    if cfg.sync_stats {
        match sync_stats_at(state, OffsetDateTime::now_utc(), false).await {
            Ok(Some(true)) => result.synced += 1,
            Ok(Some(false)) => result.skipped += 1,
            Ok(None) => {}
            Err(error) => {
                result.failed += 1;
                result.errors.push(format!("{}：{error}", stats::TITLE));
            }
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::{Query, State as AxumState},
        http::HeaderMap,
        response::IntoResponse,
        routing::{get, post},
        Json, Router,
    };
    use base64::Engine as _;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    fn excerpt_date(text: &str) -> bool {
        let mut parts = text.split('-');
        let year = parts.next();
        let month = parts.next();
        let day = parts.next();
        matches!(
            (year, month, day, parts.next()),
            (Some(year), Some(month), Some(day), None)
                if year.len() == 4
                    && month.len() == 2
                    && day.len() == 2
                    && [year, month, day]
                        .into_iter()
                        .all(|part| part.bytes().all(|byte| byte.is_ascii_digit()))
        )
    }

    #[test]
    fn edgeever_markdown_groups_excerpts_in_order_and_places_annotations_under_quotes() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = db::open(root.path().to_path_buf()).expect("open database");
        let book = db::import_book(
            &state,
            "notes.txt",
            b"book",
            "书名",
            Some("作者"),
            "text/plain",
            None,
        )
        .expect("import book");
        let locators = [
            ("epubcfi(/6/10!/4,/1:0,/1:8)", "后面的章节", None, "第三章"),
            (
                "epubcfi(/6/2[a^,b]!/4,/1:10,/1:12)",
                "补划的书摘",
                None,
                "第一章",
            ),
            (
                "epubcfi(/6/2[a^,b]!/4,/1:2,/1:10)",
                "第一段\n\n第二段",
                Some("我的批注"),
                "第一章",
            ),
        ];
        for (locator, quote, annotation, chapter) in locators {
            db::upsert_excerpt(&state, &book.id, locator, quote, annotation, "yellow").unwrap();
            db::save_excerpt_chapters(
                &state,
                &book.id,
                &[(
                    locator.into(),
                    db::ExcerptChapter {
                        key: chapter.into(),
                        title: chapter.into(),
                        path: Vec::new(),
                    },
                )],
            )
            .unwrap();
        }
        let mut excerpts = db::list_excerpts(&state, Some(&book.id)).unwrap();
        for excerpt in &mut excerpts {
            excerpt.created_at = match excerpt.quote.as_str() {
                "补划的书摘" => "2026-11-27T01:41:05+08:00",
                _ => "1795714865",
            }
            .into();
        }
        let note = ExcerptNote::new(book.author.as_deref(), &excerpts);
        let instant = time::macros::datetime!(2026-11-26 17:41:05 UTC);
        let local = instant.to_offset(time::UtcOffset::local_offset_at(instant).unwrap());
        let timestamp = format!(
            "{:04}-{:02}-{:02}",
            local.year(),
            u8::from(local.month()),
            local.day(),
        );
        let output = note.markdown;
        assert!(output.contains(&format!(
            "### 第一章\n\n> 第一段\n>\n> 第二段\n>\n> {timestamp}\n\n**批注** 我的批注\n\n> 补划的书摘"
        )));
        assert!(output.contains(&format!(
            "> 补划的书摘\n>\n> {timestamp}\n\n### 第三章\n\n> 后面的章节"
        )));
        assert_eq!(output.matches(&format!("> {timestamp}")).count(), 3);
        assert!(!output.contains("摘录于"));
        let timestamps: Vec<_> = note
            .nodes
            .iter()
            .filter(|node| node["type"] == "blockquote")
            .map(|node| {
                let footer = node["content"].as_array().unwrap().last().unwrap();
                footer["content"][0]["text"].as_str().unwrap()
            })
            .collect();
        assert_eq!(timestamps, [timestamp.as_str(); 3]);
        assert_eq!(output.matches("### 第一章").count(), 1);
        for omitted in ["页码", "读后感"] {
            assert!(!output.contains(omitted));
        }
    }

    #[test]
    fn edgeever_markdown_groups_volumes_without_repeating_volume_on_each_chapter() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = db::open(root.path().to_path_buf()).expect("open database");
        let book = db::import_book(
            &state,
            "volume.txt",
            b"book",
            "大道争锋",
            Some("误道者"),
            "text/plain",
            None,
        )
        .expect("import book");

        let entries: Vec<(&str, &str, &str, &str, Vec<&str>)> = vec![
            (
                "epubcfi(/6/2!/4,/1:0,/1:5)",
                "卷一引言",
                "v1.xhtml",
                "第一卷 斩落金锁听玄音",
                vec!["第一卷 斩落金锁听玄音"],
            ),
            (
                "epubcfi(/6/4!/4,/1:0,/1:5)",
                "第三章第一条",
                "c3.xhtml",
                "第一卷 斩落金锁听玄音 · 第三章 凝气筑元神意为乾",
                vec!["第一卷 斩落金锁听玄音", "第三章 凝气筑元神意为乾"],
            ),
            (
                "epubcfi(/6/4!/4,/1:8,/1:12)",
                "第三章第二条",
                "c3.xhtml",
                "第一卷 斩落金锁听玄音 · 第三章 凝气筑元神意为乾",
                vec!["第一卷 斩落金锁听玄音", "第三章 凝气筑元神意为乾"],
            ),
            // Legacy cached title without structured path should still split cleanly.
            (
                "epubcfi(/6/6!/4,/1:0,/1:5)",
                "第六章书摘",
                "c6.xhtml",
                "第一卷 斩落金锁听玄音 · 第六章 前尘因果定阳周门",
                vec![],
            ),
            (
                "epubcfi(/6/8!/4,/1:0,/1:5)",
                "卷二第一章",
                "v2c1.xhtml",
                "第二卷 飞龙在天 · 第一章 新征程",
                vec!["第二卷 飞龙在天", "第一章 新征程"],
            ),
            (
                "epubcfi(/6/10!/4,/1:0,/1:5)",
                "卷二第二章",
                "v2c2.xhtml",
                "第二卷 飞龙在天 · 第二章 剑气纵横",
                vec!["第二卷 飞龙在天", "第二章 剑气纵横"],
            ),
            // Structured single-segment title containing a literal middle dot is not split.
            (
                "epubcfi(/6/12!/4,/1:0,/1:5)",
                "番外内容",
                "extra.xhtml",
                "番外 · 后记",
                vec!["番外 · 后记"],
            ),
        ];

        for (locator, quote, key, title, path) in entries {
            db::upsert_excerpt(&state, &book.id, locator, quote, None, "yellow").unwrap();
            db::save_excerpt_chapters(
                &state,
                &book.id,
                &[(
                    locator.into(),
                    db::ExcerptChapter {
                        key: key.into(),
                        title: title.into(),
                        path: path.into_iter().map(str::to_string).collect(),
                    },
                )],
            )
            .unwrap();
        }

        let excerpts = db::list_excerpts(&state, Some(&book.id)).unwrap();
        let note = ExcerptNote::new(book.author.as_deref(), &excerpts);
        let headings: Vec<(u64, String)> = note
            .nodes
            .iter()
            .filter(|node| node["type"] == "heading")
            .map(|node| {
                (
                    node["attrs"]["level"].as_u64().unwrap(),
                    node["content"][0]["text"].as_str().unwrap().to_string(),
                )
            })
            .collect();

        assert_eq!(
            headings,
            vec![
                (2, "书摘".into()),
                (3, "第一卷 斩落金锁听玄音".into()),
                (4, "第三章 凝气筑元神意为乾".into()),
                (4, "第六章 前尘因果定阳周门".into()),
                (3, "第二卷 飞龙在天".into()),
                (4, "第一章 新征程".into()),
                (4, "第二章 剑气纵横".into()),
                (3, "番外 · 后记".into()),
            ]
        );
        assert!(note
            .markdown
            .contains("### 第一卷 斩落金锁听玄音\n\n> 卷一引言"));
        assert!(note
            .markdown
            .contains("#### 第三章 凝气筑元神意为乾\n\n> 第三章第一条"));
        assert!(note
            .markdown
            .contains("#### 第六章 前尘因果定阳周门\n\n> 第六章书摘"));
        assert!(note
            .markdown
            .contains("### 第二卷 飞龙在天\n\n#### 第一章 新征程\n\n> 卷二第一章"));
        assert!(note
            .markdown
            .contains("#### 第二章 剑气纵横\n\n> 卷二第二章"));
        assert!(!note.markdown.contains("第一卷 斩落金锁听玄音 · "));
        assert_eq!(note.markdown.matches("第一卷 斩落金锁听玄音").count(), 1);
        assert_eq!(note.markdown.matches("第二卷 飞龙在天").count(), 1);
    }

    #[test]
    fn edgeever_markdown_keeps_flat_no_volume_chapters_at_level_three() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = db::open(root.path().to_path_buf()).expect("open database");
        let book = db::import_book(
            &state,
            "flat.txt",
            b"book",
            "无分卷书",
            None,
            "text/plain",
            None,
        )
        .expect("import book");

        let entries: Vec<(&str, &str, &str, &str, Vec<&str>)> = vec![
            (
                "epubcfi(/6/2!/4,/1:0,/1:5)",
                "导读内容",
                "intro.xhtml",
                "导读 · 写在前面",
                vec![],
            ),
            (
                "epubcfi(/6/4!/4,/1:0,/1:5)",
                "第一章内容",
                "c1.xhtml",
                "第一章 · 时间的起点",
                vec![],
            ),
            (
                "epubcfi(/6/6!/4,/1:0,/1:5)",
                "第二章内容",
                "c2.xhtml",
                "第二章 空间的本质",
                vec!["第二章 空间的本质"],
            ),
        ];

        for (locator, quote, key, title, path) in entries {
            db::upsert_excerpt(&state, &book.id, locator, quote, None, "yellow").unwrap();
            db::save_excerpt_chapters(
                &state,
                &book.id,
                &[(
                    locator.into(),
                    db::ExcerptChapter {
                        key: key.into(),
                        title: title.into(),
                        path: path.into_iter().map(str::to_string).collect(),
                    },
                )],
            )
            .unwrap();
        }

        let excerpts = db::list_excerpts(&state, Some(&book.id)).unwrap();
        let note = ExcerptNote::new(None, &excerpts);
        let headings: Vec<(u64, String)> = note
            .nodes
            .iter()
            .filter(|node| node["type"] == "heading")
            .map(|node| {
                (
                    node["attrs"]["level"].as_u64().unwrap(),
                    node["content"][0]["text"].as_str().unwrap().to_string(),
                )
            })
            .collect();

        assert_eq!(
            headings,
            vec![
                (2, "书摘".into()),
                (3, "导读 · 写在前面".into()),
                (3, "第一章 · 时间的起点".into()),
                (3, "第二章 空间的本质".into()),
            ]
        );
        assert!(!note.markdown.contains("#### "));
    }

    #[test]
    fn edgeever_migrates_an_edited_legacy_note_without_removing_surrounding_blocks() {
        let before = json!({ "type": "image", "attrs": { "src": "edgeever://resource/test", "width": 240 } });
        let after =
            json!({ "type": "paragraph", "content": [{ "type": "text", "text": "手写正文" }] });
        let legacy = json!({ "type": "doc", "content": [
            before,
            { "type": "heading", "attrs": { "level": 1 }, "content": [{ "type": "text", "text": "旧书名" }] },
            { "type": "paragraph", "content": [{ "type": "text", "text": "书摘：1 条" }] },
            { "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": "书摘 1" }] },
            { "type": "blockquote", "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": "原来的书摘" }] }] },
            { "type": "paragraph", "content": [{ "type": "text", "text": "— 摘录于 2026-11-26" }] },
            after
        ]});
        let note = ExcerptNote::new(None, &[]);
        let legacy_markdown = "![封面](edgeever://resource/test)\n\n# 旧书名\n\n书摘：1 条\n\n## 书摘 1\n\n> 原来的书摘\n\n— 摘录于 2026-11-26\n\n<!-- 手写备注 -->\n手写正文";
        let (merged, markdown) = note
            .merge(&legacy, legacy_markdown, LegacyBody::Edited)
            .unwrap();
        let blocks = merged["content"].as_array().unwrap();
        assert_eq!(blocks.first(), Some(&before));
        assert_eq!(blocks.last(), Some(&after));
        assert_eq!(&blocks[1..blocks.len() - 1], note.nodes.as_slice());
        let markdown = markdown.unwrap();
        assert!(markdown.starts_with("![封面](edgeever://resource/test)\n\n"));
        assert!(markdown.ends_with("\n\n<!-- 手写备注 -->\n手写正文"));
        assert_eq!(
            note.merge(&merged, &markdown, LegacyBody::Unknown).unwrap(),
            (merged, Some(markdown))
        );
    }

    #[derive(Clone, Default)]
    struct MockEdgeEver {
        creates: Arc<AtomicUsize>,
        updates: Arc<AtomicUsize>,
        import_notebooks: Arc<Mutex<Vec<String>>>,
        memo: Arc<Mutex<Value>>,
        fail_next_update: Arc<AtomicBool>,
        fail_next_import: Arc<AtomicBool>,
    }

    #[tokio::test]
    async fn sync_reuses_the_memo_and_overwrites_only_excerpts_after_a_concurrent_edit() {
        let mock = MockEdgeEver::default();
        let app = Router::new()
            .route(
                "/api/v1/notebooks",
                get(|| async {
                    Json(json!({ "notebooks": [
                        { "id": "notebook-1", "name": "阅读摘录" },
                        { "id": "ws_default_inbox", "name": "Inbox", "slug": "inbox" }
                    ] }))
                }),
            )
            .route(
                "/api/v1/memos",
                get(|Query(query): Query<HashMap<String, String>>| async move {
                    assert_eq!(query["notebookId"], "ws_default_inbox");
                    Json(json!({ "memos": [] }))
                }),
            )
            .route(
                "/api/v1/imports/memos",
                post(
                    |AxumState(mock): AxumState<MockEdgeEver>, headers: HeaderMap, Json(body): Json<Value>| async move {
                        assert_eq!(headers.get("authorization").unwrap(), "Bearer token");
                        assert_eq!(body["importId"], IMPORT_ID);
                        assert_eq!(body["format"], "markdown");
                        assert_eq!(body["items"][0]["externalId"], digest("book"));
                        assert_eq!(body["items"][0]["title"], "同步测试");
                        let markdown = body["items"][0]["contentMarkdown"].as_str().unwrap();
                        let timestamp = markdown
                            .lines()
                            .find_map(|line| line.strip_prefix("> ").filter(|text| excerpt_date(text)))
                            .expect("timestamp in the first import");
                        assert!(markdown.contains("> 原文\n>\n"));
                        mock.import_notebooks.lock().unwrap().push(body["notebookId"].as_str().unwrap().to_string());
                        if mock.fail_next_import.swap(false, Ordering::SeqCst) {
                            return StatusCode::SERVICE_UNAVAILABLE.into_response();
                        }
                        let mut memo = mock.memo.lock().unwrap();
                        if !memo.is_null() {
                            return Json(json!({ "results": [{ "status": "skipped", "memo": *memo }] })).into_response();
                        }
                        mock.creates.fetch_add(1, Ordering::SeqCst);
                        let mut nodes = ExcerptNote::new(None, &[]).nodes;
                        nodes.insert(2, json!({
                            "type": "blockquote", "content": [
                                { "type": "paragraph", "content": [{ "type": "text", "text": "原文" }] },
                                { "type": "paragraph", "content": [{ "type": "text", "text": timestamp }] },
                            ]
                        }));
                        *memo = json!({
                            "id": "memo-1", "revision": 1, "contentHash": "remote-hash-1",
                            "contentMarkdown": body["items"][0]["contentMarkdown"],
                            "title": "同步测试", "tags": ["书摘"], "contentJson": { "type": "doc", "content": nodes }
                        });
                        Json(json!({ "results": [{ "status": "created", "memo": *memo }] })).into_response()
                    },
                ),
            )
            .route(
                "/api/v1/memos/memo-1",
                get(|AxumState(mock): AxumState<MockEdgeEver>| async move {
                    Json(json!({ "memo": *mock.memo.lock().unwrap() }))
                })
                .patch(
                    |AxumState(mock): AxumState<MockEdgeEver>, Json(body): Json<Value>| async move {
                        assert!(body.get("title").is_none());
                        assert!(body.get("tags").is_none());
                        if mock.fail_next_update.swap(false, Ordering::SeqCst) {
                            return StatusCode::SERVICE_UNAVAILABLE.into_response();
                        }
                        let mut memo = mock.memo.lock().unwrap();
                        assert_eq!(body["expectedRevision"], memo["revision"]);
                        assert_eq!(body["expectedContentHash"], memo["contentHash"]);
                        assert_eq!(body["editSessionId"], "session-1");
                        let revision = memo["revision"].as_i64().unwrap() + 1;
                        memo["revision"] = json!(revision);
                        memo["contentHash"] = json!(format!("remote-hash-{revision}"));
                        if mock.updates.fetch_add(1, Ordering::SeqCst) == 0 {
                            memo["contentJson"]["content"].as_array_mut().unwrap().push(json!({
                                "type": "paragraph", "content": [{ "type": "text", "text": "并发写入的正文" }]
                            }));
                            memo["contentMarkdown"] = json!(format!("{}\n\n并发写入的正文", memo["contentMarkdown"].as_str().unwrap()));
                            return (StatusCode::CONFLICT, Json(json!({ "error": { "message": "retry" } }))).into_response();
                        }
                        memo["contentJson"] = body["contentJson"].clone();
                        memo["contentMarkdown"] = body["contentMarkdown"].clone();
                        Json(json!({ "memo": *memo })).into_response()
                    },
                ),
            )
            .route(
                "/api/v1/memos/memo-1/edit-sessions",
                post(|AxumState(mock): AxumState<MockEdgeEver>| async move {
                    let memo = mock.memo.lock().unwrap();
                    Json(json!({ "editSession": {
                        "id": "session-1", "baseRevision": memo["revision"],
                        "baseContentHash": memo["contentHash"]
                    }}))
                }),
            )
            .with_state(mock.clone());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind mock EdgeEver");
        let address = listener.local_addr().expect("mock address");
        tokio::spawn(async move { axum::serve(listener, app).await.expect("mock server") });

        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = db::open(root.path().to_path_buf()).expect("open database");
        let settings = json!({
                "edgeEverEnabled": true,
                "edgeEverEndpoint": format!("http://{address}"),
                "edgeEverToken": "token",
                "edgeEverNotebookId": "notebook-1"
        });
        let book = db::import_book(
            &state,
            "sync.txt",
            b"book",
            "同步测试",
            None,
            "text/plain",
            None,
        )
        .expect("import book");
        let excerpt_id =
            db::upsert_excerpt(&state, &book.id, "epubcfi(/6/2)", "原文", None, "yellow")
                .expect("create excerpt");
        let created_at = db::list_excerpts(&state, Some(&book.id)).unwrap()[0]
            .created_at
            .clone();

        let draft = serde_json::from_value(settings.clone()).unwrap();
        notebooks(&state, Some(draft)).await.unwrap();
        assert!(!status(&state).unwrap().enabled);
        assert!(db::pending_edgeever_books(&state).unwrap().is_empty());

        let mut incomplete_settings = settings.clone();
        incomplete_settings["edgeEverToken"] = json!("");
        crate::trusted_sync::save_settings(&state, incomplete_settings).unwrap();
        assert!(db::pending_edgeever_books(&state).unwrap().is_empty());

        crate::trusted_sync::save_settings(&state, settings.clone()).unwrap();
        tokio::time::timeout(
            Duration::from_secs(1),
            state.edgeever_sync_trigger.notified(),
        )
        .await
        .expect("first valid save wakes the sync worker");
        assert_eq!(
            db::pending_edgeever_books(&state).unwrap(),
            [book.id.clone()]
        );
        let initial = status(&state).unwrap();
        assert!(initial.enabled && initial.configured && initial.notebook_selected);
        assert!(initial.last_attempt.is_none());
        assert_eq!(initial.notebook_name.as_deref(), Some("阅读摘录"));

        mock.fail_next_import.store(true, Ordering::SeqCst);
        assert!(sync_book(&state, &book.id).await.is_err());
        assert!(!status(&state).unwrap().last_attempt.unwrap().succeeded);
        assert_eq!(
            db::pending_edgeever_books(&state).unwrap(),
            [book.id.clone()]
        );
        assert!(
            db::edgeever_excerpt_note(&state, &book.id, &format!("http://{address}"))
                .unwrap()
                .is_none()
        );
        assert!(sync_book(&state, &book.id).await.expect("first sync"));
        assert!(status(&state).unwrap().last_attempt.unwrap().succeeded);
        crate::trusted_sync::save_settings(&state, settings.clone()).unwrap();
        let mut disabled_settings = settings.clone();
        disabled_settings["edgeEverEnabled"] = json!(false);
        crate::trusted_sync::save_settings(&state, disabled_settings).unwrap();
        crate::trusted_sync::save_settings(&state, settings.clone()).unwrap();
        assert!(db::pending_edgeever_books(&state).unwrap().is_empty());
        {
            let mut memo = mock.memo.lock().unwrap();
            memo["title"] = json!("手动改过的标题");
            memo["tags"] = json!(["手动改过的标签"]);
            memo["revision"] = json!(2);
            memo["contentHash"] = json!("remote-hash-2");
            memo["contentMarkdown"] = json!(format!(
                "<!-- 用户备注 -->\n![图](edgeever://resource/example)\n\n{}",
                memo["contentMarkdown"]
                    .as_str()
                    .unwrap()
                    .replace("> 原文", "> EdgeEver 手改的书摘")
            ));
            let nodes = memo["contentJson"]["content"].as_array_mut().unwrap();
            nodes[2]["content"][0]["content"][0]["text"] = json!("EdgeEver 手改的书摘");
            nodes.insert(
                0,
                json!({
                    "type": "image", "attrs": { "src": "edgeever://resource/example", "width": 240 }
                }),
            );
        }
        // A manual sync restores the source excerpt even without a local edit.
        assert!(sync_book(&state, &book.id)
            .await
            .expect("refresh the same excerpt"));
        {
            let memo = mock.memo.lock().unwrap();
            assert_eq!(memo["title"], "手动改过的标题");
            assert_eq!(memo["tags"], json!(["手动改过的标签"]));
            let blocks = memo["contentJson"]["content"].as_array().unwrap();
            assert_eq!(blocks.first().unwrap()["attrs"]["width"], 240);
            assert_eq!(
                blocks.last().unwrap()["content"][0]["text"],
                "并发写入的正文"
            );
            assert!(memo["contentMarkdown"]
                .as_str()
                .unwrap()
                .starts_with("<!-- 用户备注 -->\n"));
            assert!(memo["contentMarkdown"]
                .as_str()
                .unwrap()
                .ends_with("\n\n并发写入的正文"));
            assert!(memo["contentJson"].to_string().contains("原文"));
            assert!(!memo["contentJson"]
                .to_string()
                .contains("EdgeEver 手改的书摘"));
        }
        db::update_excerpt(
            &state,
            &excerpt_id,
            Some("修改后的原文"),
            Some("新增笔记"),
            "yellow",
        )
        .expect("update excerpt");
        db::queue_edgeever_book(&state, &book.id).unwrap();
        mock.fail_next_update.store(true, Ordering::SeqCst);
        assert!(sync_book(&state, &book.id).await.is_err());
        assert_eq!(
            db::pending_edgeever_books(&state).unwrap(),
            [book.id.clone()]
        );
        let state = db::open(root.path().to_path_buf()).unwrap();
        assert!(!status(&state).unwrap().last_attempt.unwrap().succeeded);
        assert_eq!(
            status(&state).unwrap().notebook_name.as_deref(),
            Some("阅读摘录")
        );
        assert_eq!(
            db::pending_edgeever_books(&state).unwrap(),
            [book.id.clone()]
        );
        assert!(sync_book(&state, &book.id).await.expect("update excerpt"));
        assert!(status(&state).unwrap().last_attempt.unwrap().succeeded);
        assert!(db::pending_edgeever_books(&state).unwrap().is_empty());
        assert!(!sync_book(&state, &book.id).await.expect("unchanged note"));
        assert_eq!(
            db::list_excerpts(&state, Some(&book.id)).unwrap()[0].created_at,
            created_at
        );
        {
            let memo = mock.memo.lock().unwrap();
            let blocks = memo["contentJson"]["content"].as_array().unwrap();
            let quote = blocks
                .iter()
                .find(|block| block["type"] == "blockquote")
                .unwrap();
            let footer = quote["content"].as_array().unwrap().last().unwrap();
            let markdown = memo["contentMarkdown"].as_str().unwrap();
            let timestamp = footer["content"][0]["text"].as_str().unwrap();
            assert!(excerpt_date(timestamp));
            assert!(!timestamp.contains("摘录于"));
            assert!(markdown.contains(&format!(
                "> 修改后的原文\n>\n> {timestamp}\n\n**批注** 新增笔记"
            )));
        }
        db::delete_excerpt(&state, &excerpt_id).unwrap();
        assert!(sync_book(&state, &book.id)
            .await
            .expect("delete final excerpt"));
        assert!(!mock.memo.lock().unwrap()["contentJson"]
            .to_string()
            .contains("新增笔记"));

        let second_root = tempfile::tempdir().unwrap();
        let second_state = db::open(second_root.path().to_path_buf()).unwrap();
        let mut default_settings = settings.clone();
        default_settings["edgeEverNotebookId"] = json!("");
        db::kv_set(&second_state, "settings", &default_settings.to_string()).unwrap();
        let default_status = status(&second_state).unwrap();
        assert!(default_status.configured);
        assert_eq!(default_status.notebook_name.as_deref(), Some("等待分类"));
        test(&second_state, None).await.unwrap();
        let imported = db::import_book(
            &second_state,
            "other-filename.txt",
            b"book",
            "同步测试",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        db::upsert_excerpt(
            &second_state,
            &imported.id,
            "epubcfi(/6/2)",
            "原文",
            None,
            "yellow",
        )
        .unwrap();
        assert!(sync_book(&second_state, &imported.id).await.unwrap());
        let linked =
            db::edgeever_excerpt_note(&second_state, &imported.id, &format!("http://{address}"))
                .unwrap()
                .unwrap();
        assert_eq!(linked.memo_id, "memo-1");
        assert_eq!(
            *mock.import_notebooks.lock().unwrap(),
            ["notebook-1", "notebook-1", "ws_default_inbox"]
        );
        assert!(
            status(&second_state)
                .unwrap()
                .last_attempt
                .unwrap()
                .succeeded
        );
        assert_eq!(mock.creates.load(Ordering::SeqCst), 1);
        assert_eq!(mock.updates.load(Ordering::SeqCst), 5);
        let mut changed_target = settings;
        changed_target["edgeEverNotebookId"] = json!("notebook-2");
        changed_target["edgeEverNotebookLabel"] = json!({ "id": "notebook-2", "name": "精读" });
        db::kv_set(&state, "settings", &changed_target.to_string()).unwrap();
        let changed = status(&state).unwrap();
        assert_eq!(changed.notebook_name.as_deref(), Some("精读"));
        assert_ne!(changed.target_key, initial.target_key);
        assert!(changed.last_attempt.is_none());
    }

    #[test]
    fn stats_poster_renders_editorial_cards_charts_books_and_valid_edgeever_schema() {
        let root = tempfile::tempdir().expect("temporary app data directory");
        let state = db::open(root.path().to_path_buf()).expect("open database");
        let first = db::import_book(
            &state,
            "first.txt",
            b"book-1",
            "三体",
            Some("刘慈欣"),
            "text/plain",
            None,
        )
        .unwrap();
        let second = db::import_book(
            &state,
            "second.txt",
            b"book-2",
            "C++ *Primer* [5th]",
            Some("Stanley *Lippman*"),
            "text/plain",
            None,
        )
        .unwrap();
        let _unread = db::import_book(
            &state,
            "third.txt",
            b"book-3",
            "未读藏书",
            None,
            "text/plain",
            None,
        )
        .unwrap();

        db::save_progress(&state, &first.id, "epubcfi(/6/4)", 0.68, Some("第一章"), None).unwrap();
        db::save_progress(&state, &second.id, "epubcfi(/6/10)", 1.0, Some("终章"), None).unwrap();
        let ex1 = db::upsert_excerpt(
            &state,
            &first.id,
            "epubcfi(/6/2)",
            "给岁月以文明",
            Some("经典名句"),
            "yellow",
        )
        .unwrap();
        db::add_bookmark(&state, &first.id, "epubcfi(/6/4)", Some("书签"), None).unwrap();

        let offset = time::UtcOffset::from_hms(8, 0, 0).unwrap();
        // Wednesday 2026-12-09 23:00:00 +08:00
        let now = time::macros::datetime!(2026-12-09 23:00:00 +08:00);
        // Session 1: Tuesday 2026-12-08 21:30..22:30 +08:00 (30m evening + 30m lateNight = 3600s)
        let s1_start = time::macros::datetime!(2026-12-08 21:30:00 +08:00).unix_timestamp();
        let s1_end = s1_start + 3600;
        // Session 2: Wednesday 2026-12-09 20:00..20:45 +08:00 (45m evening = 2700s)
        let s2_start = time::macros::datetime!(2026-12-09 20:00:00 +08:00).unix_timestamp();
        let s2_end = s2_start + 2700;

        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "UPDATE excerpts SET created_at = ?2 WHERE id = ?1",
                (&ex1, s2_start.to_string()),
            )
            .unwrap();
            for (id, book_id, start, end) in [
                ("s1", &second.id, s1_start, s1_end),
                ("s2", &first.id, s2_start, s2_end),
            ] {
                conn.execute(
                    "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
                     VALUES (?1, ?2, 'dev', ?3, ?4, ?5, 0, ?4)",
                    (id, book_id, start.to_string(), end.to_string(), end - start),
                )
                .unwrap();
            }
        }

        let books = db::list_books(&state).unwrap();
        let sessions = db::list_sessions(&state).unwrap();
        let excerpts = db::list_excerpts(&state, None).unwrap();
        let bookmarks = db::list_bookmarks(&state, None).unwrap();
        let note = StatsNote::build(&books, &sessions, &excerpts, &bookmarks, now, offset);

        assert_eq!(note.synced_day, "2026-12-09");
        assert!(note.markdown.contains("<!-- edgeever-poster-v1:"));
        let marker_body = note
            .markdown
            .split("<!-- edgeever-poster-v1:")
            .nth(1)
            .unwrap()
            .split("-->")
            .next()
            .unwrap()
            .trim();
        assert!(
            !marker_body.contains('='),
            "base64url poster marker must omit padding"
        );

        let parsed = stats::parse_poster_markdown(&note.markdown).expect("valid poster JSON");
        assert_eq!(parsed, note.document);
        assert_eq!(parsed["schemaVersion"], 1);
        assert_eq!(parsed["width"], 1080);
        assert_eq!(parsed["height"], 1440);
        assert_eq!(parsed["background"], "#f5f0e6");
        assert_eq!(parsed["templateId"], "editorial");
        assert_eq!(parsed["platformId"], "portrait");

        let elements = parsed["elements"].as_array().unwrap();
        assert!(elements.len() <= 500);
        let mut seen_ids = std::collections::HashSet::new();
        let mut by_id = HashMap::<String, &Value>::new();
        for el in elements {
            let id = el["id"].as_str().unwrap();
            assert!(!id.is_empty() && id.len() <= 160);
            assert!(id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
            assert!(seen_ids.insert(id.to_string()), "duplicate element id {id}");
            assert!(el["width"].as_f64().unwrap() >= 1.0);
            assert!(el["height"].as_f64().unwrap() >= 1.0);
            if el["type"] == "text" {
                assert!(el["fontSize"].as_f64().unwrap() >= 4.0);
                assert!(matches!(
                    el["fontWeight"].as_str(),
                    Some("normal" | "bold")
                ));
                assert!(matches!(
                    el["textAlign"].as_str(),
                    Some("left" | "center" | "right")
                ));
            }
            by_id.insert(id.to_string(), el);
        }

        assert_eq!(by_id["header-date"]["text"], "截至 2026-12-09");
        assert_eq!(by_id["kpi-total-value"]["text"], "1.8 小时");
        assert_eq!(
            by_id["kpi-total-sub"]["text"],
            "活跃 2 天 · 日均 53 分钟 · 共 2 次"
        );
        assert_eq!(by_id["kpi-streak-value"]["text"], "2 天");
        assert_eq!(
            by_id["kpi-streak-sub"]["text"],
            "最长连续 2 天（12/08–12/09）"
        );
        assert_eq!(by_id["kpi-library-value"]["text"], "3 本藏书");
        assert_eq!(
            by_id["kpi-library-sub"]["text"],
            "在读 1 · 已读完 1 · 完读率 33%"
        );
        assert_eq!(by_id["kpi-excerpts-value"]["text"], "1 条书摘");
        assert_eq!(
            by_id["kpi-excerpts-sub"]["text"],
            "含 1 条批注 · 覆盖 1 本 · 1 书签"
        );
        assert_eq!(by_id["period-today-val"]["text"], "45 分钟");
        assert_eq!(by_id["period-today-sub"]["text"], "1 本 · 1 书摘");
        assert_eq!(by_id["period-week-val"]["text"], "1.8 小时");
        assert_eq!(by_id["weekday-badge"]["text"], "周二最投入");
        assert!(by_id.contains_key("weekday-bar-1")); // Tuesday
        assert!(by_id.contains_key("weekday-bar-2")); // Wednesday
        assert!(!by_id.contains_key("weekday-bar-0")); // Monday has 0s
        assert_eq!(by_id["timeslot-badge"]["text"], "偏爱夜晚");
        assert_eq!(
            by_id["book-0-title"]["text"],
            "C++ *Primer* [5th] · Stanley *Lippman*"
        );
        assert_eq!(by_id["book-0-metric"]["text"], "1.0 小时 · 已读完");
        assert_eq!(by_id["book-0-fill"]["fill"], "#c9963b");
        assert_eq!(by_id["book-1-title"]["text"], "三体 · 刘慈欣");
        assert_eq!(by_id["book-1-metric"]["text"], "45 分钟 · 在读 68%");
        assert!(!note.markdown.contains("未读藏书"));
        // Fallback Markdown escapes special Markdown characters cleanly.
        assert!(note
            .markdown
            .contains("C++ \\*Primer\\* \\[5th\\] · Stanley \\*Lippman\\*"));

        // EdgeEver adding previewResourceId must still be recognized as identical content.
        let mut with_preview = note.document.clone();
        with_preview["previewResourceId"] = json!("res_preview_123");
        let encoded_with_preview = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(serde_json::to_vec(&with_preview).unwrap());
        let remote_with_preview = format!(
            "![Poster](/api/v1/resources/res_preview_123/blob)\n\n<!-- edgeever-poster-v1:{encoded_with_preview} -->"
        );
        assert!(note.matches_remote_poster(&remote_with_preview));
        assert!(!note.matches_remote_poster("## 旧版阅读统计\n\n手写内容"));

        let next_now = time::macros::datetime!(2026-12-10 09:00:00 +08:00);
        let updated_note =
            StatsNote::build(&books, &sessions, &excerpts, &bookmarks, next_now, offset);
        assert!(!updated_note.matches_remote_poster(&remote_with_preview));
    }

    #[tokio::test]
    async fn stats_sync_follows_daily_low_frequency_schedule_and_manual_sync_all() {
        #[derive(Clone, Default)]
        struct MultiMemoMock {
            creates: Arc<AtomicUsize>,
            updates: Arc<AtomicUsize>,
            memos: Arc<Mutex<HashMap<String, Value>>>,
            by_external: Arc<Mutex<HashMap<String, String>>>,
        }

        let mock = MultiMemoMock::default();
        let app = Router::new()
            .route(
                "/api/v1/imports/memos",
                post(
                    |AxumState(mock): AxumState<MultiMemoMock>, Json(body): Json<Value>| async move {
                        let item = &body["items"][0];
                        let external_id = item["externalId"].as_str().unwrap().to_string();
                        let mut by_external = mock.by_external.lock().unwrap();
                        let mut memos = mock.memos.lock().unwrap();
                        if let Some(existing_id) = by_external.get(&external_id) {
                            let existing = memos.get(existing_id).unwrap().clone();
                            return Json(json!({ "results": [{ "status": "skipped", "memo": existing }] }));
                        }
                        let idx = mock.creates.fetch_add(1, Ordering::SeqCst) + 1;
                        let memo_id = format!("memo-{idx}");
                        let markdown = item["contentMarkdown"].as_str().unwrap();
                        let content_nodes = if external_id == stats::EXTERNAL_ID {
                            assert!(
                                stats::parse_poster_markdown(markdown).is_some(),
                                "stats import must be a valid edgeever-poster-v1 document"
                            );
                            vec![json!({ "type": "paragraph", "content": [{ "type": "text", "text": "阅读统计" }] })]
                        } else {
                            ExcerptNote::new(None, &[]).nodes
                        };
                        let memo = json!({
                            "id": memo_id,
                            "revision": 1,
                            "contentHash": format!("hash-{memo_id}-1"),
                            "contentMarkdown": markdown,
                            "title": item["title"],
                            "tags": item["tags"],
                            "contentJson": { "type": "doc", "content": content_nodes }
                        });
                        by_external.insert(external_id, memo_id.clone());
                        memos.insert(memo_id, memo.clone());
                        Json(json!({ "results": [{ "status": "created", "memo": memo }] }))
                    },
                ),
            )
            .route(
                "/api/v1/memos/{id}",
                get(
                    |AxumState(mock): AxumState<MultiMemoMock>,
                     axum::extract::Path(id): axum::extract::Path<String>| async move {
                        let memos = mock.memos.lock().unwrap();
                        Json(json!({ "memo": memos.get(&id).unwrap() }))
                    },
                )
                .patch(
                    |AxumState(mock): AxumState<MultiMemoMock>,
                     axum::extract::Path(id): axum::extract::Path<String>,
                     Json(body): Json<Value>| async move {
                        mock.updates.fetch_add(1, Ordering::SeqCst);
                        let mut memos = mock.memos.lock().unwrap();
                        let memo = memos.get_mut(&id).unwrap();
                        let rev = memo["revision"].as_i64().unwrap() + 1;
                        memo["revision"] = json!(rev);
                        memo["contentHash"] = json!(format!("hash-{id}-{rev}"));
                        if let Some(content_json) = body.get("contentJson") {
                            memo["contentJson"] = content_json.clone();
                        } else {
                            let md = body["contentMarkdown"].as_str().unwrap();
                            assert!(stats::parse_poster_markdown(md).is_some());
                        }
                        memo["contentMarkdown"] = body["contentMarkdown"].clone();
                        Json(json!({ "memo": memo.clone() }))
                    },
                ),
            )
            .route(
                "/api/v1/memos/{id}/edit-sessions",
                post(
                    |AxumState(mock): AxumState<MultiMemoMock>,
                     axum::extract::Path(id): axum::extract::Path<String>| async move {
                        let memos = mock.memos.lock().unwrap();
                        let memo = memos.get(&id).unwrap();
                        Json(json!({
                            "editSession": {
                                "id": format!("es-{id}"),
                                "baseRevision": memo["revision"],
                                "baseContentHash": memo["contentHash"]
                            }
                        }))
                    },
                ),
            )
            .with_state(mock.clone());

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().to_path_buf()).unwrap();
        let mut settings = json!({
            "edgeEverEnabled": true,
            "edgeEverEndpoint": format!("http://{address}"),
            "edgeEverToken": "token",
            "edgeEverNotebookId": "notebook-1"
        });
        db::kv_set(&state, "settings", &settings.to_string()).unwrap();

        let default_status = status(&state).unwrap();
        assert!(default_status.enabled);
        assert!(default_status.excerpts_enabled);
        assert!(!default_status.stats_enabled);

        let probe_offset = stats::current_local_offset(time::macros::datetime!(2026-12-09 12:00:00 UTC));
        let t0 = time::Date::from_calendar_date(2026, time::Month::December, 9)
            .unwrap()
            .with_hms(9, 0, 0)
            .unwrap()
            .assume_offset(probe_offset);
        let book = db::import_book(
            &state,
            "stats.txt",
            b"stats-book",
            "置身事内",
            Some("兰小欢"),
            "text/plain",
            None,
        )
        .unwrap();

        let insert_session = |id: &str, ended: OffsetDateTime, secs: i64| {
            let conn = state.db.lock().unwrap();
            let start = (ended.unix_timestamp() - secs).to_string();
            let end = ended.unix_timestamp().to_string();
            conn.execute(
                "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
                 VALUES (?1, ?2, 'dev', ?3, ?4, ?5, 0, ?4)",
                (id, &book.id, start, end, secs),
            )
            .unwrap();
        };

        // Reading stats sync is OFF by default even when EdgeEver excerpt sync is enabled.
        insert_session("sess-1", t0, 1200);
        let t_first_sync = t0 + time::Duration::minutes(5);
        assert!(!sync_stats_if_due_at(&state, t_first_sync).await.unwrap());
        let off_sync = sync_all(&state).await;
        assert_eq!(off_sync.failed, 0);
        assert_eq!(off_sync.synced, 0);
        assert_eq!(off_sync.skipped, 0);
        assert_eq!(mock.creates.load(Ordering::SeqCst), 0);

        // Enabling the dedicated reading stats switch wakes the background sync worker.
        settings["edgeEverSyncStats"] = json!(true);
        crate::trusted_sync::save_settings(&state, settings.clone()).unwrap();
        tokio::time::timeout(
            Duration::from_secs(1),
            state.edgeever_sync_trigger.notified(),
        )
        .await
        .expect("enabling stats sync wakes the sync worker");
        assert!(status(&state).unwrap().stats_enabled);

        // Session just ended 30s ago -> inside 5-minute quiet window, defer auto-sync.
        assert!(
            !sync_stats_if_due_at(&state, t0 + time::Duration::seconds(30))
                .await
                .unwrap()
        );
        assert_eq!(mock.creates.load(Ordering::SeqCst), 0);

        // 5 minutes after session ends -> quiet window satisfied, creates stats poster memo.
        assert!(sync_stats_if_due_at(&state, t_first_sync).await.unwrap());
        assert_eq!(mock.creates.load(Ordering::SeqCst), 1);

        // Next day with NO new reading data -> idle day does NOT trigger redundant sync.
        let t_idle_next_day = t0 + time::Duration::days(1);
        assert!(!sync_stats_if_due_at(&state, t_idle_next_day).await.unwrap());
        assert_eq!(mock.updates.load(Ordering::SeqCst), 0);

        // Another reading session 1 hour after first sync on the SAME local day -> held by 8h cooldown.
        let t_second_read = t0 + time::Duration::hours(1);
        insert_session("sess-2", t_second_read, 1800);
        assert!(
            !sync_stats_if_due_at(&state, t_second_read + time::Duration::minutes(10))
                .await
                .unwrap()
        );
        assert_eq!(mock.updates.load(Ordering::SeqCst), 0);

        // 8 hours after first sync (17:05 local) -> same-day low-frequency rollup updates the poster.
        let t_after_cooldown = t_first_sync + time::Duration::hours(8);
        assert!(sync_stats_if_due_at(&state, t_after_cooldown).await.unwrap());
        assert_eq!(mock.updates.load(Ordering::SeqCst), 1);

        // Late-night reading at 23:30 local (< 8h since 17:05), then day rolls over to 00:10 next day -> syncs on day rollover.
        let t_late_night = t0 + time::Duration::hours(14) + time::Duration::minutes(30);
        insert_session("sess-3", t_late_night, 900);
        assert!(
            !sync_stats_if_due_at(&state, t_late_night + time::Duration::minutes(10))
                .await
                .unwrap()
        );
        let t_next_day_morning = t0 + time::Duration::hours(15) + time::Duration::minutes(10);
        assert!(sync_stats_if_due_at(&state, t_next_day_morning).await.unwrap());
        assert_eq!(mock.updates.load(Ordering::SeqCst), 2);

        // Manual `sync_all` syncs both book excerpts and reading stats immediately, bypassing cooldown.
        db::upsert_excerpt(
            &state,
            &book.id,
            "epubcfi(/6/2)",
            "地方政府与经济发展",
            None,
            "yellow",
        )
        .unwrap();
        let all_first = sync_all(&state).await;
        assert_eq!(all_first.failed, 0);
        assert_eq!(all_first.synced, 2);
        assert_eq!(all_first.skipped, 0);

        // Simulate EdgeEver Desktop rendering and saving `previewResourceId` into the poster.
        {
            let mut memos = mock.memos.lock().unwrap();
            let stats_id = mock
                .by_external
                .lock()
                .unwrap()
                .get(stats::EXTERNAL_ID)
                .unwrap()
                .clone();
            let stats_memo = memos.get_mut(&stats_id).unwrap();
            let mut doc =
                stats::parse_poster_markdown(stats_memo["contentMarkdown"].as_str().unwrap())
                    .unwrap();
            doc["previewResourceId"] = json!("res_rendered_png");
            let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
                .encode(serde_json::to_vec(&doc).unwrap());
            stats_memo["contentMarkdown"] = json!(format!(
                "![Poster](/api/v1/resources/res_rendered_png/blob)\n\n<!-- edgeever-poster-v1:{encoded} -->"
            ));
            stats_memo["revision"] = json!(stats_memo["revision"].as_i64().unwrap() + 1);
            stats_memo["contentHash"] = json!("hash-with-preview");
        }

        // Immediate second `sync_all` with unchanged data skips both memos and preserves previewResourceId.
        let updates_before = mock.updates.load(Ordering::SeqCst);
        let all_second = sync_all(&state).await;
        assert_eq!(all_second.failed, 0);
        assert_eq!(all_second.synced, 0);
        assert_eq!(all_second.skipped, 2);
        assert_eq!(mock.updates.load(Ordering::SeqCst), updates_before);

        // Legacy Markdown stats note (stats-v1) is automatically due and replaced in-place with poster.
        let stats_id = mock
            .by_external
            .lock()
            .unwrap()
            .get(stats::EXTERNAL_ID)
            .unwrap()
            .clone();
        {
            let mut memos = mock.memos.lock().unwrap();
            let stats_memo = memos.get_mut(&stats_id).unwrap();
            stats_memo["contentMarkdown"] = json!("旧版 Markdown 阅读统计正文");
            stats_memo["contentHash"] = json!("legacy-md-hash");
        }
        {
            let mut link = db::edgeever_stats_note(&state, &format!("http://{address}"))
                .unwrap()
                .unwrap();
            link.local_content_hash = "stats-v1:legacy".into();
            link.remote_content_hash = "legacy-md-hash".into();
            db::save_edgeever_stats_note(&state, &link).unwrap();
        }
        assert!(sync_stats_if_due_at(&state, t_next_day_morning).await.unwrap());
        let migrated_md = mock
            .memos
            .lock()
            .unwrap()
            .get(&stats_id)
            .unwrap()["contentMarkdown"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(stats::parse_poster_markdown(&migrated_md).is_some());

        // Stats-only mode (excerpts OFF, stats ON) skips excerpt sync and only syncs reading stats.
        let mut stats_only = settings.clone();
        stats_only["edgeEverEnabled"] = json!(false);
        stats_only["edgeEverSyncStats"] = json!(true);
        db::kv_set(&state, "settings", &stats_only.to_string()).unwrap();
        let stats_only_status = status(&state).unwrap();
        assert!(stats_only_status.enabled);
        assert!(!stats_only_status.excerpts_enabled);
        assert!(stats_only_status.stats_enabled);
        assert!(!sync_book(&state, &book.id).await.unwrap());
        let stats_only_all = sync_all(&state).await;
        assert_eq!(stats_only_all.failed, 0);
        assert_eq!(stats_only_all.synced + stats_only_all.skipped, 1);

        // Empty DB with stats sync enabled still does not create a stats memo.
        let empty_root = tempfile::tempdir().unwrap();
        let empty_state = db::open(empty_root.path().to_path_buf()).unwrap();
        db::kv_set(&empty_state, "settings", &stats_only.to_string()).unwrap();
        let creates_before = mock.creates.load(Ordering::SeqCst);
        assert!(!sync_stats_if_due_at(&empty_state, t0).await.unwrap());
        assert_eq!(mock.creates.load(Ordering::SeqCst), creates_before);
    }
}
