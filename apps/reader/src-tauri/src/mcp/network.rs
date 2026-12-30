use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

use axum::http::{header, HeaderMap, Uri};
use serde::Serialize;

pub const DEFAULT_BIND_HOST: &str = "127.0.0.1";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BindHostOption {
    pub address: String,
    pub interface_name: String,
    pub kind: String,
}

pub fn parse_and_normalize_bind_host(raw: &str) -> Result<IpAddr, String> {
    let trimmed = raw.trim();
    let unwrapped = trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(trimmed);
    if unwrapped.is_empty() || unwrapped.eq_ignore_ascii_case("localhost") {
        return Ok(IpAddr::V4(Ipv4Addr::LOCALHOST));
    }
    unwrapped.parse::<IpAddr>().map_err(|_| {
        "MCP 监听地址无效，请输入合法的 IP 地址（如 127.0.0.1、100.x.x.x 或 0.0.0.0）".to_string()
    })
}

pub fn validate_preferred_port(port: Option<u16>) -> Result<Option<u16>, String> {
    match port {
        Some(0) => Err("MCP 端口号无效，请输入 1 到 65535 之间的端口".to_string()),
        other => Ok(other),
    }
}

pub fn format_endpoint(ip: IpAddr, port: u16) -> Option<String> {
    if ip.is_unspecified() {
        return None;
    }
    Some(format!("http://{}/mcp", SocketAddr::new(ip, port)))
}

fn is_tailscale_ipv4(ip: Ipv4Addr, iface_name: &str) -> bool {
    let octets = ip.octets();
    let is_cgnat = octets[0] == 100 && (octets[1] & 0b1100_0000) == 64;
    is_cgnat || iface_name.to_ascii_lowercase().contains("tailscale")
}

fn is_tailscale_ipv6(ip: Ipv6Addr, iface_name: &str) -> bool {
    let segments = ip.segments();
    let is_ts_ula = segments[0] == 0xfd7a && segments[1] == 0x115c && segments[2] == 0xa1e0;
    is_ts_ula || iface_name.to_ascii_lowercase().contains("tailscale")
}

fn is_ipv6_link_local(ip: Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xffc0) == 0xfe80
}

fn is_ipv6_ula(ip: Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xfe00) == 0xfc00
}

fn classify_ip(ip: IpAddr, iface_name: &str) -> &'static str {
    match ip {
        IpAddr::V4(v4) => {
            if is_tailscale_ipv4(v4, iface_name) {
                "tailscale"
            } else if v4.is_private() {
                "lan"
            } else {
                "other"
            }
        }
        IpAddr::V6(v6) => {
            if is_tailscale_ipv6(v6, iface_name) {
                "tailscale"
            } else if is_ipv6_ula(v6) {
                "lan"
            } else {
                "other"
            }
        }
    }
}

fn kind_rank(kind: &str) -> u8 {
    match kind {
        "tailscale" => 0,
        "lan" => 1,
        "other" => 2,
        _ => 3,
    }
}

fn discover_interface_addrs() -> Vec<(IpAddr, String, &'static str)> {
    let mut seen = HashSet::new();
    let mut entries = Vec::new();
    for interface in if_addrs::get_if_addrs().unwrap_or_default() {
        let lower_name = interface.name.to_ascii_lowercase();
        if interface.is_loopback()
            || !interface.is_oper_up()
            || ["awdl", "llw"]
                .iter()
                .any(|prefix| lower_name.starts_with(prefix))
        {
            continue;
        }
        let ip = interface.ip();
        if ip.is_unspecified() || ip.is_loopback() || ip.is_multicast() {
            continue;
        }
        match ip {
            IpAddr::V4(v4) if v4.is_link_local() => continue,
            IpAddr::V6(v6) if is_ipv6_link_local(v6) => continue,
            _ => {}
        }
        if seen.insert(ip) {
            let kind = classify_ip(ip, &interface.name);
            entries.push((ip, interface.name, kind));
        }
    }
    entries.sort_by(|a, b| {
        (kind_rank(a.2), a.0.is_ipv6(), a.0.to_string()).cmp(&(
            kind_rank(b.2),
            b.0.is_ipv6(),
            b.0.to_string(),
        ))
    });
    entries
}

pub fn list_available_bind_hosts() -> Vec<BindHostOption> {
    let mut options = vec![BindHostOption {
        address: DEFAULT_BIND_HOST.to_string(),
        interface_name: "localhost".to_string(),
        kind: "loopback".to_string(),
    }];
    for (ip, interface_name, kind) in discover_interface_addrs() {
        options.push(BindHostOption {
            address: ip.to_string(),
            interface_name,
            kind: kind.to_string(),
        });
    }
    options.push(BindHostOption {
        address: "0.0.0.0".to_string(),
        interface_name: "all".to_string(),
        kind: "wildcard".to_string(),
    });
    options
}

