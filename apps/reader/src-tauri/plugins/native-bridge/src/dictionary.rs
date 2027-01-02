const BLOCKED_SCHEMES: &[&str] = &[
    "javascript",
    "data",
    "vbscript",
    "file",
    "content",
    "about",
    "blob",
    "intent",
    "android-app",
];

pub fn normalize_lookup_word(raw: &str) -> crate::Result<String> {
    let normalized: String = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.is_empty() {
        return Err(crate::Error::NativeBridgeError("请选择要查询的词语".into()));
    }
    Ok(normalized)
}

pub fn percent_encode_utf8(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for byte in input.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(*byte as char);
        } else {
            out.push('%');
            out.push(char::from_digit((byte >> 4) as u32, 16).unwrap().to_ascii_uppercase());
            out.push(char::from_digit((byte & 0x0f) as u32, 16).unwrap().to_ascii_uppercase());
        }
    }
    out
}

pub fn validate_dictionary_url(url: &str) -> crate::Result<()> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err(crate::Error::NativeBridgeError("词典 URL 不能为空".into()));
    }
    if trimmed.chars().any(|ch| ch.is_control()) {
        return Err(crate::Error::NativeBridgeError("词典 URL 包含无效控制字符".into()));
    }
    let Some((scheme_raw, rest)) = trimmed.split_once(':') else {
        return Err(crate::Error::NativeBridgeError("词典 URL 缺少协议头".into()));
    };
    let mut chars = scheme_raw.chars();
    let valid_scheme = matches!(chars.next(), Some(c) if c.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'));
    if !valid_scheme {
        return Err(crate::Error::NativeBridgeError("词典 URL 协议格式无效".into()));
    }
    let scheme_lower = scheme_raw.to_ascii_lowercase();
    if BLOCKED_SCHEMES.contains(&scheme_lower.as_str()) {
        return Err(crate::Error::NativeBridgeError("不支持的词典 URL 协议".into()));
    }
    if rest.trim().is_empty() {
        return Err(crate::Error::NativeBridgeError("词典 URL 目标地址为空".into()));
    }
    if matches!(scheme_lower.as_str(), "http" | "https") {
        let authority = rest.strip_prefix("//").unwrap_or("");
        let host = authority.split(['/', '?', '#']).next().unwrap_or("");
        if host.trim().is_empty() {
            return Err(crate::Error::NativeBridgeError("词典 HTTP(S) 地址缺少主机名".into()));
        }
    }
    Ok(())
}

pub fn build_dictionary_url(word: &str, template: Option<&str>) -> crate::Result<String> {
    let normalized = normalize_lookup_word(word)?;
    let template = template.map(str::trim).unwrap_or("");
    if template.is_empty() {
        return Err(crate::Error::NativeBridgeError(
            "请先在阅读设置中填写词典 URL 模板（需包含 {word} 占位符）".into(),
        ));
    }
    if !template.contains("{word}") {
        return Err(crate::Error::NativeBridgeError(
            "词典 URL 模板需包含 {word} 占位符".into(),
        ));
    }
    let encoded = percent_encode_utf8(&normalized);
    let resolved = template.replace("{word}", &encoded);
    validate_dictionary_url(&resolved)?;
    Ok(resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_encoded_url_and_blocks_unsafe_schemes() {
        let url = build_dictionary_url("hello world", Some("dict://{word}")).unwrap();
        assert_eq!(url, "dict://hello%20world");

        let https_url = build_dictionary_url("书海", Some("https://dict.example.com/search?q={word}")).unwrap();
        assert_eq!(https_url, "https://dict.example.com/search?q=%E4%B9%A6%E6%B5%B7");

        assert!(build_dictionary_url("   ", Some("dict://{word}")).is_err());
        assert!(build_dictionary_url("hello", Some("https://dict.example.com")).is_err());
        assert!(build_dictionary_url("hello", Some("javascript:alert('{word}')")).is_err());
        assert!(build_dictionary_url("hello", Some("file:///{word}")).is_err());
        assert!(build_dictionary_url("hello", Some("intent://{word}")).is_err());
    }
}
