use std::collections::{BTreeMap, HashSet};

use reqwest::Url;
use roxmltree::{Document, Node};
use serde_json::Value;

use super::{
    classify_format, format_priority, CatalogAcquisition, CatalogEntry, CatalogEntryKind,
    CatalogFacetGroup, CatalogFacetLink, CatalogPage, CatalogSearchInfo, NetworkLibraryKind,
};

const OPDS_NS: &str = "http://opds-spec.org/2010/catalog";
const XML_NS: &str = "http://www.w3.org/XML/1998/namespace";

pub(crate) struct ParsedOpdsPage {
    pub page: CatalogPage,
    pub opensearch_url: Option<String>,
}

pub(crate) fn parse_opds_document(
    source_id: &str,
    fallback_title: &str,
    final_url: &Url,
    content_type: Option<&str>,
    body: &str,
) -> Result<ParsedOpdsPage, String> {
    let trimmed = body.trim_start_matches('\u{feff}').trim_start();
    let is_json = trimmed.starts_with('{')
        || content_type
            .map(|value| {
                let lower = value.to_ascii_lowercase();
                lower.contains("opds+json")
                    || lower.contains("webpub+json")
                    || lower.contains("application/json")
            })
            .unwrap_or(false);

    if is_json {
        parse_opds2(source_id, fallback_title, final_url, trimmed)
    } else {
        parse_opds1(source_id, fallback_title, final_url, trimmed)
    }
}

pub(crate) fn parse_opensearch_template(
    description_url: &Url,
    xml: &str,
) -> Result<Option<CatalogSearchInfo>, String> {
    let trimmed = xml.trim_start_matches('\u{feff}').trim();
    let doc = Document::parse(trimmed).map_err(|_| "网络书库搜索描述格式无效".to_string())?;
    let root = doc.root_element();
    let title = root
        .children()
        .find(|n| n.is_element() && local_name(*n) == "ShortName")
        .and_then(|n| n.text())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);

    let url_nodes: Vec<Node<'_, '_>> = root
        .descendants()
        .filter(|n| n.is_element() && local_name(*n) == "Url")
        .collect();

    let preferred = url_nodes
        .iter()
        .copied()
        .find(|n| {
            n.attribute("type")
                .map(|t| {
                    let lower = t.to_ascii_lowercase();
                    lower.contains("atom+xml") || lower.contains("opds+json")
                })
                .unwrap_or(false)
                && n.attribute("template").is_some()
        })
        .or_else(|| {
            url_nodes
                .iter()
                .copied()
                .find(|n| n.attribute("template").is_some())
        });

    let Some(template) = preferred.and_then(|n| n.attribute("template")).map(str::trim) else {
        return Ok(None);
    };
    if template.is_empty() {
        return Ok(None);
    }
    let resolved = resolve_template_href(description_url, template)?;
    Ok(Some(CatalogSearchInfo {
        template_url: resolved,
        title,
    }))
}

pub(crate) fn expand_search_template(template: &str, query: &str) -> Result<Url, String> {
    let encoded = urlencoding::encode(query.trim());
    let mut expanded = template.to_owned();

    // Handle RFC 6570 simple query expressions used in OPDS 2.0 (e.g., `{?query}` or `{?query,page}`)
    // and OpenSearch `{searchTerms}` / `{searchTerms?}`.
    let mut replaced = false;
    for token in [
        "{searchTerms}",
        "{searchTerms?}",
        "{query}",
        "{query?}",
        "{terms}",
        "{terms?}",
    ] {
        if expanded.contains(token) {
            expanded = expanded.replace(token, &encoded);
            replaced = true;
        }
    }

    if !replaced {
        expanded = expand_rfc6570_query(&expanded, &encoded, &mut replaced);
    }

    // Strip any remaining optional OpenSearch parameters like `{startPage?}` or `{count?}`.
    expanded = strip_optional_template_vars(&expanded);

    if !replaced {
        let mut url = Url::parse(&expanded).map_err(|_| "搜索地址格式无效".to_string())?;
        url.query_pairs_mut().append_pair("q", query.trim());
        return Ok(url);
    }

    Url::parse(&expanded).map_err(|_| "搜索地址格式无效".to_string())
}

fn expand_rfc6570_query(input: &str, encoded_query: &str, replaced: &mut bool) -> String {
    let mut out = String::with_capacity(input.len() + encoded_query.len() + 16);
    let mut rest = input;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else {
            out.push_str(&rest[start..]);
            return out;
        };
        let expr = &after[..end];
        rest = &after[end + 1..];

        if let Some(vars) = expr.strip_prefix('?').or_else(|| expr.strip_prefix('&')) {
            let prefix = if expr.starts_with('?') && !out.contains('?') {
                '?'
            } else {
                '&'
            };
            let var_list: Vec<&str> = vars
                .split(',')
                .map(|v| v.trim().trim_end_matches('*'))
                .filter(|v| !v.is_empty())
                .collect();
            let target = var_list
                .iter()
                .copied()
                .find(|v| matches!(*v, "query" | "q" | "searchTerms" | "search" | "keyword"))
                .or_else(|| var_list.first().copied());
            if let Some(param) = target {
                out.push(prefix);
                out.push_str(param);
                out.push('=');
                out.push_str(encoded_query);
                *replaced = true;
            }
        } else {
            out.push('{');
            out.push_str(expr);
            out.push('}');
        }
    }
    out.push_str(rest);
    out
}

