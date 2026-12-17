use super::snapshot::{
    format_duration, format_short_date, BookExcerptsSnapshot, ReadingStatsSnapshot,
    EXCERPTS_HEADING, SOURCE_FOOTER, STATS_TITLE, TIME_SLOTS, WEEKDAY_LABELS,
};
use super::types::{
    sha256_hex, ConnectorTarget, NotionConnectorConfig, NotionTargetType, StatsLinkMetadata,
    ENTITY_BOOK_EXCERPTS, ENTITY_READING_STATS, STATS_ENTITY_ID,
};
use crate::db::ConnectorSyncLink;
use reqwest::{Client, Method, StatusCode, Url};
use serde_json::{json, Value};
use std::ops::Range;
use std::time::Duration;
use time::OffsetDateTime;

const DEFAULT_NOTION_API_BASE: &str = "https://api.notion.com/v1/";
const NOTION_VERSION: &str = "2022-06-28";
const MAX_RICH_TEXT_CHARS: usize = 1900;
const MAX_BLOCKS_PER_REQUEST: usize = 100;
const EXCERPTS_FORMAT_VERSION: &str = "notion-excerpts-v1:";
pub(super) const STATS_FORMAT_VERSION: &str = "notion-stats-v1:";

struct ParsedNotionConfig {
    base_url: Url,
    token: String,
    target_type: NotionTargetType,
    target_id: String,
    stats_parent_page_id: Option<String>,
}

struct DatabaseSchema {
    title_prop: String,
    author_prop: Option<String>,
    progress_prop: Option<(String, bool)>, // (name, is_percent_format)
    excerpts_prop: Option<String>,
    rating_prop: Option<String>,
    hash_prop: Option<String>,
}

pub fn normalize_notion_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Notion 目标 ID 未填写".into());
    }
    // Strip query string / fragment if user pasted a full Notion URL.
    let without_query = trimmed
        .split(['?', '#'])
        .next()
        .unwrap_or(trimmed)
        .trim_end_matches('/');

    // Try exact UUID or 32-hex at end of URL/string.
    let hex_chars: String = without_query
        .chars()
        .rev()
        .filter(|ch| ch.is_ascii_hexdigit())
        .take(32)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    if hex_chars.len() != 32 {
        return Err("Notion 目标 ID 格式无效".into());
    }
    let lower = hex_chars.to_ascii_lowercase();
    Ok(format!(
        "{}-{}-{}-{}-{}",
        &lower[0..8],
        &lower[8..12],
        &lower[12..16],
        &lower[16..20],
        &lower[20..32]
    ))
}

pub fn is_configured(cfg: &NotionConnectorConfig) -> bool {
    !cfg.token.trim().is_empty() && normalize_notion_id(&cfg.target_id).is_ok()
}

pub fn target_summary(cfg: &NotionConnectorConfig) -> Option<String> {
    if let Some(name) = cfg
        .target_name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        return Some(name.to_string());
    }
    let id = cfg.target_id.trim();
    if id.is_empty() {
        None
    } else {
        Some(id.to_string())
    }
}

fn api_base_url(cfg: &NotionConnectorConfig) -> Result<Url, String> {
    let raw = cfg
        .api_base_url
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_NOTION_API_BASE);
    let normalized = if raw.ends_with('/') {
        raw.to_string()
    } else {
        format!("{raw}/")
    };
    Url::parse(&normalized).map_err(|_| "Notion API 地址无效".into())
}

fn parse_config(cfg: &NotionConnectorConfig, require_target: bool) -> Result<ParsedNotionConfig, String> {
    let token = cfg.token.trim().to_string();
    if token.is_empty() {
        return Err("Notion Integration Token 未填写".into());
    }
    let target_id = if cfg.target_id.trim().is_empty() {
        if require_target {
            return Err("Notion 目标数据库或页面尚未选择".into());
        }
        String::new()
    } else {
        normalize_notion_id(&cfg.target_id)?
    };
    let stats_parent_page_id = match cfg.stats_parent_page_id.as_deref().map(str::trim) {
        Some(raw) if !raw.is_empty() => Some(normalize_notion_id(raw)?),
        _ => None,
    };
    Ok(ParsedNotionConfig {
        base_url: api_base_url(cfg)?,
        token,
        target_type: cfg.target_type,
        target_id,
        stats_parent_page_id,
    })
}

fn client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(25))
        .user_agent("Leeef-Reader/2")
        .build()
        .map_err(|e| e.to_string())
}

