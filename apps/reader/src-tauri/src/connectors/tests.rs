use super::*;
use crate::connectors::edgeever::{
    build_excerpt_note_for_test, build_stats_poster_for_test, parse_poster_markdown_for_test,
};
use crate::connectors::edgeever_note::LegacyBody;
use crate::connectors::snapshot::{BookExcerptsSnapshot, ReadingStatsSnapshot};
use crate::connectors::types::{
    sha256_hex, ConnectorConfig, ConnectorProvider, EdgeEverConnectorConfig,
    NotionConnectorConfig, NotionTargetType, ObsidianConnectorConfig, ObsidianFilenameTemplate,
    ENTITY_BOOK_EXCERPTS, ENTITY_READING_STATS, LEGACY_EDGEEVER_ID, STATS_ENTITY_ID,
};
use axum::{
    extract::{Path as AxumPath, Query, State as AxumState},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get, post},
    Json, Router,
};
use base64::Engine as _;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use time::OffsetDateTime;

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
    let snapshot = BookExcerptsSnapshot::build(book, &excerpts);
    let note = build_excerpt_note_for_test(&snapshot);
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
    assert_eq!(output.matches("### 第一章").count(), 1);
}

#[test]
fn edgeever_markdown_groups_volumes_and_keeps_flat_chapters_level_three() {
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
            "epubcfi(/6/6!/4,/1:0,/1:5)",
            "第六章书摘",
            "c6.xhtml",
            "第一卷 斩落金锁听玄音 · 第六章 前尘因果定阳周门",
            vec![],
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
    let snapshot = BookExcerptsSnapshot::build(book, &excerpts);
    let note = build_excerpt_note_for_test(&snapshot);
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
        ]
    );
}

#[test]
fn edgeever_migrates_an_edited_legacy_note_without_removing_surrounding_blocks() {
    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let book = db::import_book(&state, "a.txt", b"b", "旧书名", None, "text/plain", None).unwrap();
    let before =
        json!({ "type": "image", "attrs": { "src": "edgeever://resource/test", "width": 240 } });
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
    let snapshot = BookExcerptsSnapshot::build(book, &[]);
    let note = build_excerpt_note_for_test(&snapshot);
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
    let now = time::macros::datetime!(2026-12-09 23:00:00 +08:00);
    let s1_start = time::macros::datetime!(2026-12-08 21:30:00 +08:00).unix_timestamp();
    let s1_end = s1_start + 3600;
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
    let stats_snap = ReadingStatsSnapshot::build(&books, &sessions, &excerpts, &bookmarks, now, offset);
    let poster = build_stats_poster_for_test(&stats_snap);

    assert_eq!(poster.synced_day, "2026-12-09");
    let parsed = parse_poster_markdown_for_test(&poster.markdown).expect("valid poster JSON");
    assert_eq!(parsed, poster.document);
    assert_eq!(parsed["width"], 1080);
    assert_eq!(parsed["height"], 1440);

    let by_id: HashMap<String, &Value> = parsed["elements"]
        .as_array()
        .unwrap()
        .iter()
        .map(|el| (el["id"].as_str().unwrap().to_string(), el))
        .collect();
    assert_eq!(by_id["kpi-total-value"]["text"], "1.8 小时");
    assert_eq!(by_id["kpi-streak-value"]["text"], "2 天");
    assert_eq!(by_id["weekday-badge"]["text"], "周二最投入");
    assert_eq!(by_id["timeslot-badge"]["text"], "偏爱夜晚");

    let mut with_preview = poster.document.clone();
    with_preview["previewResourceId"] = json!("res_preview_123");
    let encoded_with_preview = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(serde_json::to_vec(&with_preview).unwrap());
    let remote_with_preview = format!(
        "![Poster](/api/v1/resources/res_preview_123/blob)\n\n<!-- edgeever-poster-v1:{encoded_with_preview} -->"
    );
    assert!(poster.matches_remote_poster(&remote_with_preview));
}