fn strip_optional_template_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('{') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('}') else {
            out.push_str(&rest[start..]);
            return out;
        };
        let expr = &after[..end];
        rest = &after[end + 1..];
        if !expr.ends_with('?') {
            out.push('{');
            out.push_str(expr);
            out.push('}');
        }
    }
    out.push_str(rest);
    out
}

fn resolve_template_href(base: &Url, template: &str) -> Result<String, String> {
    if template.starts_with("http://") || template.starts_with("https://") {
        return Ok(template.to_owned());
    }
    // Temporarily protect `{...}` tokens so Url::join doesn't percent-encode braces.
    let mut placeholders: Vec<(String, String)> = Vec::new();
    let mut safe = String::with_capacity(template.len());
    let mut rest = template;
    while let Some(start) = rest.find('{') {
        safe.push_str(&rest[..start]);
        let after = &rest[start..];
        if let Some(end) = after.find('}') {
            let token = after[..=end].to_owned();
            let marker = format!("__LEEEF_TPL_{}__", placeholders.len());
            placeholders.push((marker.clone(), token));
            safe.push_str(&marker);
            rest = &after[end + 1..];
        } else {
            safe.push_str(after);
            rest = "";
            break;
        }
    }
    safe.push_str(rest);

    let joined = base
        .join(&safe)
        .map_err(|_| "搜索地址格式无效".to_string())?;
    let mut resolved = joined.to_string();
    for (marker, token) in placeholders {
        resolved = resolved.replace(&marker, &token);
    }
    Ok(resolved)
}

fn parse_opds1(
    source_id: &str,
    fallback_title: &str,
    final_url: &Url,
    xml: &str,
) -> Result<ParsedOpdsPage, String> {
    let doc = Document::parse(xml).map_err(|_| "无法解析 OPDS 目录（XML 格式无效）".to_string())?;
    let root = doc.root_element();
    let root_name = local_name(root);
    if root_name != "feed" && root_name != "entry" {
        return Err("目标地址不是有效的 OPDS 目录".into());
    }

    let feed_base = resolve_xml_base(root, final_url);
    let title = child_text(root, "title")
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_title.to_owned());

    let mut next_url = None;
    let mut prev_url = None;
    let mut search = None;
    let mut opensearch_url = None;
    let mut facet_groups: BTreeMap<String, Vec<CatalogFacetLink>> = BTreeMap::new();

    for link in root
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "link")
    {
        let Some(href) = link.attribute("href").map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let rel = link.attribute("rel").unwrap_or("").trim();
        let link_type = link.attribute("type").unwrap_or("").trim();
        let link_title = link
            .attribute("title")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);

        if rel_matches(rel, "next") {
            if next_url.is_none() {
                next_url = join_url(&feed_base, href);
            }
        } else if rel_matches(rel, "previous") || rel_matches(rel, "prev") {
            if prev_url.is_none() {
                prev_url = join_url(&feed_base, href);
            }
        } else if rel_matches(rel, "search") {
            let lower_type = link_type.to_ascii_lowercase();
            if lower_type.contains("opensearchdescription+xml") {
                if opensearch_url.is_none() {
                    opensearch_url = join_url(&feed_base, href);
                }
            } else if href.contains('{') {
                if search.is_none() {
                    if let Ok(resolved) = resolve_template_href(&feed_base, href) {
                        search = Some(CatalogSearchInfo {
                            template_url: resolved,
                            title: link_title,
                        });
                    }
                }
            } else if opensearch_url.is_none() && lower_type.is_empty() {
                opensearch_url = join_url(&feed_base, href);
            }
        } else if rel_matches(rel, "http://opds-spec.org/facet") {
            if let Some(resolved) = join_url(&feed_base, href) {
                let group_name = link
                    .attribute((OPDS_NS, "facetGroup"))
                    .or_else(|| attr_by_local_name(link, "facetGroup"))
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("筛选")
                    .to_owned();
                let active = link
                    .attribute((OPDS_NS, "activeFacet"))
                    .or_else(|| attr_by_local_name(link, "activeFacet"))
                    .map(|v| v.eq_ignore_ascii_case("true"))
                    .unwrap_or(false);
                let count = attr_by_local_name(link, "count")
                    .and_then(|v| v.trim().parse::<u64>().ok());
                facet_groups
                    .entry(group_name)
                    .or_default()
                    .push(CatalogFacetLink {
                        title: link_title.unwrap_or_else(|| resolved.clone()),
                        href: resolved,
                        active,
                        count,
                    });
            }
        }
    }

    let entry_nodes: Vec<Node<'_, '_>> = if root_name == "entry" {
        vec![root]
    } else {
        root.children()
            .filter(|n| n.is_element() && local_name(*n) == "entry")
            .collect()
    };

    let mut entries = Vec::with_capacity(entry_nodes.len());
    for (index, entry) in entry_nodes.into_iter().enumerate() {
        if let Some(parsed) = parse_opds1_entry(entry, &feed_base, index) {
            entries.push(parsed);
        }
    }

    let facets = facet_groups
        .into_iter()
        .map(|(title, links)| CatalogFacetGroup { title, links })
        .collect();

    Ok(ParsedOpdsPage {
        page: CatalogPage {
            source_id: source_id.to_owned(),
            kind: NetworkLibraryKind::Opds,
            title,
            current_url: final_url.to_string(),
            protocol_version: Some("opds-1.2".into()),
            search,
            next_url,
            prev_url,
            facets,
            entries,
        },
        opensearch_url,
    })
}