async fn request_json(
    client: &Client,
    base_url: &Url,
    token: &str,
    method: Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = base_url.join(path).map_err(|e| e.to_string())?;
    for attempt in 0..3 {
        let mut req = client
            .request(method.clone(), url.clone())
            .bearer_auth(token)
            .header("Notion-Version", NOTION_VERSION)
            .header("Accept", "application/json");
        if let Some(payload) = body.as_ref() {
            req = req.json(payload);
        }
        let response = req
            .send()
            .await
            .map_err(|e| format!("Notion 连接失败：{e}"))?;
        let status = response.status();
        if status == StatusCode::TOO_MANY_REQUESTS && attempt < 2 {
            let wait_secs = response
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(1)
                .clamp(1, 5);
            tokio::time::sleep(Duration::from_secs(wait_secs)).await;
            continue;
        }
        let bytes = response.bytes().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            let detail = serde_json::from_slice::<Value>(&bytes)
                .ok()
                .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| status.to_string());
            return Err(format!("Notion 请求失败（{}）：{detail}", status.as_u16()));
        }
        return serde_json::from_slice(&bytes).map_err(|e| format!("Notion 响应无效：{e}"));
    }
    Err("Notion 请求频次受限，请稍后重试".into())
}

fn extract_rich_text_plain(items: Option<&Vec<Value>>) -> String {
    items
        .into_iter()
        .flatten()
        .filter_map(|item| {
            item.get("plain_text")
                .and_then(Value::as_str)
                .or_else(|| item.pointer("/text/content").and_then(Value::as_str))
        })
        .collect::<Vec<_>>()
        .join("")
}

fn extract_object_title(item: &Value) -> String {
    let kind = item.get("object").and_then(Value::as_str).unwrap_or("");
    if kind == "database" {
        let title = extract_rich_text_plain(item.get("title").and_then(Value::as_array));
        if !title.trim().is_empty() {
            return title.trim().to_string();
        }
    }
    if let Some(props) = item.get("properties").and_then(Value::as_object) {
        for prop in props.values() {
            if prop.get("type").and_then(Value::as_str) == Some("title") {
                let title = extract_rich_text_plain(prop.get("title").and_then(Value::as_array));
                if !title.trim().is_empty() {
                    return title.trim().to_string();
                }
            }
        }
    }
    "未命名".into()
}

pub async fn test_connection(cfg: &NotionConnectorConfig) -> Result<String, String> {
    let config = parse_config(cfg, false)?;
    let client = client()?;
    let me = request_json(
        &client,
        &config.base_url,
        &config.token,
        Method::GET,
        "users/me",
        None,
    )
    .await?;
    let bot_name = me
        .get("name")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Notion Integration");

    if !config.target_id.is_empty() {
        let target_path = match config.target_type {
            NotionTargetType::Database => format!("databases/{}", config.target_id),
            NotionTargetType::Page => format!("pages/{}", config.target_id),
        };
        let target = request_json(
            &client,
            &config.base_url,
            &config.token,
            Method::GET,
            &target_path,
            None,
        )
        .await?;
        let target_title = extract_object_title(&target);
        return Ok(format!(
            "连接成功（{bot_name}），已验证目标「{target_title}」"
        ));
    }
    Ok(format!("连接成功，已验证 Notion 机器人「{bot_name}」"))
}

pub async fn discover_targets(cfg: &NotionConnectorConfig) -> Result<Vec<ConnectorTarget>, String> {
    let config = parse_config(cfg, false)?;
    let client = client()?;
    let response = request_json(
        &client,
        &config.base_url,
        &config.token,
        Method::POST,
        "search",
        Some(json!({
            "page_size": 50,
            "sort": {
                "direction": "descending",
                "timestamp": "last_edited_time"
            }
        })),
    )
    .await?;

    let mut targets = Vec::new();
    if let Some(results) = response.get("results").and_then(Value::as_array) {
        for item in results {
            let archived = item
                .get("archived")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                || item
                    .get("in_trash")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
            if archived {
                continue;
            }
            let object = item.get("object").and_then(Value::as_str).unwrap_or("");
            if object != "database" && object != "page" {
                continue;
            }
            let Some(id) = item.get("id").and_then(Value::as_str) else {
                continue;
            };
            let title = extract_object_title(item);
            targets.push(ConnectorTarget {
                id: id.to_string(),
                name: title,
                kind: Some(object.to_string()),
                description: item.get("url").and_then(Value::as_str).map(str::to_string),
            });
        }
    }
    // Put databases first so book-database workflows are easiest to pick.
    targets.sort_by(|a, b| {
        let rank = |kind: Option<&str>| match kind {
            Some("database") => 0,
            _ => 1,
        };
        rank(a.kind.as_deref()).cmp(&rank(b.kind.as_deref()))
    });
    Ok(targets)
}

fn split_rich_text(value: &str, bold: bool) -> Vec<Value> {
    if value.is_empty() {
        return Vec::new();
    }
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut count = 0usize;
    for ch in value.chars() {
        current.push(ch);
        count += 1;
        if count >= MAX_RICH_TEXT_CHARS {
            chunks.push(make_rich_text(&current, bold));
            current.clear();
            count = 0;
        }
    }
    if !current.is_empty() {
        chunks.push(make_rich_text(&current, bold));
    }
    chunks
}

