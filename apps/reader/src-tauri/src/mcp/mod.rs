mod content;
mod import;
mod network;
mod reading;
mod server;
mod sync;

use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::sync::Mutex;
use tauri::AppHandle;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::db::{self, AppState};
use crate::trusted_sync::SyncRuntime;

// Keep the enabled preference and credentials on this device, outside synced
// settings. Isolate debug builds from release builds so `tauri dev` can run
// alongside an installed Leeef Reader without contending for the same port or
// clobbering its saved MCP state and token in the shared SQLite database.
#[cfg(debug_assertions)]
const CONNECTION_KEY: &str = "mcp_connection_dev";
#[cfg(not(debug_assertions))]
const CONNECTION_KEY: &str = "mcp_connection";

#[cfg(not(any(target_os = "android", target_os = "ios")))]
const AUTO_START_DEFAULT: bool = true;
#[cfg(any(target_os = "android", target_os = "ios"))]
const AUTO_START_DEFAULT: bool = false;

fn default_enabled() -> bool {
    true
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredConnection {
    #[serde(default = "default_enabled")]
    enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    bind_host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    preferred_port: Option<u16>,
}

impl StoredConnection {
    fn resolved_bind_host(&self) -> String {
        self.bind_host
            .as_deref()
            .and_then(|host| network::parse_and_normalize_bind_host(host).ok())
            .map(|ip| ip.to_string())
            .unwrap_or_else(|| network::DEFAULT_BIND_HOST.to_string())
    }

    fn resolved_preferred_port(&self) -> Option<u16> {
        self.preferred_port.filter(|&port| port != 0)
    }

    fn active_connection(&self) -> Option<Connection> {
        if !self.enabled {
            return None;
        }
        Some(Connection {
            port: self.port?,
            token: self.token.clone()?,
            bind_host: self.resolved_bind_host(),
            preferred_port: self.resolved_preferred_port(),
        })
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Connection {
    port: u16,
    token: String,
    bind_host: String,
    preferred_port: Option<u16>,
}

pub struct McpHandle {
    runtime: Mutex<McpRuntime>,
    app: Option<AppHandle>,
    sync_runtime: SyncRuntime,
}

#[derive(Default)]
struct McpRuntime {
    server: Option<RunningServer>,
    error: Option<String>,
}

struct RunningServer {
    connection: Connection,
    cancel: CancellationToken,
    done: tokio::sync::watch::Receiver<bool>,
}

impl RunningServer {
    fn shutdown(mut self) {
        self.cancel.cancel();
        let _ = tauri::async_runtime::block_on(async {
            tokio::time::timeout(
                std::time::Duration::from_secs(1),
                self.done.wait_for(|&done| done),
            )
            .await
        });
    }
}

impl Drop for RunningServer {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    running: bool,
    endpoint: Option<String>,
    token: Option<String>,
    database_path: String,
    error: Option<String>,
    bind_host: String,
    preferred_port: Option<u16>,
    active_port: Option<u16>,
    is_wildcard_bind: bool,
    is_remote_bind: bool,
    reachable_endpoints: Vec<String>,
    available_bind_hosts: Vec<network::BindHostOption>,
}

impl McpHandle {
    pub fn restore(state: &AppState, app: Option<AppHandle>, sync_runtime: SyncRuntime) -> Self {
        Self::restore_with_default(state, app, sync_runtime, AUTO_START_DEFAULT)
    }

    fn restore_with_default(
        state: &AppState,
        app: Option<AppHandle>,
        sync_runtime: SyncRuntime,
        auto_start_default: bool,
    ) -> Self {
        let mut runtime = McpRuntime::default();
        let outcome = load_stored_connection(state).and_then(|stored| match stored {
            Some(stored) if !stored.enabled => Ok(None),
            Some(stored) => launch_from_stored(
                state,
                Some(stored),
                app.clone(),
                sync_runtime.clone(),
                false,
            )
            .map(Some),
            None if auto_start_default => {
                launch_from_stored(state, None, app.clone(), sync_runtime.clone(), false).map(Some)
            }
            None => Ok(None),
        });
        match outcome {
            Ok(server) => runtime.server = server,
            Err(error) => runtime.error = Some(error),
        }
        Self {
            runtime: Mutex::new(runtime),
            app,
            sync_runtime,
        }
    }

    pub fn start(&self, state: &AppState) -> Result<McpStatus, String> {
        let mut runtime = self.runtime.lock().map_err(|e| e.to_string())?;
        if runtime.running_server().is_none() {
            let saved = load_stored_connection(state)?;
            runtime.server = Some(launch_from_stored(
                state,
                saved,
                self.app.clone(),
                self.sync_runtime.clone(),
                false,
            )?);
        }
        runtime.error = None;
        Ok(runtime.status(state))
    }

    pub fn stop(&self, state: &AppState) -> Result<McpStatus, String> {
        let mut runtime = self.runtime.lock().map_err(|e| e.to_string())?;
        let existing = load_stored_connection(state)?;
        let bind_host = existing.as_ref().and_then(|s| s.bind_host.clone());
        let preferred_port = existing.as_ref().and_then(|s| s.preferred_port);
        save_stored_connection(
            state,
            &StoredConnection {
                enabled: false,
                port: None,
                token: None,
                bind_host,
                preferred_port,
            },
        )?;
        if let Some(server) = runtime.server.take() {
            server.shutdown();
        }
        runtime.error = None;
        Ok(runtime.status(state))
    }

    pub fn status(&self, state: &AppState) -> Result<McpStatus, String> {
        Ok(self
            .runtime
            .lock()
            .map_err(|e| e.to_string())?
            .status(state))
    }

    pub fn update_config(
        &self,
        state: &AppState,
        bind_host: String,
        preferred_port: Option<u16>,
    ) -> Result<McpStatus, String> {
        let normalized_ip = network::parse_and_normalize_bind_host(&bind_host)?;
        let normalized_port = network::validate_preferred_port(preferred_port)?;
        let normalized_host = normalized_ip.to_string();
        let stored_bind_host = (normalized_host != network::DEFAULT_BIND_HOST).then_some(normalized_host);

        let mut runtime = self.runtime.lock().map_err(|e| e.to_string())?;
        let existing = load_stored_connection(state)?;
        let was_running = runtime.running_server().is_some();
        let was_enabled = was_running || existing.as_ref().is_some_and(|s| s.enabled);

        if !was_enabled {
            save_stored_connection(
                state,
                &StoredConnection {
                    enabled: false,
                    port: None,
                    token: None,
                    bind_host: stored_bind_host,
                    preferred_port: normalized_port,
                },
            )?;
            runtime.error = None;
            return Ok(runtime.status(state));
        }

        let existing_token = runtime
            .running_server()
            .map(|server| server.connection.token.clone())
            .or_else(|| existing.as_ref().and_then(|s| s.token.clone()));

        // Stop active server before rebinding on the new address/port.
        let retry_rebind = if let Some(server) = runtime.server.take() {
            server.shutdown();
            true
        } else {
            false
        };
        let next_stored = StoredConnection {
            enabled: true,
            port: normalized_port,
            token: existing_token,
            bind_host: stored_bind_host,
            preferred_port: normalized_port,
        };
        save_stored_connection(state, &next_stored)?;

        match launch_from_stored(
            state,
            Some(next_stored),
            self.app.clone(),
            self.sync_runtime.clone(),
            retry_rebind,
        ) {
            Ok(server) => {
                runtime.server = Some(server);
                runtime.error = None;
            }
            Err(error) => {
                runtime.server = None;
                runtime.error = Some(error);
            }
        }
        Ok(runtime.status(state))
    }

    pub fn rotate_token(&self, state: &AppState) -> Result<McpStatus, String> {
        let mut runtime = self.runtime.lock().map_err(|e| e.to_string())?;
        let existing = load_stored_connection(state)?;
        let was_running = runtime.running_server().is_some();
        let was_enabled = was_running || existing.as_ref().is_some_and(|s| s.enabled);

        if !was_enabled {
            return Ok(runtime.status(state));
        }

        let bind_host = runtime
            .running_server()
            .map(|s| s.connection.bind_host.clone())
            .or_else(|| existing.as_ref().map(StoredConnection::resolved_bind_host))
            .unwrap_or_else(|| network::DEFAULT_BIND_HOST.to_string());
        let preferred_port = runtime
            .running_server()
            .and_then(|s| s.connection.preferred_port)
            .or_else(|| existing.as_ref().and_then(StoredConnection::resolved_preferred_port));
        let active_port = runtime
            .running_server()
            .map(|s| s.connection.port)
            .or_else(|| existing.as_ref().and_then(|s| s.port))
            .or(preferred_port);

        let stored_bind_host = (bind_host != network::DEFAULT_BIND_HOST).then_some(bind_host);
        let new_token = format!("leeef-{}", Uuid::new_v4());
        let retry_rebind = if let Some(server) = runtime.server.take() {
            server.shutdown();
            true
        } else {
            false
        };

        let next_stored = StoredConnection {
            enabled: true,
            port: active_port,
            token: Some(new_token),
            bind_host: stored_bind_host,
            preferred_port,
        };
        save_stored_connection(state, &next_stored)?;

        match launch_from_stored(
            state,
            Some(next_stored),
            self.app.clone(),
            self.sync_runtime.clone(),
            retry_rebind,
        ) {
            Ok(server) => {
                runtime.server = Some(server);
                runtime.error = None;
            }
            Err(error) => {
                runtime.server = None;
                runtime.error = Some(error);
            }
        }
        Ok(runtime.status(state))
    }
}

impl McpRuntime {
    fn running_server(&self) -> Option<&RunningServer> {
        self.server
            .as_ref()
            .filter(|server| !server.cancel.is_cancelled())
    }

    fn status(&self, state: &AppState) -> McpStatus {
        let stored = load_stored_connection(state).ok().flatten();
        let server = self.running_server();
        let bind_host = server
            .map(|s| s.connection.bind_host.clone())
            .or_else(|| stored.as_ref().map(StoredConnection::resolved_bind_host))
            .unwrap_or_else(|| network::DEFAULT_BIND_HOST.to_string());
        let preferred_port = server
            .and_then(|s| s.connection.preferred_port)
            .or_else(|| stored.as_ref().and_then(StoredConnection::resolved_preferred_port));
        let bind_ip = network::parse_and_normalize_bind_host(&bind_host)
            .unwrap_or(IpAddr::V4(std::net::Ipv4Addr::LOCALHOST));

        McpStatus {
            running: server.is_some(),
            endpoint: server.and_then(|s| network::format_endpoint(bind_ip, s.connection.port)),
            token: server.map(|s| s.connection.token.clone()),
            database_path: db::database_path(state),
            error: self.error.clone(),
            bind_host,
            preferred_port,
            active_port: server.map(|s| s.connection.port),
            is_wildcard_bind: bind_ip.is_unspecified(),
            is_remote_bind: !bind_ip.is_loopback(),
            reachable_endpoints: server
                .map(|s| network::reachable_endpoints_for_bind(bind_ip, s.connection.port))
                .unwrap_or_default(),
            available_bind_hosts: network::list_available_bind_hosts(),
        }
    }
}

fn load_stored_connection(state: &AppState) -> Result<Option<StoredConnection>, String> {
    db::kv_get(state, CONNECTION_KEY)?
        .map(|stored| serde_json::from_str(&stored).map_err(|e| e.to_string()))
        .transpose()
}

fn save_stored_connection(state: &AppState, stored: &StoredConnection) -> Result<(), String> {
    let json = serde_json::to_string(stored).map_err(|e| e.to_string())?;
    db::kv_set(state, CONNECTION_KEY, &json)
}

#[cfg(test)]
fn load_connection(state: &AppState) -> Result<Option<Connection>, String> {
    Ok(load_stored_connection(state)?.and_then(|s| s.active_connection()))
}

fn launch_from_stored(
    state: &AppState,
    saved: Option<StoredConnection>,
    app: Option<AppHandle>,
    sync_runtime: SyncRuntime,
    retry_rebind: bool,
) -> Result<RunningServer, String> {
    let bind_host_str = saved
        .as_ref()
        .map(StoredConnection::resolved_bind_host)
        .unwrap_or_else(|| network::DEFAULT_BIND_HOST.to_string());
    let bind_ip = network::parse_and_normalize_bind_host(&bind_host_str)?;
    let preferred_port = saved
        .as_ref()
        .and_then(StoredConnection::resolved_preferred_port);
    let saved_port = saved
        .as_ref()
        .filter(|s| s.enabled)
        .and_then(|s| s.port)
        .filter(|&p| p != 0);
    let saved_token = saved
        .as_ref()
        .filter(|s| s.enabled)
        .and_then(|s| s.token.clone());
    let target_port = preferred_port.or(saved_port).unwrap_or(0);

    tauri::async_runtime::block_on(async {
        let mut listener_result = server::bind_ip(bind_ip, target_port).await;
        if retry_rebind && target_port != 0 {
            let mut attempts = 0;
            while listener_result.is_err() && attempts < 25 {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                listener_result = server::bind_ip(bind_ip, target_port).await;
                attempts += 1;
            }
        }
        let listener = listener_result?;
        let actual_port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let token = saved_token.unwrap_or_else(|| format!("leeef-{}", Uuid::new_v4()));
        let stored_bind_host =
            (bind_host_str != network::DEFAULT_BIND_HOST).then_some(bind_host_str.clone());
        let connection = Connection {
            port: actual_port,
            token: token.clone(),
            bind_host: bind_host_str,
            preferred_port,
        };
        if saved_port != Some(actual_port) || saved.as_ref().is_none_or(|s| !s.enabled || s.token.is_none()) {
            save_stored_connection(
                state,
                &StoredConnection {
                    enabled: true,
                    port: Some(actual_port),
                    token: Some(token.clone()),
                    bind_host: stored_bind_host,
                    preferred_port,
                },
            )?;
        }
        let cancel = CancellationToken::new();
        let done = server::serve(
            listener,
            state.clone(),
            connection.token.clone(),
            cancel.clone(),
            app,
            sync_runtime,
        );
        Ok(RunningServer {
            connection,
            cancel,
            done,
        })
    })
}

#[cfg(test)]
mod tests {
    use super::{load_connection, server, McpHandle};
    use crate::db;
    use serde_json::{json, Value};
    use tokio_util::sync::CancellationToken;

    async fn spawn_server() -> (String, CancellationToken, db::AppState) {
        let root = std::env::temp_dir().join(format!("leeef-mcp-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let state = db::open(root).unwrap();
        let cancel = CancellationToken::new();
        let listener = server::bind(0).await.unwrap();
        let addr = listener.local_addr().unwrap();
        server::serve(
            listener,
            state.clone(),
            "secret".into(),
            cancel.clone(),
            None,
            crate::trusted_sync::SyncRuntime::default(),
        );
        (format!("http://{addr}/mcp"), cancel, state)
    }

    async fn post(
        endpoint: &str,
        token: Option<&str>,
        session: &str,
        body: Value,
    ) -> (String, Value) {
        let client = reqwest::Client::new();
        let mut request = client
            .post(endpoint)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json, text/event-stream")
            .body(body.to_string());
        if let Some(token) = token {
            request = request.header("Authorization", format!("Bearer {token}"));
        }
        if !session.is_empty() {
            request = request.header("Mcp-Session-Id", session);
        }
        let response = request.send().await.unwrap();
        let session_id = response
            .headers()
            .get("Mcp-Session-Id")
            .and_then(|value| value.to_str().ok())
            .unwrap_or(session)
            .to_string();
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        if status.as_u16() == 202 || text.is_empty() {
            return (session_id, json!({}));
        }
        let decoded = parse_mcp_body(&text)
            .unwrap_or_else(|| json!({"_status": status.as_u16(), "_body": text}));
        (session_id, decoded)
    }

    async fn initialize(endpoint: &str) -> String {
        let (session, initialize) = post(
            endpoint,
            Some("secret"),
            "",
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-11-25",
                    "capabilities": {},
                    "clientInfo": {"name": "test", "version": "1"}
                }
            }),
        )
        .await;
        assert!(initialize.get("result").is_some(), "{initialize:?}");
        post(
            endpoint,
            Some("secret"),
            &session,
            json!({"jsonrpc": "2.0", "method": "notifications/initialized"}),
        )
        .await;
        session
    }

    fn parse_mcp_body(text: &str) -> Option<Value> {
        if let Ok(value) = serde_json::from_str(text) {
            return Some(value);
        }
        text.lines().rev().find_map(|line| {
            line.strip_prefix("data:")
                .map(str::trim)
                .filter(|data| data.starts_with('{'))
                .and_then(|data| serde_json::from_str(data).ok())
        })
    }

    fn structured(response: &Value) -> &Value {
        &response["result"]["structuredContent"]
    }

    #[test]
    fn desktop_auto_starts_and_respects_manual_disable_across_restarts() {
        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().to_owned()).unwrap();
        let first = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            true,
        );
        let original = first.status(&state).unwrap();
        assert!(original.running);
        assert_eq!(first.start(&state).unwrap().token, original.token);

        let occupied = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            true,
        )
        .status(&state)
        .unwrap();
        assert!(!occupied.running);
        assert!(occupied.error.is_some());

        let port = load_connection(&state).unwrap().unwrap().port;
        drop(first);
        tauri::async_runtime::block_on(async {
            tokio::time::timeout(std::time::Duration::from_secs(3), async {
                while server::bind(port).await.is_err() {
                    tokio::time::sleep(std::time::Duration::from_millis(10)).await;
                }
            })
            .await
            .expect("MCP listener should release its port on shutdown");
        });
        let restarted = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            true,
        );
        let status = restarted.status(&state).unwrap();
        assert!(status.running);
        assert_eq!(status.endpoint, original.endpoint);
        assert_eq!(status.token, original.token);

        assert!(!restarted.stop(&state).unwrap().running);
        assert!(load_connection(&state).unwrap().is_none());
        assert!(
            !McpHandle::restore_with_default(
                &state,
                None,
                crate::trusted_sync::SyncRuntime::default(),
                true,
            )
            .status(&state)
            .unwrap()
            .running
        );
        assert_ne!(restarted.start(&state).unwrap().token, original.token);
        restarted.stop(&state).unwrap();
    }

    #[test]
    fn mobile_remains_opt_in_by_default_and_legacy_records_still_restore() {
        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().to_owned()).unwrap();
        let mobile = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            false,
        );
        assert!(!mobile.status(&state).unwrap().running);
        assert!(load_connection(&state).unwrap().is_none());

        // Legacy stored JSON without an `enabled` field remains enabled on restore.
        let listener = tauri::async_runtime::block_on(server::bind(0)).unwrap();
        let free_port = listener.local_addr().unwrap().port();
        drop(listener);
        let legacy = format!(r#"{{"port":{free_port},"token":"leeef-legacy-token"}}"#);
        db::kv_set(&state, super::CONNECTION_KEY, &legacy).unwrap();

        let restored = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            false,
        );
        let status = restored.status(&state).unwrap();
        assert!(status.running);
        assert_eq!(
            status.endpoint.as_deref(),
            Some(format!("http://127.0.0.1:{free_port}/mcp").as_str())
        );
        assert_eq!(status.token.as_deref(), Some("leeef-legacy-token"));
        restored.stop(&state).unwrap();
    }

    #[cfg(debug_assertions)]
    #[test]
    fn debug_connection_is_isolated_from_release_connection_key() {
        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().to_owned()).unwrap();
        let release_value = r#"{"port":50467,"token":"leeef-release-token"}"#;
        db::kv_set(&state, "mcp_connection", release_value).unwrap();

        let dev = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            true,
        );
        let started = dev.status(&state).unwrap();
        assert!(started.running);
        assert!(started.error.is_none());
        assert_ne!(started.token.as_deref(), Some("leeef-release-token"));
        assert_eq!(
            db::kv_get(&state, "mcp_connection").unwrap().as_deref(),
            Some(release_value)
        );

        dev.stop(&state).unwrap();
        assert_eq!(
            db::kv_get(&state, "mcp_connection").unwrap().as_deref(),
            Some(release_value)
        );
    }

    #[tokio::test]
    async fn requires_bearer_token() {
        let (endpoint, cancel, _) = spawn_server().await;
        let client = reqwest::Client::new();
        let response = client
            .post(&endpoint)
            .header("Content-Type", "application/json")
            .body("{}")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), reqwest::StatusCode::UNAUTHORIZED);
        cancel.cancel();
    }

    #[tokio::test]
    async fn health_and_library_stats() {
        let (endpoint, cancel, state) = spawn_server().await;
        db::create_shelf(&state, "Later", None, 0).unwrap();
        let session = initialize(&endpoint).await;
        let (_, response) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": "library_stats", "arguments": {}}
            }),
        )
        .await;
        let stats = structured(&response);
        assert_eq!(stats["books"], 0);
        assert_eq!(stats["pendingSyncOperations"], 1);
        cancel.cancel();
    }

    #[tokio::test]
    async fn lists_expected_tools_and_reads_content() {
        let (endpoint, cancel, state) = spawn_server().await;
        let book = db::import_book(
            &state,
            "hello.txt",
            b"Hello from Leeef",
            "Hello",
            Some("Leeef"),
            "text/plain",
            None,
        )
        .unwrap();
        let session = initialize(&endpoint).await;
        let (_, listed) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}),
        )
        .await;
        let names: Vec<String> = listed["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|tool| tool["name"].as_str().map(str::to_string))
            .collect();
        for name in [
            "list_books",
            "search_books",
            "get_book",
            "get_book_toc",
            "get_book_content",
            "search_book_content",
            "import_book",
            "update_book_metadata",
            "move_book",
            "delete_book",
            "list_excerpts",
            "search_excerpts",
            "create_excerpt",
            "update_excerpt",
            "delete_excerpt",
            "list_bookmarks",
            "create_bookmark",
            "update_bookmark",
            "delete_bookmark",
            "list_bookshelves",
            "create_bookshelf",
            "rename_bookshelf",
            "move_bookshelf",
            "delete_bookshelf",
            "add_book_to_bookshelf",
            "remove_book_from_bookshelf",
            "get_reading_progress",
            "get_reading_recap",
            "get_reading_activity",
            "get_reading_stats",
            "list_reading_sessions",
            "update_reading_progress",
            "get_sync_status",
            "test_sync_connection",
            "update_sync_config",
            "trigger_sync",
            "confirm_write",
            "apply_write",
        ] {
            assert!(
                names.contains(&name.to_string()),
                "missing {name} in {names:?}"
            );
        }
        let (_, content) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "get_book_content", "arguments": {"bookId": book.id}}
            }),
        )
        .await;
        assert_eq!(structured(&content)["content"], "Hello from Leeef");
        cancel.cancel();
    }

    fn recap_test_epub() -> Vec<u8> {
        use std::io::{Cursor, Write};
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (path, text) in [
            ("META-INF/container.xml", r#"<container><rootfiles><rootfile full-path="Book/main.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#),
            ("Book/main.opf", r#"<package><metadata/><manifest><item id="chapter" href="text/chapter%201.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="chapter"/></spine></package>"#),
            ("Book/text/chapter 1.xhtml", "<html><head/><body><p>Earlier paragraph</p><p>Read🙂 Secret after the saved point</p><p>Future paragraph</p></body></html>"),
        ] {
            zip.start_file(path, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[tokio::test]
    async fn reading_tools_return_citations_bounded_recaps_and_date_scoped_activity() {
        use time::{format_description::well_known::Rfc3339, OffsetDateTime};

        let (endpoint, cancel, state) = spawn_server().await;
        let first = db::import_book(
            &state,
            "first.epub",
            &recap_test_epub(),
            "First",
            None,
            "application/epub+zip",
            None,
        )
        .unwrap();
        let second = db::import_book(
            &state,
            "second.txt",
            b"second",
            "Second",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        let first_range = "epubcfi(/6/2!/4/2,/1:0,/1:7)";
        let first_excerpt = db::upsert_excerpt(
            &state,
            &first.id,
            first_range,
            "Earlier paragraph",
            Some("注意力的例子"),
            "yellow",
        )
        .unwrap();
        db::save_excerpt_chapters(
            &state,
            &first.id,
            &[(
                first_range.into(),
                db::ExcerptChapter {
                    key: "chapter".into(),
                    title: "Opening".into(),
                    path: Vec::new(),
                },
            )],
        )
        .unwrap();
        let second_excerpt = db::upsert_excerpt(
            &state,
            &second.id,
            first_range,
            "Time to focus",
            Some("另一条笔记"),
            "yellow",
        )
        .unwrap();
        let overlapping = db::upsert_excerpt(
            &state,
            &first.id,
            "epubcfi(/6/2!/4/4,/1:6,/1:20)",
            "Hidden selection",
            None,
            "red",
        )
        .unwrap();
        let future = db::upsert_excerpt(
            &state,
            &first.id,
            "epubcfi(/6/2!/4/6,/1:0,/1:6)",
            "Future paragraph",
            None,
            "red",
        )
        .unwrap();
        let stop = "epubcfi(/6/2!/4/4,/1:7,/1:20)";
        db::save_progress(&state, &first.id, stop, 0.4, Some("Opening"), None).unwrap();

        let from = "2026-11-16T00:00:00+08:00";
        let to = "2026-11-23T00:00:00+08:00";
        let start = OffsetDateTime::parse(from, &Rfc3339)
            .unwrap()
            .unix_timestamp();
        let end = OffsetDateTime::parse(to, &Rfc3339)
            .unwrap()
            .unix_timestamp();
        {
            let conn = state.db.lock().unwrap();
            for (id, created) in [
                (&first_excerpt, start.to_string()),
                (&second_excerpt, "2026-11-17T00:00:00+08:00".into()),
                (&overlapping, end.to_string()),
                (&future, (end + 1).to_string()),
            ] {
                conn.execute(
                    "UPDATE excerpts SET created_at=?2 WHERE id=?1",
                    (&id, created),
                )
                .unwrap();
            }
            for (id, start, end) in [
                ("left", start - 30, start + 20),
                ("right", end - 50, end + 30),
            ] {
                conn.execute("INSERT INTO reading_sessions(id,book_id,device_id,started_at,ended_at,duration_seconds,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?5)",
                    (id, &first.id, &state.device_id, start.to_string(), end.to_string(), end - start)).unwrap();
            }
        }

        let session = initialize(&endpoint).await;
        let call = |name: &str, arguments: Value| {
            post(
                &endpoint,
                Some("secret"),
                &session,
                json!({
                    "jsonrpc": "2.0", "id": 2, "method": "tools/call",
                    "params": {"name": name, "arguments": arguments}
                }),
            )
        };
        let mut search = json!({"query":"注意力", "queries":["FOCUS"], "notesOnly":true, "color":"yellow", "from":from, "to":to, "limit":1});
        let (_, page) = call("search_excerpts", search.clone()).await;
        assert_eq!(structured(&page)["nextOffset"], 1);
        search["offset"] = 1.into();
        let (_, next) = call("search_excerpts", search).await;
        assert!(structured(&next)["nextOffset"].is_null());
        let citations = [&page, &next].map(|response| &structured(response)["excerpts"][0]);
        let citation = citations
            .iter()
            .find(|item| item["bookTitle"] == "First")
            .unwrap();
        assert_eq!(citation["chapterTitle"], "Opening");
        assert_eq!(citation["quote"], "Earlier paragraph");
        assert_eq!(citation["note"], "注意力的例子");
        assert_eq!(
            citation["openUrl"],
            format!("leeef-reader://excerpt/{first_excerpt}")
        );
        assert!(citations.iter().any(|item| item["bookTitle"] == "Second"));

        let (_, recap) = call("get_reading_recap", json!({"bookId":first.id})).await;
        let recap = structured(&recap);
        assert_eq!(recap["precedingText"], "Earlier paragraph Read🙂");
        assert_eq!(recap["excerpts"].as_array().unwrap().len(), 1);
        assert_eq!(recap["excerpts"][0]["id"], first_excerpt);
        assert_eq!(recap["progress"]["locator"], stop);
        assert_eq!(
            recap["progress"]["resumeUrl"],
            format!("leeef-reader://resume/{}", first.id)
        );
        let (_, latest) = call("get_reading_recap", json!({})).await;
        assert_eq!(structured(&latest)["bookId"], first.id);
        let (_, unread) = call("get_reading_recap", json!({"bookId":second.id})).await;
        assert!(structured(&unread)["progress"].is_null());
        assert!(structured(&unread)["precedingText"].is_null());

        let (_, report) = call(
            "get_reading_activity",
            json!({"from":from, "to":to, "limit":1}),
        )
        .await;
        let report = structured(&report);
        assert_eq!(report["readingSeconds"], 70);
        assert_eq!(report["sessionCount"], 2);
        assert_eq!(report["booksRead"], 1);
        assert_eq!(report["activeDays"], 2);
        assert_eq!(report["daily"].as_array().unwrap().len(), 2);
        assert_eq!(report["daily"][0]["date"], "2026-11-16");
        assert_eq!(report["daily"][0]["readingSeconds"], 20);
        assert_eq!(report["daily"][1]["date"], "2026-11-22");
        assert_eq!(report["daily"][1]["readingSeconds"], 50);
        assert_eq!(report["excerptCount"], 2);
        assert_eq!(report["noteCount"], 2);
        assert_eq!(report["books"][0]["title"], "First");
        assert_eq!(report["books"][0]["status"], "reading");
        assert_eq!(report["nextOffset"], 1);
        let (_, report) = call(
            "get_reading_activity",
            json!({"from":from, "to":to, "offset":1}),
        )
        .await;
        assert_eq!(structured(&report)["books"][0]["title"], "Second");
        assert_eq!(structured(&report)["books"][0]["readingSeconds"], 0);
        assert_eq!(
            db::get_reading_progress(&state, &first.id).unwrap().locator,
            stop
        );
        cancel.cancel();
    }

    #[tokio::test]
    async fn ebook_import_requires_confirmation_and_preserves_the_reviewed_file() {
        let (endpoint, cancel, state) = spawn_server().await;
        let session = initialize(&endpoint).await;
        let source = tempfile::tempdir().unwrap();
        let path = source.path().join("Review me.TXT");
        let original = b"Chapter 1\nApproved text";
        std::fs::write(&path, original).unwrap();

        let call = |name: &str, arguments: Value| {
            let request = json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments}
            });
            async { post(&endpoint, Some("secret"), &session, request).await.1 }
        };
        let is_error = |response: &Value| {
            response["result"]["isError"] == true || response.get("error").is_some()
        };

        assert!(is_error(
            &call("import_book", json!({"path": "relative.txt"})).await
        ));
        let planned = call("import_book", json!({"path": path, "author": "Leeef"})).await;
        let plan = structured(&planned);
        assert!(plan["summary"].as_str().unwrap().contains("Review me.TXT"));
        let plan_id = plan["planId"].as_str().unwrap();
        let unconfirmed = json!({"planId": plan_id, "confirmationToken": "wrong"});
        assert!(is_error(&call("apply_write", unconfirmed).await));
        assert!(db::list_books(&state).unwrap().is_empty());
        assert_eq!(
            std::fs::read_dir(state.root.join("books")).unwrap().count(),
            0
        );

        let confirmed = call("confirm_write", json!({"planId": plan_id})).await;
        let token = &structured(&confirmed)["confirmationToken"];
        let apply = json!({"planId": plan_id, "confirmationToken": token});
        assert!(db::list_books(&state).unwrap().is_empty());
        std::fs::write(&path, b"Chapter 1\nModified text").unwrap();
        assert!(is_error(&call("apply_write", apply.clone()).await));
        assert!(db::list_books(&state).unwrap().is_empty());

        std::fs::write(&path, original).unwrap();
        state
            .db
            .lock()
            .unwrap()
            .execute_batch(
                "CREATE TEMP TRIGGER fail_audit BEFORE INSERT ON audit_events
             BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;",
            )
            .unwrap();
        assert!(is_error(&call("apply_write", apply.clone()).await));
        assert_eq!(db::list_books(&state).unwrap().len(), 1);
        state
            .db
            .lock()
            .unwrap()
            .execute_batch("DROP TRIGGER fail_audit")
            .unwrap();

        let applied = call("apply_write", apply.clone()).await;
        assert_eq!(structured(&applied)["applied"], true, "{applied}");
        let book_id = structured(&applied)["entityId"].as_str().unwrap();
        let retried = call("apply_write", apply).await;
        assert_eq!(structured(&retried), structured(&applied));

        let books = db::list_books(&state).unwrap();
        assert_eq!(books.len(), 1);
        assert_eq!(books[0].id, book_id);
        assert_eq!(books[0].title, "Review me");
        assert_eq!(books[0].author.as_deref(), Some("Leeef"));
        assert_eq!(books[0].media_type, "text/plain");
        assert_eq!(db::book_bytes(&state, book_id).unwrap(), original);
        let content = call("get_book_content", json!({"bookId": book_id})).await;
        assert_eq!(structured(&content)["content"], "Chapter 1\nApproved text");

        let duplicate = call("import_book", json!({"path": path})).await;
        let duplicate_id = &structured(&duplicate)["planId"];
        let confirmed = call("confirm_write", json!({"planId": duplicate_id})).await;
        let token = &structured(&confirmed)["confirmationToken"];
        assert!(is_error(
            &call(
                "apply_write",
                json!({"planId": duplicate_id, "confirmationToken": token})
            )
            .await
        ));
        assert_eq!(db::list_books(&state).unwrap().len(), 1);
        assert_eq!(
            db::library_stats(&state).unwrap().pending_sync_operations,
            1
        );

        let db = state.db.lock().unwrap();
        let audit: String = db
            .query_row(
                "SELECT parameters_json FROM audit_events WHERE action = 'import_book'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let audit: Value = serde_json::from_str(&audit).unwrap();
        assert_eq!(audit["entityId"], book_id);
        assert_eq!(audit["payload"]["sha256"], db::sha256_hex(original));
        assert!(!audit.to_string().contains("Approved text"));
        cancel.cancel();
    }

    #[tokio::test]
    async fn epub_import_saves_embedded_metadata_and_cover() {
        use std::io::{Cursor, Write};

        let (endpoint, cancel, state) = spawn_server().await;
        let session = initialize(&endpoint).await;
        let source = tempfile::tempdir().unwrap();
        let call = |name: &str, arguments: Value| {
            let request = json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments}
            });
            async { post(&endpoint, Some("secret"), &session, request).await.1 }
        };

        let cover = br#"<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>"#;
        let cases = [
            (
                "Modern.epub",
                r#"properties="cover-image""#,
                "cover%20art.svg",
                None,
                None,
            ),
            (
                "Legacy.epub",
                "",
                "cover%20art.svg",
                Some("Custom title"),
                Some("Custom author"),
            ),
            (
                "Missing cover.epub",
                r#"properties="cover-image""#,
                "missing.svg",
                None,
                None,
            ),
        ];

        for (filename, properties, href, title, author) in cases {
            let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
            let legacy_cover = if properties.is_empty() {
                r#"<meta name="cover" content="art"/>"#
            } else {
                ""
            };
            let opf = format!(
                r#"<package xmlns="http://www.idpf.org/2007/opf">
                  <metadata xmlns:d="http://purl.org/dc/elements/1.1/">
                    <d:title>Tea &amp; Books</d:title><d:creator>Book Author</d:creator>
                    {legacy_cover}
                  </metadata>
                  <manifest><item href="../Images/{href}" {properties} id="art" media-type="image/svg+xml"/></manifest>
                </package>"#,
            );
            for (name, bytes) in [
                (
                    "META-INF/container.xml",
                    br#"<container><rootfiles><rootfile full-path="Book/main.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#.as_slice(),
                ),
                ("Book/main.opf", opf.as_bytes()),
                ("Images/cover art.svg", cover.as_slice()),
            ] {
                zip.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
                zip.write_all(bytes).unwrap();
            }
            let original = zip.finish().unwrap().into_inner();
            let path = source.path().join(filename);
            std::fs::write(&path, &original).unwrap();
            let planned = call(
                "import_book",
                json!({"path": path, "title": title, "author": author}),
            )
            .await;
            let plan = structured(&planned);
            let expected_title = title.unwrap_or("Tea & Books");
            let expected_author = author.unwrap_or("Book Author");
            let summary = plan["summary"].as_str().unwrap();
            assert!(summary.contains(expected_title) && summary.contains(expected_author));
            let plan_id = &plan["planId"];
            let confirmed = call("confirm_write", json!({"planId": plan_id})).await;
            let token = &structured(&confirmed)["confirmationToken"];
            let applied = call(
                "apply_write",
                json!({"planId": plan_id, "confirmationToken": token}),
            )
            .await;
            let book_id = structured(&applied)["entityId"].as_str().unwrap();
            let book = db::list_books(&state)
                .unwrap()
                .into_iter()
                .find(|book| book.id == book_id)
                .unwrap();
            assert_eq!(book.title, expected_title);
            assert_eq!(book.author.as_deref(), Some(expected_author));
            assert_eq!(db::book_bytes(&state, book_id).unwrap(), original);
            if href == "missing.svg" {
                assert!(book.cover_path.is_none());
            } else {
                assert_eq!(db::book_cover(&state, book_id).unwrap(), cover);
            }
        }
        cancel.cancel();
    }

    #[tokio::test]
    async fn confirmed_excerpt_write_is_audited_and_idempotent() {
        let (endpoint, cancel, state) = spawn_server().await;
        let book = db::import_book(
            &state,
            "hello.txt",
            b"Hello from Leeef",
            "Hello",
            Some("Leeef"),
            "text/plain",
            None,
        )
        .unwrap();
        let session = initialize(&endpoint).await;
        let (_, planned) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "create_excerpt",
                    "arguments": {
                        "bookId": book.id,
                        "locator": "epubcfi(/6/2)",
                        "quote": "Confirmed quote"
                    }
                }
            }),
        )
        .await;
        let plan_id = structured(&planned)["planId"].as_str().unwrap().to_string();
        let (_, rejected) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": plan_id, "confirmationToken": "not-confirmed"}
                }
            }),
        )
        .await;
        assert!(
            rejected["result"]["isError"] == true || rejected.get("error").is_some(),
            "unconfirmed apply was not rejected: {rejected}"
        );
        let (_, confirmed) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": plan_id}}
            }),
        )
        .await;
        let token = structured(&confirmed)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let apply_body = json!({
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {
                "name": "apply_write",
                "arguments": {"planId": plan_id, "confirmationToken": token}
            }
        });
        let (_, applied) = post(&endpoint, Some("secret"), &session, apply_body.clone()).await;
        if structured(&applied)["applied"] != true {
            panic!("apply response = {applied}");
        }
        let excerpts = db::list_excerpts(&state, Some(&book.id)).unwrap();
        assert_eq!(excerpts.len(), 1);
        assert_eq!(excerpts[0].quote, "Confirmed quote");
        let stats = db::library_stats(&state).unwrap();
        assert_eq!(stats.excerpts, 1);
        let (_, retried) = post(&endpoint, Some("secret"), &session, apply_body).await;
        assert_eq!(
            structured(&retried)["operationId"],
            structured(&applied)["operationId"]
        );
        cancel.cancel();
    }

    #[tokio::test]
    async fn create_and_update_excerpt_support_optional_created_at() {
        let (endpoint, cancel, state) = spawn_server().await;
        let book = db::import_book(
            &state,
            "history.txt",
            b"historical quote",
            "History",
            Some("Author"),
            "text/plain",
            None,
        )
        .unwrap();
        let session = initialize(&endpoint).await;

        // Invalid createdAt is rejected at plan time.
        let (_, invalid) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "create_excerpt",
                    "arguments": {
                        "bookId": book.id,
                        "locator": "epubcfi(/6/2)",
                        "quote": "Bad date",
                        "createdAt": "not-a-date"
                    }
                }
            }),
        )
        .await;
        assert!(
            invalid["result"]["isError"] == true || invalid.get("error").is_some(),
            "invalid createdAt was not rejected: {invalid}"
        );

        // Create with YYYY-MM-DD preserves the historical date.
        let (_, planned) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "create_excerpt",
                    "arguments": {
                        "bookId": book.id,
                        "locator": "epubcfi(/6/2)",
                        "quote": "Historical quote",
                        "createdAt": "2021-10-08"
                    }
                }
            }),
        )
        .await;
        let plan_id = structured(&planned)["planId"].as_str().unwrap().to_string();
        let (_, confirmed) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": plan_id}}
            }),
        )
        .await;
        let token = structured(&confirmed)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, applied) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": plan_id, "confirmationToken": token}
                }
            }),
        )
        .await;
        assert_eq!(structured(&applied)["applied"], true);
        let excerpt_id = structured(&applied)["entityId"]
            .as_str()
            .unwrap()
            .to_string();
        let excerpts = db::list_excerpts(&state, Some(&book.id)).unwrap();
        assert_eq!(excerpts.len(), 1);
        let created_ts: i64 = excerpts[0].created_at.parse().unwrap();
        assert!(
            (1633608000..=1633780800).contains(&created_ts),
            "unexpected unix timestamp for 2021-10-08: {created_ts}"
        );

        // Update without createdAt preserves original date.
        let (_, upd_plan) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "name": "update_excerpt",
                    "arguments": {
                        "excerptId": excerpt_id,
                        "color": "#c4a35a",
                        "note": "Keep date"
                    }
                }
            }),
        )
        .await;
        let upd_plan_id = structured(&upd_plan)["planId"].as_str().unwrap().to_string();
        let (_, upd_conf) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": upd_plan_id}}
            }),
        )
        .await;
        let upd_token = structured(&upd_conf)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, upd_applied) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 8,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": upd_plan_id, "confirmationToken": upd_token}
                }
            }),
        )
        .await;
        assert_eq!(structured(&upd_applied)["applied"], true);
        let after_keep = db::list_excerpts(&state, Some(&book.id)).unwrap();
        assert_eq!(after_keep[0].created_at, excerpts[0].created_at);

        // Update with RFC 3339 createdAt updates created_at.
        let (_, upd2_plan) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 9,
                "method": "tools/call",
                "params": {
                    "name": "update_excerpt",
                    "arguments": {
                        "excerptId": excerpt_id,
                        "color": "#c4a35a",
                        "createdAt": "2024-11-21T04:00:00Z"
                    }
                }
            }),
        )
        .await;
        let upd2_plan_id = structured(&upd2_plan)["planId"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, upd2_conf) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 10,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": upd2_plan_id}}
            }),
        )
        .await;
        let upd2_token = structured(&upd2_conf)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, upd2_applied) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": upd2_plan_id, "confirmationToken": upd2_token}
                }
            }),
        )
        .await;
        assert_eq!(structured(&upd2_applied)["applied"], true);
        let after_override = db::list_excerpts(&state, Some(&book.id)).unwrap();
        assert_eq!(after_override[0].created_at, "1732161600");

        cancel.cancel();
    }

    #[tokio::test]
    async fn mcp_create_excerpt_backfills_epub_chapter_from_local_toc() {
        let (endpoint, cancel, state) = spawn_server().await;
        let epub_bytes = super::content::test_fixtures::structured_epub_bytes();
        let book = db::import_book(
            &state,
            "structured.epub",
            &epub_bytes,
            "Structured",
            Some("Author"),
            "application/epub+zip",
            None,
        )
        .unwrap();
        let session = initialize(&endpoint).await;

        let (_, planned) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "tools/call",
                "params": {
                    "name": "create_excerpt",
                    "arguments": {
                        "bookId": book.id,
                        "locator": "epubcfi(/6/2!/4/2,/1:0,/1:8)",
                        "quote": "Chapter one quote"
                    }
                }
            }),
        )
        .await;
        let plan_id = structured(&planned)["planId"].as_str().unwrap().to_string();
        let (_, confirmed) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": plan_id}}
            }),
        )
        .await;
        let token = structured(&confirmed)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, applied) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": plan_id, "confirmationToken": token}
                }
            }),
        )
        .await;
        assert_eq!(structured(&applied)["applied"], true);

        let (_, listed) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "list_excerpts",
                    "arguments": {"bookId": book.id}
                }
            }),
        )
        .await;
        let excerpts = structured(&listed)["excerpts"].as_array().unwrap();
        assert_eq!(excerpts.len(), 1);
        let chapter_title = excerpts[0]["chapterTitle"].as_str().unwrap_or("");
        assert!(
            !chapter_title.is_empty(),
            "expected chapterTitle to be backfilled from local EPUB TOC, got: {:?}",
            excerpts[0]
        );
        cancel.cancel();
    }

    #[tokio::test]
    async fn reading_stats_sessions_and_library_summary() {
        use super::reading;
        use time::{format_description::well_known::Rfc3339, OffsetDateTime};

        let (endpoint, cancel, state) = spawn_server().await;
        let finished = db::import_book(
            &state,
            "finished.txt",
            b"finished book",
            "Finished Book",
            Some("Author A"),
            "text/plain",
            None,
        )
        .unwrap();
        let reading = db::import_book(
            &state,
            "reading.txt",
            b"reading book",
            "Reading Book",
            Some("Author B"),
            "text/plain",
            None,
        )
        .unwrap();
        let unread = db::import_book(
            &state,
            "unread.txt",
            b"unread book",
            "Unread Book",
            None,
            "text/plain",
            None,
        )
        .unwrap();
        let deleted = db::import_book(
            &state,
            "deleted.txt",
            b"deleted book",
            "Deleted Book",
            None,
            "text/plain",
            None,
        )
        .unwrap();

        db::save_progress(&state, &finished.id, "loc-end", 1.0, Some("End"), None).unwrap();
        db::save_progress(&state, &reading.id, "loc-mid", 0.45, Some("Mid"), None).unwrap();
        db::upsert_excerpt(
            &state,
            &finished.id,
            "loc-1",
            "Quote 1",
            Some("My note"),
            "yellow",
        )
        .unwrap();
        db::upsert_excerpt(&state, &reading.id, "loc-2", "Quote 2", None, "blue").unwrap();
        db::add_bookmark(&state, &reading.id, "loc-2", Some("Mark"), None).unwrap();
        db::delete_book(&state, &deleted.id).unwrap();

        // Insert sessions with explicit +08:00 timestamps:
        // Longest streak: 2026-11-01, 2026-11-02, 2026-11-03 (3 days)
        // Current streak (with now = 2026-11-10T12:00:00+08:00): 2026-11-09, 2026-11-10 (2 days)
        let sessions = [
            (
                "s1",
                &finished.id,
                "2026-11-01T08:30:00+08:00",
                "2026-11-01T09:00:00+08:00",
                1800i64,
            ),
            (
                "s2",
                &finished.id,
                "2026-11-02T21:00:00+08:00",
                "2026-11-02T21:20:00+08:00",
                1200i64,
            ),
            (
                "s3",
                &reading.id,
                "2026-11-03T21:15:00+08:00",
                "2026-11-03T21:25:00+08:00",
                600i64,
            ),
            (
                "s4",
                &reading.id,
                "2026-11-09T14:00:00+08:00",
                "2026-11-09T14:15:00+08:00",
                900i64,
            ),
            (
                "s5",
                &finished.id,
                "2026-11-10T08:10:00+08:00",
                "2026-11-10T08:20:00+08:00",
                600i64,
            ),
            (
                "s-deleted",
                &deleted.id,
                "2026-11-10T10:00:00+08:00",
                "2026-11-10T11:00:00+08:00",
                3600i64,
            ),
        ];
        {
            let conn = state.db.lock().unwrap();
            for (id, book_id, started, ended, duration) in sessions {
                let start_ts = OffsetDateTime::parse(started, &Rfc3339)
                    .unwrap()
                    .unix_timestamp()
                    .to_string();
                let end_ts = OffsetDateTime::parse(ended, &Rfc3339)
                    .unwrap()
                    .unix_timestamp()
                    .to_string();
                conn.execute(
                    "INSERT INTO reading_sessions(id,book_id,device_id,started_at,ended_at,duration_seconds,updated_at)
                     VALUES(?1,?2,?3,?4,?5,?6,?5)",
                    (id, book_id, &state.device_id, start_ts, end_ts, duration),
                )
                .unwrap();
            }
        }

        // Deterministic streak checks via reading::stats_at
        let now_today = OffsetDateTime::parse("2026-11-10T12:00:00+08:00", &Rfc3339).unwrap();
        let fixed_stats = serde_json::to_value(
            reading::stats_at(
                &state,
                reading::ReadingStatsInput {
                    utc_offset: Some("+08:00".into()),
                    ..Default::default()
                },
                now_today,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(fixed_stats["utcOffset"], "+08:00");
        assert_eq!(fixed_stats["library"]["totalBooks"], 3);
        assert_eq!(fixed_stats["library"]["finishedBooks"], 1);
        assert_eq!(fixed_stats["library"]["readingBooks"], 1);
        assert_eq!(fixed_stats["library"]["unreadBooks"], 1);
        assert_eq!(fixed_stats["library"]["excerpts"], 2);
        assert_eq!(fixed_stats["library"]["notes"], 1);
        assert_eq!(fixed_stats["library"]["bookmarks"], 1);
        assert_eq!(fixed_stats["totals"]["readingSeconds"], 5100);
        assert_eq!(fixed_stats["totals"]["sessionCount"], 5);
        assert_eq!(fixed_stats["totals"]["activeDays"], 5);
        assert_eq!(fixed_stats["totals"]["booksRead"], 2);
        assert_eq!(fixed_stats["totals"]["averageDailySeconds"], 1020);
        assert_eq!(fixed_stats["totals"]["averageSessionSeconds"], 1020);
        assert_eq!(fixed_stats["streaks"]["currentStreakDays"], 2);
        assert_eq!(fixed_stats["streaks"]["longestStreakDays"], 3);
        assert_eq!(fixed_stats["streaks"]["longestStreakStart"], "2026-11-01");
        assert_eq!(fixed_stats["streaks"]["longestStreakEnd"], "2026-11-03");
        assert_eq!(fixed_stats["streaks"]["readToday"], true);
        assert_eq!(fixed_stats["byWeekday"].as_array().unwrap().len(), 7);
        assert_eq!(fixed_stats["byHour"].as_array().unwrap().len(), 24);
        assert_eq!(fixed_stats["byHour"][8]["readingSeconds"], 2400);
        assert_eq!(fixed_stats["byHour"][8]["sessionCount"], 2);
        assert_eq!(fixed_stats["byHour"][21]["readingSeconds"], 1800);
        assert_eq!(fixed_stats["daily"].as_array().unwrap().len(), 5);
        assert_eq!(fixed_stats["topBooks"][0]["bookId"], finished.id);
        assert_eq!(fixed_stats["topBooks"][0]["readingSeconds"], 3600);
        assert_eq!(fixed_stats["topBooks"][0]["status"], "finished");
        assert_eq!(fixed_stats["topBooks"][1]["bookId"], reading.id);
        assert_eq!(fixed_stats["topBooks"][1]["readingSeconds"], 1500);
        assert_eq!(fixed_stats["topBooks"][1]["status"], "reading");

        // Streak continues if reader read yesterday (2026-11-11 with no session today)
        let now_next_day = OffsetDateTime::parse("2026-11-11T12:00:00+08:00", &Rfc3339).unwrap();
        let yesterday_streak = serde_json::to_value(
            reading::stats_at(
                &state,
                reading::ReadingStatsInput {
                    utc_offset: Some("+08:00".into()),
                    ..Default::default()
                },
                now_next_day,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(yesterday_streak["streaks"]["readToday"], false);
        assert_eq!(yesterday_streak["streaks"]["currentStreakDays"], 2);

        // Streak resets after missing a full day (2026-11-12)
        let now_broken = OffsetDateTime::parse("2026-11-12T12:00:00+08:00", &Rfc3339).unwrap();
        let broken_streak = serde_json::to_value(
            reading::stats_at(
                &state,
                reading::ReadingStatsInput {
                    utc_offset: Some("+08:00".into()),
                    ..Default::default()
                },
                now_broken,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(broken_streak["streaks"]["currentStreakDays"], 0);
        assert_eq!(broken_streak["streaks"]["longestStreakDays"], 3);

        // HTTP MCP calls
        let session = initialize(&endpoint).await;
        let call = |name: &str, arguments: Value| {
            post(
                &endpoint,
                Some("secret"),
                &session,
                json!({
                    "jsonrpc": "2.0", "id": 2, "method": "tools/call",
                    "params": {"name": name, "arguments": arguments}
                }),
            )
        };

        let (_, lib_stats) = call("library_stats", json!({})).await;
        let lib_stats = structured(&lib_stats);
        assert_eq!(lib_stats["books"], 3);
        assert_eq!(lib_stats["finishedBooks"], 1);
        assert_eq!(lib_stats["readingBooks"], 1);
        assert_eq!(lib_stats["unreadBooks"], 1);
        assert_eq!(lib_stats["totalReadingSeconds"], 5100);
        assert_eq!(lib_stats["readingDays"], 5);

        let (_, listed_books) = call("list_books", json!({})).await;
        let books_json = structured(&listed_books)["books"].as_array().unwrap();
        let unread_item = books_json
            .iter()
            .find(|item| item["id"] == unread.id)
            .unwrap();
        assert_eq!(unread_item["status"], "unread");
        assert_eq!(unread_item["progress"], 0.0);

        let (_, scoped_stats) = call(
            "get_reading_stats",
            json!({
                "from": "2026-11-02T00:00:00+08:00",
                "to": "2026-11-10T00:00:00+08:00",
                "topBooksLimit": 1
            }),
        )
        .await;
        let scoped_stats = structured(&scoped_stats);
        assert_eq!(scoped_stats["utcOffset"], "+08:00");
        assert_eq!(scoped_stats["totals"]["readingSeconds"], 2700);
        assert_eq!(scoped_stats["totals"]["sessionCount"], 3);
        assert_eq!(scoped_stats["totals"]["activeDays"], 3);
        assert_eq!(scoped_stats["daily"].as_array().unwrap().len(), 3);
        assert_eq!(scoped_stats["topBooks"].as_array().unwrap().len(), 1);
        assert_eq!(scoped_stats["topBooks"][0]["bookId"], reading.id);

        let (_, bad_offset) = call("get_reading_stats", json!({"utcOffset": "UTC+8"})).await;
        assert!(bad_offset["result"]["isError"] == true || bad_offset.get("error").is_some());

        let (_, sessions_page1) = call(
            "list_reading_sessions",
            json!({
                "from": "2026-11-02T00:00:00+08:00",
                "to": "2026-11-10T00:00:00+08:00",
                "limit": 2
            }),
        )
        .await;
        let sessions_page1 = structured(&sessions_page1);
        assert_eq!(sessions_page1["sessions"].as_array().unwrap().len(), 2);
        assert_eq!(sessions_page1["sessions"][0]["id"], "s4");
        assert_eq!(sessions_page1["sessions"][1]["id"], "s3");
        assert_eq!(sessions_page1["nextOffset"], 2);

        let (_, sessions_book) = call(
            "list_reading_sessions",
            json!({"bookId": finished.id}),
        )
        .await;
        let sessions_book = structured(&sessions_book);
        assert_eq!(sessions_book["sessions"].as_array().unwrap().len(), 3);
        assert!(sessions_book["nextOffset"].is_null());

        let (_, resource_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 9,
                "method": "resources/read",
                "params": {"uri": "leeef://stats"}
            }),
        )
        .await;
        let resource_text = resource_resp["result"]["contents"][0]["text"]
            .as_str()
            .unwrap();
        let resource_json: Value = serde_json::from_str(resource_text).unwrap();
        assert_eq!(resource_json["totals"]["readingSeconds"], 5100);

        cancel.cancel();
    }

    type MockObjects = std::sync::Arc<std::sync::Mutex<std::collections::HashMap<String, Vec<u8>>>>;
    type MockAuthHeaders = std::sync::Arc<std::sync::Mutex<Vec<Option<String>>>>;

    #[derive(Clone)]
    struct MockStorageState {
        objects: MockObjects,
        auth_headers: MockAuthHeaders,
        allow_delete: bool,
    }

    async fn spawn_mock_storage(allow_delete: bool) -> (String, MockObjects, MockAuthHeaders) {
        use axum::{
            body::Bytes,
            extract::{Path, State},
            http::{HeaderMap, StatusCode},
            routing::any,
            Router,
        };
        use std::collections::HashMap;
        use std::sync::{Arc, Mutex};

        let objects: MockObjects = Arc::new(Mutex::new(HashMap::new()));
        let auth_headers: MockAuthHeaders = Arc::new(Mutex::new(Vec::new()));
        let app_state = MockStorageState {
            objects: objects.clone(),
            auth_headers: auth_headers.clone(),
            allow_delete,
        };

        async fn handle(
            Path(path): Path<String>,
            method: axum::http::Method,
            headers: HeaderMap,
            State(state): State<MockStorageState>,
            body: Bytes,
        ) -> (StatusCode, Vec<u8>) {
            let auth = headers
                .get(axum::http::header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .map(ToOwned::to_owned);
            state.auth_headers.lock().unwrap().push(auth);
            match method.as_str() {
                "MKCOL" => (StatusCode::CREATED, Vec::new()),
                "PUT" => {
                    state.objects.lock().unwrap().insert(path, body.to_vec());
                    (StatusCode::OK, Vec::new())
                }
                "GET" => match state.objects.lock().unwrap().get(&path) {
                    Some(bytes) => (StatusCode::OK, bytes.clone()),
                    None => (StatusCode::NOT_FOUND, Vec::new()),
                },
                "DELETE" => {
                    if !state.allow_delete {
                        return (StatusCode::FORBIDDEN, Vec::new());
                    }
                    state.objects.lock().unwrap().remove(&path);
                    (StatusCode::NO_CONTENT, Vec::new())
                }
                _ => (StatusCode::METHOD_NOT_ALLOWED, Vec::new()),
            }
        }

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = Router::new()
            .route("/{*path}", any(handle))
            .with_state(app_state);
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (format!("http://{addr}"), objects, auth_headers)
    }

    #[tokio::test]
    async fn sync_tools_configure_test_redact_and_trigger_sync() {
        let (endpoint, cancel, state) = spawn_server().await;
        // Seed unrelated settings to verify update_sync_config preserves them.
        crate::trusted_sync::save_settings(
            &state,
            json!({"theme": "sepia", "fontSize": 18, "aiKey": "keep-this-ai-key"}),
        )
        .unwrap();

        let (storage_url, objects, _) = spawn_mock_storage(true).await;
        let (no_delete_url, _, _) = spawn_mock_storage(false).await;
        let session = initialize(&endpoint).await;

        let call = |name: &str, arguments: Value| {
            post(
                &endpoint,
                Some("secret"),
                &session,
                json!({
                    "jsonrpc": "2.0",
                    "id": 10,
                    "method": "tools/call",
                    "params": {"name": name, "arguments": arguments}
                }),
            )
        };

        // 1. Initial sync status is unconfigured and unpaired.
        let (_, initial) = call("get_sync_status", json!({})).await;
        let initial = structured(&initial);
        assert_eq!(initial["configured"], false);
        assert_eq!(initial["paired"], false);
        assert_eq!(initial["config"]["backend"], "");
        assert!(initial["hint"].as_str().unwrap().contains("update_sync_config"));

        // 2. trigger_sync fails clearly before configuration.
        let (_, unconfigured_trigger) = call("trigger_sync", json!({})).await;
        assert!(
            unconfigured_trigger["result"]["isError"] == true
                || unconfigured_trigger.get("error").is_some()
        );

        // 3. test_sync_connection verifies candidate S3 read/write/cleanup without saving.
        let (_, s3_test) = call(
            "test_sync_connection",
            json!({
                "backend": "s3",
                "endpoint": storage_url,
                "bucket": "books-bucket",
                "region": "auto",
                "accessKey": "AKIA-TEST-KEY",
                "secretKey": "SUPER-SECRET-VALUE",
                "prefix": "leeef-test"
            }),
        )
        .await;
        let s3_test = structured(&s3_test);
        assert_eq!(s3_test["ok"], true, "{s3_test:?}");
        assert_eq!(s3_test["canWrite"], true);
        assert_eq!(s3_test["canRead"], true);
        assert_eq!(s3_test["cleanedUp"], true);
        assert!(objects.lock().unwrap().is_empty());

        // Also succeeds when delete permission is absent (cleanedUp = false).
        let (_, no_delete_test) = call(
            "test_sync_connection",
            json!({
                "backend": "s3",
                "endpoint": no_delete_url,
                "bucket": "books-bucket",
                "accessKey": "AKIA-TEST-KEY",
                "secretKey": "SUPER-SECRET-VALUE"
            }),
        )
        .await;
        let no_delete_test = structured(&no_delete_test);
        assert_eq!(no_delete_test["ok"], true);
        assert_eq!(no_delete_test["cleanedUp"], false);

        // 4. Invalid update_sync_config is rejected at plan time.
        let (_, invalid_plan) = call(
            "update_sync_config",
            json!({"backend": "s3", "endpoint": "ftp://invalid.example.com", "bucket": "b"}),
        )
        .await;
        assert!(invalid_plan["result"]["isError"] == true || invalid_plan.get("error").is_some());

        // 5. Plan, confirm, and apply S3 sync config.
        let (_, plan_resp) = call(
            "update_sync_config",
            json!({
                "backend": "s3",
                "endpoint": storage_url,
                "bucket": "books-bucket",
                "region": "auto",
                "accessKey": "AKIA-TEST-KEY",
                "secretKey": "SUPER-SECRET-VALUE",
                "prefix": "leeef-test",
                "syncLibrary": true,
                "autoSync": true
            }),
        )
        .await;
        let plan = structured(&plan_resp);
        let plan_id = plan["planId"].as_str().unwrap().to_string();
        let summary = plan["summary"].as_str().unwrap();
        assert!(summary.contains("backend=s3"));
        assert!(summary.contains("bucket=books-bucket"));
        assert!(!summary.contains("SUPER-SECRET-VALUE"));
        assert!(!summary.contains("AKIA-TEST-KEY"));

        let (_, confirm_resp) = call("confirm_write", json!({"planId": plan_id})).await;
        let token = structured(&confirm_resp)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, apply_resp) = call(
            "apply_write",
            json!({"planId": plan_id, "confirmationToken": token}),
        )
        .await;
        assert_eq!(structured(&apply_resp)["applied"], true);

        // Verify unrelated settings were preserved and secrets were redacted in audit_events.
        let saved = crate::trusted_sync::load_settings_object(&state).unwrap();
        assert_eq!(saved["theme"], "sepia");
        assert_eq!(saved["fontSize"], 18);
        assert_eq!(saved["aiKey"], "keep-this-ai-key");
        assert_eq!(saved["syncBackend"], "s3");
        assert_eq!(saved["syncBucket"], "books-bucket");
        assert_eq!(saved["syncLibrary"], true);

        let audit_params: String = {
            let db = state.db.lock().unwrap();
            db.query_row(
                "SELECT parameters_json FROM audit_events WHERE action = 'update_sync_config' ORDER BY occurred_at DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .unwrap()
        };
        assert!(!audit_params.contains("SUPER-SECRET-VALUE"));
        assert!(!audit_params.contains("AKIA-TEST-KEY"));
        assert!(audit_params.contains("[REDACTED]"));

        // 6. get_sync_status and leeef://sync return redacted config (no secrets).
        let (_, after_status_resp) = call("get_sync_status", json!({})).await;
        let after_status_text = after_status_resp.to_string();
        assert!(!after_status_text.contains("SUPER-SECRET-VALUE"));
        assert!(!after_status_text.contains("AKIA-TEST-KEY"));
        let after_status = structured(&after_status_resp);
        assert_eq!(after_status["configured"], true);
        assert_eq!(after_status["paired"], false);
        assert_eq!(after_status["libraryEnabled"], true);
        assert_eq!(after_status["config"]["backend"], "s3");
        assert_eq!(after_status["config"]["bucket"], "books-bucket");
        assert_eq!(after_status["config"]["accessKeyConfigured"], true);
        assert_eq!(after_status["config"]["secretKeyConfigured"], true);

        let (_, sync_resource) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 11,
                "method": "resources/read",
                "params": {"uri": "leeef://sync"}
            }),
        )
        .await;
        let sync_resource_text = sync_resource["result"]["contents"][0]["text"]
            .as_str()
            .unwrap();
        assert!(!sync_resource_text.contains("SUPER-SECRET-VALUE"));
        let sync_resource_json: Value = serde_json::from_str(sync_resource_text).unwrap();
        assert_eq!(sync_resource_json["configured"], true);
        assert_eq!(sync_resource_json["config"]["bucket"], "books-bucket");

        // 7. test_sync_connection with empty args tests the saved backend.
        let (_, saved_test) = call("test_sync_connection", json!({})).await;
        assert_eq!(structured(&saved_test)["ok"], true);

        // 8. trigger_sync before pairing returns a clear non-fatal hint.
        let (_, pre_pair_sync) = call("trigger_sync", json!({})).await;
        let pre_pair = structured(&pre_pair_sync);
        assert_eq!(pre_pair["ok"], false);
        assert_eq!(pre_pair["triggered"], false);
        assert!(pre_pair["message"].as_str().unwrap().contains("Settings -> Sync"));

        // 9. Once sync space is initialized, trigger_sync publishes encrypted documents.
        crate::trusted_sync::ensure_space_for_test(&state).unwrap();
        let (_, synced_resp) = call("trigger_sync", json!({})).await;
        let synced = structured(&synced_resp);
        assert_eq!(synced["ok"], true, "{synced:?}");
        assert_eq!(synced["triggered"], true);
        assert!(synced["status"]["lastSuccessAt"].as_u64().is_some());
        assert!(!objects.lock().unwrap().is_empty());

        // 10. Replacing an existing backend warns in plan summary.
        let (webdav_url, _, _) = spawn_mock_storage(true).await;
        let (_, replace_plan) = call(
            "update_sync_config",
            json!({
                "backend": "webdav",
                "endpoint": webdav_url,
                "username": "alice",
                "password": "webdav-secret-password"
            }),
        )
        .await;
        let replace_summary = structured(&replace_plan)["summary"].as_str().unwrap();
        assert!(replace_summary.contains("backend=webdav"));
        assert!(replace_summary.contains("(replaces existing sync backend)"));
        assert!(!replace_summary.contains("webdav-secret-password"));

        cancel.cancel();
    }

    #[tokio::test]
    async fn test_sync_connection_does_not_leak_saved_credentials_to_different_endpoint() {
        let (endpoint, cancel, state) = spawn_server().await;
        let (trusted_url, _, _) = spawn_mock_storage(true).await;
        let (other_url, _, other_auth_headers) = spawn_mock_storage(true).await;

        crate::trusted_sync::save_settings(
            &state,
            json!({
                "syncBackend": "webdav",
                "syncEndpoint": trusted_url,
                "syncUsername": "saved-user",
                "syncPassword": "saved-secret-password"
            }),
        )
        .unwrap();

        let session = initialize(&endpoint).await;
        let (_, resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 12,
                "method": "tools/call",
                "params": {
                    "name": "test_sync_connection",
                    "arguments": {
                        "backend": "webdav",
                        "endpoint": other_url
                    }
                }
            }),
        )
        .await;
        assert_eq!(structured(&resp)["ok"], true);
        // The candidate endpoint MUST NOT receive the saved Basic Auth credentials.
        let captured = other_auth_headers.lock().unwrap();
        assert!(!captured.is_empty());
        assert!(
            captured.iter().all(Option::is_none),
            "saved credentials leaked to candidate endpoint: {captured:?}"
        );

        // Changing WebDAV endpoint via update_sync_config without password must clear old credentials.
        let (_, plan_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 13,
                "method": "tools/call",
                "params": {
                    "name": "update_sync_config",
                    "arguments": {
                        "endpoint": other_url
                    }
                }
            }),
        )
        .await;
        let plan_id = structured(&plan_resp)["planId"].as_str().unwrap().to_string();
        let (_, confirm_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 14,
                "method": "tools/call",
                "params": {"name": "confirm_write", "arguments": {"planId": plan_id}}
            }),
        )
        .await;
        let token = structured(&confirm_resp)["confirmationToken"]
            .as_str()
            .unwrap()
            .to_string();
        let (_, apply_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 15,
                "method": "tools/call",
                "params": {
                    "name": "apply_write",
                    "arguments": {"planId": plan_id, "confirmationToken": token}
                }
            }),
        )
        .await;
        assert_eq!(structured(&apply_resp)["applied"], true);
        let updated = crate::trusted_sync::load_settings_object(&state).unwrap();
        assert!(updated.get("syncPassword").is_none());
        assert!(updated.get("syncUsername").is_none());

        // Changing S3 endpoint without explicit new credentials must be rejected.
        crate::trusted_sync::save_settings(
            &state,
            json!({
                "syncBackend": "s3",
                "syncEndpoint": trusted_url,
                "syncBucket": "books",
                "syncAccessKey": "SAVED-AK",
                "syncSecretKey": "SAVED-SK"
            }),
        )
        .unwrap();
        let (_, rejected_s3) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 16,
                "method": "tools/call",
                "params": {
                    "name": "update_sync_config",
                    "arguments": {"endpoint": other_url}
                }
            }),
        )
        .await;
        assert!(
            rejected_s3["result"]["isError"] == true || rejected_s3.get("error").is_some(),
            "expected endpoint change without S3 credentials to fail: {rejected_s3:?}"
        );

        cancel.cancel();
    }

    #[tokio::test]
    async fn test_sync_connection_reports_s3_xml_error_code() {
        use axum::{http::StatusCode, routing::any, Router};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let router = Router::new().route(
            "/{*path}",
            any(|| async {
                (
                    StatusCode::NOT_FOUND,
                    "<Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist</Message></Error>",
                )
            }),
        );
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let (endpoint, cancel, _) = spawn_server().await;
        let session = initialize(&endpoint).await;
        let (_, resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 20,
                "method": "tools/call",
                "params": {
                    "name": "test_sync_connection",
                    "arguments": {
                        "backend": "s3",
                        "endpoint": format!("http://{addr}"),
                        "bucket": "missing-bucket",
                        "accessKey": "AK",
                        "secretKey": "SK"
                    }
                }
            }),
        )
        .await;
        let result = structured(&resp);
        assert_eq!(result["ok"], false);
        assert_eq!(result["canWrite"], false);
        assert!(
            result["message"].as_str().unwrap().contains("NoSuchBucket"),
            "{result:?}"
        );
        cancel.cancel();
    }

    #[tokio::test]
    async fn book_content_toc_pagination_search_and_resources() {
        let (endpoint, cancel, state) = spawn_server().await;
        let epub = db::import_book(
            &state,
            "structured.epub",
            &super::content::test_fixtures::structured_epub_bytes(),
            "Structured Guide",
            Some("Leeef"),
            "application/epub+zip",
            None,
        )
        .unwrap();
        db::save_progress(
            &state,
            &epub.id,
            "epubcfi(/6/4!/4/2/1:0)",
            0.42,
            Some("第二章 深入"),
            None,
        )
        .unwrap();

        let pdf = db::import_book(
            &state,
            "systems.pdf",
            &super::content::test_fixtures::sample_pdf_bytes(),
            "Systems PDF",
            Some("Author"),
            "application/pdf",
            None,
        )
        .unwrap();

        // Insert a cloud-only placeholder book (not available locally) to verify skippedBooks in cross-book search.
        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "INSERT INTO books(id, sha256, title, author, media_type, file_path, is_available_locally, is_deleted, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, NULL, 0, 0, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
                rusqlite::params!["cloud-only", "deadbeef", "Cloud Only Book", "Remote", "application/epub+zip"],
            )
            .unwrap();
        }

        let session = initialize(&endpoint).await;
        let call = |id: u64, name: &str, arguments: Value| {
            post(
                &endpoint,
                Some("secret"),
                &session,
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "tools/call",
                    "params": {"name": name, "arguments": arguments}
                }),
            )
        };

        // 1. get_book_toc on EPUB returns spine-ordered chapters, anchor offset, and current chapter.
        let (_, toc_resp) = call(1, "get_book_toc", json!({"bookId": epub.id})).await;
        let toc = structured(&toc_resp);
        assert_eq!(toc["totalChapters"], 3);
        assert_eq!(toc["chapters"][0]["title"], "第一章 起点");
        assert_eq!(toc["chapters"][1]["title"], "第二章 深入");
        assert_eq!(toc["chapters"][2]["title"], "第十章 尾声");
        assert_eq!(toc["currentChapterIndex"], 1);
        let anchor_offset = toc["toc"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["title"] == "2.1 熵增原理")
            .unwrap()["charOffset"]
            .as_u64()
            .unwrap();

        // 2. get_book_content supports chapterIndex + anchor offset + limit pagination.
        let (_, ch_resp) = call(
            2,
            "get_book_content",
            json!({"bookId": epub.id, "chapterIndex": 1, "offset": anchor_offset, "limit": 20}),
        )
        .await;
        let ch = structured(&ch_resp);
        assert!(
            ch["content"].as_str().unwrap().starts_with("2.1 熵增原理"),
            "{ch:?}"
        );
        assert_eq!(ch["hasMore"], true);
        assert_eq!(ch["prevChapterIndex"], 0);
        assert_eq!(ch["nextChapterIndex"], 2);
        let next_offset = ch["nextOffset"].as_u64().unwrap();
        let (_, ch_next_resp) = call(
            3,
            "get_book_content",
            json!({"bookId": epub.id, "chapterIndex": 1, "offset": next_offset, "limit": 200}),
        )
        .await;
        let ch_next = structured(&ch_next_resp);
        assert_eq!(ch_next["hasMore"], false);
        assert!(ch_next["content"].as_str().unwrap().contains("Entropy"));

        // 3. PDF reading via startPage/endPage works over MCP.
        let (_, pdf_page_resp) = call(
            4,
            "get_book_content",
            json!({"bookId": pdf.id, "startPage": 2, "endPage": 2}),
        )
        .await;
        let pdf_page = structured(&pdf_page_resp);
        assert_eq!(pdf_page["totalPages"], 2);
        assert!(pdf_page["content"]
            .as_str()
            .unwrap()
            .contains("feedback loops"));

        // 4. Cross-book search_book_content finds matches in BOTH the EPUB and PDF and reports skippedBooks=1.
        let (_, search_resp) = call(
            5,
            "search_book_content",
            json!({"queries": ["entropy", "熵增"], "contextChars": 50}),
        )
        .await;
        let search = structured(&search_resp);
        assert_eq!(search["searchedBooks"], 2, "{search:?}");
        assert_eq!(search["skippedBooks"], 1, "{search:?}");
        let matches = search["matches"].as_array().unwrap();
        assert!(matches.iter().any(|m| m["bookId"] == epub.id));
        assert!(matches
            .iter()
            .any(|m| m["bookId"] == pdf.id && m["page"] == 1));

        // 5. New MCP resources leeef://books/{id}/toc and leeef://books/{id}/chapters/{idx}.
        let (_, toc_res) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "resources/read",
                "params": {"uri": format!("leeef://books/{}/toc", epub.id)}
            }),
        )
        .await;
        let toc_text = toc_res["result"]["contents"][0]["text"].as_str().unwrap();
        assert!(toc_text.contains("第十章 尾声"), "{toc_text}");

        let (_, chap_res) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "resources/read",
                "params": {"uri": format!("leeef://books/{}/chapters/2", epub.id)}
            }),
        )
        .await;
        let chap_text = chap_res["result"]["contents"][0]["text"].as_str().unwrap();
        assert!(chap_text.contains("最后一章的内容"), "{chap_text}");

        cancel.cancel();
    }

    #[tokio::test]
    async fn cloud_placeholder_book_downloads_on_demand_for_mcp_reading() {
        let (storage_url, objects, _) = spawn_mock_storage(true).await;
        let (endpoint, cancel, state) = spawn_server().await;

        // Configure S3 sync + paired E2EE space and upload an EPUB from this device.
        let sync_cfg = json!({
            "syncBackend": "s3",
            "syncEndpoint": storage_url,
            "syncBucket": "books-bucket",
            "syncRegion": "auto",
            "syncAccessKey": "AKIA-TEST",
            "syncSecretKey": "SECRET-TEST",
            "syncPrefix": "leeef-ondemand",
            "syncLibrary": true,
            "autoSync": false
        });
        crate::trusted_sync::save_settings(&state, sync_cfg).unwrap();
        crate::trusted_sync::ensure_space_for_test(&state).unwrap();

        let epub_bytes = super::content::test_fixtures::structured_epub_bytes();
        let book = db::import_book(
            &state,
            "cloud.epub",
            &epub_bytes,
            "Cloud Synced Book",
            Some("Leeef"),
            "application/epub+zip",
            None,
        )
        .unwrap();

        let runtime = crate::trusted_sync::SyncRuntime::default();
        crate::trusted_sync::sync_now_optional_app(None, &state, &runtime)
            .await
            .unwrap();
        assert!(
            !objects.lock().unwrap().is_empty(),
            "expected encrypted book object in mock S3"
        );

        // Turn the local book into a cloud-only placeholder by removing its local file & asset cache.
        if let Some(local_path) = book.file_path.as_deref() {
            let _ = std::fs::remove_file(local_path);
        }
        if let Ok(asset) = crate::library_sync::asset_path(&state, &book.sha256) {
            let _ = std::fs::remove_file(asset);
        }
        {
            let conn = state.db.lock().unwrap();
            conn.execute(
                "UPDATE books SET file_path = NULL, is_available_locally = 0 WHERE id = ?1",
                rusqlite::params![book.id],
            )
            .unwrap();
        }
        assert!(
            !db::list_books(&state)
                .unwrap()
                .into_iter()
                .find(|b| b.id == book.id)
                .unwrap()
                .is_available_locally
        );

        // Calling get_book_toc and get_book_content over MCP transparently downloads the book on demand.
        let session = initialize(&endpoint).await;
        let (_, toc_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 30,
                "method": "tools/call",
                "params": {"name": "get_book_toc", "arguments": {"bookId": book.id}}
            }),
        )
        .await;
        let toc = structured(&toc_resp);
        assert_eq!(toc["totalChapters"], 3, "{toc_resp:?}");

        let (_, content_resp) = post(
            &endpoint,
            Some("secret"),
            &session,
            json!({
                "jsonrpc": "2.0",
                "id": 31,
                "method": "tools/call",
                "params": {"name": "get_book_content", "arguments": {"bookId": book.id, "chapterIndex": 0}}
            }),
        )
        .await;
        let content = structured(&content_resp);
        assert!(
            content["content"].as_str().unwrap().contains("这是重点内容"),
            "{content_resp:?}"
        );

        cancel.cancel();
    }

    #[test]
    fn custom_bind_host_port_and_token_rotation_persist_and_validate() {
        let root = tempfile::tempdir().unwrap();
        let state = db::open(root.path().to_owned()).unwrap();
        let handle = McpHandle::restore_with_default(
            &state,
            None,
            crate::trusted_sync::SyncRuntime::default(),
            true,
        );
        let initial = handle.status(&state).unwrap();
        assert!(initial.running);
        assert_eq!(initial.bind_host, "127.0.0.1");
        assert!(!initial.is_remote_bind);
        assert!(!initial.is_wildcard_bind);
        assert_eq!(initial.preferred_port, None);
        let original_token = initial.token.clone().unwrap();

        // Reject invalid bind host without interrupting the running server.
        assert!(handle
            .update_config(&state, "not-an-ip.example".into(), None)
            .is_err());
        assert!(handle.status(&state).unwrap().running);

        // Reject invalid port 0 without interrupting the running server.
        assert!(handle
            .update_config(&state, "127.0.0.1".into(), Some(0))
            .is_err());
        assert!(handle.status(&state).unwrap().running);

        // Find a free ephemeral port and configure a fixed port + wildcard bind.
        let free_listener = tauri::async_runtime::block_on(server::bind(0)).unwrap();
        let fixed_port = free_listener.local_addr().unwrap().port();
        drop(free_listener);

        let wildcard_status = handle
            .update_config(&state, "0.0.0.0".into(), Some(fixed_port))
            .unwrap();
        assert!(wildcard_status.running);
        assert_eq!(wildcard_status.bind_host, "0.0.0.0");
        assert_eq!(wildcard_status.preferred_port, Some(fixed_port));
        assert_eq!(wildcard_status.active_port, Some(fixed_port));
        assert!(wildcard_status.is_wildcard_bind);
        assert!(wildcard_status.is_remote_bind);
        assert_eq!(wildcard_status.endpoint, None);
        assert!(!wildcard_status.reachable_endpoints.is_empty());
        assert_eq!(wildcard_status.token.as_deref(), Some(original_token.as_str()));

        // Rotate token keeps bind_host and preferred_port while issuing a new token.
        let rotated = handle.rotate_token(&state).unwrap();
        assert!(rotated.running);
        assert_eq!(rotated.bind_host, "0.0.0.0");
        assert_eq!(rotated.preferred_port, Some(fixed_port));
        assert_eq!(rotated.active_port, Some(fixed_port));
        assert_ne!(rotated.token.as_deref(), Some(original_token.as_str()));

        // Stopping preserves configured bind_host and preferred_port, and restart uses them.
        let stopped = handle.stop(&state).unwrap();
        assert!(!stopped.running);
        assert_eq!(stopped.bind_host, "0.0.0.0");
        assert_eq!(stopped.preferred_port, Some(fixed_port));

        let restarted = handle.start(&state).unwrap();
        assert!(restarted.running);
        assert_eq!(restarted.bind_host, "0.0.0.0");
        assert_eq!(restarted.active_port, Some(fixed_port));
        assert_ne!(restarted.token, rotated.token);

        // Fixed port conflict sets status.error cleanly instead of falling back to a random port.
        let occupied_listener = tauri::async_runtime::block_on(server::bind(0)).unwrap();
        let occupied_port = occupied_listener.local_addr().unwrap().port();
        let conflict = handle
            .update_config(&state, "127.0.0.1".into(), Some(occupied_port))
            .unwrap();
        assert!(!conflict.running);
        assert!(conflict.error.is_some());
        assert_eq!(conflict.preferred_port, Some(occupied_port));
        drop(occupied_listener);

        handle.stop(&state).unwrap();
    }

    #[tokio::test]
    async fn blocks_dns_rebinding_host_and_cross_origin_requests() {
        let (endpoint, cancel, _) = spawn_server().await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let bad_host = client
            .post(&endpoint)
            .header("Content-Type", "application/json")
            .header("Host", "evil.com:50467")
            .header("Authorization", "Bearer secret")
            .body("{}")
            .send()
            .await
            .unwrap();
        assert_eq!(bad_host.status(), reqwest::StatusCode::FORBIDDEN);

        let cross_origin = client
            .post(&endpoint)
            .header("Content-Type", "application/json")
            .header("Origin", "https://evil.com")
            .header("Authorization", "Bearer secret")
            .body("{}")
            .send()
            .await
            .unwrap();
        assert_eq!(cross_origin.status(), reqwest::StatusCode::FORBIDDEN);

        cancel.cancel();
    }
}