fn parse_opds1_entry(entry: Node<'_, '_>, feed_base: &Url, index: usize) -> Option<CatalogEntry> {
    let base = resolve_xml_base(entry, feed_base);
    let title = child_text(entry, "title")
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "未命名".into());
    let subtitle = child_text(entry, "subtitle").filter(|s| !s.is_empty());

    let mut authors = Vec::new();
    for author in entry
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "author")
    {
        if let Some(name) = child_text(author, "name").filter(|s| !s.is_empty()) {
            if !authors.contains(&name) {
                authors.push(name);
            }
        }
    }

    let summary = child_text_stripped(entry, "summary")
        .or_else(|| child_text_stripped(entry, "content"))
        .filter(|s| !s.is_empty());

    let updated = child_text(entry, "issued")
        .or_else(|| child_text(entry, "updated"))
        .or_else(|| child_text(entry, "published"))
        .filter(|s| !s.is_empty());
    let language = child_text(entry, "language").filter(|s| !s.is_empty());
    let publisher = child_text(entry, "publisher").filter(|s| !s.is_empty());

    let mut subjects = Vec::new();
    for category in entry
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "category")
    {
        let label = category
            .attribute("label")
            .or_else(|| category.attribute("term"))
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(label) = label {
            let value = label.to_owned();
            if !subjects.contains(&value) {
                subjects.push(value);
            }
        }
    }

    let mut cover_url: Option<String> = None;
    let mut thumbnail_url: Option<String> = None;
    let mut navigation_url: Option<String> = None;
    let mut acquisitions: Vec<CatalogAcquisition> = Vec::new();
    let mut seen_acq_hrefs: HashSet<String> = HashSet::new();

    for link in entry
        .children()
        .filter(|n| n.is_element() && local_name(*n) == "link")
    {
        let Some(href) = link.attribute("href").map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(resolved) = join_url(&base, href) else {
            continue;
        };
        let rel = link.attribute("rel").unwrap_or("").trim();
        let link_type = link.attribute("type").unwrap_or("").trim();
        let lower_type = link_type.to_ascii_lowercase();
        let link_title = link
            .attribute("title")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let length = link
            .attribute("length")
            .and_then(|v| v.trim().parse::<u64>().ok());

        if is_thumbnail_rel(rel) {
            if thumbnail_url.is_none() {
                thumbnail_url = Some(resolved);
            }
            continue;
        }
        if is_cover_rel(rel) {
            if cover_url.is_none() {
                cover_url = Some(resolved);
            }
            continue;
        }
        if is_acquisition_rel(rel) {
            if lower_type.contains("text/html") || lower_type.contains("xhtml") {
                continue;
            }
            if rel.contains("/buy") || rel.contains("/subscribe") {
                continue;
            }
            if !seen_acq_hrefs.insert(resolved.clone()) {
                continue;
            }
            let (canonical_media_type, format_label, supported) =
                classify_format(Some(link_type), &resolved);
            acquisitions.push(CatalogAcquisition {
                href: resolved,
                media_type: canonical_media_type,
                format_label,
                title: link_title,
                size_bytes: length,
                supported,
            });
            continue;
        }

        if is_navigation_link(rel, &lower_type) && navigation_url.is_none() {
            navigation_url = Some(resolved);
        }
    }

    sort_acquisitions(&mut acquisitions);

    let kind = if !acquisitions.is_empty() {
        CatalogEntryKind::Book
    } else if navigation_url.is_some() {
        CatalogEntryKind::Navigation
    } else {
        return None;
    };

    let size_bytes = acquisitions
        .iter()
        .find(|item| item.supported)
        .or_else(|| acquisitions.first())
        .and_then(|item| item.size_bytes);

    let id = child_text(entry, "id")
        .filter(|s| !s.is_empty())
        .or_else(|| acquisitions.first().map(|a| a.href.clone()))
        .or_else(|| navigation_url.clone())
        .unwrap_or_else(|| format!("entry-{index}-{title}"));

    if cover_url.is_none() {
        cover_url = thumbnail_url.clone();
    }

    Some(CatalogEntry {
        id,
        kind,
        title,
        subtitle,
        authors,
        summary,
        updated,
        language,
        publisher,
        subjects,
        navigation_url,
        cover_url,
        thumbnail_url,
        acquisitions,
        size_bytes,
        local_book_id: None,
    })
}