fn make_rich_text(content: &str, bold: bool) -> Value {
    if bold {
        json!({
            "type": "text",
            "text": { "content": content },
            "annotations": { "bold": true }
        })
    } else {
        json!({
            "type": "text",
            "text": { "content": content }
        })
    }
}

fn divider_block() -> Value {
    json!({
        "object": "block",
        "type": "divider",
        "divider": {}
    })
}

fn heading_block(level: u8, text: &str) -> Value {
    let clamped = level.clamp(1, 3);
    let key = match clamped {
        1 => "heading_1",
        2 => "heading_2",
        _ => "heading_3",
    };
    json!({
        "object": "block",
        "type": key,
        key: {
            "rich_text": split_rich_text(text, false)
        }
    })
}

fn paragraph_block(rich_text: Vec<Value>) -> Value {
    json!({
        "object": "block",
        "type": "paragraph",
        "paragraph": {
            "rich_text": rich_text
        }
    })
}

fn quote_block(text: &str) -> Value {
    json!({
        "object": "block",
        "type": "quote",
        "quote": {
            "rich_text": split_rich_text(text, false)
        }
    })
}

fn callout_block(text: &str, emoji: &str) -> Value {
    json!({
        "object": "block",
        "type": "callout",
        "callout": {
            "rich_text": split_rich_text(text, false),
            "icon": { "type": "emoji", "emoji": emoji }
        }
    })
}

fn bulleted_item_block(rich_text: Vec<Value>) -> Value {
    json!({
        "object": "block",
        "type": "bulleted_list_item",
        "bulleted_list_item": {
            "rich_text": rich_text
        }
    })
}

fn build_excerpt_managed_blocks(snapshot: &BookExcerptsSnapshot) -> Vec<Value> {
    let mut blocks = Vec::new();
    blocks.push(divider_block());
    blocks.push(heading_block(2, EXCERPTS_HEADING));

    for entry in &snapshot.entries {
        for h in &entry.headings {
            let label = if h.level > 3 {
                format!("· {}", h.label)
            } else {
                h.label.clone()
            };
            blocks.push(heading_block(3, &label));
        }
        let quote_text = match entry.date.as_deref() {
            Some(date) => format!("{}\n\n{date}", entry.quote),
            None => entry.quote.clone(),
        };
        blocks.push(quote_block(&quote_text));

        if let Some(note) = entry.note.as_deref() {
            let mut rt = vec![make_rich_text("批注 ", true)];
            rt.extend(split_rich_text(note, false));
            blocks.push(paragraph_block(rt));
        }
    }

    blocks.push(paragraph_block(split_rich_text(SOURCE_FOOTER, false)));
    blocks.push(divider_block());
    blocks
}