pub fn reachable_endpoints_for_bind(bind_ip: IpAddr, port: u16) -> Vec<String> {
    if !bind_ip.is_unspecified() {
        return format_endpoint(bind_ip, port).into_iter().collect();
    }

    let mut endpoints = Vec::new();
    let allow_v6 = bind_ip.is_ipv6();
    for (ip, _, _) in discover_interface_addrs() {
        if ip.is_ipv6() && !allow_v6 {
            continue;
        }
        if let Some(url) = format_endpoint(ip, port) {
            endpoints.push(url);
        }
    }
    if allow_v6 {
        endpoints.push(format!("http://[::1]:{port}/mcp"));
    }
    endpoints.push(format!("http://127.0.0.1:{port}/mcp"));
    endpoints
}

fn parse_authority_host(authority: &str) -> Option<&str> {
    let authority = authority.trim();
    if authority.is_empty()
        || authority.contains('@')
        || authority.contains('/')
        || authority.contains('?')
        || authority.contains('#')
        || authority.chars().any(char::is_whitespace)
    {
        return None;
    }
    if let Some(rest) = authority.strip_prefix('[') {
        let end = rest.find(']')?;
        let host = &rest[..end];
        let suffix = &rest[end + 1..];
        if !suffix.is_empty() {
            let port_str = suffix.strip_prefix(':')?;
            if port_str.is_empty() || !port_str.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            port_str.parse::<u16>().ok()?;
        }
        return host.parse::<Ipv6Addr>().ok().map(|_| host);
    }
    if let Some((host, port_str)) = authority.rsplit_once(':') {
        if !host.contains(':') {
            if port_str.is_empty() || !port_str.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            port_str.parse::<u16>().ok()?;
            return (!host.is_empty()).then_some(host);
        }
    }
    Some(authority)
}

fn local_machine_hostname() -> Option<String> {
    hostname::get()
        .ok()
        .and_then(|os| os.into_string().ok())
        .map(|s| s.trim().trim_end_matches('.').to_ascii_lowercase())
        .filter(|s| !s.is_empty())
}

fn is_allowed_hostname(host: &str, bound_ip: IpAddr, machine_host: Option<&str>) -> bool {
    let normalized = host.trim_end_matches('.').to_ascii_lowercase();
    if normalized.is_empty() {
        return false;
    }

    if let Ok(ip) = normalized.parse::<IpAddr>() {
        if bound_ip.is_loopback() {
            return ip.is_loopback();
        }
        if bound_ip.is_unspecified() {
            return true;
        }
        return ip == bound_ip;
    }

    if bound_ip.is_loopback() {
        return normalized == "localhost";
    }

    if normalized == "localhost"
        || !normalized.contains('.')
        || normalized.ends_with(".local")
        || normalized.ends_with(".ts.net")
        || normalized.ends_with(".internal")
        || normalized.ends_with(".home.arpa")
    {
        return true;
    }

    if let Some(local) = machine_host {
        if normalized == local || normalized.starts_with(&format!("{local}.")) {
            return true;
        }
    }

    false
}