#[test]
fn legacy_edgeever_settings_and_tables_migrate_losslessly() {
    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let book = db::import_book(&state, "m.txt", b"migrate", "迁移测试", None, "text/plain", None)
        .unwrap();

    // Populate legacy EdgeEver settings and SQLite tables directly.
    db::kv_set(
        &state,
        "settings",
        &json!({
            "theme": "paper",
            "edgeEverEnabled": true,
            "edgeEverSyncStats": true,
            "edgeEverEndpoint": "https://notes.example.com",
            "edgeEverToken": "tok-legacy",
            "edgeEverNotebookId": "nb-42",
            "edgeEverNotebookLabel": { "id": "nb-42", "name": "读书" }
        })
        .to_string(),
    )
    .unwrap();
    db::kv_set(&state, LEGACY_INITIAL_SYNC_KEY, "1").unwrap();
    {
        let conn = state.db.lock().unwrap();
        conn.execute(
            "INSERT INTO edgeever_excerpt_notes(book_id, instance_url, memo_id, revision, remote_content_hash, local_content_hash, synced_at)
             VALUES (?1, 'https://notes.example.com', 'memo-old-1', 7, 'rh-1', 'v2:lh-1', '2026-12-01T00:00:00Z')",
            [&book.id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO edgeever_stats_notes(instance_url, memo_id, revision, remote_content_hash, local_content_hash, data_fingerprint, synced_day, synced_at)
             VALUES ('https://notes.example.com', 'memo-stats-1', 3, 'srh-1', 'stats-poster-v1:slh', 'fp-1', '2026-12-01', 1700000000)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO edgeever_pending_books(book_id, generation) VALUES (?1, 4)",
            [&book.id],
        )
        .unwrap();
    }

    ensure_migrated(&state).unwrap();

    // Settings should now contain a single migrated EdgeEver connector and no legacy keys.
    let raw = db::kv_get(&state, "settings").unwrap().unwrap();
    let parsed: Value = serde_json::from_str(&raw).unwrap();
    assert!(parsed.get("edgeEverEnabled").is_none());
    assert!(parsed.get("edgeEverToken").is_none());
    let connectors = load_connectors(&state).unwrap();
    assert_eq!(connectors.len(), 1);
    assert_eq!(connectors[0].id(), LEGACY_EDGEEVER_ID);
    assert_eq!(connectors[0].provider(), ConnectorProvider::Edgeever);
    assert!(connectors[0].sync_excerpts());
    assert!(connectors[0].sync_stats());

    // Sync links and pending jobs must preserve memo IDs and revision state.
    let book_link = db::connector_sync_link(&state, LEGACY_EDGEEVER_ID, ENTITY_BOOK_EXCERPTS, &book.id)
        .unwrap()
        .expect("migrated book link");
    assert_eq!(book_link.remote_id, "memo-old-1");
    assert_eq!(book_link.remote_revision, 7);
    assert_eq!(book_link.target_fingerprint, "https://notes.example.com");

    let stats_link = db::connector_sync_link(&state, LEGACY_EDGEEVER_ID, ENTITY_READING_STATS, STATS_ENTITY_ID)
        .unwrap()
        .expect("migrated stats link");
    assert_eq!(stats_link.remote_id, "memo-stats-1");
    let stats_meta: StatsLinkMetadata = serde_json::from_str(&stats_link.metadata_json).unwrap();
    assert_eq!(stats_meta.data_fingerprint, "fp-1");
    assert_eq!(stats_meta.synced_day, "2026-12-01");

    assert_eq!(
        db::pending_connector_books(&state, LEGACY_EDGEEVER_ID).unwrap(),
        vec![book.id]
    );
    assert_eq!(
        db::kv_get(&state, &initial_sync_key(LEGACY_EDGEEVER_ID)).unwrap().as_deref(),
        Some("1")
    );
}

#[tokio::test]
async fn edgeever_connector_handles_concurrent_edit_and_daily_stats_schedule() {
    #[derive(Clone, Default)]
    struct MockEdgeEver {
        creates: Arc<AtomicUsize>,
        updates: Arc<AtomicUsize>,
        memos: Arc<Mutex<HashMap<String, Value>>>,
        by_external: Arc<Mutex<HashMap<String, String>>>,
        conflict_once: Arc<AtomicBool>,
    }

    let mock = MockEdgeEver {
        conflict_once: Arc::new(AtomicBool::new(true)),
        ..Default::default()
    };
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
            get(|Query(_q): Query<HashMap<String, String>>| async { Json(json!({ "memos": [] })) }),
        )
        .route(
            "/api/v1/imports/memos",
            post(
                |AxumState(mock): AxumState<MockEdgeEver>, headers: HeaderMap, Json(body): Json<Value>| async move {
                    assert_eq!(headers.get("authorization").unwrap(), "Bearer token");
                    let item = &body["items"][0];
                    let external_id = item["externalId"].as_str().unwrap().to_string();
                    let mut by_external = mock.by_external.lock().unwrap();
                    let mut memos = mock.memos.lock().unwrap();
                    if let Some(existing_id) = by_external.get(&external_id) {
                        let existing = memos.get(existing_id).unwrap().clone();
                        return Json(json!({ "results": [{ "status": "skipped", "memo": existing }] })).into_response();
                    }
                    let idx = mock.creates.fetch_add(1, Ordering::SeqCst) + 1;
                    let memo_id = format!("memo-{idx}");
                    let markdown = item["contentMarkdown"].as_str().unwrap();
                    let nodes = if external_id == edgeever_stats::EXTERNAL_ID {
                        assert!(parse_poster_markdown_for_test(markdown).is_some());
                        vec![json!({ "type": "paragraph", "content": [{ "type": "text", "text": "阅读统计" }] })]
                    } else {
                        let timestamp = markdown
                            .lines()
                            .find_map(|line| line.strip_prefix("> ").filter(|text| excerpt_date(text)))
                            .unwrap_or("2026-12-09");
                        vec![
                            json!({ "type": "edgeeverMergeDivider" }),
                            json!({ "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": "书摘" }] }),
                            json!({ "type": "blockquote", "content": [
                                { "type": "paragraph", "content": [{ "type": "text", "text": "原文" }] },
                                { "type": "paragraph", "content": [{ "type": "text", "text": timestamp }] }
                            ] }),
                            json!({ "type": "paragraph", "content": [{ "type": "text", "text": "来自 Leeef Reader" }] }),
                            json!({ "type": "edgeeverMergeDivider" }),
                        ]
                    };
                    let memo = json!({
                        "id": memo_id,
                        "revision": 1,
                        "contentHash": format!("hash-{memo_id}-1"),
                        "contentMarkdown": markdown,
                        "contentJson": { "type": "doc", "content": nodes }
                    });
                    by_external.insert(external_id, memo_id.clone());
                    memos.insert(memo_id, memo.clone());
                    Json(json!({ "results": [{ "status": "created", "memo": memo }] })).into_response()
                },
            ),
        )
        .route(
            "/api/v1/memos/{id}",
            get(|AxumState(mock): AxumState<MockEdgeEver>, AxumPath(id): AxumPath<String>| async move {
                let memos = mock.memos.lock().unwrap();
                Json(json!({ "memo": memos.get(&id).unwrap() }))
            })
            .patch(|AxumState(mock): AxumState<MockEdgeEver>, AxumPath(id): AxumPath<String>, Json(body): Json<Value>| async move {
                let mut memos = mock.memos.lock().unwrap();
                let memo = memos.get_mut(&id).unwrap();
                let rev = memo["revision"].as_i64().unwrap() + 1;
                memo["revision"] = json!(rev);
                memo["contentHash"] = json!(format!("hash-{id}-{rev}"));
                if body.get("contentJson").is_some() && mock.conflict_once.swap(false, Ordering::SeqCst) {
                    memo["contentJson"]["content"].as_array_mut().unwrap().push(json!({
                        "type": "paragraph", "content": [{ "type": "text", "text": "并发手写" }]
                    }));
                    memo["contentMarkdown"] = json!(format!("{}\n\n并发手写", memo["contentMarkdown"].as_str().unwrap()));
                    return (StatusCode::CONFLICT, Json(json!({ "error": { "message": "conflict" } }))).into_response();
                }
                mock.updates.fetch_add(1, Ordering::SeqCst);
                if let Some(cj) = body.get("contentJson") {
                    memo["contentJson"] = cj.clone();
                }
                if let Some(md) = body.get("contentMarkdown") {
                    memo["contentMarkdown"] = md.clone();
                }
                Json(json!({ "memo": memo.clone() })).into_response()
            }),
        )
        .route(
            "/api/v1/memos/{id}/edit-sessions",
            post(|AxumState(mock): AxumState<MockEdgeEver>, AxumPath(id): AxumPath<String>| async move {
                let memos = mock.memos.lock().unwrap();
                let memo = memos.get(&id).unwrap();
                Json(json!({ "editSession": {
                    "id": format!("es-{id}"),
                    "baseRevision": memo["revision"],
                    "baseContentHash": memo["contentHash"]
                }}))
            }),
        )
        .with_state(mock.clone());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let cfg = ConnectorConfig::Edgeever(EdgeEverConnectorConfig {
        id: "ee-1".into(),
        name: "主 EdgeEver".into(),
        sync_excerpts: true,
        sync_stats: true,
        endpoint: format!("http://{address}"),
        token: "token".into(),
        notebook_id: "notebook-1".into(),
        notebook_name: Some("阅读摘录".into()),
    });

    // Test connection & target discovery
    let targets = discover_targets(cfg.clone()).await.unwrap();
    assert_eq!(targets.len(), 2);
    test_connector(cfg.clone()).await.unwrap();

    let book = db::import_book(&state, "s.txt", b"book", "同步测试", None, "text/plain", None).unwrap();
    let ex_id = db::upsert_excerpt(&state, &book.id, "epubcfi(/6/2)", "原文", None, "yellow").unwrap();

    persist_settings(&state, &json!({ "noteConnectors": [cfg] })).unwrap();
    assert!(sync_book_for_connector(&state, &cfg, &book.id).await.unwrap());

    // Update excerpt -> hits 409 conflict once, preserves "并发手写", retries and succeeds!
    db::update_excerpt(&state, &ex_id, Some("更新后原文"), Some("批注内容"), "yellow").unwrap();
    assert!(sync_book_for_connector(&state, &cfg, &book.id).await.unwrap());
    let memo_after = mock.memos.lock().unwrap().get("memo-1").unwrap().clone();
    let md_after = memo_after["contentMarkdown"].as_str().unwrap();
    assert!(md_after.contains("更新后原文"));
    assert!(md_after.contains("并发手写"));

    // Verify stats quiet window and 8-hour same-day cooldown
    let offset = snapshot::current_local_offset(time::macros::datetime!(2026-12-09 12:00:00 UTC));
    let t0 = time::Date::from_calendar_date(2026, time::Month::December, 9)
        .unwrap()
        .with_hms(9, 0, 0)
        .unwrap()
        .assume_offset(offset);
    {
        let conn = state.db.lock().unwrap();
        let end = t0.unix_timestamp();
        conn.execute(
            "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
             VALUES ('sess-1', ?1, 'dev', ?2, ?3, 1200, 0, ?3)",
            (&book.id, (end - 1200).to_string(), end.to_string()),
        )
        .unwrap();
    }
    assert!(!stats_sync_due_at(&state, &cfg, t0 + time::Duration::seconds(30)).unwrap());
    assert!(stats_sync_due_at(&state, &cfg, t0 + time::Duration::minutes(5)).unwrap());
    assert_eq!(
        sync_stats_for_connector_at(&state, &cfg, t0 + time::Duration::minutes(5), true)
            .await
            .unwrap(),
        Some(true)
    );
    assert!(!stats_sync_due_at(&state, &cfg, t0 + time::Duration::hours(2)).unwrap());
}