fn build_stats_managed_blocks(s: &ReadingStatsSnapshot) -> Vec<Value> {
    let mut blocks = Vec::new();
    blocks.push(divider_block());
    blocks.push(heading_block(2, STATS_TITLE));

    let streak_detail = match (s.longest_streak_start, s.longest_streak_end) {
        (Some(start), Some(end)) if s.longest_streak > 0 => format!(
            "最长连续 {} 天（{}–{}）",
            s.longest_streak,
            format_short_date(start),
            format_short_date(end)
        ),
        _ => "暂无连续阅读记录".into(),
    };

    let summary_text = format!(
        "统计截至 {}\n累计阅读：{}（活跃 {} 天 · 日均 {} · 共 {} 次）\n连续阅读：当前 {} 天（{streak_detail}）\n书库进度：共 {} 本（在读 {} · 已读完 {} · 完读率 {}%）\n书摘批注：{} 条书摘（含 {} 条批注 · 覆盖 {} 本 · {} 个书签）",
        s.synced_day,
        format_duration(s.total_seconds),
        s.active_days_count,
        format_duration(s.avg_daily_seconds),
        s.total_sessions,
        s.current_streak,
        s.total_books,
        s.reading_books,
        s.finished_books,
        s.completion_rate,
        s.total_excerpts,
        s.total_notes,
        s.excerpt_books_count,
        s.total_bookmarks,
    );
    blocks.push(callout_block(&summary_text, "📚"));

    blocks.push(heading_block(3, "周期时长"));
    for (label, period) in [
        ("今日", &s.today_period),
        ("本周", &s.week_period),
        ("本月", &s.month_period),
        ("今年", &s.year_period),
    ] {
        let dur = if period.seconds > 0 {
            format_duration(period.seconds)
        } else {
            "—".into()
        };
        blocks.push(bulleted_item_block(vec![
            make_rich_text(&format!("{label}："), true),
            make_rich_text(
                &format!(
                    "{dur}（活跃 {} 天 · {} 本 · {} 条书摘）",
                    period.active_days, period.books, period.excerpts
                ),
                false,
            ),
        ]));
    }

    blocks.push(heading_block(3, "星期分布"));
    for (i, label) in WEEKDAY_LABELS.iter().enumerate() {
        let secs = s.weekday_seconds[i];
        let dur = if secs > 0 {
            format_duration(secs)
        } else {
            "—".into()
        };
        blocks.push(bulleted_item_block(vec![
            make_rich_text(&format!("{label}："), i == s.top_weekday_idx && secs > 0),
            make_rich_text(&dur, false),
        ]));
    }

    blocks.push(heading_block(3, "时段分布"));
    for (i, (label, range)) in TIME_SLOTS.iter().enumerate() {
        let secs = s.slot_seconds[i];
        let pct = if s.slot_total_seconds > 0 {
            ((secs as f64 / s.slot_total_seconds as f64) * 100.0).round() as i64
        } else {
            0
        };
        let dur = if secs > 0 {
            format!("{pct}% · {}", format_duration(secs))
        } else {
            "0%".into()
        };
        blocks.push(bulleted_item_block(vec![
            make_rich_text(&format!("{label}（{range}）："), i == s.top_slot_idx && secs > 0),
            make_rich_text(&dur, false),
        ]));
    }

    blocks.push(heading_block(3, "常读书籍"));
    if s.top_books.is_empty() {
        blocks.push(paragraph_block(split_rich_text("暂无阅读记录。", false)));
    } else {
        for (idx, book) in s.top_books.iter().take(5).enumerate() {
            let pct = (book.progress * 100.0).round() as i64;
            let status = if book.progress >= 0.999 {
                "已读完".into()
            } else {
                format!("在读 {pct}%")
            };
            let title_part = match book.author.as_deref() {
                Some(author) => format!("{}. {} · {author}", idx + 1, book.title),
                None => format!("{}. {}", idx + 1, book.title),
            };
            let detail = if book.reading_seconds > 0 {
                format!(
                    " — {} · {status} · {} 条书摘",
                    format_duration(book.reading_seconds),
                    book.excerpt_count
                )
            } else {
                format!(" — {status} · {} 条书摘", book.excerpt_count)
            };
            blocks.push(bulleted_item_block(vec![
                make_rich_text(&title_part, true),
                make_rich_text(&detail, false),
            ]));
        }
    }

    blocks.push(paragraph_block(split_rich_text(SOURCE_FOOTER, false)));
    blocks.push(divider_block());
    blocks
}

fn inspect_database_schema(db_obj: &Value) -> Result<DatabaseSchema, String> {
    let props = db_obj
        .get("properties")
        .and_then(Value::as_object)
        .ok_or("Notion 数据库缺少属性定义")?;

    let mut title_prop = None;
    let mut author_prop = None;
    let mut progress_prop = None;
    let mut excerpts_prop = None;
    let mut rating_prop = None;
    let mut hash_prop = None;

    for (name, prop) in props {
        let kind = prop.get("type").and_then(Value::as_str).unwrap_or("");
        let lower = name.trim().to_ascii_lowercase();
        match kind {
            "title" => {
                title_prop = Some(name.clone());
            }
            "rich_text" => {
                if author_prop.is_none() && matches!(lower.as_str(), "author" | "作者") {
                    author_prop = Some(name.clone());
                } else if hash_prop.is_none()
                    && matches!(
                        lower.as_str(),
                        "leeef id" | "leeef_id" | "bookhash" | "book hash" | "sha256"
                    )
                {
                    hash_prop = Some(name.clone());
                }
            }
            "number" => {
                if progress_prop.is_none() && matches!(lower.as_str(), "progress" | "进度") {
                    let is_percent = prop
                        .pointer("/number/format")
                        .and_then(Value::as_str)
                        == Some("percent");
                    progress_prop = Some((name.clone(), is_percent));
                } else if excerpts_prop.is_none()
                    && matches!(
                        lower.as_str(),
                        "excerpts" | "highlights" | "书摘" | "书摘数"
                    )
                {
                    excerpts_prop = Some(name.clone());
                } else if rating_prop.is_none() && matches!(lower.as_str(), "rating" | "评分") {
                    rating_prop = Some(name.clone());
                }
            }
            _ => {}
        }
    }

    let title_prop = title_prop.ok_or("Notion 数据库缺少标题（Title）列")?;
    Ok(DatabaseSchema {
        title_prop,
        author_prop,
        progress_prop,
        excerpts_prop,
        rating_prop,
        hash_prop,
    })
}

