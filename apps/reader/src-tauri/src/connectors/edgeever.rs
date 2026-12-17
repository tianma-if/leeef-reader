use super::edgeever_note::{ExcerptNote, LegacyBody};
use super::edgeever_stats::{self, EdgeEverStatsPoster};
use super::snapshot::{BookExcerptsSnapshot, ReadingStatsSnapshot, STATS_TITLE};
use super::types::{
    sha256_hex, ConnectorTarget, EdgeEverConnectorConfig, StatsLinkMetadata, ENTITY_BOOK_EXCERPTS,
    ENTITY_READING_STATS, STATS_ENTITY_ID,
};
use crate::db::ConnectorSyncLink;
use reqwest::{Client, Method, StatusCode, Url};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use time::OffsetDateTime;

const IMPORT_ID: &str = "b87b6dfa-1284-4382-9bb5-cea4e59e0ed4";
const FORMAT_VERSION: &str = "v2:";

#[derive(Deserialize)]
struct Notebook {
    id: String,
    name: String,
    #[serde(default)]
    slug: Option<String>,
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

struct ParsedConfig {
    base_url: Url,
    instance_url: String,
    token: String,
    notebook_id: String,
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

pub fn instance_base_url(value: &str) -> Result<Url, String> {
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

pub fn is_configured(cfg: &EdgeEverConnectorConfig) -> bool {
    instance_base_url(&cfg.endpoint).is_ok() && !cfg.token.trim().is_empty()
}

pub fn target_summary(cfg: &EdgeEverConnectorConfig) -> Option<String> {
    if cfg.notebook_id.trim().is_empty() {
        Some("等待分类".into())
    } else {
        cfg.notebook_name
            .as_deref()
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .map(str::to_string)
            .or_else(|| Some(cfg.notebook_id.trim().to_string()))
    }
}

fn parse_config(cfg: &EdgeEverConnectorConfig) -> Result<ParsedConfig, String> {
    if cfg.endpoint.trim().is_empty() || cfg.token.trim().is_empty() {
        return Err("EdgeEver 已启用，但实例地址或 API Token 未填写完整".into());
    }
    let base_url = instance_base_url(&cfg.endpoint)?;
    let instance_url = base_url.as_str().trim_end_matches('/').to_string();
    Ok(ParsedConfig {
        base_url,
        instance_url,
        token: cfg.token.trim().to_string(),
        notebook_id: cfg.notebook_id.trim().to_string(),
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

async fn request_json<T: for<'de> Deserialize<'de>>(
    client: &Client,
    config: &ParsedConfig,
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

async fn list_notebooks(client: &Client, config: &ParsedConfig) -> Result<Vec<Notebook>, String> {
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

pub async fn test_connection(cfg: &EdgeEverConnectorConfig) -> Result<String, String> {
    let config = parse_config(cfg)?;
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

pub async fn discover_targets(
    cfg: &EdgeEverConnectorConfig,
) -> Result<Vec<ConnectorTarget>, String> {
    let config = parse_config(cfg)?;
    let notebooks = list_notebooks(&client()?, &config).await?;
    Ok(notebooks
        .into_iter()
        .map(|nb| ConnectorTarget {
            id: nb.id,
            name: nb.name,
            kind: Some("notebook".into()),
            description: nb.slug,
        })
        .collect())
}

pub fn stats_format_version() -> &'static str {
    edgeever_stats::FORMAT_VERSION
}

pub async fn sync_book(
    cfg: &EdgeEverConnectorConfig,
    snapshot: &BookExcerptsSnapshot,
    existing: Option<&ConnectorSyncLink>,
) -> Result<(ConnectorSyncLink, bool), String> {
    let config = parse_config(cfg)?;
    let existing = existing.filter(|link| link.target_fingerprint == config.instance_url);
    let note = ExcerptNote::from_snapshot(snapshot);
    let local_hash = format!("{FORMAT_VERSION}{}", sha256_hex(&note.markdown));
    let client = client()?;

    let (memo, changed) = if let Some(link) = existing {
        update_memo(&client, &config, &link.remote_id, &note, &local_hash, Some(link)).await?
    } else {
        let notebook_id = if config.notebook_id.is_empty() {
            let notebooks = list_notebooks(&client, &config).await?;
            inbox_notebook_id(&notebooks)?.to_string()
        } else {
            config.notebook_id.clone()
        };
        let title: String = snapshot
            .book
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
            &config,
            Method::POST,
            "api/v1/imports/memos",
            Some(json!({
                "importId": IMPORT_ID,
                "format": "markdown",
                "notebookId": notebook_id,
                "items": [{
                    "externalId": snapshot.book.sha256,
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
            update_memo(&client, &config, &memo.id, &note, &local_hash, None).await?
        }
    };

    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_BOOK_EXCERPTS.into(),
            entity_id: snapshot.book.id.clone(),
            target_fingerprint: config.instance_url,
            remote_id: memo.id,
            remote_revision: memo.revision,
            remote_content_hash: memo.content_hash,
            local_content_hash: local_hash,
            metadata_json: "{}".into(),
            last_error: None,
        },
        changed,
    ))
}

pub async fn sync_stats(
    cfg: &EdgeEverConnectorConfig,
    snapshot: &ReadingStatsSnapshot,
    existing: Option<&ConnectorSyncLink>,
    now: OffsetDateTime,
) -> Result<(ConnectorSyncLink, bool), String> {
    let config = parse_config(cfg)?;
    let existing = existing.filter(|link| link.target_fingerprint == config.instance_url);
    let poster = EdgeEverStatsPoster::from_snapshot(snapshot);
    let local_hash = format!("{}{}", edgeever_stats::FORMAT_VERSION, sha256_hex(&poster.markdown));
    let client = client()?;

    let (memo, changed) = if let Some(link) = existing {
        update_stats_memo(&client, &config, &link.remote_id, &poster, &local_hash, Some(link))
            .await?
    } else {
        let notebook_id = if config.notebook_id.is_empty() {
            let notebooks = list_notebooks(&client, &config).await?;
            inbox_notebook_id(&notebooks)?.to_string()
        } else {
            config.notebook_id.clone()
        };
        let response: ImportEnvelope = request_json(
            &client,
            &config,
            Method::POST,
            "api/v1/imports/memos",
            Some(json!({
                "importId": IMPORT_ID,
                "format": "markdown",
                "notebookId": notebook_id,
                "items": [{
                    "externalId": edgeever_stats::EXTERNAL_ID,
                    "title": STATS_TITLE,
                    "contentMarkdown": poster.markdown,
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
            update_stats_memo(&client, &config, &memo.id, &poster, &local_hash, None).await?
        }
    };

    let metadata = StatsLinkMetadata {
        data_fingerprint: poster.data_fingerprint,
        synced_day: poster.synced_day,
        synced_at_unix: now.unix_timestamp(),
    };
    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_READING_STATS.into(),
            entity_id: STATS_ENTITY_ID.into(),
            target_fingerprint: config.instance_url,
            remote_id: memo.id,
            remote_revision: memo.revision,
            remote_content_hash: memo.content_hash,
            local_content_hash: local_hash,
            metadata_json: serde_json::to_string(&metadata).unwrap_or_else(|_| "{}".into()),
            last_error: None,
        },
        changed,
    ))
}

async fn update_memo(
    client: &Client,
    config: &ParsedConfig,
    memo_id: &str,
    note: &ExcerptNote,
    local_hash: &str,
    link: Option<&ConnectorSyncLink>,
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
    config: &ParsedConfig,
    memo_id: &str,
    poster: &EdgeEverStatsPoster,
    local_hash: &str,
    link: Option<&ConnectorSyncLink>,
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
        if prior_matches || poster.matches_remote_poster(&remote.content_markdown) {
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
            "contentMarkdown": poster.markdown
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
    config: &ParsedConfig,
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

#[cfg(test)]
pub(super) fn build_excerpt_note_for_test(snapshot: &BookExcerptsSnapshot) -> ExcerptNote {
    ExcerptNote::from_snapshot(snapshot)
}

#[cfg(test)]
pub(super) fn build_stats_poster_for_test(snapshot: &ReadingStatsSnapshot) -> EdgeEverStatsPoster {
    EdgeEverStatsPoster::from_snapshot(snapshot)
}

#[cfg(test)]
pub(super) fn parse_poster_markdown_for_test(markdown: &str) -> Option<Value> {
    edgeever_stats::parse_poster_markdown(markdown)
}
