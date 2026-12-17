mod opds;
mod webdav;

use std::collections::HashMap;
use std::error::Error as _;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT, AUTHORIZATION, CONTENT_TYPE, LOCATION};
use reqwest::{Client, Method, StatusCode, Url};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

use crate::db::{self, AppState};
use crate::epub;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const CATALOG_READ_TIMEOUT: Duration = Duration::from_secs(45);
const DOWNLOAD_READ_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_REDIRECTS: usize = 5;
const MAX_CATALOG_BYTES: usize = 16 * 1024 * 1024;
const MAX_OPENSEARCH_BYTES: usize = 512 * 1024;
const MAX_COVER_BYTES: usize = 8 * 1024 * 1024;
const MAX_BOOK_DOWNLOAD_BYTES: u64 = 256 * 1024 * 1024;
const MAX_CACHED_COVERS: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkLibraryKind {
    Opds,
    Webdav,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkLibraryAuthType {
    #[default]
    None,
    Basic,
    Bearer,
    Header,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkLibraryConfig {
    pub id: String,
    pub name: String,
    pub kind: NetworkLibraryKind,
    pub url: String,
    #[serde(default)]
    pub auth_type: NetworkLibraryAuthType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header_value: Option<String>,
    #[serde(default)]
    pub allow_insecure_tls: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CatalogEntryKind {
    Navigation,
    Book,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSearchInfo {
    pub template_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFacetLink {
    pub title: String,
    pub href: String,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFacetGroup {
    pub title: String,
    pub links: Vec<CatalogFacetLink>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogAcquisition {
    pub href: String,
    pub media_type: String,
    pub format_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    pub supported: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub id: String,
    pub kind: CatalogEntryKind,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(default)]
    pub authors: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(default)]
    pub subjects: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub navigation_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbnail_url: Option<String>,
    #[serde(default)]
    pub acquisitions: Vec<CatalogAcquisition>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_book_id: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPage {
    pub source_id: String,
    pub kind: NetworkLibraryKind,
    pub title: String,
    pub current_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<CatalogSearchInfo>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prev_url: Option<String>,
    #[serde(default)]
    pub facets: Vec<CatalogFacetGroup>,
    #[serde(default)]
    pub entries: Vec<CatalogEntry>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkLibraryTestResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protocol_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub entry_count: usize,
    pub message: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadNetworkBookRequest {
    pub source_id: String,
    pub remote_key: String,
    pub url: String,
    pub title: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub media_type: Option<String>,
    pub cover_url: Option<String>,
    pub target_shelf_id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkBookDownloadOutcome {
    pub book: db::Book,
    pub imported: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadProgressEvent {
    source_id: String,
    remote_key: String,
    received_bytes: u64,
    total_bytes: Option<u64>,
}

pub async fn test_connection(draft: NetworkLibraryConfig) -> Result<NetworkLibraryTestResult, String> {
    let base_url = validate_source_config(&draft)?;
    match fetch_catalog_page(&draft, &base_url, None).await {
        Ok(page) => {
            let entry_count = page.entries.len();
            let title = page.title.clone();
            let protocol_version = page.protocol_version.clone();
            let message = match protocol_version.as_deref() {
                Some("opds-2.0") => format!("连接成功（OPDS 2.0），读取到 {entry_count} 条记录"),
                Some("opds-1.2") => format!("连接成功（OPDS 1.2），读取到 {entry_count} 条记录"),
                Some("webdav") => format!("连接成功（WebDAV），读取到 {entry_count} 条记录"),
                _ => format!("连接成功，读取到 {entry_count} 条记录"),
            };
            Ok(NetworkLibraryTestResult {
                ok: true,
                protocol_version,
                title: Some(title),
                entry_count,
                message,
            })
        }
        Err(message) => Ok(NetworkLibraryTestResult {
            ok: false,
            protocol_version: None,
            title: None,
            entry_count: 0,
            message,
        }),
    }
}

pub async fn browse(
    state: &AppState,
    source_id: &str,
    url: Option<&str>,
    query: Option<&str>,
) -> Result<CatalogPage, String> {
    let source = load_source_by_id(state, source_id)?;
    let base_url = validate_source_config(&source)?;
    let target_url = match (url.map(str::trim).filter(|s| !s.is_empty()), query.map(str::trim).filter(|s| !s.is_empty())) {
        (Some(template), Some(q)) if source.kind == NetworkLibraryKind::Opds => {
            opds::expand_search_template(template, q)?
        }
        (Some(raw), _) => parse_http_url(raw)?,
        (None, Some(q)) if source.kind == NetworkLibraryKind::Opds => {
            opds::expand_search_template(base_url.as_str(), q)?
        }
        (None, _) => base_url.clone(),
    };

    let mut page = fetch_catalog_page(&source, &target_url, Some(&base_url)).await?;
    attach_local_book_ids(state, &source.id, &mut page.entries)?;
    Ok(page)
}

pub async fn fetch_cover(
    state: &AppState,
    source_id: &str,
    raw_url: &str,
) -> Result<Vec<u8>, String> {
    let source = load_source_by_id(state, source_id)?;
    let base_url = validate_source_config(&source)?;
    let cover_url = parse_http_url(raw_url)?;

    let cache_dir = state.root.join("cache").join("network-covers");
    let cache_key = db::sha256_hex(format!("{}\n{}", source.id, cover_url.as_str()).as_bytes());
    let cache_path = cache_dir.join(format!("{cache_key}.img"));
    if let Ok(cached) = fs::read(&cache_path) {
        if !cached.is_empty() {
            return Ok(cached);
        }
    }

    let bytes = download_cover_bytes(&source, &base_url, &cover_url).await?;
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    if fs::create_dir_all(&cache_dir).is_ok() {
        let _ = fs::write(&cache_path, &bytes);
        prune_cover_cache(&cache_dir);
    }
    Ok(bytes)
}

pub async fn download_book(
    app: &AppHandle,
    state: &AppState,
    request: DownloadNetworkBookRequest,
) -> Result<NetworkBookDownloadOutcome, String> {
    let source = load_source_by_id(state, &request.source_id)?;
    let base_url = validate_source_config(&source)?;
    let target_url = parse_http_url(&request.url)?;

    let client = build_client(source.allow_insecure_tls, DOWNLOAD_READ_TIMEOUT)?;
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("*/*"));
    let (mut response, final_url) =
        send_with_redirects(&client, Method::GET, target_url, headers, None, &source, &base_url)
            .await?;

    let status = response.status();
    if !status.is_success() {
        return Err(format_http_status_error(status, "下载电子书失败"));
    }

    let total_bytes = response.content_length();
    if let Some(len) = total_bytes {
        if len > MAX_BOOK_DOWNLOAD_BYTES {
            return Err("电子书文件超过 256 MiB 限制".into());
        }
    }

    let response_content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let disposition_name = response
        .headers()
        .get("content-disposition")
        .and_then(|v| v.to_str().ok())
        .and_then(extract_content_disposition_filename);

    let tmp_dir = state.root.join("tmp");
    fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let tmp_path = tmp_dir.join(format!("net-download-{}.part", Uuid::new_v4()));
    let _cleanup = TempFileGuard(tmp_path.clone());

    let mut file = File::create(&tmp_path).map_err(|e| e.to_string())?;
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();
    let emit_progress = |received_bytes: u64| {
        let _ = app.emit(
            "network-library-download-progress",
            DownloadProgressEvent {
                source_id: request.source_id.clone(),
                remote_key: request.remote_key.clone(),
                received_bytes,
                total_bytes,
            },
        );
    };
    emit_progress(0);

    while let Some(chunk) = response.chunk().await.map_err(format_reqwest_error)? {
        received = received.saturating_add(chunk.len() as u64);
        if received > MAX_BOOK_DOWNLOAD_BYTES {
            return Err("电子书文件超过 256 MiB 限制".into());
        }
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        if last_emit.elapsed() >= Duration::from_millis(120) {
            emit_progress(received);
            last_emit = Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    emit_progress(received);

    if received == 0 {
        return Err("下载的文件为空".into());
    }

    let bytes = fs::read(&tmp_path).map_err(|e| e.to_string())?;

    let (media_type, ext) = detect_downloaded_format(
        &bytes,
        response_content_type.as_deref(),
        request.media_type.as_deref(),
        disposition_name.as_deref(),
        final_url.as_str(),
    )?;

    let cover_bytes = if let Some(cover_raw) = request
        .cover_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if let Ok(cover_url) = parse_http_url(cover_raw) {
            download_cover_bytes(&source, &base_url, &cover_url)
                .await
                .ok()
                .filter(|b| !b.is_empty())
        } else {
            None
        }
    } else {
        None
    };

    let filename = build_import_filename(
        disposition_name.as_deref(),
        final_url.path(),
        &request.title,
        ext,
    );

    let state_clone = state.clone();
    let req_title = request.title.clone();
    let req_author = request.author.clone();
    let req_description = request.description.clone();
    let req_shelf = request.target_shelf_id.clone();
    let source_id = request.source_id.clone();
    let remote_key = request.remote_key.clone();
    let remote_url = request.url.clone();

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let mut package = epub::Package::open(&bytes, &media_type);
        let (title, author) = epub::import_metadata(
            package.as_ref(),
            &filename,
            Some(req_title).filter(|s| !s.trim().is_empty()),
            req_author.filter(|s| !s.trim().is_empty()),
        );
        let embedded_cover = package.as_mut().and_then(|pkg| pkg.cover());
        let cover = embedded_cover.or(cover_bytes);

        let mut outcome = db::open_or_import_book(
            &state_clone,
            &filename,
            &bytes,
            None,
            &title,
            author.as_deref(),
            &media_type,
            cover.as_deref(),
        )?;

        if outcome.imported {
            if let Some(desc) = req_description
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if outcome
                    .book
                    .description
                    .as_deref()
                    .map(str::trim)
                    .unwrap_or("")
                    .is_empty()
                {
                    let _ = db::update_book(&state_clone, &outcome.book.id, None, None, None, Some(desc));
                    outcome.book.description = Some(desc.to_owned());
                }
            }
            if let Some(shelf_id) = req_shelf
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if db::add_book_to_shelf(&state_clone, shelf_id, &outcome.book.id, 0).is_ok()
                    && !outcome.book.shelf_ids.iter().any(|id| id == shelf_id)
                {
                    outcome.book.shelf_ids.push(shelf_id.to_owned());
                }
            }
        }

        record_network_download(
            &state_clone,
            &source_id,
            &remote_key,
            &outcome.book.id,
            &remote_url,
        )?;

        Ok::<NetworkBookDownloadOutcome, String>(NetworkBookDownloadOutcome {
            book: outcome.book,
            imported: outcome.imported,
        })
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(outcome)
}

async fn fetch_catalog_page(
    source: &NetworkLibraryConfig,
    target_url: &Url,
    origin_base: Option<&Url>,
) -> Result<CatalogPage, String> {
    let base_url = match origin_base {
        Some(url) => url.clone(),
        None => validate_source_config(source)?,
    };
    let client = build_client(source.allow_insecure_tls, CATALOG_READ_TIMEOUT)?;

    match source.kind {
        NetworkLibraryKind::Opds => {
            let mut headers = HeaderMap::new();
            headers.insert(
                ACCEPT,
                HeaderValue::from_static(
                    "application/opds+json, application/atom+xml;profile=opds-catalog, application/atom+xml, application/xml, text/xml, */*;q=0.5",
                ),
            );
            let (response, final_url) = send_with_redirects(
                &client,
                Method::GET,
                target_url.clone(),
                headers,
                None,
                source,
                &base_url,
            )
            .await?;

            let status = response.status();
            if !status.is_success() {
                return Err(format_http_status_error(status, "加载网络书库失败"));
            }
            let content_type = response
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            let body_bytes = read_limited_bytes(response, MAX_CATALOG_BYTES).await?;
            let body_text = decode_text(&body_bytes);

            let mut parsed = opds::parse_opds_document(
                &source.id,
                &source.name,
                &final_url,
                content_type.as_deref(),
                &body_text,
            )?;

            if parsed.page.search.is_none() {
                if let Some(os_raw) = parsed.opensearch_url.take() {
                    if let Ok(os_url) = parse_http_url(&os_raw) {
                        if let Ok(Some(search_info)) =
                            fetch_opensearch(&client, source, &base_url, os_url).await
                        {
                            parsed.page.search = Some(search_info);
                        }
                    }
                }
            }

            Ok(parsed.page)
        }
        NetworkLibraryKind::Webdav => {
            let method = Method::from_bytes(b"PROPFIND").map_err(|e| e.to_string())?;
            let mut headers = HeaderMap::new();
            headers.insert(
                HeaderName::from_static("depth"),
                HeaderValue::from_static("1"),
            );
            headers.insert(
                CONTENT_TYPE,
                HeaderValue::from_static("application/xml; charset=utf-8"),
            );
            let (response, final_url) = send_with_redirects(
                &client,
                method,
                target_url.clone(),
                headers,
                Some(webdav::PROPFIND_BODY.as_bytes().to_vec()),
                source,
                &base_url,
            )
            .await?;

            let status = response.status();
            if status == StatusCode::METHOD_NOT_ALLOWED {
                return Err("目标服务器不支持 WebDAV 目录浏览（PROPFIND）".into());
            }
            if !(status.is_success() || status == StatusCode::MULTI_STATUS) {
                return Err(format_http_status_error(status, "加载 WebDAV 目录失败"));
            }
            let body_bytes = read_limited_bytes(response, MAX_CATALOG_BYTES).await?;
            let body_text = decode_text(&body_bytes);
            webdav::parse_webdav_propfind(&source.id, &source.name, &final_url, &body_text)
        }
    }
}

async fn fetch_opensearch(
    client: &Client,
    source: &NetworkLibraryConfig,
    base_url: &Url,
    os_url: Url,
) -> Result<Option<CatalogSearchInfo>, String> {
    let mut headers = HeaderMap::new();
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/opensearchdescription+xml, application/xml, text/xml, */*;q=0.5"),
    );
    let (response, final_url) =
        send_with_redirects(client, Method::GET, os_url, headers, None, source, base_url).await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let bytes = read_limited_bytes(response, MAX_OPENSEARCH_BYTES).await?;
    let text = decode_text(&bytes);
    opds::parse_opensearch_template(&final_url, &text)
}

async fn download_cover_bytes(
    source: &NetworkLibraryConfig,
    base_url: &Url,
    cover_url: &Url,
) -> Result<Vec<u8>, String> {
    let client = build_client(source.allow_insecure_tls, CATALOG_READ_TIMEOUT)?;
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("image/*, */*;q=0.5"));
    let (response, _) = send_with_redirects(
        &client,
        Method::GET,
        cover_url.clone(),
        headers,
        None,
        source,
        base_url,
    )
    .await?;
    if !response.status().is_success() {
        return Ok(Vec::new());
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_ascii_lowercase);
    let bytes = read_limited_bytes(response, MAX_COVER_BYTES).await?;
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    let looks_like_image = content_type
        .as_deref()
        .map(|ct| ct.starts_with("image/"))
        .unwrap_or(false)
        || looks_like_image_magic(&bytes);
    if !looks_like_image {
        return Ok(Vec::new());
    }
    Ok(bytes)
}

fn looks_like_image_magic(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xFF, 0xD8, 0xFF]) // JPEG
        || bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) // PNG
        || bytes.starts_with(b"GIF8") // GIF
        || (bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP") // WebP
}

fn prune_cover_cache(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, std::time::SystemTime)> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
            Some((entry.path(), modified))
        })
        .collect();
    if files.len() <= MAX_CACHED_COVERS {
        return;
    }
    files.sort_by_key(|(_, modified)| *modified);
    let remove_count = files.len().saturating_sub(MAX_CACHED_COVERS);
    for (path, _) in files.into_iter().take(remove_count) {
        let _ = fs::remove_file(path);
    }
}

async fn send_with_redirects(
    client: &Client,
    method: Method,
    mut url: Url,
    extra_headers: HeaderMap,
    body: Option<Vec<u8>>,
    source: &NetworkLibraryConfig,
    origin_base: &Url,
) -> Result<(reqwest::Response, Url), String> {
    for _ in 0..=MAX_REDIRECTS {
        let mut req = client.request(method.clone(), url.clone());
        req = req.headers(extra_headers.clone());
        if same_origin(&url, origin_base) {
            req = apply_auth(req, source)?;
        }
        if let Some(ref payload) = body {
            req = req.body(payload.clone());
        }
        let response = req.send().await.map_err(format_reqwest_error)?;
        if response.status().is_redirection() {
            let Some(location) = response
                .headers()
                .get(LOCATION)
                .and_then(|v| v.to_str().ok())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                return Ok((response, url));
            };
            let next = url
                .join(location)
                .map_err(|_| "重定向地址无效".to_string())?;
            if !matches!(next.scheme(), "http" | "https") {
                return Err("不支持的重定向协议".into());
            }
            url = next;
            continue;
        }
        return Ok((response, url));
    }
    Err("重定向次数过多".into())
}

fn build_client(allow_insecure_tls: bool, read_timeout: Duration) -> Result<Client, String> {
    let builder = Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(read_timeout)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("LeeefReader/", env!("CARGO_PKG_VERSION")));
    let builder = if allow_insecure_tls {
        builder.danger_accept_invalid_certs(true)
    } else {
        builder
    };
    builder.build().map_err(|e| e.to_string())
}