fn parse_opds2(
    source_id: &str,
    fallback_title: &str,
    final_url: &Url,
    json: &str,
) -> Result<ParsedOpdsPage, String> {
    let root: Value =
        serde_json::from_str(json).map_err(|_| "无法解析 OPDS 2.0 目录（JSON 格式无效）".to_string())?;
    let Some(obj) = root.as_object() else {
        return Err("目标地址不是有效的 OPDS 2.0 目录".into());
    };

    if !obj.contains_key("metadata")
        && !obj.contains_key("navigation")
        && !obj.contains_key("publications")
        && !obj.contains_key("groups")
    {
        return Err("目标地址不是有效的 OPDS 2.0 目录".into());
    }

    let title = obj
        .get("metadata")
        .and_then(|meta| meta.get("title"))
        .and_then(extract_localized_string)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_title.to_owned());

    let mut next_url = None;
    let mut prev_url = None;
    let mut search = None;

    if let Some(links) = obj.get("links").and_then(Value::as_array) {
        for link in links {
            let Some(href) = link.get("href").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            if href.is_empty() {
                continue;
            }
            let rels = extract_rels(link.get("rel"));
            let link_title = link
                .get("title")
                .and_then(extract_localized_string)
                .filter(|s| !s.is_empty());
            if rels.iter().any(|r| r == "next") && next_url.is_none() {
                next_url = join_url(final_url, href);
            } else if rels.iter().any(|r| r == "previous" || r == "prev") && prev_url.is_none() {
                prev_url = join_url(final_url, href);
            } else if rels.iter().any(|r| r == "search") && search.is_none() {
                if let Ok(resolved) = resolve_template_href(final_url, href) {
                    search = Some(CatalogSearchInfo {
                        template_url: resolved,
                        title: link_title,
                    });
                }
            }
        }
    }

    let mut facets = Vec::new();
    if let Some(raw_facets) = obj.get("facets").and_then(Value::as_array) {
        for facet in raw_facets {
            let group_title = facet
                .get("metadata")
                .and_then(|m| m.get("title"))
                .and_then(extract_localized_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "筛选".into());
            let mut links = Vec::new();
            if let Some(raw_links) = facet.get("links").and_then(Value::as_array) {
                for link in raw_links {
                    let Some(href) = link.get("href").and_then(Value::as_str).map(str::trim) else {
                        continue;
                    };
                    let Some(resolved) = join_url(final_url, href) else {
                        continue;
                    };
                    let rels = extract_rels(link.get("rel"));
                    let link_title = link
                        .get("title")
                        .and_then(extract_localized_string)
                        .filter(|s| !s.is_empty())
                        .unwrap_or_else(|| resolved.clone());
                    let count = link
                        .get("properties")
                        .and_then(|p| p.get("numberOfItems"))
                        .and_then(Value::as_u64);
                    links.push(CatalogFacetLink {
                        title: link_title,
                        href: resolved,
                        active: rels.iter().any(|r| r == "self"),
                        count,
                    });
                }
            }
            if !links.is_empty() {
                facets.push(CatalogFacetGroup {
                    title: group_title,
                    links,
                });
            }
        }
    }

    let mut entries = Vec::new();

    if let Some(nav_items) = obj.get("navigation").and_then(Value::as_array) {
        for (idx, item) in nav_items.iter().enumerate() {
            if let Some(entry) = parse_opds2_navigation_item(item, final_url, None, idx) {
                entries.push(entry);
            }
        }
    }

    if let Some(publications) = obj.get("publications").and_then(Value::as_array) {
        for (idx, pub_val) in publications.iter().enumerate() {
            if let Some(entry) = parse_opds2_publication(pub_val, final_url, None, idx) {
                entries.push(entry);
            }
        }
    }

    if let Some(groups) = obj.get("groups").and_then(Value::as_array) {
        for (group_idx, group) in groups.iter().enumerate() {
            let group_title = group
                .get("metadata")
                .and_then(|m| m.get("title"))
                .and_then(extract_localized_string)
                .filter(|s| !s.is_empty());

            // If the group has a `self` link, expose a navigation entry to open the full group.
            if let Some(group_links) = group.get("links").and_then(Value::as_array) {
                if let Some(self_href) = group_links
                    .iter()
                    .find(|l| extract_rels(l.get("rel")).iter().any(|r| r == "self"))
                    .and_then(|l| l.get("href"))
                    .and_then(Value::as_str)
                    .and_then(|href| join_url(final_url, href))
                {
                    let count_hint = group
                        .get("metadata")
                        .and_then(|m| m.get("numberOfItems"))
                        .and_then(Value::as_u64)
                        .map(|n| format!("{n}"));
                    entries.push(CatalogEntry {
                        id: format!("group-{group_idx}-{self_href}"),
                        kind: CatalogEntryKind::Navigation,
                        title: group_title
                            .clone()
                            .unwrap_or_else(|| format!("Group {}", group_idx + 1)),
                        subtitle: count_hint,
                        authors: Vec::new(),
                        summary: None,
                        updated: None,
                        language: None,
                        publisher: None,
                        subjects: Vec::new(),
                        navigation_url: Some(self_href),
                        cover_url: None,
                        thumbnail_url: None,
                        acquisitions: Vec::new(),
                        size_bytes: None,
                        local_book_id: None,
                    });
                }
            }

            if let Some(nav_items) = group.get("navigation").and_then(Value::as_array) {
                for (idx, item) in nav_items.iter().enumerate() {
                    if let Some(entry) = parse_opds2_navigation_item(
                        item,
                        final_url,
                        group_title.as_deref(),
                        idx,
                    ) {
                        entries.push(entry);
                    }
                }
            }

            if let Some(publications) = group.get("publications").and_then(Value::as_array) {
                for (idx, pub_val) in publications.iter().enumerate() {
                    if let Some(entry) = parse_opds2_publication(
                        pub_val,
                        final_url,
                        group_title.as_deref(),
                        idx,
                    ) {
                        entries.push(entry);
                    }
                }
            }
        }
    }

    Ok(ParsedOpdsPage {
        page: CatalogPage {
            source_id: source_id.to_owned(),
            kind: NetworkLibraryKind::Opds,
            title,
            current_url: final_url.to_string(),
            protocol_version: Some("opds-2.0".into()),
            search,
            next_url,
            prev_url,
            facets,
            entries,
        },
        opensearch_url: None,
    })
}