#[tokio::test]
async fn obsidian_connector_merges_frontmatter_and_preserves_user_notes_and_multi_instance() {
    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let vault_a = tempfile::tempdir().unwrap();
    let vault_b = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(vault_a.path().join(".obsidian")).unwrap();

    let obs_a = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-a".into(),
        name: "主库 Obsidian".into(),
        sync_excerpts: true,
        sync_stats: true,
        vault_path: vault_a.path().to_string_lossy().into_owned(),
        excerpts_folder: "Reading/Highlights".into(),
        stats_file_path: "Reading/阅读统计.md".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: true,
    });
    let obs_b = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-b".into(),
        name: "归档 Obsidian".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: vault_b.path().to_string_lossy().into_owned(),
        excerpts_folder: "".into(),
        stats_file_path: "".into(),
        filename_template: ObsidianFilenameTemplate::TitleAuthor,
        include_frontmatter: false,
    });

    // Reject path traversal
    let bad_obs = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-bad".into(),
        name: "Bad".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: vault_a.path().to_string_lossy().into_owned(),
        excerpts_folder: "../escape".into(),
        stats_file_path: "".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: true,
    });
    assert!(test_connector(bad_obs).await.is_err());

    let msg_a = test_connector(obs_a.clone()).await.unwrap();
    assert!(msg_a.contains("Obsidian Vault"));
    let msg_b = test_connector(obs_b.clone()).await.unwrap();
    assert!(msg_b.contains("本地 Markdown"));

    // Verify persist_settings cleanly routes Obsidian into localNoteConnectors (device-local!)
    persist_settings(&state, &json!({ "noteConnectors": [obs_a.clone(), obs_b.clone()] })).unwrap();
    let stored: Value = serde_json::from_str(&db::kv_get(&state, "settings").unwrap().unwrap()).unwrap();
    assert_eq!(stored["noteConnectors"].as_array().unwrap().len(), 0);
    assert_eq!(stored["localNoteConnectors"].as_array().unwrap().len(), 2);

    let book = db::import_book(
        &state,
        "three-body.epub",
        b"three-body-bytes",
        "三体",
        Some("刘慈欣"),
        "application/epub+zip",
        None,
    )
    .unwrap();
    db::save_progress(&state, &book.id, "epubcfi(/6/4)", 0.65, Some("第一章"), None).unwrap();
    let ex1 = db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/2)",
        "给岁月以文明，而不是给文明以岁月。",
        Some("核心主题"),
        "yellow",
    )
    .unwrap();
    {
        let conn = state.db.lock().unwrap();
        let now_ts = OffsetDateTime::now_utc().unix_timestamp();
        conn.execute(
            "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
             VALUES ('obs-sess', ?1, 'dev', ?2, ?3, 2400, 0, ?3)",
            (&book.id, (now_ts - 2400).to_string(), now_ts.to_string()),
        )
        .unwrap();
    }

    // Sync ALL (both instances!)
    let result = sync_all(&state, None).await;
    assert_eq!(result.failed, 0);
    assert_eq!(result.synced, 3); // obs_a book + obs_a stats + obs_b book

    let note_a_path = vault_a.path().join("Reading/Highlights/三体.md");
    let note_b_path = vault_b.path().join("三体 - 刘慈欣.md");
    let stats_a_path = vault_a.path().join("Reading/阅读统计.md");
    assert!(note_a_path.is_file());
    assert!(note_b_path.is_file());
    assert!(stats_a_path.is_file());

    let content_a = std::fs::read_to_string(&note_a_path).unwrap();
    assert!(content_a.contains("title: \"三体\""));
    assert!(content_a.contains("progress: 65"));
    assert!(content_a.contains("leeef_book_sha256:"));
    assert!(content_a.contains("> 给岁月以文明，而不是给文明以岁月。"));
    assert!(content_a.contains("**批注** 核心主题"));

    let content_b = std::fs::read_to_string(&note_b_path).unwrap();
    assert!(!content_b.starts_with("---\n")); // include_frontmatter == false
    assert!(content_b.contains("# 三体"));

    let stats_a = std::fs::read_to_string(&stats_a_path).unwrap();
    assert!(stats_a.contains("total_reading_hours:"));
    assert!(stats_a.contains("> [!summary] 阅读概览"));
    assert!(stats_a.contains("三体"));

    // User adds custom YAML frontmatter properties + Obsidian wikilinks before AND after managed block.
    let edited_by_user = content_a
        .replace("progress: 65", "progress: 65\nstatus: reading\naliases:\n  - Three Body")
        .replace(
            "<!-- leeef-reader:excerpts:start -->",
            "## 我的读前想法\n关联 [[科幻书单]]\n\n<!-- leeef-reader:excerpts:start -->",
        )
        + "\n## 我的读后感\n很震撼！\n";
    std::fs::write(&note_a_path, &edited_by_user).unwrap();

    // Update excerpt in Leeef Reader and re-sync only obs_a
    db::update_excerpt(
        &state,
        &ex1,
        Some("弱小和无知不是生存的障碍，傲慢才是。"),
        Some("新批注"),
        "yellow",
    )
    .unwrap();
    let res2 = sync_all(&state, Some("obs-a")).await;
    assert_eq!(res2.failed, 0);
    assert_eq!(res2.synced, 1); // book updated, stats skipped

    let merged_a = std::fs::read_to_string(&note_a_path).unwrap();
    assert!(merged_a.contains("status: reading"));
    assert!(merged_a.contains("  - Three Body"));
    assert!(merged_a.contains("关联 [[科幻书单]]"));
    assert!(merged_a.contains("## 我的读后感\n很震撼！"));
    assert!(merged_a.contains("弱小和无知不是生存的障碍，傲慢才是。"));
    assert!(!merged_a.contains("给岁月以文明"));

    // Immediate re-sync skips cleanly
    let res3 = sync_all(&state, Some("obs-a")).await;
    assert_eq!(res3.synced, 0);
    assert_eq!(res3.skipped, 2);
}