pub fn validate_http_request_headers(
    headers: &HeaderMap,
    request_uri: &Uri,
    bound_ip: IpAddr,
) -> Result<(), &'static str> {
    let machine_host = local_machine_hostname();

    let host_authority = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .or_else(|| request_uri.authority().map(|auth| auth.as_str()));

    let Some(host_authority) = host_authority else {
        return Err("Missing Host header");
    };
    let Some(hostname) = parse_authority_host(host_authority) else {
        return Err("Invalid Host header");
    };
    if !is_allowed_hostname(hostname, bound_ip, machine_host.as_deref()) {
        return Err("Disallowed Host header");
    }

    if let Some(origin_value) = headers.get(header::ORIGIN) {
        let origin_str = origin_value.to_str().map_err(|_| "Invalid Origin header")?;
        if origin_str.trim().eq_ignore_ascii_case("null") {
            return Err("Disallowed null Origin");
        }
        let origin_uri: Uri = origin_str.parse().map_err(|_| "Invalid Origin URI")?;
        let scheme = origin_uri.scheme_str().unwrap_or("");
        if !matches!(scheme, "http" | "https") {
            return Err("Disallowed Origin scheme");
        }
        let origin_authority = origin_uri
            .authority()
            .map(|auth| auth.as_str())
            .ok_or("Missing Origin authority")?;
        let origin_host =
            parse_authority_host(origin_authority).ok_or("Invalid Origin authority")?;
        if !is_allowed_hostname(origin_host, bound_ip, machine_host.as_deref()) {
            return Err("Disallowed Origin host");
        }
        if !origin_authority.eq_ignore_ascii_case(host_authority.trim()) {
            return Err("Cross-origin browser requests are not allowed");
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn make_headers(host: Option<&str>, origin: Option<&str>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        if let Some(h) = host {
            headers.insert(header::HOST, HeaderValue::from_str(h).unwrap());
        }
        if let Some(o) = origin {
            headers.insert(header::ORIGIN, HeaderValue::from_str(o).unwrap());
        }
        headers
    }

    #[test]
    fn normalizes_and_validates_bind_hosts() {
        assert_eq!(
            parse_and_normalize_bind_host("").unwrap(),
            IpAddr::V4(Ipv4Addr::LOCALHOST)
        );
        assert_eq!(
            parse_and_normalize_bind_host(" localhost ").unwrap(),
            IpAddr::V4(Ipv4Addr::LOCALHOST)
        );
        assert_eq!(
            parse_and_normalize_bind_host("100.64.12.34").unwrap(),
            "100.64.12.34".parse::<IpAddr>().unwrap()
        );
        assert_eq!(
            parse_and_normalize_bind_host("[::1]").unwrap(),
            IpAddr::V6(Ipv6Addr::LOCALHOST)
        );
        assert_eq!(
            parse_and_normalize_bind_host("0.0.0.0").unwrap(),
            IpAddr::V4(Ipv4Addr::UNSPECIFIED)
        );
        assert!(parse_and_normalize_bind_host("example.com").is_err());
        assert!(parse_and_normalize_bind_host("127.0.0.1:8080").is_err());
    }

    #[test]
    fn formats_endpoints_and_hides_wildcard() {
        assert_eq!(
            format_endpoint(IpAddr::V4(Ipv4Addr::LOCALHOST), 50467).as_deref(),
            Some("http://127.0.0.1:50467/mcp")
        );
        assert_eq!(
            format_endpoint(IpAddr::V6(Ipv6Addr::LOCALHOST), 50467).as_deref(),
            Some("http://[::1]:50467/mcp")
        );
        assert_eq!(
            format_endpoint(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 50467),
            None
        );
        assert_eq!(
            format_endpoint(IpAddr::V6(Ipv6Addr::UNSPECIFIED), 50467),
            None
        );
    }

    #[test]
    fn host_and_origin_validation_blocks_dns_rebinding_and_cross_origin() {
        let uri: Uri = "/mcp".parse().unwrap();
        let loopback = IpAddr::V4(Ipv4Addr::LOCALHOST);
        let tailscale: IpAddr = "100.64.1.2".parse().unwrap();
        let wildcard = IpAddr::V4(Ipv4Addr::UNSPECIFIED);

        // Non-browser MCP clients without Origin succeed on allowed hosts.
        assert!(validate_http_request_headers(
            &make_headers(Some("127.0.0.1:50467"), None),
            &uri,
            loopback,
        )
        .is_ok());
        assert!(validate_http_request_headers(
            &make_headers(Some("localhost:50467"), None),
            &uri,
            loopback,
        )
        .is_ok());
        assert!(validate_http_request_headers(
            &make_headers(Some("100.64.1.2:50467"), None),
            &uri,
            tailscale,
        )
        .is_ok());
        assert!(validate_http_request_headers(
            &make_headers(Some("my-mac.tail1234.ts.net:50467"), None),
            &uri,
            tailscale,
        )
        .is_ok());
        assert!(validate_http_request_headers(
            &make_headers(Some("192.168.1.10:50467"), None),
            &uri,
            wildcard,
        )
        .is_ok());

        // DNS rebinding hosts are rejected.
        assert!(validate_http_request_headers(
            &make_headers(Some("evil.com:50467"), None),
            &uri,
            loopback,
        )
        .is_err());
        assert!(validate_http_request_headers(
            &make_headers(Some("evil.com:50467"), None),
            &uri,
            tailscale,
        )
        .is_err());
        assert!(validate_http_request_headers(
            &make_headers(Some("192.168.1.99:50467"), None),
            &uri,
            tailscale,
        )
        .is_err());

        // Cross-origin and null Origin browser requests are rejected.
        assert!(validate_http_request_headers(
            &make_headers(Some("100.64.1.2:50467"), Some("https://evil.com")),
            &uri,
            tailscale,
        )
        .is_err());
        assert!(validate_http_request_headers(
            &make_headers(Some("127.0.0.1:50467"), Some("http://localhost:3000")),
            &uri,
            loopback,
        )
        .is_err());
        assert!(validate_http_request_headers(
            &make_headers(Some("127.0.0.1:50467"), Some("null")),
            &uri,
            loopback,
        )
        .is_err());
    }
}
