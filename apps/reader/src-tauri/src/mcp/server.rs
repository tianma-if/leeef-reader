use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::Router;
use rmcp::handler::server::router::tool::ToolRouter;
use rmcp::handler::server::wrapper::Json;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{
    Implementation, ListResourceTemplatesResult, ListResourcesResult, PaginatedRequestParams,
    ProtocolVersion, ReadResourceRequestParams, ReadResourceResponse, ReadResourceResult, Resource,
    ResourceContents, ResourceTemplate, ServerCapabilities, ServerConfig,
};
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::streamable_http_server::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{
    schemars, tool, tool_handler, tool_router, ErrorData as McpError, RoleServer, ServerHandler,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::db::{self, AppState};
use crate::trusted_sync::{self, SyncRuntime};

use super::content::{
    self, BookContentCache, BookContentInput, BookContentOutput, BookTocOutput,
    SearchBookContentInput, SearchBookContentOutput,
};
use super::import::{BookImport, ImportBookInput};
use super::reading::{
    self, ExcerptSearchInput, ExcerptSearchOutput, ExcerptSummary, ReadingActivityInput,
    ReadingActivityOutput, ReadingProgressOutput, ReadingRecapOutput, ReadingSessionsInput,
    ReadingSessionsOutput, ReadingStatsInput, ReadingStatsOutput,
};
use super::sync::{
    self, SyncStatusOutput, TestSyncConnectionInput, TestSyncConnectionOutput, TriggerSyncOutput,
    UpdateSyncConfigInput,
};

const PLAN_TTL: Duration = Duration::from_secs(300);

#[derive(Clone)]
struct WritePlan {
    action: String,
    payload: serde_json::Value,
    expires_at: Instant,
    confirmation: Option<String>,
    applying: bool,
    outcome: Option<ApplyWriteOutput>,
    audited: bool,
}

#[derive(Clone)]
pub struct LeeefMcp {
    state: AppState,
    app: Option<AppHandle>,
    sync_runtime: SyncRuntime,
    content_cache: BookContentCache,
    plans: Arc<Mutex<HashMap<String, WritePlan>>>,
    #[allow(dead_code)]
    tool_router: ToolRouter<Self>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct HealthOutput {
    status: String,
    database_connected: bool,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct LibraryStatsOutput {
    books: i64,
    excerpts: i64,
    bookmarks: i64,
    pending_sync_operations: i64,
    reading_books: usize,
    finished_books: usize,
    unread_books: usize,
    total_reading_seconds: i64,
    reading_days: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookSummary {
    id: String,
    title: String,
    author: Option<String>,
    media_type: String,
    progress: f64,
    status: String,
}

#[derive(Serialize, schemars::JsonSchema)]
struct ListBooksOutput {
    books: Vec<BookSummary>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookDetails {
    id: String,
    sha256: String,
    title: String,
    author: Option<String>,
    description: Option<String>,
    media_type: String,
    rating: Option<f64>,
    progress: f64,
    status: String,
    available_locally: bool,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize, schemars::JsonSchema)]
struct BookOutput {
    book: BookDetails,
}

#[derive(Serialize, schemars::JsonSchema)]
struct SearchBooksOutput {
    books: Vec<BookDetails>,
}

#[derive(Serialize, schemars::JsonSchema)]
struct ExcerptsOutput {
    excerpts: Vec<ExcerptSummary>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookmarkSummary {
    id: String,
    book_id: String,
    locator: String,
    title: Option<String>,
    note: Option<String>,
    created_at: String,
}

#[derive(Serialize, schemars::JsonSchema)]
struct BookmarksOutput {
    bookmarks: Vec<BookmarkSummary>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookshelfSummary {
    id: String,
    parent_id: Option<String>,
    name: String,
    sort_order: i64,
    book_ids: Vec<String>,
}

#[derive(Serialize, schemars::JsonSchema)]
struct BookshelvesOutput {
    bookshelves: Vec<BookshelfSummary>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct QueryInput {
    query: Option<String>,
    book_id: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookIdInput {
    book_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ReadingRecapInput {
    /// Omit to recap the most recently saved reading position in the library.
    book_id: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateBookMetadataInput {
    book_id: String,
    title: String,
    author: Option<String>,
    description: Option<String>,
    rating: Option<f64>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MoveBookInput {
    book_id: String,
    bookshelf_id: String,
    sort_order: Option<i64>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
struct EntityIdInput {
    id: String,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreateExcerptInput {
    book_id: String,
    locator: String,
    quote: String,
    note: Option<String>,
    color: Option<String>,
    /// Optional original creation time (`YYYY-MM-DD`, RFC 3339, or Unix timestamp in seconds). Defaults to current time.
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateExcerptInput {
    excerpt_id: String,
    note: Option<String>,
    color: String,
    /// Optional creation time override (`YYYY-MM-DD`, RFC 3339, or Unix timestamp in seconds). Preserves existing time when omitted.
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreateBookmarkInput {
    book_id: String,
    locator: String,
    title: Option<String>,
    note: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateBookmarkInput {
    bookmark_id: String,
    title: Option<String>,
    note: Option<String>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct CreateBookshelfInput {
    name: String,
    parent_id: Option<String>,
    sort_order: Option<i64>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct RenameBookshelfInput {
    bookshelf_id: String,
    name: String,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct MoveBookshelfInput {
    bookshelf_id: String,
    parent_id: Option<String>,
    sort_order: Option<i64>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookshelfMembershipInput {
    bookshelf_id: String,
    book_id: String,
    sort_order: Option<i64>,
}

#[derive(Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct UpdateReadingProgressInput {
    book_id: String,
    locator: String,
    progress: f64,
    chapter_title: Option<String>,
    page: Option<i64>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ConfirmWriteInput {
    plan_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ApplyWriteInput {
    plan_id: String,
    confirmation_token: String,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct PlanWriteOutput {
    plan_id: String,
    summary: String,
    expires_at: String,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ConfirmWriteOutput {
    plan_id: String,
    confirmation_token: String,
}

#[derive(Clone, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ApplyWriteOutput {
    entity_id: String,
    operation_id: String,
    applied: bool,
}

fn err(message: impl Into<String>) -> McpError {
    McpError::invalid_params(message.into(), None)
}

fn token_eq(left: &str, right: &str) -> bool {
    if left.len() != right.len() {
        return false;
    }
    left.bytes()
        .zip(right.bytes())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b))
        == 0
}

fn matches_query(haystack: &str, query: &str) -> bool {
    query.trim().is_empty() || haystack.to_lowercase().contains(&query.to_lowercase())
}

impl LeeefMcp {
    pub fn new(state: AppState, app: Option<AppHandle>, sync_runtime: SyncRuntime) -> Self {
        Self {
            state,
            app,
            sync_runtime,
            content_cache: BookContentCache::default(),
            plans: Arc::new(Mutex::new(HashMap::new())),
            tool_router: Self::tool_router(),
        }
    }

    async fn resolve_local_book(&self, book_id: &str) -> Result<(db::Book, String), McpError> {
        let book = self.require_book(book_id)?;
        if book.is_available_locally {
            if let Some(path) = book
                .file_path
                .as_deref()
                .filter(|p| std::path::Path::new(p).is_file())
            {
                let path = path.to_owned();
                return Ok((book, path));
            }
        }
        let sync_status = self.sync_runtime.status(&self.state);
        if sync_status.configured && sync_status.paired {
            let downloaded = trusted_sync::download_book_optional_app(
                self.app.as_ref(),
                &self.state,
                &self.sync_runtime,
                &book.id,
            )
            .await
            .map_err(|reason| err(format!("book file is not available locally: {reason}")))?;
            if let Some(path) = downloaded
                .file_path
                .as_deref()
                .filter(|p| std::path::Path::new(p).is_file())
            {
                let path = path.to_owned();
                return Ok((downloaded, path));
            }
        }
        Err(err("book file is not available locally"))
    }

    fn book_details(book: &db::Book) -> BookDetails {
        BookDetails {
            id: book.id.clone(),
            sha256: book.sha256.clone(),
            title: book.title.clone(),
            author: book.author.clone(),
            description: book.description.clone(),
            media_type: book.media_type.clone(),
            rating: book.rating,
            progress: book.progress,
            status: reading::book_reading_status(book.progress).to_string(),
            available_locally: book.is_available_locally,
            created_at: book.created_at.clone(),
            updated_at: book.updated_at.clone(),
        }
    }

    fn require_book(&self, book_id: &str) -> Result<db::Book, McpError> {
        db::list_books(&self.state)
            .map_err(err)?
            .into_iter()
            .find(|book| book.id == book_id)
            .ok_or_else(|| err("book does not exist"))
    }

    fn queue_plan(
        &self,
        action: &str,
        payload: serde_json::Value,
        summary: String,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        let plan_id = format!("plan-{}", Uuid::new_v4());
        let expires_at = Instant::now() + PLAN_TTL;
        let mut plans = self.plans.lock().map_err(|e| err(e.to_string()))?;
        plans.retain(|_, plan| plan.applying || Instant::now() < plan.expires_at);
        plans.insert(
            plan_id.clone(),
            WritePlan {
                action: action.to_string(),
                payload,
                expires_at,
                confirmation: None,
                applying: false,
                outcome: None,
                audited: false,
            },
        );
        Ok(Json(PlanWriteOutput {
            plan_id,
            summary,
            expires_at: format!("{}s", PLAN_TTL.as_secs()),
        }))
    }

    fn apply_action(
        &self,
        action: &str,
        payload: &serde_json::Value,
    ) -> Result<(String, String), McpError> {
        match action {
            "import_book" => {
                let import: BookImport =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let id = import.apply(&self.state).map_err(err)?;
                Ok((id, Uuid::new_v4().to_string()))
            }
            "update_book_metadata" => {
                let input: UpdateBookMetadataInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::update_book(
                    &self.state,
                    &input.book_id,
                    Some(&input.title),
                    input.author.as_deref(),
                    input.rating,
                    input.description.as_deref(),
                )
                .map_err(err)?;
                Ok((input.book_id, Uuid::new_v4().to_string()))
            }
            "delete_book" => {
                let input: BookIdInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::delete_book(&self.state, &input.book_id).map_err(err)?;
                Ok((input.book_id, Uuid::new_v4().to_string()))
            }
            "create_excerpt" => {
                let input: CreateExcerptInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let color = input.color.clone().unwrap_or_else(|| "yellow".into());
                let id = db::upsert_excerpt_with_created_at(
                    &self.state,
                    &input.book_id,
                    &input.locator,
                    &input.quote,
                    input.note.as_deref(),
                    &color,
                    input.created_at.as_deref(),
                )
                .map_err(err)?;
                let _ = crate::excerpt_chapters::backfill_book_locators(
                    &self.state,
                    &input.book_id,
                    std::slice::from_ref(&input.locator),
                );
                crate::connectors::schedule_book(self.state.clone(), input.book_id);
                Ok((id, Uuid::new_v4().to_string()))
            }
            "update_excerpt" => {
                let input: UpdateExcerptInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let book_id = db::excerpt_book_id(&self.state, &input.excerpt_id).map_err(err)?;
                db::update_excerpt_with_created_at(
                    &self.state,
                    &input.excerpt_id,
                    None,
                    input.note.as_deref(),
                    &input.color,
                    input.created_at.as_deref(),
                )
                .map_err(err)?;
                crate::connectors::schedule_book(self.state.clone(), book_id);
                Ok((input.excerpt_id, Uuid::new_v4().to_string()))
            }
            "delete_excerpt" => {
                let input: EntityIdInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let book_id = db::excerpt_book_id(&self.state, &input.id).map_err(err)?;
                db::delete_excerpt(&self.state, &input.id).map_err(err)?;
                crate::connectors::schedule_book(self.state.clone(), book_id);
                Ok((input.id, Uuid::new_v4().to_string()))
            }
            "create_bookmark" => {
                let input: CreateBookmarkInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let id = db::add_bookmark(
                    &self.state,
                    &input.book_id,
                    &input.locator,
                    input.title.as_deref(),
                    input.note.as_deref(),
                )
                .map_err(err)?;
                Ok((id, Uuid::new_v4().to_string()))
            }
            "update_bookmark" => {
                let input: UpdateBookmarkInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::update_bookmark(
                    &self.state,
                    &input.bookmark_id,
                    input.title.as_deref(),
                    input.note.as_deref(),
                )
                .map_err(err)?;
                Ok((input.bookmark_id, Uuid::new_v4().to_string()))
            }
            "delete_bookmark" => {
                let input: EntityIdInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::delete_bookmark(&self.state, &input.id).map_err(err)?;
                Ok((input.id, Uuid::new_v4().to_string()))
            }
            "create_bookshelf" => {
                let input: CreateBookshelfInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let id = db::create_shelf(
                    &self.state,
                    &input.name,
                    input.parent_id.as_deref(),
                    input.sort_order.unwrap_or(0),
                )
                .map_err(err)?;
                Ok((id, Uuid::new_v4().to_string()))
            }
            "rename_bookshelf" => {
                let input: RenameBookshelfInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::rename_shelf(&self.state, &input.bookshelf_id, &input.name).map_err(err)?;
                Ok((input.bookshelf_id, Uuid::new_v4().to_string()))
            }
            "move_bookshelf" => {
                let input: MoveBookshelfInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::move_shelf(
                    &self.state,
                    &input.bookshelf_id,
                    input.parent_id.as_deref(),
                    input.sort_order.unwrap_or(0),
                )
                .map_err(err)?;
                Ok((input.bookshelf_id, Uuid::new_v4().to_string()))
            }
            "delete_bookshelf" => {
                let input: EntityIdInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::delete_shelf(&self.state, &input.id).map_err(err)?;
                Ok((input.id, Uuid::new_v4().to_string()))
            }
            "add_book_to_bookshelf" => {
                let input: BookshelfMembershipInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::add_book_to_shelf(
                    &self.state,
                    &input.bookshelf_id,
                    &input.book_id,
                    input.sort_order.unwrap_or(0),
                )
                .map_err(err)?;
                Ok((
                    format!("{}--{}", input.bookshelf_id, input.book_id),
                    Uuid::new_v4().to_string(),
                ))
            }
            "remove_book_from_bookshelf" => {
                let input: BookshelfMembershipInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::remove_book_from_shelf(&self.state, &input.bookshelf_id, &input.book_id)
                    .map_err(err)?;
                Ok((
                    format!("{}--{}", input.bookshelf_id, input.book_id),
                    Uuid::new_v4().to_string(),
                ))
            }
            "move_book" => {
                let input: MoveBookInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::move_book_to_shelf(
                    &self.state,
                    &input.book_id,
                    &input.bookshelf_id,
                    input.sort_order.unwrap_or(0),
                )
                .map_err(err)?;
                Ok((
                    format!("{}--{}", input.bookshelf_id, input.book_id),
                    Uuid::new_v4().to_string(),
                ))
            }
            "update_reading_progress" => {
                let input: UpdateReadingProgressInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                db::save_progress(
                    &self.state,
                    &input.book_id,
                    &input.locator,
                    input.progress,
                    input.chapter_title.as_deref(),
                    input.page,
                )
                .map_err(err)?;
                Ok((input.book_id, Uuid::new_v4().to_string()))
            }
            "update_sync_config" => {
                let input: UpdateSyncConfigInput =
                    serde_json::from_value(payload.clone()).map_err(|e| err(e.to_string()))?;
                let current = trusted_sync::load_settings_object(&self.state).map_err(err)?;
                let next = sync::merge_sync_settings(&current, &input).map_err(err)?;
                trusted_sync::save_settings(&self.state, serde_json::Value::Object(next))
                    .map_err(err)?;
                self.sync_runtime.trigger();
                if let Some(app) = &self.app {
                    let _ = app.emit("settings-synced", ());
                    let _ = app.emit("settings-sync-status", self.sync_runtime.status(&self.state));
                }
                Ok(("sync-config".into(), Uuid::new_v4().to_string()))
            }
            other => Err(err(format!("unsupported write action {other}"))),
        }
    }
}

#[tool_router]
impl LeeefMcp {
    #[tool(description = "Check whether the Leeef MCP server and database bridge are healthy.")]
    fn health(&self) -> Result<Json<HealthOutput>, McpError> {
        let connected = db::library_stats(&self.state).is_ok();
        Ok(Json(HealthOutput {
            status: "ok".into(),
            database_connected: connected,
        }))
    }

    #[tool(
        description = "Return non-deleted library counts, reading status breakdown (reading, finished, unread), cumulative reading seconds/days, and pending sync operation count."
    )]
    fn library_stats(&self) -> Result<Json<LibraryStatsOutput>, McpError> {
        let stats = db::library_stats(&self.state).map_err(err)?;
        let snapshot = reading::library_reading_snapshot(&self.state).map_err(err)?;
        Ok(Json(LibraryStatsOutput {
            books: stats.books,
            excerpts: stats.excerpts,
            bookmarks: stats.bookmarks,
            pending_sync_operations: stats.pending_sync_operations,
            reading_books: snapshot.reading_books,
            finished_books: snapshot.finished_books,
            unread_books: snapshot.unread_books,
            total_reading_seconds: snapshot.total_reading_seconds,
            reading_days: snapshot.reading_days,
        }))
    }

    #[tool(description = "List the visible books in the Leeef library with current reading progress and status.")]
    fn list_books(&self) -> Result<Json<ListBooksOutput>, McpError> {
        let books = db::list_books(&self.state)
            .map_err(err)?
            .into_iter()
            .map(|book| {
                let status = reading::book_reading_status(book.progress).to_string();
                BookSummary {
                    id: book.id,
                    title: book.title,
                    author: book.author,
                    media_type: book.media_type,
                    progress: book.progress,
                    status,
                }
            })
            .collect();
        Ok(Json(ListBooksOutput { books }))
    }

    #[tool(description = "Search visible books by title, author, or description.")]
    fn search_books(
        &self,
        Parameters(input): Parameters<QueryInput>,
    ) -> Result<Json<SearchBooksOutput>, McpError> {
        let query = input.query.unwrap_or_default();
        let books = db::list_books(&self.state)
            .map_err(err)?
            .into_iter()
            .filter(|book| {
                matches_query(
                    &format!(
                        "{} {} {}",
                        book.title,
                        book.author.clone().unwrap_or_default(),
                        book.description.clone().unwrap_or_default()
                    ),
                    &query,
                )
            })
            .map(|book| Self::book_details(&book))
            .collect();
        Ok(Json(SearchBooksOutput { books }))
    }

    #[tool(description = "Get complete metadata for one visible book.")]
    fn get_book(
        &self,
        Parameters(input): Parameters<BookIdInput>,
    ) -> Result<Json<BookOutput>, McpError> {
        let book = self.require_book(&input.book_id)?;
        Ok(Json(BookOutput {
            book: Self::book_details(&book),
        }))
    }

    #[tool(
        description = "Get the table of contents, chapter/section list (with character counts and PDF page ranges), total length, and current reading chapter for a book. Supports EPUB, TXT, FB2, PDF, MOBI, AZW3/AZW and downloads cloud-synced books on demand. Call this before get_book_content to navigate long books."
    )]
    async fn get_book_toc(
        &self,
        Parameters(input): Parameters<BookIdInput>,
    ) -> Result<Json<BookTocOutput>, McpError> {
        let (book, path) = self.resolve_local_book(&input.book_id).await?;
        let progress = db::find_reading_progress(&self.state, &book.id).map_err(err)?;
        let cache = self.content_cache.clone();
        tokio::task::spawn_blocking(move || {
            let parsed = cache.load(&path, &book.media_type)?;
            Ok::<BookTocOutput, String>(parsed.toc_output(&book, progress.as_ref()))
        })
        .await
        .map_err(|e| err(e.to_string()))?
        .map(Json)
        .map_err(err)
    }

    #[tool(
        description = "Read readable text from a book (supports EPUB, TXT, FB2, PDF, MOBI, AZW3/AZW; downloads cloud-synced books on demand). For long books, call get_book_toc first and pass chapterIndex (or startPage/endPage for PDF) plus offset/limit to paginate cleanly without exceeding context limits."
    )]
    async fn get_book_content(
        &self,
        Parameters(input): Parameters<BookContentInput>,
    ) -> Result<Json<BookContentOutput>, McpError> {
        let (book, path) = self.resolve_local_book(&input.book_id).await?;
        let cache = self.content_cache.clone();
        tokio::task::spawn_blocking(move || {
            let parsed = cache.load(&path, &book.media_type)?;
            parsed.read_content(&book, &input)
        })
        .await
        .map_err(|e| err(e.to_string()))?
        .map(Json)
        .map_err(err)
    }

    #[tool(
        description = "Search inside the full text of one book (or across all locally available books when bookId is omitted) for one or more keywords. Returns matching chapters, PDF page numbers, character offsets, and surrounding context snippets so you can jump directly to passages with get_book_content. Paginated."
    )]
    async fn search_book_content(
        &self,
        Parameters(input): Parameters<SearchBookContentInput>,
    ) -> Result<Json<SearchBookContentOutput>, McpError> {
        let books = if let Some(book_id) = input.book_id.as_deref() {
            let (book, _) = self.resolve_local_book(book_id).await?;
            vec![book]
        } else {
            db::list_books(&self.state).map_err(err)?
        };
        let cache = self.content_cache.clone();
        tokio::task::spawn_blocking(move || content::search_books(&cache, &books, &input))
            .await
            .map_err(|e| err(e.to_string()))?
            .map(Json)
            .map_err(err)
    }

    #[tool(description = "List visible excerpts, optionally for one book.")]
    fn list_excerpts(
        &self,
        Parameters(input): Parameters<QueryInput>,
    ) -> Result<Json<ExcerptsOutput>, McpError> {
        Ok(Json(ExcerptsOutput {
            excerpts: reading::list_excerpts(&self.state, input.book_id.as_deref()).map_err(err)?,
        }))
    }

    #[tool(
        description = "Find highlights across books by matching original quotes or reader notes. Return book, chapter when known, and a desktop link to preview the original location without moving the reading position. Paginated."
    )]
    fn search_excerpts(
        &self,
        Parameters(input): Parameters<ExcerptSearchInput>,
    ) -> Result<Json<ExcerptSearchOutput>, McpError> {
        reading::search_excerpts(&self.state, input)
            .map(Json)
            .map_err(err)
    }

    #[tool(description = "List visible bookmarks, optionally for one book.")]
    fn list_bookmarks(
        &self,
        Parameters(input): Parameters<QueryInput>,
    ) -> Result<Json<BookmarksOutput>, McpError> {
        let bookmarks = db::list_bookmarks(&self.state, input.book_id.as_deref())
            .map_err(err)?
            .into_iter()
            .map(|item| BookmarkSummary {
                id: item.id,
                book_id: item.book_id,
                locator: item.locator,
                title: item.title,
                note: item.note,
                created_at: item.created_at,
            })
            .collect();
        Ok(Json(BookmarksOutput { bookmarks }))
    }

    #[tool(description = "List the bookshelf hierarchy and book membership.")]
    fn list_bookshelves(&self) -> Result<Json<BookshelvesOutput>, McpError> {
        Ok(Json(BookshelvesOutput {
            bookshelves: self.bookshelf_summaries()?,
        }))
    }

    #[tool(description = "Get current reading progress for a book.")]
    fn get_reading_progress(
        &self,
        Parameters(input): Parameters<BookIdInput>,
    ) -> Result<Json<ReadingProgressOutput>, McpError> {
        let book = self.require_book(&input.book_id)?;
        let progress = db::get_reading_progress(&self.state, &book.id).map_err(err)?;
        Ok(Json(ReadingProgressOutput::new(progress, &book)))
    }

    #[tool(
        description = "Recap where the reader last stopped. Include nearby saved highlights and, when resolvable, a short EPUB passage bounded by the saved position. Use this for spoiler-aware recaps instead of fetching the whole book. The resume URL opens the latest saved location."
    )]
    async fn get_reading_recap(
        &self,
        Parameters(input): Parameters<ReadingRecapInput>,
    ) -> Result<Json<ReadingRecapOutput>, McpError> {
        let state = self.state.clone();
        tokio::task::spawn_blocking(move || reading::recap(&state, input.book_id.as_deref()))
            .await
            .map_err(|error| err(error.to_string()))?
            .map(Json)
            .map_err(err)
    }

    #[tool(
        description = "Summarize reading sessions, reading time, active days, daily breakdown, highlights and notes by book for an explicit date range. For a weekly recap, use the reader's timezone to set the start and end of the week. Totals cover the full period, including books on later pages."
    )]
    fn get_reading_activity(
        &self,
        Parameters(input): Parameters<ReadingActivityInput>,
    ) -> Result<Json<ReadingActivityOutput>, McpError> {
        reading::activity(&self.state, input).map(Json).map_err(err)
    }

    #[tool(
        description = "Get comprehensive reading statistics: library completion breakdown, cumulative or date-scoped reading totals, current and longest reading streaks, weekday and hourly reading habits, daily breakdown (heatmap/trend data), and top books by reading time. All parameters are optional."
    )]
    fn get_reading_stats(
        &self,
        Parameters(input): Parameters<ReadingStatsInput>,
    ) -> Result<Json<ReadingStatsOutput>, McpError> {
        reading::stats(&self.state, input).map(Json).map_err(err)
    }

    #[tool(
        description = "List individual reading sessions ordered newest first, optionally filtered by bookId and/or RFC 3339 date range [from, to). Paginated."
    )]
    fn list_reading_sessions(
        &self,
        Parameters(input): Parameters<ReadingSessionsInput>,
    ) -> Result<Json<ReadingSessionsOutput>, McpError> {
        reading::list_sessions(&self.state, input)
            .map(Json)
            .map_err(err)
    }

    #[tool(
        description = "Plan importing a local ebook into Leeef Reader. EPUB imports read the embedded title, author, and cover when available. Review the source and metadata, then call confirm_write and apply_write. On success, apply_write returns the book ID as entityId."
    )]
    async fn import_book(
        &self,
        Parameters(input): Parameters<ImportBookInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        let (import, summary) = tokio::task::spawn_blocking(move || BookImport::prepare(input))
            .await
            .map_err(|e| err(e.to_string()))?
            .map_err(err)?;
        self.queue_plan(
            "import_book",
            serde_json::to_value(import).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan a title, author, description, or rating update. Returns a plan that requires confirm_write and apply_write."
    )]
    fn update_book_metadata(
        &self,
        Parameters(input): Parameters<UpdateBookMetadataInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.title.trim().is_empty() {
            return Err(err("bookId and title are required"));
        }
        if let Some(rating) = input.rating {
            if !(0.0..=5.0).contains(&rating) {
                return Err(err("rating must be between 0 and 5"));
            }
        }
        self.require_book(&input.book_id)?;
        let summary = format!("update_book_metadata {}", input.book_id);
        self.queue_plan(
            "update_book_metadata",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan moving a book into a bookshelf. Returns a plan that requires confirm_write and apply_write."
    )]
    fn move_book(
        &self,
        Parameters(input): Parameters<MoveBookInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.bookshelf_id.is_empty() {
            return Err(err("bookId and bookshelfId are required"));
        }
        let summary = format!("move_book {}", input.book_id);
        self.queue_plan(
            "move_book",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan a soft deletion of a book. Returns a plan that requires confirm_write and apply_write."
    )]
    fn delete_book(
        &self,
        Parameters(input): Parameters<BookIdInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() {
            return Err(err("bookId is required"));
        }
        let summary = format!("delete_book {}", input.book_id);
        self.queue_plan(
            "delete_book",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan creating an excerpt. Supports optional createdAt (YYYY-MM-DD, RFC 3339, or Unix seconds) to preserve historical dates. Returns a plan that requires confirm_write and apply_write."
    )]
    fn create_excerpt(
        &self,
        Parameters(mut input): Parameters<CreateExcerptInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.locator.is_empty() || input.quote.trim().is_empty() {
            return Err(err("bookId, locator, and quote are required"));
        }
        self.require_book(&input.book_id)?;
        input.created_at =
            db::normalize_created_at(input.created_at.as_deref()).map_err(err)?;
        if input.color.as_ref().map(|c| c.is_empty()).unwrap_or(true) {
            input.color = Some("yellow".into());
        }
        let summary = format!("create_excerpt {}", input.book_id);
        self.queue_plan(
            "create_excerpt",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan updating an excerpt note, color, and optional createdAt (YYYY-MM-DD, RFC 3339, or Unix seconds). Returns a plan that requires confirm_write and apply_write."
    )]
    fn update_excerpt(
        &self,
        Parameters(mut input): Parameters<UpdateExcerptInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.excerpt_id.is_empty() || input.color.is_empty() {
            return Err(err("excerptId and color are required"));
        }
        input.created_at =
            db::normalize_created_at(input.created_at.as_deref()).map_err(err)?;
        let summary = format!("update_excerpt {}", input.excerpt_id);
        self.queue_plan(
            "update_excerpt",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan deleting an excerpt. Returns a plan that requires confirm_write and apply_write."
    )]
    fn delete_excerpt(
        &self,
        Parameters(input): Parameters<EntityIdInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.id.is_empty() {
            return Err(err("id is required"));
        }
        let summary = format!("delete_excerpt {}", input.id);
        self.queue_plan(
            "delete_excerpt",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan creating a bookmark. Returns a plan that requires confirm_write and apply_write."
    )]
    fn create_bookmark(
        &self,
        Parameters(input): Parameters<CreateBookmarkInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.locator.is_empty() {
            return Err(err("bookId and locator are required"));
        }
        let summary = format!("create_bookmark {}", input.book_id);
        self.queue_plan(
            "create_bookmark",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan updating a bookmark. Returns a plan that requires confirm_write and apply_write."
    )]
    fn update_bookmark(
        &self,
        Parameters(input): Parameters<UpdateBookmarkInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.bookmark_id.is_empty() {
            return Err(err("bookmarkId is required"));
        }
        let summary = format!("update_bookmark {}", input.bookmark_id);
        self.queue_plan(
            "update_bookmark",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan deleting a bookmark. Returns a plan that requires confirm_write and apply_write."
    )]
    fn delete_bookmark(
        &self,
        Parameters(input): Parameters<EntityIdInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.id.is_empty() {
            return Err(err("id is required"));
        }
        let summary = format!("delete_bookmark {}", input.id);
        self.queue_plan(
            "delete_bookmark",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Plan creating a bookshelf. Returns a plan that requires confirm_write and apply_write."
    )]
    fn create_bookshelf(
        &self,
        Parameters(input): Parameters<CreateBookshelfInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.name.trim().is_empty() {
            return Err(err("name is required"));
        }
        self.queue_plan(
            "create_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("create_bookshelf {}", input.name),
        )
    }

    #[tool(
        description = "Plan renaming a bookshelf. Returns a plan that requires confirm_write and apply_write."
    )]
    fn rename_bookshelf(
        &self,
        Parameters(input): Parameters<RenameBookshelfInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.bookshelf_id.is_empty() || input.name.trim().is_empty() {
            return Err(err("bookshelfId and name are required"));
        }
        self.queue_plan(
            "rename_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("rename_bookshelf {}", input.bookshelf_id),
        )
    }

    #[tool(
        description = "Plan changing a bookshelf parent and order. Returns a plan that requires confirm_write and apply_write."
    )]
    fn move_bookshelf(
        &self,
        Parameters(input): Parameters<MoveBookshelfInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.bookshelf_id.is_empty() {
            return Err(err("bookshelfId is required"));
        }
        if input.parent_id.as_deref() == Some(input.bookshelf_id.as_str()) {
            return Err(err("a bookshelf cannot contain itself"));
        }
        self.queue_plan(
            "move_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("move_bookshelf {}", input.bookshelf_id),
        )
    }

    #[tool(
        description = "Plan deleting a bookshelf while preserving its books. Returns a plan that requires confirm_write and apply_write."
    )]
    fn delete_bookshelf(
        &self,
        Parameters(input): Parameters<EntityIdInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.id.is_empty() {
            return Err(err("id is required"));
        }
        self.queue_plan(
            "delete_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("delete_bookshelf {}", input.id),
        )
    }

    #[tool(
        description = "Plan adding a book to a bookshelf. Returns a plan that requires confirm_write and apply_write."
    )]
    fn add_book_to_bookshelf(
        &self,
        Parameters(input): Parameters<BookshelfMembershipInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.bookshelf_id.is_empty() {
            return Err(err("bookId and bookshelfId are required"));
        }
        self.queue_plan(
            "add_book_to_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("add_book_to_bookshelf {}", input.book_id),
        )
    }

    #[tool(
        description = "Plan removing a book from a bookshelf. Returns a plan that requires confirm_write and apply_write."
    )]
    fn remove_book_from_bookshelf(
        &self,
        Parameters(input): Parameters<BookshelfMembershipInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty() || input.bookshelf_id.is_empty() {
            return Err(err("bookId and bookshelfId are required"));
        }
        self.queue_plan(
            "remove_book_from_bookshelf",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("remove_book_from_bookshelf {}", input.book_id),
        )
    }

    #[tool(
        description = "Plan updating the current reading location. Returns a plan that requires confirm_write and apply_write."
    )]
    fn update_reading_progress(
        &self,
        Parameters(input): Parameters<UpdateReadingProgressInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        if input.book_id.is_empty()
            || input.locator.is_empty()
            || !(0.0..=1.0).contains(&input.progress)
        {
            return Err(err(
                "bookId and locator are required; progress must be between 0 and 1",
            ));
        }
        self.queue_plan(
            "update_reading_progress",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            format!("update_reading_progress {}", input.book_id),
        )
    }

    #[tool(
        description = "Read multi-device sync status, paired devices, and redacted sync storage configuration (credentials are never returned)."
    )]
    fn get_sync_status(&self) -> Result<Json<SyncStatusOutput>, McpError> {
        sync::status_output(&self.state, &self.sync_runtime)
            .map(Json)
            .map_err(err)
    }

    #[tool(
        description = "Test read/write connectivity to an S3-compatible (e.g. Cloudflare R2, AWS S3, MinIO) or WebDAV sync backend without saving settings. Omit all arguments to test the currently saved backend."
    )]
    async fn test_sync_connection(
        &self,
        Parameters(input): Parameters<TestSyncConnectionInput>,
    ) -> Result<Json<TestSyncConnectionOutput>, McpError> {
        let settings = sync::resolve_test_settings(&self.state, &input).map_err(err)?;
        let result = trusted_sync::test_backend_connection(&settings)
            .await
            .map_err(err)?;
        Ok(Json(result.into()))
    }

    #[tool(
        description = "Plan updating multi-device sync configuration (S3-compatible storage or WebDAV backend, library sync scope, auto-sync). Preserves unrelated settings and redacts credentials from summaries and audit logs. Returns a plan that requires confirm_write and apply_write."
    )]
    fn update_sync_config(
        &self,
        Parameters(input): Parameters<UpdateSyncConfigInput>,
    ) -> Result<Json<PlanWriteOutput>, McpError> {
        let current = trusted_sync::load_settings_object(&self.state).map_err(err)?;
        let next = sync::merge_sync_settings(&current, &input).map_err(err)?;
        let summary = sync::plan_summary(&current, &next, &input);
        self.queue_plan(
            "update_sync_config",
            serde_json::to_value(&input).map_err(|e| err(e.to_string()))?,
            summary,
        )
    }

    #[tool(
        description = "Run an immediate multi-device sync round using the configured cloud backend and return the updated sync status."
    )]
    async fn trigger_sync(&self) -> Result<Json<TriggerSyncOutput>, McpError> {
        let current = self.sync_runtime.status(&self.state);
        if !current.configured {
            return Err(err(
                "sync backend is not configured; call update_sync_config first",
            ));
        }
        if !current.paired {
            let status = sync::status_output(&self.state, &self.sync_runtime).map_err(err)?;
            return Ok(Json(TriggerSyncOutput {
                ok: false,
                triggered: false,
                message: "Cloud sync backend is configured, but no E2EE sync space exists yet. Open Settings -> Sync in Leeef Reader to pair another device or export a recovery package first."
                    .into(),
                status,
            }));
        }
        match trusted_sync::sync_now_optional_app(
            self.app.as_ref(),
            &self.state,
            &self.sync_runtime,
        )
        .await
        {
            Ok(_) => {
                let status = sync::status_output(&self.state, &self.sync_runtime).map_err(err)?;
                Ok(Json(TriggerSyncOutput {
                    ok: true,
                    triggered: true,
                    message: "Sync completed.".into(),
                    status,
                }))
            }
            Err(error) => {
                let status = sync::status_output(&self.state, &self.sync_runtime).map_err(err)?;
                Ok(Json(TriggerSyncOutput {
                    ok: false,
                    triggered: true,
                    message: error,
                    status,
                }))
            }
        }
    }

    #[tool(
        description = "Confirm a previously reviewed write plan and receive a one-time apply token."
    )]
    fn confirm_write(
        &self,
        Parameters(input): Parameters<ConfirmWriteInput>,
    ) -> Result<Json<ConfirmWriteOutput>, McpError> {
        let mut plans = self.plans.lock().map_err(|e| err(e.to_string()))?;
        let plan = plans
            .get_mut(&input.plan_id)
            .filter(|plan| Instant::now() < plan.expires_at)
            .ok_or_else(|| err("write plan is missing or expired"))?;
        let token = format!("confirm-{}", Uuid::new_v4());
        plan.confirmation = Some(token.clone());
        Ok(Json(ConfirmWriteOutput {
            plan_id: input.plan_id,
            confirmation_token: token,
        }))
    }

    #[tool(
        description = "Apply a confirmed one-time write plan, including sync operation and audit event."
    )]
    async fn apply_write(
        &self,
        Parameters(input): Parameters<ApplyWriteInput>,
    ) -> Result<Json<ApplyWriteOutput>, McpError> {
        let server = self.clone();
        tokio::task::spawn_blocking(move || server.apply_plan(input))
            .await
            .map_err(|e| err(e.to_string()))?
    }
}