fn parse_opds2_navigation_item(
    item: &Value,
    base: &Url,
    group_title: Option<&str>,
    index: usize,
) -> Option<CatalogEntry> {
    let href = item.get("href").and_then(Value::as_str).map(str::trim)?;
    let resolved = join_url(base, href)?;
    let title = item
        .get("title")
        .and_then(extract_localized_string)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| resolved.clone());
    let subtitle = item
        .get("properties")
        .and_then(|p| p.get("numberOfItems"))
        .and_then(Value::as_u64)
        .map(|n| format!("{n}"))
        .or_else(|| group_title.map(str::to_owned));

    Some(CatalogEntry {
        id: format!("nav-{index}-{resolved}"),
        kind: CatalogEntryKind::Navigation,
        title,
        subtitle,
        authors: Vec::new(),
        summary: None,
        updated: None,
        language: None,
        publisher: None,
        subjects: Vec::new(),
        navigation_url: Some(resolved),
        cover_url: None,
        thumbnail_url: None,
        acquisitions: Vec::new(),
        size_bytes: None,
        local_book_id: None,
    })
}

fn parse_opds2_publication(
    pub_val: &Value,
    base: &Url,
    group_title: Option<&str>,
    index: usize,
) -> Option<CatalogEntry> {
    let meta = pub_val.get("metadata")?;
    let title = meta
        .get("title")
        .and_then(extract_localized_string)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "未命名".into());
    let subtitle = meta
        .get("subtitle")
        .and_then(extract_localized_string)
        .filter(|s| !s.is_empty())
        .or_else(|| group_title.map(str::to_owned));
    let authors = extract_contributor_names(meta.get("author"));
    let summary = meta
        .get("description")
        .and_then(extract_localized_string)
        .map(|s| strip_html(&s))
        .filter(|s| !s.is_empty());
    let updated = meta
        .get("modified")
        .or_else(|| meta.get("published"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    let language = meta.get("language").and_then(|v| {
        v.as_str()
            .map(str::to_owned)
            .or_else(|| v.as_array()?.first()?.as_str().map(str::to_owned))
    });
    let publisher = extract_contributor_names(meta.get("publisher"))
        .into_iter()
        .next();
    let subjects = extract_contributor_names(meta.get("subject"));

    let mut cover_url = None;
    let mut thumbnail_url = None;
    if let Some(images) = pub_val.get("images").and_then(Value::as_array) {
        let mut parsed_imgs: Vec<(String, u64)> = Vec::new();
        for img in images {
            let Some(href) = img.get("href").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            let Some(resolved) = join_url(base, href) else {
                continue;
            };
            let width = img.get("width").and_then(Value::as_u64).unwrap_or(0);
            parsed_imgs.push((resolved, width));
        }
        if let Some((first, _)) = parsed_imgs.first() {
            thumbnail_url = Some(first.clone());
            cover_url = Some(first.clone());
        }
        if let Some((smallest, _)) = parsed_imgs
            .iter()
            .filter(|(_, w)| *w > 0)
            .min_by_key(|(_, w)| *w)
        {
            thumbnail_url = Some(smallest.clone());
        }
        if let Some((largest, _)) = parsed_imgs
            .iter()
            .filter(|(_, w)| *w > 0)
            .max_by_key(|(_, w)| *w)
        {
            cover_url = Some(largest.clone());
        }
    }

    let mut acquisitions = Vec::new();
    let mut seen_hrefs = HashSet::new();
    if let Some(links) = pub_val.get("links").and_then(Value::as_array) {
        for link in links {
            let Some(href) = link.get("href").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            let rels = extract_rels(link.get("rel"));
            let is_acq = rels.iter().any(|r| is_acquisition_rel(r));
            if !is_acq || rels.iter().any(|r| r.contains("/buy") || r.contains("/subscribe")) {
                continue;
            }
            let Some(resolved) = join_url(base, href) else {
                continue;
            };
            let link_type = link.get("type").and_then(Value::as_str).unwrap_or("");
            if link_type.to_ascii_lowercase().contains("text/html") {
                continue;
            }
            if !seen_hrefs.insert(resolved.clone()) {
                continue;
            }
            let (canonical_media_type, format_label, supported) =
                classify_format(Some(link_type), &resolved);
            let link_title = link
                .get("title")
                .and_then(extract_localized_string)
                .filter(|s| !s.is_empty());
            acquisitions.push(CatalogAcquisition {
                href: resolved,
                media_type: canonical_media_type,
                format_label,
                title: link_title,
                size_bytes: None,
                supported,
            });
        }
    }

    sort_acquisitions(&mut acquisitions);
    if acquisitions.is_empty() {
        return None;
    }

    let id = meta
        .get("identifier")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .or_else(|| acquisitions.first().map(|a| a.href.clone()))
        .unwrap_or_else(|| format!("pub-{index}-{title}"));

    Some(CatalogEntry {
        id,
        kind: CatalogEntryKind::Book,
        title,
        subtitle,
        authors,
        summary,
        updated,
        language,
        publisher,
        subjects,
        navigation_url: None,
        cover_url,
        thumbnail_url,
        acquisitions,
        size_bytes: None,
        local_book_id: None,
    })
}

fn sort_acquisitions(acquisitions: &mut [CatalogAcquisition]) {
    acquisitions.sort_by_key(|item| {
        (
            !item.supported,
            format_priority(&item.format_label),
            item.format_label.clone(),
        )
    });
}

fn resolve_xml_base(node: Node<'_, '_>, fallback: &Url) -> Url {
    node.attribute((XML_NS, "base"))
        .and_then(|value| fallback.join(value.trim()).ok())
        .unwrap_or_else(|| fallback.clone())
}

fn join_url(base: &Url, href: &str) -> Option<String> {
    let url = base.join(href).ok()?;
    matches!(url.scheme(), "http" | "https").then(|| url.to_string())
}

fn local_name<'a>(node: Node<'a, '_>) -> &'a str {
    node.tag_name().name()
}

fn attr_by_local_name<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    node.attributes()
        .find(|attr| attr.name() == name)
        .map(|attr| attr.value())
}