#[tokio::test]
async fn notion_connector_discovers_targets_syncs_database_and_preserves_user_blocks() {
    #[derive(Clone, Default)]
    struct MockNotion {
        pages: Arc<Mutex<HashMap<String, Value>>>,
        blocks: Arc<Mutex<HashMap<String, Vec<Value>>>>,
        next_id: Arc<AtomicUsize>,
        patch_calls: Arc<AtomicUsize>,
        delete_calls: Arc<AtomicUsize>,
    }

    let db_id = "11111111-2222-3333-4444-555555555555";
    let mock = MockNotion::default();

    let app = Router::new()
        .route(
            "/users/me",
            get(|headers: HeaderMap| async move {
                assert_eq!(headers.get("authorization").unwrap(), "Bearer ntn_test_secret");
                assert_eq!(headers.get("notion-version").unwrap(), "2022-06-28");
                Json(json!({ "object": "user", "id": "bot-1", "name": "Leeef Sync Bot" }))
            }),
        )
        .route(
            "/search",
            post(move || async move {
                Json(json!({
                    "results": [
                        {
                            "object": "database",
                            "id": db_id,
                            "title": [{ "plain_text": "我的读书库" }],
                            "archived": false,
                            "url": "https://www.notion.so/my-books"
                        },
                        {
                            "object": "page",
                            "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
                            "properties": { "title": { "type": "title", "title": [{ "plain_text": "读书首页" }] } },
                            "archived": false
                        }
                    ]
                }))
            }),
        )
        .route(
            "/databases/{id}",
            get(|AxumPath(id): AxumPath<String>| async move {
                Json(json!({
                    "object": "database",
                    "id": id,
                    "title": [{ "plain_text": "我的读书库" }],
                    "properties": {
                        "书名": { "type": "title", "title": {} },
                        "作者": { "type": "rich_text", "rich_text": {} },
                        "进度": { "type": "number", "number": { "format": "percent" } },
                        "书摘数": { "type": "number", "number": { "format": "number" } },
                        "Leeef ID": { "type": "rich_text", "rich_text": {} }
                    }
                }))
            }),
        )
        .route(
            "/databases/{id}/query",
            post(|AxumState(mock): AxumState<MockNotion>, Json(body): Json<Value>| async move {
                let pages = mock.pages.lock().unwrap();
                let filter_hash = body
                    .pointer("/filter/rich_text/equals")
                    .and_then(Value::as_str);
                let filter_title = body.pointer("/filter/title/equals").and_then(Value::as_str);
                let found: Vec<Value> = pages
                    .values()
                    .filter(|p| {
                        if let Some(h) = filter_hash {
                            return p
                                .pointer("/properties/Leeef ID/rich_text/0/text/content")
                                .and_then(Value::as_str)
                                == Some(h);
                        }
                        if let Some(t) = filter_title {
                            return p
                                .pointer("/properties/书名/title/0/text/content")
                                .and_then(Value::as_str)
                                == Some(t);
                        }
                        false
                    })
                    .cloned()
                    .collect();
                Json(json!({ "results": found }))
            }),
        )
        .route(
            "/pages",
            post(|AxumState(mock): AxumState<MockNotion>, Json(body): Json<Value>| async move {
                let n = mock.next_id.fetch_add(1, Ordering::SeqCst) + 1;
                let page_id = format!("page-{n}");
                let page = json!({
                    "object": "page",
                    "id": page_id,
                    "archived": false,
                    "last_edited_time": format!("2026-12-17T10:00:{n:02}Z"),
                    "properties": body["properties"]
                });
                let mut children = Vec::new();
                if let Some(arr) = body.get("children").and_then(Value::as_array) {
                    for mut blk in arr.iter().cloned() {
                        let bid = format!("blk-{}", mock.next_id.fetch_add(1, Ordering::SeqCst) + 1);
                        blk["id"] = json!(bid);
                        children.push(blk);
                    }
                }
                mock.pages.lock().unwrap().insert(page_id.clone(), page.clone());
                mock.blocks.lock().unwrap().insert(page_id, children);
                Json(page)
            }),
        )
        .route(
            "/pages/{id}",
            get(|AxumState(mock): AxumState<MockNotion>, AxumPath(id): AxumPath<String>| async move {
                let pages = mock.pages.lock().unwrap();
                Json(pages.get(&id).cloned().unwrap())
            })
            .patch(|AxumState(mock): AxumState<MockNotion>, AxumPath(id): AxumPath<String>, Json(body): Json<Value>| async move {
                let mut pages = mock.pages.lock().unwrap();
                let page = pages.get_mut(&id).unwrap();
                if let Some(new_props) = body.get("properties").and_then(Value::as_object) {
                    let target_props = page["properties"].as_object_mut().unwrap();
                    for (k, v) in new_props {
                        target_props.insert(k.clone(), v.clone());
                    }
                }
                let seq = mock.next_id.fetch_add(1, Ordering::SeqCst) + 1;
                page["last_edited_time"] = json!(format!("2026-12-17T11:{seq:02}:00Z"));
                Json(page.clone())
            }),
        )
        .route(
            "/blocks/{id}/children",
            get(|AxumState(mock): AxumState<MockNotion>, AxumPath(id): AxumPath<String>| async move {
                let blocks = mock.blocks.lock().unwrap();
                let list = blocks.get(&id).cloned().unwrap_or_default();
                Json(json!({ "results": list, "has_more": false, "next_cursor": null }))
            })
            .patch(|AxumState(mock): AxumState<MockNotion>, AxumPath(id): AxumPath<String>, Json(body): Json<Value>| async move {
                mock.patch_calls.fetch_add(1, Ordering::SeqCst);
                let mut blocks_map = mock.blocks.lock().unwrap();
                let list = blocks_map.entry(id.clone()).or_default();
                let mut inserted = Vec::new();
                for mut blk in body["children"].as_array().unwrap().iter().cloned() {
                    let bid = format!("blk-{}", mock.next_id.fetch_add(1, Ordering::SeqCst) + 1);
                    blk["id"] = json!(bid);
                    inserted.push(blk);
                }
                if let Some(after_id) = body.get("after").and_then(Value::as_str) {
                    if let Some(pos) = list.iter().position(|b| b["id"].as_str() == Some(after_id)) {
                        let insert_at = pos + 1;
                        for (offset, blk) in inserted.iter().cloned().enumerate() {
                            list.insert(insert_at + offset, blk);
                        }
                    } else {
                        list.extend(inserted.iter().cloned());
                    }
                } else {
                    list.extend(inserted.iter().cloned());
                }
                if let Some(page) = mock.pages.lock().unwrap().get_mut(&id) {
                    let seq = mock.next_id.fetch_add(1, Ordering::SeqCst) + 1;
                    page["last_edited_time"] = json!(format!("2026-12-17T12:{seq:02}:00Z"));
                }
                Json(json!({ "results": inserted }))
            }),
        )
        .route(
            "/blocks/{id}",
            delete(|AxumState(mock): AxumState<MockNotion>, AxumPath(id): AxumPath<String>| async move {
                mock.delete_calls.fetch_add(1, Ordering::SeqCst);
                let mut blocks_map = mock.blocks.lock().unwrap();
                for list in blocks_map.values_mut() {
                    list.retain(|b| b["id"].as_str() != Some(id.as_str()));
                }
                Json(json!({ "id": id, "archived": true }))
            }),
        )
        .with_state(mock.clone());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    // Check Notion URL/ID normalization
    assert_eq!(
        notion::normalize_notion_id("https://www.notion.so/Books-11111111222233334444555555555555?v=abc").unwrap(),
        db_id
    );

    let cfg = ConnectorConfig::Notion(NotionConnectorConfig {
        id: "notion-1".into(),
        name: "我的 Notion".into(),
        sync_excerpts: true,
        sync_stats: true,
        token: "ntn_test_secret".into(),
        target_type: NotionTargetType::Database,
        target_id: format!("https://www.notion.so/my-books-{db_id}"),
        target_name: Some("我的读书库".into()),
        stats_parent_page_id: None,
        api_base_url: Some(format!("http://{address}")),
    });

    let msg = test_connector(cfg.clone()).await.unwrap();
    assert!(msg.contains("Leeef Sync Bot"));
    assert!(msg.contains("我的读书库"));

    let discovered = discover_targets(cfg.clone()).await.unwrap();
    assert_eq!(discovered.len(), 2);
    assert_eq!(discovered[0].kind.as_deref(), Some("database"));

    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    persist_settings(&state, &json!({ "noteConnectors": [cfg.clone()] })).unwrap();

    let book = db::import_book(
        &state,
        "dune.epub",
        b"dune-bytes",
        "沙丘",
        Some("弗兰克·赫伯特"),
        "application/epub+zip",
        None,
    )
    .unwrap();
    db::save_progress(&state, &book.id, "epubcfi(/6/4)", 0.5, None, None).unwrap();
    let ex1 = db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/2)",
        "恐惧是思维杀手。",
        Some("名言"),
        "yellow",
    )
    .unwrap();
    {
        let conn = state.db.lock().unwrap();
        let now_ts = OffsetDateTime::now_utc().unix_timestamp();
        conn.execute(
            "INSERT INTO reading_sessions(id, book_id, device_id, started_at, ended_at, duration_seconds, is_deleted, updated_at)
             VALUES ('n-sess', ?1, 'dev', ?2, ?3, 1800, 0, ?3)",
            (&book.id, (now_ts - 1800).to_string(), now_ts.to_string()),
        )
        .unwrap();
    }

    let first_sync = sync_all(&state, Some("notion-1")).await;
    assert_eq!(first_sync.failed, 0);
    assert_eq!(first_sync.synced, 2); // book page + stats page

    let book_link = db::connector_sync_link(&state, "notion-1", ENTITY_BOOK_EXCERPTS, &book.id)
        .unwrap()
        .unwrap();
    let book_page = mock.pages.lock().unwrap().get(&book_link.remote_id).unwrap().clone();
    assert_eq!(book_page["properties"]["进度"]["number"], 0.5);
    assert_eq!(book_page["properties"]["书摘数"]["number"], 1);
    assert_eq!(
        book_page["properties"]["Leeef ID"]["rich_text"][0]["text"]["content"],
        sha256_hex("dune-bytes")
    );

    // User adds blocks BEFORE and AFTER the managed region in Notion!
    {
        let mut blocks_map = mock.blocks.lock().unwrap();
        let list = blocks_map.get_mut(&book_link.remote_id).unwrap();
        list.insert(
            0,
            json!({
                "id": "user-top",
                "type": "paragraph",
                "paragraph": { "rich_text": [{ "plain_text": "顶部用户手记" }] }
            }),
        );
        list.push(json!({
            "id": "user-bottom",
            "type": "paragraph",
            "paragraph": { "rich_text": [{ "plain_text": "底部用户书评" }] }
        }));
    }

    // Update excerpt and re-sync -> must preserve BOTH top and bottom user blocks in exact order!
    db::update_excerpt(&state, &ex1, Some("我绝不能恐惧。"), Some("更新批注"), "yellow").unwrap();
    let second_sync = sync_all(&state, Some("notion-1")).await;
    assert_eq!(second_sync.failed, 0);
    assert_eq!(second_sync.synced, 1);

    let updated_blocks = mock
        .blocks
        .lock()
        .unwrap()
        .get(&book_link.remote_id)
        .unwrap()
        .clone();
    assert_eq!(updated_blocks.first().unwrap()["id"], "user-top");
    assert_eq!(updated_blocks.last().unwrap()["id"], "user-bottom");
    let joined = serde_json::to_string(&updated_blocks).unwrap();
    assert!(joined.contains("我绝不能恐惧。"));
    assert!(joined.contains("更新批注"));
    assert!(!joined.contains("恐惧是思维杀手。"));
    assert!(mock.delete_calls.load(Ordering::SeqCst) > 0);
    assert!(mock.patch_calls.load(Ordering::SeqCst) > 0);

    // Immediate re-sync skips cleanly
    let third_sync = sync_all(&state, Some("notion-1")).await;
    assert_eq!(third_sync.synced, 0);
    assert_eq!(third_sync.skipped, 2);
}