impl LeeefMcp {
    fn apply_plan(&self, input: ApplyWriteInput) -> Result<Json<ApplyWriteOutput>, McpError> {
        let (action, payload, previous_outcome) = {
            let mut plans = self.plans.lock().map_err(|e| err(e.to_string()))?;
            let plan = plans
                .get_mut(&input.plan_id)
                .filter(|plan| Instant::now() < plan.expires_at)
                .ok_or_else(|| err("write plan is missing or expired"))?;
            if plan
                .confirmation
                .as_ref()
                .map(|token| token_eq(token, &input.confirmation_token))
                != Some(true)
            {
                return Err(err("write plan was not confirmed"));
            }
            if plan.applying {
                return Err(err(
                    "write plan is already being applied; retry the same plan",
                ));
            }
            if let Some(outcome) = plan.outcome.as_ref().filter(|_| plan.audited) {
                return Ok(Json(outcome.clone()));
            }
            plan.applying = true;
            (
                plan.action.clone(),
                plan.payload.clone(),
                plan.outcome.clone(),
            )
        };

        let outcome = match previous_outcome {
            Some(outcome) => Ok(outcome),
            None => self
                .apply_action(&action, &payload)
                .map(|(entity_id, operation_id)| {
                    if action == "import_book" {
                        if let Some(app) = &self.app {
                            let _ = app.emit("library-synced", ());
                        }
                    }
                    ApplyWriteOutput {
                        entity_id,
                        operation_id,
                        applied: true,
                    }
                }),
        };
        let audit_payload = if action == "update_sync_config" {
            sync::redact_audit_payload(&payload)
        } else {
            payload.clone()
        };
        let audit = outcome.as_ref().ok().map(|outcome| {
            db::audit(
                &self.state,
                &action,
                &json!({"planId": input.plan_id, "entityId": outcome.entity_id, "payload": audit_payload}),
                "applied",
            )
            .map_err(err)
        });

        let mut plans = self.plans.lock().map_err(|e| err(e.to_string()))?;
        if let Some(plan) = plans.get_mut(&input.plan_id) {
            plan.applying = false;
            plan.outcome = outcome.as_ref().ok().cloned();
            plan.audited = matches!(&audit, Some(Ok(())));
        }
        audit.transpose()?;
        outcome.map(Json)
    }