fn build_database_properties(
    schema: &DatabaseSchema,
    snapshot: &BookExcerptsSnapshot,
    include_title: bool,
) -> Value {
    let mut map = serde_json::Map::new();
    if include_title {
        map.insert(
            schema.title_prop.clone(),
            json!({ "title": split_rich_text(&snapshot.clean_title, false) }),
        );
    }
    if let Some(prop) = schema.author_prop.as_deref() {
        let author = snapshot.clean_author.as_deref().unwrap_or("");
        map.insert(
            prop.to_string(),
            json!({ "rich_text": split_rich_text(author, false) }),
        );
    }
    if let Some((prop, is_percent)) = schema.progress_prop.as_ref() {
        let clamped = snapshot.book.progress.clamp(0.0, 1.0);
        let value = if *is_percent {
            (clamped * 1000.0).round() / 1000.0
        } else {
            (clamped * 100.0).round()
        };
        map.insert(prop.clone(), json!({ "number": value }));
    }
    if let Some(prop) = schema.excerpts_prop.as_deref() {
        map.insert(
            prop.to_string(),
            json!({ "number": snapshot.entries.len() }),
        );
    }
    if let Some(prop) = schema.rating_prop.as_deref() {
        if let Some(rating) = snapshot.book.rating {
            map.insert(prop.to_string(), json!({ "number": rating }));
        }
    }
    if let Some(prop) = schema.hash_prop.as_deref() {
        map.insert(
            prop.to_string(),
            json!({ "rich_text": split_rich_text(&snapshot.book.sha256, false) }),
        );
    }
    Value::Object(map)
}

async fn list_all_children(
    client: &Client,
    config: &ParsedNotionConfig,
    block_id: &str,
) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..50 {
        let path = match cursor.as_deref() {
            Some(c) => format!(
                "blocks/{block_id}/children?page_size=100&start_cursor={}",
                urlencoding::encode(c)
            ),
            None => format!("blocks/{block_id}/children?page_size=100"),
        };
        let resp = request_json(
            client,
            &config.base_url,
            &config.token,
            Method::GET,
            &path,
            None,
        )
        .await?;
        if let Some(results) = resp.get("results").and_then(Value::as_array) {
            out.extend(results.iter().cloned());
        }
        let has_more = resp
            .get("has_more")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if !has_more {
            break;
        }
        cursor = resp
            .get("next_cursor")
            .and_then(Value::as_str)
            .map(str::to_string);
        if cursor.is_none() {
            break;
        }
    }
    Ok(out)
}

fn block_type(block: &Value) -> &str {
    block.get("type").and_then(Value::as_str).unwrap_or("")
}

fn block_plain_text(block: &Value) -> String {
    let kind = block_type(block);
    extract_rich_text_plain(
        block
            .get(kind)
            .and_then(|v| v.get("rich_text"))
            .and_then(Value::as_array),
    )
}

fn find_managed_region(
    blocks: &[Value],
    section_heading: &str,
    duplicate_error: &str,
) -> Result<Option<Range<usize>>, String> {
    let mut start = None;
    let mut region = None;
    for (index, block) in blocks.iter().enumerate() {
        if block_type(block) != "divider" {
            continue;
        }
        if let Some(from) = start {
            if index > from + 2
                && block_type(&blocks[index - 1]) == "paragraph"
                && block_plain_text(&blocks[index - 1]).trim() == SOURCE_FOOTER
            {
                if region.replace(from..index + 1).is_some() {
                    return Err(duplicate_error.into());
                }
                start = None;
                continue;
            }
        }
        if blocks.get(index + 1).is_some_and(|next| {
            block_type(next) == "heading_2" && block_plain_text(next).trim() == section_heading
        }) {
            start = Some(index);
        }
    }
    Ok(region)
}

async fn append_children_chunked(
    client: &Client,
    config: &ParsedNotionConfig,
    parent_id: &str,
    blocks: &[Value],
    initial_after: Option<String>,
) -> Result<(), String> {
    let mut after = initial_after;
    for chunk in blocks.chunks(MAX_BLOCKS_PER_REQUEST) {
        let mut body = json!({ "children": chunk });
        if let Some(after_id) = after.as_deref() {
            body["after"] = json!(after_id);
        }
        let resp = request_json(
            client,
            &config.base_url,
            &config.token,
            Method::PATCH,
            &format!("blocks/{parent_id}/children"),
            Some(body),
        )
        .await?;
        if after.is_some() {
            after = resp
                .get("results")
                .and_then(Value::as_array)
                .and_then(|items| items.last())
                .and_then(|item| item.get("id"))
                .and_then(Value::as_str)
                .map(str::to_string);
        }
    }
    Ok(())
}