#[test]
fn trusted_sync_keeps_local_connectors_device_local_and_syncs_cloud_connectors() {
    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let cloud = ConnectorConfig::Notion(NotionConnectorConfig {
        id: "cloud-1".into(),
        name: "Notion".into(),
        sync_excerpts: true,
        sync_stats: false,
        token: "ntn_abc".into(),
        target_type: NotionTargetType::Database,
        target_id: "11111111-2222-3333-4444-555555555555".into(),
        target_name: None,
        stats_parent_page_id: None,
        api_base_url: None,
    });
    let local = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "local-1".into(),
        name: "My Mac Vault".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: "/Users/alice/Vault".into(),
        excerpts_folder: "Leeef Reader".into(),
        stats_file_path: "Leeef Reader/阅读统计.md".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: true,
    });

    crate::trusted_sync::save_settings(
        &state,
        json!({
            "noteConnectors": [cloud],
            "localNoteConnectors": [local]
        }),
    )
    .unwrap();

    // Inspect trusted_sync captured versions: noteConnectors MUST be tracked, localNoteConnectors MUST NOT!
    let versions_raw = db::kv_get(&state, "trusted_sync_settings_versions")
        .unwrap()
        .unwrap_or_default();
    assert!(versions_raw.contains("noteConnectors"));
    assert!(!versions_raw.contains("localNoteConnectors"));
}