fn child_text(node: Node<'_, '_>, name: &str) -> Option<String> {
    node.children()
        .find(|n| n.is_element() && local_name(*n) == name)
        .map(collect_text)
        .map(|s| s.trim().to_owned())
}

fn child_text_stripped(node: Node<'_, '_>, name: &str) -> Option<String> {
    let child = node
        .children()
        .find(|n| n.is_element() && local_name(*n) == name)?;
    let raw = collect_text(child);
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let content_type = child.attribute("type").unwrap_or("");
    if content_type.eq_ignore_ascii_case("html")
        || content_type.eq_ignore_ascii_case("xhtml")
        || trimmed.contains('<')
    {
        Some(strip_html(trimmed))
    } else {
        Some(normalize_whitespace(trimmed))
    }
}

fn collect_text(node: Node<'_, '_>) -> String {
    let mut out = String::new();
    for descendant in node.descendants() {
        if descendant.is_text() {
            if let Some(text) = descendant.text() {
                out.push_str(text);
            }
        }
    }
    out
}

pub(crate) fn strip_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => {
                in_tag = true;
                out.push(' ');
            }
            '>' => {
                in_tag = false;
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'");
    normalize_whitespace(&decoded)
}

fn normalize_whitespace(input: &str) -> String {
    input.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn rel_matches(rel_attr: &str, target: &str) -> bool {
    rel_attr
        .split_ascii_whitespace()
        .any(|token| token.eq_ignore_ascii_case(target))
}

fn is_thumbnail_rel(rel: &str) -> bool {
    rel_matches(rel, "http://opds-spec.org/image/thumbnail")
        || rel_matches(rel, "http://opds-spec.org/thumbnail")
        || rel_matches(rel, "x-stanza-cover-image-thumbnail")
}

fn is_cover_rel(rel: &str) -> bool {
    rel_matches(rel, "http://opds-spec.org/image")
        || rel_matches(rel, "x-stanza-cover-image")
}

fn is_acquisition_rel(rel: &str) -> bool {
    rel.split_ascii_whitespace().any(|token| {
        token.eq_ignore_ascii_case("http://opds-spec.org/acquisition")
            || token
                .to_ascii_lowercase()
                .starts_with("http://opds-spec.org/acquisition/")
    })
}

fn is_navigation_link(rel: &str, lower_type: &str) -> bool {
    if lower_type.contains("atom+xml") || lower_type.contains("opds+json") {
        return true;
    }
    rel.split_ascii_whitespace().any(|token| {
        matches!(
            token.to_ascii_lowercase().as_str(),
            "subsection"
                | "http://opds-spec.org/sort/new"
                | "http://opds-spec.org/sort/popular"
                | "http://opds-spec.org/featured"
                | "http://opds-spec.org/recommended"
                | "http://opds-spec.org/shelf"
                | "http://opds-spec.org/crawlable"
                | "start"
        )
    })
}

fn extract_rels(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::String(s)) => s
            .split_ascii_whitespace()
            .map(str::to_ascii_lowercase)
            .collect(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_ascii_lowercase)
            .collect(),
        _ => Vec::new(),
    }
}