async fn update_page_managed_region(
    client: &Client,
    config: &ParsedNotionConfig,
    page_id: &str,
    section_heading: &str,
    duplicate_error: &str,
    managed_blocks: &[Value],
) -> Result<(), String> {
    let existing_blocks = list_all_children(client, config, page_id).await?;
    if let Some(region) = find_managed_region(&existing_blocks, section_heading, duplicate_error)? {
        // Keep blocks[region.start] (the opening divider) as positional anchor so
        // inserting with `after` preserves user content both before AND after the region!
        let anchor_id = existing_blocks[region.start]
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string);
        for block in &existing_blocks[(region.start + 1)..region.end] {
            if let Some(block_id) = block.get("id").and_then(Value::as_str) {
                let _ = request_json(
                    client,
                    &config.base_url,
                    &config.token,
                    Method::DELETE,
                    &format!("blocks/{block_id}"),
                    None,
                )
                .await?;
            }
        }
        // Skip the opening divider in managed_blocks because anchor_id already serves as it.
        let inner = if managed_blocks.len() > 1 {
            &managed_blocks[1..]
        } else {
            managed_blocks
        };
        append_children_chunked(client, config, page_id, inner, anchor_id).await
    } else {
        append_children_chunked(client, config, page_id, managed_blocks, None).await
    }
}

async fn verify_page_active(
    client: &Client,
    config: &ParsedNotionConfig,
    page_id: &str,
    trashed_error: &str,
) -> Result<String, String> {
    let page = request_json(
        client,
        &config.base_url,
        &config.token,
        Method::GET,
        &format!("pages/{page_id}"),
        None,
    )
    .await?;
    let archived = page
        .get("archived")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        || page
            .get("in_trash")
            .and_then(Value::as_bool)
            .unwrap_or(false);
    if archived {
        return Err(trashed_error.into());
    }
    Ok(page
        .get("last_edited_time")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string())
}

async fn find_child_page_by_title(
    client: &Client,
    config: &ParsedNotionConfig,
    parent_page_id: &str,
    title: &str,
) -> Result<Option<String>, String> {
    let children = list_all_children(client, config, parent_page_id).await?;
    for block in children {
        if block_type(&block) == "child_page" {
            let child_title = block
                .pointer("/child_page/title")
                .and_then(Value::as_str)
                .unwrap_or("");
            if child_title.trim() == title.trim() {
                if let Some(id) = block.get("id").and_then(Value::as_str) {
                    return Ok(Some(id.to_string()));
                }
            }
        }
    }
    Ok(None)
}

async fn query_database_for_page(
    client: &Client,
    config: &ParsedNotionConfig,
    database_id: &str,
    filter: Value,
) -> Result<Option<String>, String> {
    let resp = request_json(
        client,
        &config.base_url,
        &config.token,
        Method::POST,
        &format!("databases/{database_id}/query"),
        Some(json!({ "filter": filter, "page_size": 1 })),
    )
    .await?;
    let page = resp
        .get("results")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first());
    if let Some(page) = page {
        let archived = page
            .get("archived")
            .and_then(Value::as_bool)
            .unwrap_or(false)
            || page
                .get("in_trash")
                .and_then(Value::as_bool)
                .unwrap_or(false);
        if !archived {
            return Ok(page.get("id").and_then(Value::as_str).map(str::to_string));
        }
    }
    Ok(None)
}

async fn create_notion_page(
    client: &Client,
    config: &ParsedNotionConfig,
    parent: Value,
    properties: Value,
    initial_blocks: &[Value],
) -> Result<(String, String), String> {
    let first_batch: Vec<Value> = initial_blocks
        .iter()
        .take(MAX_BLOCKS_PER_REQUEST)
        .cloned()
        .collect();
    let created = request_json(
        client,
        &config.base_url,
        &config.token,
        Method::POST,
        "pages",
        Some(json!({
            "parent": parent,
            "properties": properties,
            "children": first_batch
        })),
    )
    .await?;
    let page_id = created
        .get("id")
        .and_then(Value::as_str)
        .ok_or("Notion 未返回新建页面 ID")?
        .to_string();
    if initial_blocks.len() > MAX_BLOCKS_PER_REQUEST {
        append_children_chunked(
            client,
            config,
            &page_id,
            &initial_blocks[MAX_BLOCKS_PER_REQUEST..],
            None,
        )
        .await?;
    }
    let last_edited = created
        .get("last_edited_time")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    Ok((page_id, last_edited))
}