fn apply_auth(
    request: reqwest::RequestBuilder,
    source: &NetworkLibraryConfig,
) -> Result<reqwest::RequestBuilder, String> {
    match source.auth_type {
        NetworkLibraryAuthType::None => Ok(request),
        NetworkLibraryAuthType::Basic => {
            let username = source.username.as_deref().unwrap_or("").trim();
            if username.is_empty() {
                return Ok(request);
            }
            Ok(request.basic_auth(username, source.password.as_deref()))
        }
        NetworkLibraryAuthType::Bearer => {
            let token = source.token.as_deref().unwrap_or("").trim();
            if token.is_empty() {
                return Ok(request);
            }
            let value = HeaderValue::from_str(&format!("Bearer {token}"))
                .map_err(|_| "认证令牌包含无效字符".to_string())?;
            Ok(request.header(AUTHORIZATION, value))
        }
        NetworkLibraryAuthType::Header => {
            let name = source.header_name.as_deref().unwrap_or("").trim();
            let val = source.header_value.as_deref().unwrap_or("").trim();
            if name.is_empty() || val.is_empty() {
                return Ok(request);
            }
            let header_name = HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| "自定义请求头名称无效".to_string())?;
            let header_value =
                HeaderValue::from_str(val).map_err(|_| "自定义请求头值包含无效字符".to_string())?;
            Ok(request.header(header_name, header_value))
        }
    }
}