fn extract_localized_string(value: &Value) -> Option<String> {
    match value {
        Value::String(s) => Some(s.trim().to_owned()),
        Value::Object(map) => map
            .get("zh")
            .or_else(|| map.get("zh-CN"))
            .or_else(|| map.get("en"))
            .or_else(|| map.values().next())
            .and_then(Value::as_str)
            .map(|s| s.trim().to_owned()),
        _ => None,
    }
}

fn extract_contributor_names(value: Option<&Value>) -> Vec<String> {
    let Some(value) = value else {
        return Vec::new();
    };
    let mut names = Vec::new();
    let mut push_one = |item: &Value| {
        let name = match item {
            Value::String(s) => Some(s.trim().to_owned()),
            Value::Object(map) => map.get("name").and_then(extract_localized_string),
            _ => None,
        };
        if let Some(name) = name.filter(|s| !s.is_empty()) {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    };
    match value {
        Value::Array(items) => {
            for item in items {
                push_one(item);
            }
        }
        other => push_one(other),
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_opds1_navigation_acquisitions_facets_and_relative_urls() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom"
              xmlns:dc="http://purl.org/dc/terms/"
              xmlns:opds="http://opds-spec.org/2010/catalog"
              xmlns:thr="http://purl.org/syndication/thread/1.0">
          <title>Calibre-Web</title>
          <link rel="search" type="application/opensearchdescription+xml" href="/opds/search.xml"/>
          <link rel="next" type="application/atom+xml" href="?offset=20"/>
          <link rel="http://opds-spec.org/facet" opds:facetGroup="排序" title="最新" href="/opds/new" opds:activeFacet="true" thr:count="42"/>
          <entry>
            <id>urn:nav:recent</id>
            <title>最近添加</title>
            <content type="text">最新入库的电子书</content>
            <link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="recent"/>
          </entry>
          <entry>
            <id>urn:book:1</id>
            <title>瓦尔登湖</title>
            <author><name>亨利·戴维·梭罗</name></author>
            <dc:language>zh</dc:language>
            <dc:publisher>人民文学出版社</dc:publisher>
            <category label="散文" term="essay"/>
            <summary type="html">&lt;p&gt;独居林间的&lt;b&gt;思考&lt;/b&gt;。&lt;/p&gt;</summary>
            <link rel="http://opds-spec.org/image/thumbnail" type="image/jpeg" href="/cover/1/thumb.jpg"/>
            <link rel="http://opds-spec.org/image" type="image/jpeg" href="/cover/1/full.jpg"/>
            <link rel="http://opds-spec.org/acquisition" type="application/pdf" href="/download/1.pdf" length="12345"/>
            <link rel="http://opds-spec.org/acquisition/open-access" type="application/epub+zip" href="/download/1.epub" length="4567"/>
            <link rel="http://opds-spec.org/acquisition/buy" type="text/html" href="/buy/1"/>
          </entry>
        </feed>"#;

        let url = Url::parse("https://books.example.com/opds/").unwrap();
        let parsed = parse_opds_document("src-1", "Fallback", &url, Some("application/atom+xml"), xml).unwrap();

        assert_eq!(parsed.page.title, "Calibre-Web");
        assert_eq!(parsed.page.protocol_version.as_deref(), Some("opds-1.2"));
        assert_eq!(
            parsed.opensearch_url.as_deref(),
            Some("https://books.example.com/opds/search.xml")
        );
        assert_eq!(
            parsed.page.next_url.as_deref(),
            Some("https://books.example.com/opds/?offset=20")
        );
        assert_eq!(parsed.page.facets.len(), 1);
        assert_eq!(parsed.page.facets[0].title, "排序");
        assert_eq!(parsed.page.facets[0].links[0].count, Some(42));
        assert!(parsed.page.facets[0].links[0].active);

        assert_eq!(parsed.page.entries.len(), 2);
        let nav = &parsed.page.entries[0];
        assert_eq!(nav.kind, CatalogEntryKind::Navigation);
        assert_eq!(
            nav.navigation_url.as_deref(),
            Some("https://books.example.com/opds/recent")
        );

        let book = &parsed.page.entries[1];
        assert_eq!(book.kind, CatalogEntryKind::Book);
        assert_eq!(book.title, "瓦尔登湖");
        assert_eq!(book.authors, vec!["亨利·戴维·梭罗"]);
        assert_eq!(book.summary.as_deref(), Some("独居林间的 思考 。"));
        assert_eq!(book.language.as_deref(), Some("zh"));
        assert_eq!(book.publisher.as_deref(), Some("人民文学出版社"));
        assert_eq!(book.subjects, vec!["散文"]);
        assert_eq!(
            book.thumbnail_url.as_deref(),
            Some("https://books.example.com/cover/1/thumb.jpg")
        );
        assert_eq!(
            book.cover_url.as_deref(),
            Some("https://books.example.com/cover/1/full.jpg")
        );
        assert_eq!(book.acquisitions.len(), 2);
        // EPUB should be sorted ahead of PDF.
        assert_eq!(book.acquisitions[0].format_label, "EPUB");
        assert_eq!(book.acquisitions[1].format_label, "PDF");
        assert!(book.acquisitions[0].supported);
    }

    #[test]
    fn parses_opds2_publications_navigation_and_search() {
        let json = r#"{
          "metadata": { "title": "Komga OPDS 2" },
          "links": [
            { "rel": "self", "href": "/opds/v2/catalog", "type": "application/opds+json" },
            { "rel": "search", "href": "/opds/v2/search{?query}", "type": "application/opds+json", "templated": true },
            { "rel": "next", "href": "/opds/v2/catalog?page=2" }
          ],
          "navigation": [
            { "title": "All Series", "href": "/opds/v2/series", "type": "application/opds+json" }
          ],
          "publications": [
            {
              "metadata": {
                "identifier": "book-42",
                "title": "Dune",
                "author": [{ "name": "Frank Herbert" }],
                "description": "<p>Arrakis.</p>"
              },
              "images": [
                { "href": "/covers/42-sm.jpg", "width": 200 },
                { "href": "/covers/42-lg.jpg", "width": 800 }
              ],
              "links": [
                {
                  "rel": "http://opds-spec.org/acquisition/open-access",
                  "href": "/books/42.epub",
                  "type": "application/epub+zip"
                }
              ]
            }
          ]
        }"#;

        let url = Url::parse("https://komga.local/opds/v2/catalog").unwrap();
        let parsed =
            parse_opds_document("src-2", "Fallback", &url, Some("application/opds+json"), json)
                .unwrap();

        assert_eq!(parsed.page.protocol_version.as_deref(), Some("opds-2.0"));
        assert_eq!(parsed.page.title, "Komga OPDS 2");
        assert_eq!(
            parsed.page.search.as_ref().map(|s| s.template_url.as_str()),
            Some("https://komga.local/opds/v2/search{?query}")
        );
        assert_eq!(parsed.page.entries.len(), 2);
        assert_eq!(parsed.page.entries[0].kind, CatalogEntryKind::Navigation);
        let pub_entry = &parsed.page.entries[1];
        assert_eq!(pub_entry.kind, CatalogEntryKind::Book);
        assert_eq!(pub_entry.id, "book-42");
        assert_eq!(pub_entry.authors, vec!["Frank Herbert"]);
        assert_eq!(
            pub_entry.thumbnail_url.as_deref(),
            Some("https://komga.local/covers/42-sm.jpg")
        );
        assert_eq!(
            pub_entry.cover_url.as_deref(),
            Some("https://komga.local/covers/42-lg.jpg")
        );
    }

    #[test]
    fn expands_opensearch_and_rfc6570_templates() {
        let u1 = expand_search_template(
            "https://books.example.com/opds/search?q={searchTerms}&page={startPage?}",
            "三体 2",
        )
        .unwrap();
        assert_eq!(
            u1.as_str(),
            "https://books.example.com/opds/search?q=%E4%B8%89%E4%BD%93%202&page="
        );

        let u2 = expand_search_template("https://komga.local/opds/v2/search{?query}", "Dune")
            .unwrap();
        assert_eq!(u2.as_str(), "https://komga.local/opds/v2/search?query=Dune");
    }

    #[test]
    fn parses_opensearch_description_xml() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">
          <ShortName>Calibre Search</ShortName>
          <Url type="application/atom+xml" template="/opds/search?query={searchTerms}"/>
        </OpenSearchDescription>"#;
        let base = Url::parse("https://books.example.com/opds/search.xml").unwrap();
        let info = parse_opensearch_template(&base, xml).unwrap().unwrap();
        assert_eq!(info.title.as_deref(), Some("Calibre Search"));
        assert_eq!(
            info.template_url,
            "https://books.example.com/opds/search?query={searchTerms}"
        );
    }
}