pub async fn sync_book(
    cfg: &NotionConnectorConfig,
    snapshot: &BookExcerptsSnapshot,
    existing: Option<&ConnectorSyncLink>,
) -> Result<(ConnectorSyncLink, bool), String> {
    let config = parse_config(cfg, true)?;
    let target_fp = sha256_hex(&format!("{:?}\n{}", config.target_type, config.target_id));
    let existing = existing.filter(|link| link.target_fingerprint == target_fp);

    let managed_blocks = build_excerpt_managed_blocks(snapshot);
    let local_hash = format!(
        "{EXCERPTS_FORMAT_VERSION}{}",
        sha256_hex(&serde_json::to_string(&managed_blocks).unwrap_or_default())
    );
    let client = client()?;

    let schema = if config.target_type == NotionTargetType::Database {
        let db_obj = request_json(
            &client,
            &config.base_url,
            &config.token,
            Method::GET,
            &format!("databases/{}", config.target_id),
            None,
        )
        .await?;
        Some(inspect_database_schema(&db_obj)?)
    } else {
        None
    };

    if let Some(link) = existing {
        let remote_edited = verify_page_active(
            &client,
            &config,
            &link.remote_id,
            "Notion 中的书摘页面已移到废纸篓",
        )
        .await?;
        if link.local_content_hash == local_hash && link.remote_content_hash == remote_edited {
            return Ok((link.clone(), false));
        }
        if let Some(schema) = schema.as_ref() {
            let props = build_database_properties(schema, snapshot, false);
            if props.as_object().is_some_and(|map| !map.is_empty()) {
                let _ = request_json(
                    &client,
                    &config.base_url,
                    &config.token,
                    Method::PATCH,
                    &format!("pages/{}", link.remote_id),
                    Some(json!({ "properties": props })),
                )
                .await?;
            }
        }
        update_page_managed_region(
            &client,
            &config,
            &link.remote_id,
            EXCERPTS_HEADING,
            "Notion 页面中有多个 Leeef Reader 书摘区",
            &managed_blocks,
        )
        .await?;
        let new_edited = verify_page_active(
            &client,
            &config,
            &link.remote_id,
            "Notion 中的书摘页面已移到废纸篓",
        )
        .await?;
        return Ok((
            ConnectorSyncLink {
                connector_id: cfg.id.clone(),
                entity_type: ENTITY_BOOK_EXCERPTS.into(),
                entity_id: snapshot.book.id.clone(),
                target_fingerprint: target_fp,
                remote_id: link.remote_id.clone(),
                remote_revision: link.remote_revision + 1,
                remote_content_hash: new_edited,
                local_content_hash: local_hash,
                metadata_json: "{}".into(),
                last_error: None,
            },
            true,
        ));
    }

    // Attempt idempotent match before creating a new page.
    let matched_page_id = match config.target_type {
        NotionTargetType::Database => {
            let schema = schema.as_ref().expect("database schema loaded");
            if let Some(hash_prop) = schema.hash_prop.as_deref() {
                query_database_for_page(
                    &client,
                    &config,
                    &config.target_id,
                    json!({ "property": hash_prop, "rich_text": { "equals": snapshot.book.sha256 } }),
                )
                .await?
            } else {
                None
            }
        }
        NotionTargetType::Page => {
            find_child_page_by_title(&client, &config, &config.target_id, &snapshot.clean_title)
                .await?
        }
    };

    let (page_id, edited) = if let Some(existing_page_id) = matched_page_id {
        if let Some(schema) = schema.as_ref() {
            let props = build_database_properties(schema, snapshot, false);
            if props.as_object().is_some_and(|map| !map.is_empty()) {
                let _ = request_json(
                    &client,
                    &config.base_url,
                    &config.token,
                    Method::PATCH,
                    &format!("pages/{existing_page_id}"),
                    Some(json!({ "properties": props })),
                )
                .await?;
            }
        }
        update_page_managed_region(
            &client,
            &config,
            &existing_page_id,
            EXCERPTS_HEADING,
            "Notion 页面中有多个 Leeef Reader 书摘区",
            &managed_blocks,
        )
        .await?;
        let edited = verify_page_active(
            &client,
            &config,
            &existing_page_id,
            "Notion 中的书摘页面已移到废纸篓",
        )
        .await?;
        (existing_page_id, edited)
    } else {
        let mut initial_blocks = Vec::new();
        if let Some(author) = snapshot.clean_author.as_deref() {
            initial_blocks.push(paragraph_block(split_rich_text(
                &format!("作者：{author}"),
                false,
            )));
        }
        initial_blocks.extend(managed_blocks);

        let (parent, properties) = match config.target_type {
            NotionTargetType::Database => {
                let schema = schema.as_ref().expect("database schema loaded");
                (
                    json!({ "database_id": config.target_id }),
                    build_database_properties(schema, snapshot, true),
                )
            }
            NotionTargetType::Page => (
                json!({ "page_id": config.target_id }),
                json!({ "title": { "title": split_rich_text(&snapshot.clean_title, false) } }),
            ),
        };
        create_notion_page(&client, &config, parent, properties, &initial_blocks).await?
    };

    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_BOOK_EXCERPTS.into(),
            entity_id: snapshot.book.id.clone(),
            target_fingerprint: target_fp,
            remote_id: page_id,
            remote_revision: 1,
            remote_content_hash: edited,
            local_content_hash: local_hash,
            metadata_json: "{}".into(),
            last_error: None,
        },
        true,
    ))
}