#[tokio::test]
async fn connector_sync_backfills_missing_epub_excerpt_chapters_before_rendering() {
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    let mut epub_bytes = Vec::new();
    {
        let mut zip = ZipWriter::new(std::io::Cursor::new(&mut epub_bytes));
        for (name, body) in [
            (
                "META-INF/container.xml",
                r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
            ),
            (
                "OEBPS/content.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="2.0"><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="s1" href="Text/Section01.xhtml" media-type="application/xhtml+xml"/><item id="s2" href="Text/Section02.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="s1"/><itemref idref="s2"/></spine></package>"#,
            ),
            (
                "OEBPS/toc.ncx",
                r#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="v1"><navLabel><text>第一卷</text></navLabel><content src="Text/Section01.xhtml"/><navPoint id="c1"><navLabel><text>第一章 起点</text></navLabel><content src="Text/Section01.xhtml"/></navPoint><navPoint id="c2"><navLabel><text>第二章 发展</text></navLabel><content src="Text/Section02.xhtml"/></navPoint></navPoint></navMap></ncx>"#,
            ),
            (
                "OEBPS/Text/Section01.xhtml",
                "<html><body><p>第一段引文</p></body></html>",
            ),
            (
                "OEBPS/Text/Section02.xhtml",
                "<html><body><p>第二段引文</p></body></html>",
            ),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
    }

    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let vault = tempfile::tempdir().unwrap();
    let obs = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-backfill".into(),
        name: "Backfill Vault".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: vault.path().to_string_lossy().into_owned(),
        excerpts_folder: "Highlights".into(),
        stats_file_path: "".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: false,
    });
    persist_settings(&state, &json!({ "noteConnectors": [obs] })).unwrap();

    let book = db::import_book(
        &state,
        "backfill.epub",
        &epub_bytes,
        "测试选集",
        Some("测试作者"),
        "application/epub+zip",
        None,
    )
    .unwrap();
    // Insert excerpts directly without calling save_excerpt_chapters (simulating legacy/imported excerpts).
    db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/2!/4/2,/1:0,/1:5)",
        "第一段引文",
        None,
        "yellow",
    )
    .unwrap();
    db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/4!/4/2,/1:0,/1:5)",
        "第二段引文",
        None,
        "yellow",
    )
    .unwrap();

    let synced = sync_all(&state, Some("obs-backfill")).await;
    assert_eq!(synced.failed, 0);
    assert_eq!(synced.synced, 1);

    let md = std::fs::read_to_string(vault.path().join("Highlights/测试选集.md")).unwrap();
    assert!(md.contains("\n### 第一卷\n"), "missing volume heading: {md}");
    assert!(md.contains("\n#### 第一章 起点\n"), "missing ch1 heading: {md}");
    assert!(md.contains("\n#### 第二章 发展\n"), "missing ch2 heading: {md}");

    // Verify chapters were persisted to excerpt_chapters for future reads/syncs.
    let cached = db::list_excerpts(&state, Some(&book.id)).unwrap();
    assert!(cached.iter().all(|e| e.chapter.as_ref().is_some_and(|c| !c.title.is_empty())));
}