async fn read_limited_bytes(mut response: reqwest::Response, max_bytes: usize) -> Result<Vec<u8>, String> {
    if let Some(len) = response.content_length() {
        if len as usize > max_bytes {
            return Err("服务器响应内容过大".into());
        }
    }
    let mut out = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(format_reqwest_error)? {
        if out.len().saturating_add(chunk.len()) > max_bytes {
            return Err("服务器响应内容过大".into());
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

fn decode_text(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_owned();
    }
    let (decoded, _, _) = encoding_rs::UTF_8.decode(bytes);
    decoded.into_owned()
}

pub(crate) fn validate_source_config(source: &NetworkLibraryConfig) -> Result<Url, String> {
    if source.url.trim().is_empty() {
        return Err("请填写网络书库地址".into());
    }
    let url = parse_http_url(&source.url)?;
    match source.auth_type {
        NetworkLibraryAuthType::None => {}
        NetworkLibraryAuthType::Basic => {
            if source.username.as_deref().unwrap_or("").trim().is_empty() {
                return Err("请填写认证用户名".into());
            }
        }
        NetworkLibraryAuthType::Bearer => {
            if source.token.as_deref().unwrap_or("").trim().is_empty() {
                return Err("请填写 Bearer Token".into());
            }
        }
        NetworkLibraryAuthType::Header => {
            let name = source.header_name.as_deref().unwrap_or("").trim();
            let val = source.header_value.as_deref().unwrap_or("").trim();
            if name.is_empty() || val.is_empty() {
                return Err("请填写自定义请求头名称与值".into());
            }
            HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| "自定义请求头名称无效".to_string())?;
            HeaderValue::from_str(val).map_err(|_| "自定义请求头值包含无效字符".to_string())?;
        }
    }
    Ok(url)
}

fn parse_http_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|_| "网络书库地址无效".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("网络书库地址仅支持 HTTP 或 HTTPS 协议".into());
    }
    if parsed.host_str().is_none() {
        return Err("网络书库地址无效".into());
    }
    Ok(parsed)
}