pub async fn sync_stats(
    cfg: &NotionConnectorConfig,
    snapshot: &ReadingStatsSnapshot,
    existing: Option<&ConnectorSyncLink>,
    now: OffsetDateTime,
) -> Result<(ConnectorSyncLink, bool), String> {
    let config = parse_config(cfg, true)?;
    let (stats_target_type, stats_target_id) = match config.stats_parent_page_id.as_deref() {
        Some(page_id) => (NotionTargetType::Page, page_id.to_string()),
        None => (config.target_type, config.target_id.clone()),
    };
    let target_fp = sha256_hex(&format!("{stats_target_type:?}\n{stats_target_id}"));
    let existing = existing.filter(|link| link.target_fingerprint == target_fp);

    let managed_blocks = build_stats_managed_blocks(snapshot);
    let local_hash = format!(
        "{STATS_FORMAT_VERSION}{}",
        sha256_hex(&serde_json::to_string(&managed_blocks).unwrap_or_default())
    );
    let client = client()?;

    let (page_id, edited, changed, next_rev) = if let Some(link) = existing {
        let remote_edited = verify_page_active(
            &client,
            &config,
            &link.remote_id,
            "Notion 中的阅读统计页面已移到废纸篓",
        )
        .await?;
        if link.local_content_hash == local_hash && link.remote_content_hash == remote_edited {
            return Ok((link.clone(), false));
        }
        update_page_managed_region(
            &client,
            &config,
            &link.remote_id,
            STATS_TITLE,
            "Notion 页面中有多个 Leeef Reader 阅读统计区",
            &managed_blocks,
        )
        .await?;
        let new_edited = verify_page_active(
            &client,
            &config,
            &link.remote_id,
            "Notion 中的阅读统计页面已移到废纸篓",
        )
        .await?;
        (link.remote_id.clone(), new_edited, true, link.remote_revision + 1)
    } else {
        let matched = match stats_target_type {
            NotionTargetType::Page => {
                find_child_page_by_title(&client, &config, &stats_target_id, STATS_TITLE).await?
            }
            NotionTargetType::Database => {
                let db_obj = request_json(
                    &client,
                    &config.base_url,
                    &config.token,
                    Method::GET,
                    &format!("databases/{stats_target_id}"),
                    None,
                )
                .await?;
                let schema = inspect_database_schema(&db_obj)?;
                query_database_for_page(
                    &client,
                    &config,
                    &stats_target_id,
                    json!({ "property": schema.title_prop, "title": { "equals": STATS_TITLE } }),
                )
                .await?
            }
        };

        if let Some(existing_page_id) = matched {
            update_page_managed_region(
                &client,
                &config,
                &existing_page_id,
                STATS_TITLE,
                "Notion 页面中有多个 Leeef Reader 阅读统计区",
                &managed_blocks,
            )
            .await?;
            let edited = verify_page_active(
                &client,
                &config,
                &existing_page_id,
                "Notion 中的阅读统计页面已移到废纸篓",
            )
            .await?;
            (existing_page_id, edited, true, 1)
        } else {
            let (parent, properties) = match stats_target_type {
                NotionTargetType::Page => (
                    json!({ "page_id": stats_target_id }),
                    json!({ "title": { "title": split_rich_text(STATS_TITLE, false) } }),
                ),
                NotionTargetType::Database => {
                    let db_obj = request_json(
                        &client,
                        &config.base_url,
                        &config.token,
                        Method::GET,
                        &format!("databases/{stats_target_id}"),
                        None,
                    )
                    .await?;
                    let schema = inspect_database_schema(&db_obj)?;
                    let mut map = serde_json::Map::new();
                    map.insert(
                        schema.title_prop,
                        json!({ "title": split_rich_text(STATS_TITLE, false) }),
                    );
                    (json!({ "database_id": stats_target_id }), Value::Object(map))
                }
            };
            let (id, edited) =
                create_notion_page(&client, &config, parent, properties, &managed_blocks).await?;
            (id, edited, true, 1)
        }
    };

    let metadata = StatsLinkMetadata {
        data_fingerprint: snapshot.data_fingerprint.clone(),
        synced_day: snapshot.synced_day.clone(),
        synced_at_unix: now.unix_timestamp(),
    };

    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_READING_STATS.into(),
            entity_id: STATS_ENTITY_ID.into(),
            target_fingerprint: target_fp,
            remote_id: page_id,
            remote_revision: next_rev,
            remote_content_hash: edited,
            local_content_hash: local_hash,
            metadata_json: serde_json::to_string(&metadata).unwrap_or_else(|_| "{}".into()),
            last_error: None,
        },
        changed,
    ))
}
