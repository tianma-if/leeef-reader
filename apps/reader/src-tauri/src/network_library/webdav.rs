use reqwest::Url;
use roxmltree::{Document, Node};

use super::{
    classify_format, CatalogAcquisition, CatalogEntry, CatalogEntryKind, CatalogPage,
    NetworkLibraryKind,
};

pub(crate) const PROPFIND_BODY: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <d:getcontentlength/>
    <d:getcontenttype/>
    <d:getlastmodified/>
    <d:getetag/>
  </d:prop>
</d:propfind>"#;

pub(crate) fn parse_webdav_propfind(
    source_id: &str,
    fallback_title: &str,
    request_url: &Url,
    xml: &str,
) -> Result<CatalogPage, String> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    let doc = Document::parse(trimmed)
        .map_err(|_| "无法解析 WebDAV 目录响应（XML 格式无效）".to_string())?;
    let root = doc.root_element();
    if local_name(root) != "multistatus" {
        return Err("目标地址未返回有效的 WebDAV 目录列表".into());
    }

    let request_path = normalize_dav_path(request_url.path());
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    let mut dir_title: Option<String> = None;

    for response in root
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "response")
    {
        let Some(raw_href) = child_text(response, "href").filter(|s| !s.is_empty()) else {
            continue;
        };
        let Ok(resolved_url) = request_url.join(&raw_href) else {
            continue;
        };
        if !matches!(resolved_url.scheme(), "http" | "https") {
            continue;
        }
        let item_path = normalize_dav_path(resolved_url.path());

        let Some(prop) = find_ok_prop(response) else {
            continue;
        };
        let display_name = child_text(prop, "displayname")
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| last_path_segment(&item_path));
        let is_collection = prop
            .children()
            .find(|n| n.is_element() && local_name(*n) == "resourcetype")
            .map(|rt| {
                rt.children()
                    .any(|child| child.is_element() && local_name(child) == "collection")
            })
            .unwrap_or(false)
            || raw_href.ends_with('/');

        if item_path == request_path {
            if !display_name.is_empty() && item_path != "/" {
                dir_title = Some(display_name);
            }
            continue;
        }

        let updated = child_text(prop, "getlastmodified").filter(|s| !s.is_empty());
        let etag = child_text(prop, "getetag")
            .map(|s| s.trim_matches('"').to_owned())
            .filter(|s| !s.is_empty());

        if is_collection {
            let nav_url = ensure_trailing_slash(&resolved_url);
            let title = if display_name.is_empty() {
                last_path_segment(&item_path)
            } else {
                display_name
            };
            dirs.push(CatalogEntry {
                id: format!("dav-dir:{nav_url}"),
                kind: CatalogEntryKind::Navigation,
                title,
                subtitle: None,
                authors: Vec::new(),
                summary: None,
                updated,
                language: None,
                publisher: None,
                subjects: Vec::new(),
                navigation_url: Some(nav_url),
                cover_url: None,
                thumbnail_url: None,
                acquisitions: Vec::new(),
                size_bytes: None,
                local_book_id: None,
            });
            continue;
        }

        let content_type = child_text(prop, "getcontenttype");
        let size_bytes = child_text(prop, "getcontentlength").and_then(|s| s.parse::<u64>().ok());
        let href = resolved_url.to_string();
        let (canonical_media_type, format_label, supported) =
            classify_format(content_type.as_deref(), &href);
        if !supported {
            continue;
        }

        let filename = if display_name.is_empty() {
            last_path_segment(&item_path)
        } else {
            display_name
        };
        let title = strip_extension(&filename);
        let remote_key = match etag {
            Some(tag) => format!("dav:{href}#{tag}"),
            None => format!("dav:{href}"),
        };

        files.push(CatalogEntry {
            id: remote_key,
            kind: CatalogEntryKind::Book,
            title,
            subtitle: Some(filename),
            authors: Vec::new(),
            summary: None,
            updated,
            language: None,
            publisher: None,
            subjects: Vec::new(),
            navigation_url: None,
            cover_url: None,
            thumbnail_url: None,
            acquisitions: vec![CatalogAcquisition {
                href,
                media_type: canonical_media_type,
                format_label,
                title: None,
                size_bytes,
                supported: true,
            }],
            size_bytes,
            local_book_id: None,
        });
    }

    dirs.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    files.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));

    let mut entries = dirs;
    entries.extend(files);

    let title = dir_title
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_title.to_owned());

    Ok(CatalogPage {
        source_id: source_id.to_owned(),
        kind: NetworkLibraryKind::Webdav,
        title,
        current_url: request_url.to_string(),
        protocol_version: Some("webdav".into()),
        search: None,
        next_url: None,
        prev_url: None,
        facets: Vec::new(),
        entries,
    })
}