pub(crate) fn same_origin(a: &Url, b: &Url) -> bool {
    a.scheme().eq_ignore_ascii_case(b.scheme())
        && a.host_str()
            .zip(b.host_str())
            .map(|(ha, hb)| ha.eq_ignore_ascii_case(hb))
            .unwrap_or(false)
        && a.port_or_known_default() == b.port_or_known_default()
}

fn load_source_by_id(state: &AppState, source_id: &str) -> Result<NetworkLibraryConfig, String> {
    let raw = db::kv_get(state, "settings")?;
    let settings: Value = raw
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    let list = settings
        .get("networkLibraries")
        .and_then(|v| serde_json::from_value::<Vec<NetworkLibraryConfig>>(v.clone()).ok())
        .unwrap_or_default();
    list.into_iter()
        .find(|item| item.id == source_id)
        .ok_or_else(|| "未找到对应的网络书库配置".to_string())
}

fn attach_local_book_ids(
    state: &AppState,
    source_id: &str,
    entries: &mut [CatalogEntry],
) -> Result<(), String> {
    if entries.is_empty() {
        return Ok(());
    }
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut stmt = db
        .prepare(
            "SELECT d.remote_key, d.remote_url, d.book_id
             FROM network_library_downloads d
             JOIN books b ON b.id = d.book_id
             WHERE d.source_id = ?1 AND b.is_deleted = 0",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![source_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut by_key: HashMap<String, String> = HashMap::new();
    let mut by_url: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (remote_key, remote_url, book_id) = row.map_err(|e| e.to_string())?;
        by_key.insert(remote_key, book_id.clone());
        by_url.insert(remote_url, book_id);
    }
    for entry in entries {
        if let Some(book_id) = by_key.get(&entry.id) {
            entry.local_book_id = Some(book_id.clone());
            continue;
        }
        if let Some(book_id) = entry
            .acquisitions
            .iter()
            .find_map(|acq| by_url.get(&acq.href))
        {
            entry.local_book_id = Some(book_id.clone());
        }
    }
    Ok(())
}