    fn bookshelf_summaries(&self) -> Result<Vec<BookshelfSummary>, McpError> {
        db::list_shelves(&self.state)
            .map_err(err)?
            .into_iter()
            .map(|shelf| {
                Ok(BookshelfSummary {
                    book_ids: db::shelf_book_ids(&self.state, &shelf.id).map_err(err)?,
                    id: shelf.id,
                    parent_id: shelf.parent_id,
                    name: shelf.name,
                    sort_order: shelf.sort_order,
                })
            })
            .collect()
    }

    fn json_resource(uri: &str, value: impl Serialize) -> Result<ReadResourceResponse, McpError> {
        let text = serde_json::to_string_pretty(&value).map_err(|e| err(e.to_string()))?;
        Ok(ReadResourceResult::new(vec![ResourceContents::text(text, uri.to_string())]).into())
    }
}

#[tool_handler]
impl ServerHandler for LeeefMcp {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_resources()
                .build(),
        )
        .with_server_info(Implementation::new("leeef", env!("CARGO_PKG_VERSION")))
        .with_protocol_version(ProtocolVersion::V_2024_11_05)
        .with_instructions(
            "Leeef library MCP. Read tools query the same SQLite database as the reader. For reading book content, call get_book_toc first to inspect chapters, character counts, PDF page ranges, and current reading position, then use get_book_content with chapterIndex (or startPage/endPage for PDF) and offset/limit to paginate, or use search_book_content to locate passages in one book or across the library. Cite the book, chapter when known, and openUrl when quoting highlights. Use get_reading_recap for the latest saved position, get_reading_stats for overall reading statistics, streaks, habits, and daily trends, get_reading_activity for date-scoped reviews with excerpts, and list_reading_sessions for raw session history. Use get_sync_status, test_sync_connection, update_sync_config, and trigger_sync to inspect, test, configure, and run multi-device S3/WebDAV sync (credentials are write-only and never returned). Write tools return a plan that must be confirmed and applied.",
        )
    }

    async fn list_resources(
        &self,
        _request: Option<PaginatedRequestParams>,
        _: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ListResourcesResult, McpError> {
        Ok(ListResourcesResult {
            resources: vec![
                Resource::new("leeef://library", "Leeef library"),
                Resource::new("leeef://stats", "Leeef reading statistics"),
                Resource::new("leeef://sync", "Leeef sync configuration and status"),
            ],
            ..Default::default()
        })
    }

    async fn list_resource_templates(
        &self,
        _request: Option<PaginatedRequestParams>,
        _: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ListResourceTemplatesResult, McpError> {
        let templates = [
            ("Book metadata", "leeef://books/{bookId}"),
            ("Book table of contents", "leeef://books/{bookId}/toc"),
            ("Book chapter content", "leeef://books/{bookId}/chapters/{chapterIndex}"),
            ("Book content", "leeef://books/{bookId}/content"),
            ("Book excerpts", "leeef://books/{bookId}/excerpts"),
            ("Book bookmarks", "leeef://books/{bookId}/bookmarks"),
            ("Bookshelf", "leeef://bookshelves/{bookshelfId}"),
        ]
        .into_iter()
        .map(|(name, uri)| ResourceTemplate::new(uri, name))
        .collect();
        Ok(ListResourceTemplatesResult {
            resource_templates: templates,
            ..Default::default()
        })
    }

    async fn read_resource(
        &self,
        request: ReadResourceRequestParams,
        _: rmcp::service::RequestContext<RoleServer>,
    ) -> Result<ReadResourceResponse, McpError> {
        let uri = request.uri;
        let path = uri
            .strip_prefix("leeef://")
            .ok_or_else(|| err("invalid Leeef resource URI"))?;
        let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
        match parts.as_slice() {
            ["library"] => {
                let books = db::list_books(&self.state)
                    .map_err(err)?
                    .iter()
                    .map(Self::book_details)
                    .collect::<Vec<_>>();
                Self::json_resource(&uri, SearchBooksOutput { books })
            }
            ["stats"] => {
                let output = reading::stats(&self.state, ReadingStatsInput::default())
                    .map_err(err)?;
                Self::json_resource(&uri, output)
            }
            ["sync"] => {
                let output = sync::status_output(&self.state, &self.sync_runtime).map_err(err)?;
                Self::json_resource(&uri, output)
            }
            ["books", book_id] => {
                let book = self.require_book(book_id)?;
                Self::json_resource(&uri, Self::book_details(&book))
            }
            ["books", book_id, "toc"] => {
                let (book, path) = self.resolve_local_book(book_id).await?;
                let progress = db::find_reading_progress(&self.state, &book.id).map_err(err)?;
                let cache = self.content_cache.clone();
                let toc = tokio::task::spawn_blocking(move || {
                    let parsed = cache.load(&path, &book.media_type)?;
                    Ok::<BookTocOutput, String>(parsed.toc_output(&book, progress.as_ref()))
                })
                .await
                .map_err(|e| err(e.to_string()))?
                .map_err(err)?;
                Self::json_resource(&uri, toc)
            }
            ["books", book_id, "chapters", chapter_index] => {
                let index: usize = chapter_index
                    .parse()
                    .map_err(|_| err("chapterIndex must be a non-negative integer"))?;
                let (book, path) = self.resolve_local_book(book_id).await?;
                let cache = self.content_cache.clone();
                let content = tokio::task::spawn_blocking(move || {
                    let parsed = cache.load(&path, &book.media_type)?;
                    parsed.read_chapter_full(index)
                })
                .await
                .map_err(|e| err(e.to_string()))?
                .map_err(err)?;
                Ok(ReadResourceResult::new(vec![ResourceContents::text(content, uri)]).into())
            }
            ["books", book_id, "content"] => {
                let (book, path) = self.resolve_local_book(book_id).await?;
                let cache = self.content_cache.clone();
                let content = tokio::task::spawn_blocking(move || {
                    let parsed = cache.load(&path, &book.media_type)?;
                    parsed.full_text()
                })
                .await
                .map_err(|e| err(e.to_string()))?
                .map_err(err)?;
                Ok(ReadResourceResult::new(vec![ResourceContents::text(content, uri)]).into())
            }
            ["books", book_id, "excerpts"] => Self::json_resource(
                &uri,
                ExcerptsOutput {
                    excerpts: reading::list_excerpts(&self.state, Some(book_id)).map_err(err)?,
                },
            ),
            ["books", book_id, "bookmarks"] => {
                let bookmarks = db::list_bookmarks(&self.state, Some(book_id))
                    .map_err(err)?
                    .into_iter()
                    .map(|item| BookmarkSummary {
                        id: item.id,
                        book_id: item.book_id,
                        locator: item.locator,
                        title: item.title,
                        note: item.note,
                        created_at: item.created_at,
                    })
                    .collect();
                Self::json_resource(&uri, BookmarksOutput { bookmarks })
            }
            ["bookshelves", shelf_id] => {
                let shelf = self
                    .bookshelf_summaries()?
                    .into_iter()
                    .find(|item| item.id == *shelf_id)
                    .ok_or_else(|| err("bookshelf does not exist"))?;
                Self::json_resource(&uri, shelf)
            }
            _ => Err(err(format!("unknown Leeef resource {uri}"))),
        }
    }
}

#[derive(Clone)]
struct Auth {
    token: String,
    bound_ip: std::net::IpAddr,
    cancel: CancellationToken,
}

async fn require_bearer(State(auth): State<Auth>, request: Request, next: Next) -> Response {
    if auth.cancel.is_cancelled() {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    }
    if let Err(reason) =
        super::network::validate_http_request_headers(request.headers(), request.uri(), auth.bound_ip)
    {
        return (StatusCode::FORBIDDEN, reason).into_response();
    }
    let provided = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let want = format!("Bearer {}", auth.token);
    if !token_eq(provided, &want) {
        let mut response = (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
        response
            .headers_mut()
            .insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
        return response;
    }
    next.run(request).await
}

pub async fn bind_ip(ip: std::net::IpAddr, port: u16) -> Result<tokio::net::TcpListener, String> {
    let addr = std::net::SocketAddr::new(ip, port);
    tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| format!("{addr}: {e}"))
}

#[cfg(test)]
pub async fn bind(port: u16) -> Result<tokio::net::TcpListener, String> {
    bind_ip(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST), port).await
}

pub fn serve(
    listener: tokio::net::TcpListener,
    state: AppState,
    token: String,
    cancel: CancellationToken,
    app: Option<AppHandle>,
    sync_runtime: SyncRuntime,
) -> tokio::sync::watch::Receiver<bool> {
    let bound_ip = listener
        .local_addr()
        .map(|addr| addr.ip())
        .unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST));
    let mcp = LeeefMcp::new(state, app, sync_runtime);
    let service = StreamableHttpService::new(
        move || Ok(mcp.clone()),
        LocalSessionManager::default().into(),
        StreamableHttpServerConfig::default()
            .with_json_response(true)
            .with_legacy_session_mode(false)
            .with_cancellation_token(cancel.child_token()),
    );
    let router = Router::new()
        .nest_service("/mcp", service)
        .layer(middleware::from_fn_with_state(
            Auth {
                token,
                bound_ip,
                cancel: cancel.clone(),
            },
            require_bearer,
        ));
    let (done_tx, done_rx) = tokio::sync::watch::channel(false);
    tokio::spawn(async move {
        let shutdown = cancel.clone();
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(shutdown.cancelled_owned())
            .await;
        cancel.cancel();
        let _ = done_tx.send(true);
    });
    done_rx
}