#[tokio::test]
async fn single_connector_chapter_backfill_enqueues_other_active_excerpt_connectors() {
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    let mut epub_bytes = Vec::new();
    {
        let mut zip = ZipWriter::new(std::io::Cursor::new(&mut epub_bytes));
        for (name, body) in [
            (
                "META-INF/container.xml",
                r#"<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
            ),
            (
                "OEBPS/content.opf",
                r#"<package xmlns="http://www.idpf.org/2007/opf" version="2.0"><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="s1" href="Text/Section01.xhtml" media-type="application/xhtml+xml"/><item id="s2" href="Text/Section02.xhtml" media-type="application/xhtml+xml"/></manifest><spine toc="ncx"><itemref idref="s1"/><itemref idref="s2"/></spine></package>"#,
            ),
            (
                "OEBPS/toc.ncx",
                r#"<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="v1"><navLabel><text>第一卷</text></navLabel><content src="Text/Section01.xhtml"/><navPoint id="c1"><navLabel><text>第一章 起点</text></navLabel><content src="Text/Section01.xhtml"/></navPoint><navPoint id="c2"><navLabel><text>第二章 发展</text></navLabel><content src="Text/Section02.xhtml"/></navPoint></navPoint></navMap></ncx>"#,
            ),
            (
                "OEBPS/Text/Section01.xhtml",
                "<html><body><p>第一段引文</p></body></html>",
            ),
            (
                "OEBPS/Text/Section02.xhtml",
                "<html><body><p>第二段引文</p></body></html>",
            ),
        ] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(body.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
    }

    let root = tempfile::tempdir().unwrap();
    let state = db::open(root.path().to_path_buf()).unwrap();
    let vault_earlier = tempfile::tempdir().unwrap();
    let vault_later = tempfile::tempdir().unwrap();
    let obs_earlier = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-earlier".into(),
        name: "Earlier Connector".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: vault_earlier.path().to_string_lossy().into_owned(),
        excerpts_folder: "Highlights".into(),
        stats_file_path: "".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: false,
    });
    let obs_later = ConnectorConfig::Obsidian(ObsidianConnectorConfig {
        id: "obs-later".into(),
        name: "Later Connector".into(),
        sync_excerpts: true,
        sync_stats: false,
        vault_path: vault_later.path().to_string_lossy().into_owned(),
        excerpts_folder: "Highlights".into(),
        stats_file_path: "".into(),
        filename_template: ObsidianFilenameTemplate::Title,
        include_frontmatter: false,
    });
    persist_settings(&state, &json!({ "noteConnectors": [obs_earlier.clone()] })).unwrap();

    let book = db::import_book(
        &state,
        "backfill-sibling.epub",
        &epub_bytes,
        "海权论",
        Some("马汉"),
        "application/epub+zip",
        None,
    )
    .unwrap();
    db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/2!/4/2,/1:0,/1:5)",
        "第一段引文",
        None,
        "yellow",
    )
    .unwrap();
    db::upsert_excerpt(
        &state,
        &book.id,
        "epubcfi(/6/4!/4/2,/1:0,/1:5)",
        "第二段引文",
        None,
        "yellow",
    )
    .unwrap();

    // Simulate initial sync before local EPUB chapter backfill is available.
    let epub_path = db::book_file_path(&state, &book.id).unwrap();
    let hidden_path = root.path().join("temporarily-missing.epub");
    std::fs::rename(&epub_path, &hidden_path).unwrap();

    let first_sync = sync_all(&state, Some("obs-earlier")).await;
    assert_eq!(first_sync.failed, 0);
    assert_eq!(first_sync.synced, 1);
    let md_before = std::fs::read_to_string(vault_earlier.path().join("Highlights/海权论.md")).unwrap();
    assert!(!md_before.contains("\n### 第一卷\n"), "unexpected heading before backfill: {md_before}");
    assert!(db::pending_connector_books(&state, "obs-earlier").unwrap().is_empty());

    // Restore local EPUB and sync only the second connector: its chapter backfill must
    // automatically enqueue `obs-earlier` so the earlier chapterless snapshot gets refreshed.
    std::fs::rename(&hidden_path, &epub_path).unwrap();
    persist_settings(
        &state,
        &json!({ "noteConnectors": [obs_earlier.clone(), obs_later.clone()] }),
    )
    .unwrap();

    let second_sync = sync_all(&state, Some("obs-later")).await;
    assert_eq!(second_sync.failed, 0);
    assert_eq!(second_sync.synced, 1);
    let md_later = std::fs::read_to_string(vault_later.path().join("Highlights/海权论.md")).unwrap();
    assert!(md_later.contains("\n### 第一卷\n"));
    assert!(md_later.contains("\n#### 第一章 起点\n"));
    assert!(db::pending_connector_books(&state, "obs-later").unwrap().is_empty());
    assert_eq!(
        db::pending_connector_books(&state, "obs-earlier").unwrap(),
        vec![book.id.clone()]
    );

    // Drain the queued background job for `obs-earlier` and confirm headings are now present.
    let changed = sync_book_for_connector(&state, &obs_earlier, &book.id)
        .await
        .unwrap();
    assert!(changed);
    assert!(db::pending_connector_books(&state, "obs-earlier").unwrap().is_empty());
    let md_after = std::fs::read_to_string(vault_earlier.path().join("Highlights/海权论.md")).unwrap();
    assert!(md_after.contains("\n### 第一卷\n"), "missing volume heading after resync: {md_after}");
    assert!(md_after.contains("\n#### 第一章 起点\n"), "missing ch1 heading after resync: {md_after}");
    assert!(md_after.contains("\n#### 第二章 发展\n"), "missing ch2 heading after resync: {md_after}");
}