fn record_network_download(
    state: &AppState,
    source_id: &str,
    remote_key: &str,
    book_id: &str,
    remote_url: &str,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute(
        "INSERT INTO network_library_downloads(source_id, remote_key, book_id, remote_url, downloaded_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(source_id, remote_key) DO UPDATE SET
           book_id = excluded.book_id,
           remote_url = excluded.remote_url,
           downloaded_at = excluded.downloaded_at",
        params![source_id, remote_key, book_id, remote_url, db::now()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn classify_format(media_type: Option<&str>, href: &str) -> (String, String, bool) {
    let normalized_mime = media_type
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();

    match normalized_mime.as_str() {
        "application/epub+zip" | "application/kepub+zip" => {
            return (epub::MEDIA_TYPE.into(), "EPUB".into(), true);
        }
        "application/pdf" => return ("application/pdf".into(), "PDF".into(), true),
        "application/x-mobipocket-ebook" | "application/mobi" => {
            return ("application/mobi".into(), "MOBI".into(), true);
        }
        "application/vnd.amazon.ebook"
        | "application/vnd.amazon.mobi8-ebook"
        | "application/azw3" => return ("application/azw3".into(), "AZW3".into(), true),
        "application/x-fictionbook+xml"
        | "application/fb2+xml"
        | "application/x-fictionbook" => {
            return ("application/x-fictionbook+xml".into(), "FB2".into(), true);
        }
        "text/plain" => return ("text/plain".into(), "TXT".into(), true),
        _ => {}
    }

    let path_without_query = href.split(['?', '#']).next().unwrap_or(href);
    let ext = Path::new(path_without_query)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase);

    match ext.as_deref() {
        Some("epub") => (epub::MEDIA_TYPE.into(), "EPUB".into(), true),
        Some("pdf") => ("application/pdf".into(), "PDF".into(), true),
        Some("mobi") => ("application/mobi".into(), "MOBI".into(), true),
        Some("azw3" | "azw") => ("application/azw3".into(), "AZW3".into(), true),
        Some("fb2") => ("application/x-fictionbook+xml".into(), "FB2".into(), true),
        Some("txt") => ("text/plain".into(), "TXT".into(), true),
        Some(other) => {
            let label = other.to_ascii_uppercase();
            let mime = if normalized_mime.is_empty() {
                format!("application/{other}")
            } else {
                normalized_mime
            };
            (mime, label, false)
        }
        None => {
            let label = normalized_mime
                .rsplit('/')
                .next()
                .filter(|s| !s.is_empty())
                .unwrap_or("FILE")
                .to_ascii_uppercase();
            let mime = if normalized_mime.is_empty() {
                "application/octet-stream".into()
            } else {
                normalized_mime
            };
            (mime, label, false)
        }
    }
}

pub(crate) fn format_priority(label: &str) -> u8 {
    match label {
        "EPUB" => 0,
        "PDF" => 1,
        "AZW3" => 2,
        "MOBI" => 3,
        "FB2" => 4,
        "TXT" => 5,
        _ => 9,
    }
}

fn detect_downloaded_format(
    bytes: &[u8],
    response_ct: Option<&str>,
    requested_ct: Option<&str>,
    disposition_name: Option<&str>,
    final_url: &str,
) -> Result<(String, &'static str), String> {
    let lower_resp = response_ct.unwrap_or("").to_ascii_lowercase();
    if lower_resp.starts_with("text/html") || looks_like_html_page(bytes) {
        return Err("下载返回了网页而非电子书文件，请检查认证或直链地址".into());
    }

    for (mime, href_hint) in [
        (response_ct, disposition_name.unwrap_or(final_url)),
        (requested_ct, disposition_name.unwrap_or(final_url)),
        (None, final_url),
    ] {
        let (canonical, label, supported) = classify_format(mime, href_hint);
        if supported {
            let ext = ext_for_label(&label);
            return Ok((canonical, ext));
        }
    }

    // Magic-byte fallback when servers return `application/octet-stream` with extensionless download URLs.
    if bytes.starts_with(b"%PDF-") {
        return Ok(("application/pdf".into(), "pdf"));
    }
    if bytes.starts_with(&[b'P', b'K', 0x03, 0x04]) {
        return Ok((epub::MEDIA_TYPE.into(), "epub"));
    }
    if bytes.len() > 68 && &bytes[60..68] == b"BOOKMOBI" {
        return Ok(("application/mobi".into(), "mobi"));
    }
    if bytes
        .iter()
        .take(512)
        .copied()
        .collect::<Vec<_>>()
        .windows(b"<FictionBook".len())
        .any(|w| w == b"<FictionBook")
    {
        return Ok(("application/x-fictionbook+xml".into(), "fb2"));
    }

    Err("暂不支持该电子书格式，仅支持 EPUB / PDF / TXT / MOBI / AZW3 / FB2".into())
}

fn looks_like_html_page(bytes: &[u8]) -> bool {
    let prefix = std::str::from_utf8(&bytes[..bytes.len().min(256)])
        .unwrap_or("")
        .trim_start()
        .to_ascii_lowercase();
    prefix.starts_with("<!doctype html") || prefix.starts_with("<html")
}

fn ext_for_label(label: &str) -> &'static str {
    match label {
        "EPUB" => "epub",
        "PDF" => "pdf",
        "MOBI" => "mobi",
        "AZW3" => "azw3",
        "FB2" => "fb2",
        "TXT" => "txt",
        _ => "epub",
    }
}

fn extract_content_disposition_filename(header: &str) -> Option<String> {
    for part in header.split(';').skip(1) {
        let trimmed = part.trim();
        if let Some(rest) = trimmed
            .strip_prefix("filename*=")
            .or_else(|| trimmed.strip_prefix("FILENAME*="))
        {
            let value = rest.trim().trim_matches('"');
            let encoded = value.split("''").nth(1).unwrap_or(value);
            if let Ok(decoded) = urlencoding::decode(encoded) {
                let name = Path::new(decoded.as_ref())
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                if let Some(name) = name {
                    return Some(name.to_owned());
                }
            }
        }
    }
    for part in header.split(';').skip(1) {
        let trimmed = part.trim();
        if let Some(rest) = trimmed
            .strip_prefix("filename=")
            .or_else(|| trimmed.strip_prefix("FILENAME="))
        {
            let unquoted = rest.trim().trim_matches('"');
            let name = Path::new(unquoted)
                .file_name()
                .and_then(|s| s.to_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if let Some(name) = name {
                return Some(name.to_owned());
            }
        }
    }
    None
}

fn build_import_filename(
    disposition_name: Option<&str>,
    url_path: &str,
    title: &str,
    ext: &str,
) -> String {
    let raw = disposition_name
        .map(str::to_owned)
        .or_else(|| {
            url_path
                .rsplit('/')
                .next()
                .filter(|s| !s.is_empty())
                .and_then(|s| urlencoding::decode(s).ok().map(|d| d.into_owned()))
                .filter(|s| s.contains('.'))
        })
        .unwrap_or_else(|| format!("{title}.{ext}"));
    let sanitized: String = raw
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' | '\0' => '_',
            _ => c,
        })
        .collect();
    let trimmed = sanitized.trim();
    if trimmed.is_empty() {
        return format!("book.{ext}");
    }
    if Path::new(trimmed)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case(ext))
        .unwrap_or(false)
    {
        trimmed.to_owned()
    } else {
        let stem = Path::new(trimmed)
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(trimmed);
        format!("{stem}.{ext}")
    }
}