fn find_ok_prop<'a, 'input>(response: Node<'a, 'input>) -> Option<Node<'a, 'input>> {
    let propstats: Vec<Node<'a, 'input>> = response
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "propstat")
        .collect();
    propstats
        .iter()
        .copied()
        .find(|ps| {
            child_text(*ps, "status")
                .map(|s| s.contains(" 200 ") || s.ends_with(" 200") || s.contains(" 2"))
                .unwrap_or(true)
        })
        .or_else(|| propstats.first().copied())
        .and_then(|ps| {
            ps.children()
                .find(|n| n.is_element() && local_name(*n) == "prop")
        })
}

fn normalize_dav_path(raw: &str) -> String {
    let decoded = urlencoding::decode(raw)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw.to_owned());
    let trimmed = decoded.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".into()
    } else {
        trimmed.to_owned()
    }
}

fn last_path_segment(normalized_path: &str) -> String {
    normalized_path
        .rsplit('/')
        .find(|seg| !seg.is_empty())
        .unwrap_or("")
        .to_owned()
}

fn strip_extension(filename: &str) -> String {
    match filename.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => stem.to_owned(),
        _ => filename.to_owned(),
    }
}

fn ensure_trailing_slash(url: &Url) -> String {
    let mut text = url.to_string();
    if !text.ends_with('/') {
        text.push('/');
    }
    text
}

fn local_name<'a>(node: Node<'a, '_>) -> &'a str {
    node.tag_name().name()
}

fn child_text(node: Node<'_, '_>, name: &str) -> Option<String> {
    node.children()
        .find(|n| n.is_element() && local_name(*n) == name)
        .and_then(|n| n.text())
        .map(|s| s.trim().to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_webdav_propfind_with_cjk_names_and_filters_non_ebooks() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
        <D:multistatus xmlns:D="DAV:">
          <D:response>
            <D:href>/dav/books/</D:href>
            <D:propstat>
              <D:prop>
                <D:displayname>books</D:displayname>
                <D:resourcetype><D:collection/></D:resourcetype>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/books/%E7%A7%91%E5%B9%BB/</D:href>
            <D:propstat>
              <D:prop>
                <D:resourcetype><D:collection/></D:resourcetype>
                <D:getlastmodified>Thu, 17 Dec 2026 10:00:00 GMT</D:getlastmodified>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/books/%E4%B8%89%E4%BD%93.epub</D:href>
            <D:propstat>
              <D:prop>
                <D:getcontentlength>524288</D:getcontentlength>
                <D:getcontenttype>application/epub+zip</D:getcontenttype>
                <D:getetag>"abc123"</D:getetag>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/books/.DS_Store</D:href>
            <D:propstat>
              <D:prop>
                <D:getcontentlength>6148</D:getcontentlength>
                <D:getcontenttype>application/octet-stream</D:getcontenttype>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
          <D:response>
            <D:href>/dav/books/cover.jpg</D:href>
            <D:propstat>
              <D:prop>
                <D:getcontentlength>12000</D:getcontentlength>
                <D:getcontenttype>image/jpeg</D:getcontenttype>
              </D:prop>
              <D:status>HTTP/1.1 200 OK</D:status>
            </D:propstat>
          </D:response>
        </D:multistatus>"#;

        let url = Url::parse("https://nas.example.com/dav/books/").unwrap();
        let page = parse_webdav_propfind("dav-1", "NAS Books", &url, xml).unwrap();

        assert_eq!(page.protocol_version.as_deref(), Some("webdav"));
        assert_eq!(page.title, "books");
        assert_eq!(page.entries.len(), 2);

        assert_eq!(page.entries[0].kind, CatalogEntryKind::Navigation);
        assert_eq!(page.entries[0].title, "科幻");
        assert_eq!(
            page.entries[0].navigation_url.as_deref(),
            Some("https://nas.example.com/dav/books/%E7%A7%91%E5%B9%BB/")
        );

        assert_eq!(page.entries[1].kind, CatalogEntryKind::Book);
        assert_eq!(page.entries[1].title, "三体");
        assert_eq!(page.entries[1].subtitle.as_deref(), Some("三体.epub"));
        assert_eq!(page.entries[1].size_bytes, Some(524288));
        assert_eq!(page.entries[1].acquisitions[0].format_label, "EPUB");
        assert!(page.entries[1].id.contains("abc123"));
    }
}