fn format_http_status_error(status: StatusCode, prefix: &str) -> String {
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
            format!("网络书库认证失败（HTTP {}），请检查账号或令牌", status.as_u16())
        }
        StatusCode::NOT_FOUND => format!("网络书库地址不存在（HTTP 404）"),
        _ => format!("{prefix}（HTTP {}）", status.as_u16()),
    }
}

fn format_reqwest_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        return "连接网络书库超时，请检查网络或服务器地址".into();
    }
    let mut message = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        message.push_str(": ");
        message.push_str(&cause.to_string());
        source = cause.source();
    }
    if message.to_ascii_lowercase().contains("certificate")
        || message.to_ascii_lowercase().contains("invalidpeer")
    {
        return "HTTPS 证书校验失败；如使用自签名证书，可在书源设置中开启「允许自签名证书」".into();
    }
    format!("连接网络书库失败：{message}")
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_source_urls_and_auth() {
        let bad_scheme = NetworkLibraryConfig {
            id: "1".into(),
            name: "Local".into(),
            kind: NetworkLibraryKind::Opds,
            url: "file:///etc/passwd".into(),
            auth_type: NetworkLibraryAuthType::None,
            username: None,
            password: None,
            token: None,
            header_name: None,
            header_value: None,
            allow_insecure_tls: false,
        };
        assert!(validate_source_config(&bad_scheme).is_err());

        let missing_basic_user = NetworkLibraryConfig {
            url: "https://books.example.com/opds".into(),
            auth_type: NetworkLibraryAuthType::Basic,
            ..bad_scheme.clone()
        };
        assert!(validate_source_config(&missing_basic_user).is_err());

        let valid = NetworkLibraryConfig {
            url: "https://books.example.com/opds".into(),
            auth_type: NetworkLibraryAuthType::Basic,
            username: Some("alice".into()),
            password: Some("secret".into()),
            ..bad_scheme
        };
        assert!(validate_source_config(&valid).is_ok());
    }

    #[test]
    fn enforces_same_origin_check_for_credentials() {
        let base = Url::parse("https://books.example.com:443/opds").unwrap();
        let same = Url::parse("https://books.example.com/download/1.epub").unwrap();
        let diff_host = Url::parse("https://evil.example.net/download/1.epub").unwrap();
        let diff_scheme = Url::parse("http://books.example.com/download/1.epub").unwrap();
        assert!(same_origin(&base, &same));
        assert!(!same_origin(&base, &diff_host));
        assert!(!same_origin(&base, &diff_scheme));
    }

    #[test]
    fn extracts_content_disposition_and_detects_formats() {
        assert_eq!(
            extract_content_disposition_filename("attachment; filename*=UTF-8''%E4%B8%89%E4%BD%93.epub"),
            Some("三体.epub".into())
        );
        assert_eq!(
            extract_content_disposition_filename("attachment; filename=\"Walden.pdf\""),
            Some("Walden.pdf".into())
        );

        let (mime, ext) = detect_downloaded_format(
            b"%PDF-1.7\n...",
            Some("application/octet-stream"),
            None,
            None,
            "https://books.example.com/dl/42",
        )
        .unwrap();
        assert_eq!(mime, "application/pdf");
        assert_eq!(ext, "pdf");

        assert!(detect_downloaded_format(
            b"<!DOCTYPE html><html><body>Login</body></html>",
            Some("text/html; charset=utf-8"),
            Some("application/epub+zip"),
            None,
            "https://books.example.com/dl/42.epub",
        )
        .is_err());
    }

    #[test]
    fn maps_downloaded_books_and_respects_soft_delete() {
        let tmp = tempfile::tempdir().unwrap();
        let state = db::open(tmp.path().to_path_buf()).unwrap();
        let book = db::import_book(
            &state,
            "sample.txt",
            b"Hello Leeef Reader",
            "Sample",
            Some("Author"),
            "text/plain",
            None,
        )
        .unwrap();
        record_network_download(
            &state,
            "src-1",
            "urn:book:1",
            &book.id,
            "https://books.example.com/dl/1.txt",
        )
        .unwrap();

        let mut entries = vec![CatalogEntry {
            id: "urn:book:1".into(),
            kind: CatalogEntryKind::Book,
            title: "Sample".into(),
            subtitle: None,
            authors: vec![],
            summary: None,
            updated: None,
            language: None,
            publisher: None,
            subjects: vec![],
            navigation_url: None,
            cover_url: None,
            thumbnail_url: None,
            acquisitions: vec![],
            size_bytes: None,
            local_book_id: None,
        }];
        attach_local_book_ids(&state, "src-1", &mut entries).unwrap();
        assert_eq!(entries[0].local_book_id.as_deref(), Some(book.id.as_str()));

        db::delete_book(&state, &book.id).unwrap();
        entries[0].local_book_id = None;
        attach_local_book_ids(&state, "src-1", &mut entries).unwrap();
        assert_eq!(entries[0].local_book_id, None);
    }

    #[tokio::test]
    async fn end_to_end_opds_webdav_and_cross_origin_redirect_auth_isolation() {
        use axum::extract::Query;
        use axum::http::{HeaderMap as AxumHeaders, StatusCode as AxumStatus};
        use axum::response::IntoResponse;
        use axum::routing::{any, get};
        use axum::Router;
        use base64::Engine as _;
        use std::sync::{Arc, Mutex};

        let expected_auth = format!(
            "Basic {}",
            base64::engine::general_purpose::STANDARD.encode("reader:secret")
        );
        let leaked_auth: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let leaked_clone = leaked_auth.clone();

        // Second server on a different origin (different port) to verify cross-origin redirects do not leak Authorization.
        let external_app = Router::new().route(
            "/external.xml",
            get(move |headers: AxumHeaders| {
                let leaked = leaked_clone.clone();
                async move {
                    if let Some(val) = headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) {
                        *leaked.lock().unwrap() = Some(val.to_owned());
                    }
                    (
                        [(CONTENT_TYPE, "application/atom+xml")],
                        r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>External</title></feed>"#,
                    )
                }
            }),
        );
        let ext_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let ext_addr = ext_listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(ext_listener, external_app).await;
        });

        let expected_for_opds = expected_auth.clone();
        let expected_for_search = expected_auth.clone();
        let expected_for_dav = expected_auth.clone();
        let expected_for_cover = expected_auth.clone();
        let ext_redirect_target = format!("http://{ext_addr}/external.xml");

        let main_app = Router::new()
            .route(
                "/opds",
                get(|| async {
                    (
                        AxumStatus::MOVED_PERMANENTLY,
                        [(LOCATION, "/opds/")],
                        "",
                    )
                }),
            )
            .route(
                "/opds/",
                get(move |headers: AxumHeaders| {
                    let expected = expected_for_opds.clone();
                    async move {
                        let auth = headers
                            .get(AUTHORIZATION)
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or("");
                        if auth != expected {
                            return (AxumStatus::UNAUTHORIZED, "unauthorized").into_response();
                        }
                        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
                        <feed xmlns="http://www.w3.org/2005/Atom">
                          <title>Test Calibre</title>
                          <link rel="search" type="application/opensearchdescription+xml" href="/opds/search.xml"/>
                          <entry>
                            <id>urn:book:1</id>
                            <title>Walden</title>
                            <author><name>Thoreau</name></author>
                            <link rel="http://opds-spec.org/image/thumbnail" type="image/png" href="/cover.png"/>
                            <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/books/walden.epub"/>
                          </entry>
                        </feed>"#;
                        ([(CONTENT_TYPE, "application/atom+xml")], xml).into_response()
                    }
                }),
            )
            .route(
                "/opds/search.xml",
                get(|| async {
                    let xml = r#"<?xml version="1.0"?>
                    <OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
                      <ShortName>Search</ShortName>
                      <Url type="application/atom+xml" template="/opds/search?q={searchTerms}"/>
                    </OpenSearchDescription>"#;
                    ([(CONTENT_TYPE, "application/opensearchdescription+xml")], xml)
                }),
            )
            .route(
                "/opds/search",
                get(move |headers: AxumHeaders, Query(params): Query<HashMap<String, String>>| {
                    let expected = expected_for_search.clone();
                    async move {
                        let auth = headers
                            .get(AUTHORIZATION)
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or("");
                        if auth != expected {
                            return (AxumStatus::UNAUTHORIZED, "unauthorized").into_response();
                        }
                        let q = params.get("q").cloned().unwrap_or_default();
                        let xml = format!(
                            r#"<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
                            <title>Results for {q}</title>
                            <entry>
                              <id>urn:search:1</id>
                              <title>Matched {q}</title>
                              <link rel="http://opds-spec.org/acquisition" type="application/pdf" href="/books/matched.pdf"/>
                            </entry>
                            </feed>"#
                        );
                        ([(CONTENT_TYPE, "application/atom+xml")], xml).into_response()
                    }
                }),
            )
            .route(
                "/cover.png",
                get(move |headers: AxumHeaders| {
                    let expected = expected_for_cover.clone();
                    async move {
                        let auth = headers
                            .get(AUTHORIZATION)
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or("");
                        if auth != expected {
                            return (AxumStatus::UNAUTHORIZED, Vec::<u8>::new()).into_response();
                        }
                        let png_magic: Vec<u8> = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3];
                        ([(CONTENT_TYPE, "image/png")], png_magic).into_response()
                    }
                }),
            )
            .route(
                "/redirect-external",
                get(move || {
                    let target = ext_redirect_target.clone();
                    async move { (AxumStatus::FOUND, [(LOCATION, target)], "") }
                }),
            )
            .route(
                "/dav/",
                any(move |method: axum::http::Method, headers: AxumHeaders| {
                    let expected = expected_for_dav.clone();
                    async move {
                        let auth = headers
                            .get(AUTHORIZATION)
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or("");
                        if auth != expected {
                            return (AxumStatus::UNAUTHORIZED, "unauthorized").into_response();
                        }
                        if method.as_str() != "PROPFIND" {
                            return (AxumStatus::METHOD_NOT_ALLOWED, "").into_response();
                        }
                        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
                        <d:multistatus xmlns:d="DAV:">
                          <d:response>
                            <d:href>/dav/</d:href>
                            <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
                          </d:response>
                          <d:response>
                            <d:href>/dav/Walden.epub</d:href>
                            <d:propstat><d:prop><d:getcontentlength>4096</d:getcontentlength><d:getcontenttype>application/epub+zip</d:getcontenttype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>
                          </d:response>
                        </d:multistatus>"#;
                        (AxumStatus::MULTI_STATUS, [(CONTENT_TYPE, "application/xml")], xml)
                            .into_response()
                    }
                }),
            );

        let main_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let main_addr = main_listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(main_listener, main_app).await;
        });

        let tmp = tempfile::tempdir().unwrap();
        let state = db::open(tmp.path().to_path_buf()).unwrap();
        let opds_source = NetworkLibraryConfig {
            id: "opds-1".into(),
            name: "Local OPDS".into(),
            kind: NetworkLibraryKind::Opds,
            url: format!("http://{main_addr}/opds"),
            auth_type: NetworkLibraryAuthType::Basic,
            username: Some("reader".into()),
            password: Some("secret".into()),
            token: None,
            header_name: None,
            header_value: None,
            allow_insecure_tls: false,
        };
        let dav_source = NetworkLibraryConfig {
            id: "dav-1".into(),
            name: "Local WebDAV".into(),
            kind: NetworkLibraryKind::Webdav,
            url: format!("http://{main_addr}/dav/"),
            auth_type: NetworkLibraryAuthType::Basic,
            username: Some("reader".into()),
            password: Some("secret".into()),
            token: None,
            header_name: None,
            header_value: None,
            allow_insecure_tls: false,
        };

        db::kv_set(
            &state,
            "settings",
            &serde_json::json!({ "networkLibraries": [&opds_source, &dav_source] }).to_string(),
        )
        .unwrap();

        // 1. Test OPDS connection (follows same-origin redirect + Basic Auth + OpenSearch)
        let test_res = test_connection(opds_source.clone()).await.unwrap();
        assert!(test_res.ok, "expected ok, got: {}", test_res.message);
        assert_eq!(test_res.protocol_version.as_deref(), Some("opds-1.2"));
        assert_eq!(test_res.entry_count, 1);

        let page = browse(&state, "opds-1", None, None).await.unwrap();
        assert_eq!(page.title, "Test Calibre");
        let search = page.search.expect("OpenSearch should be resolved");
        let search_page = browse(&state, "opds-1", Some(&search.template_url), Some("Walden"))
            .await
            .unwrap();
        assert_eq!(search_page.entries.len(), 1);
        assert_eq!(search_page.entries[0].title, "Matched Walden");

        // 2. Test authenticated cover proxy & disk cache
        let cover_url = page.entries[0].thumbnail_url.as_deref().unwrap();
        let cover_bytes = fetch_cover(&state, "opds-1", cover_url).await.unwrap();
        assert!(looks_like_image_magic(&cover_bytes));

        // 3. Test cross-origin redirect strips Authorization header
        let ext_page = browse(
            &state,
            "opds-1",
            Some(&format!("http://{main_addr}/redirect-external")),
            None,
        )
        .await
        .unwrap();
        assert_eq!(ext_page.title, "External");
        assert!(
            leaked_auth.lock().unwrap().is_none(),
            "Authorization header must never leak across origins"
        );

        // 4. Test WebDAV PROPFIND connection & browse
        let dav_res = test_connection(dav_source).await.unwrap();
        assert!(dav_res.ok, "expected ok, got: {}", dav_res.message);
        assert_eq!(dav_res.protocol_version.as_deref(), Some("webdav"));
        assert_eq!(dav_res.entry_count, 1);

        let dav_page = browse(&state, "dav-1", None, None).await.unwrap();
        assert_eq!(dav_page.entries.len(), 1);
        assert_eq!(dav_page.entries[0].title, "Walden");
    }
}
