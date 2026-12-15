use std::collections::HashMap;

use encoding_rs::{BIG5, EUC_KR, Encoding, GB18030, SHIFT_JIS, UTF_16BE, UTF_16LE, WINDOWS_1252};
use roxmltree::{Document, Node};

#[derive(Debug, Clone)]
pub(crate) struct ExtractedHtml {
    pub title: Option<String>,
    pub text: String,
    pub id_offsets: HashMap<String, usize>,
}

/// Decode text bytes with BOM, XML/HTML charset hint, UTF-8, and East-Asian / Latin fallback.
pub(crate) fn decode_text_bytes(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(rest).into_owned();
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let (decoded, _, _) = UTF_16LE.decode(rest);
        return decoded.into_owned();
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let (decoded, _, _) = UTF_16BE.decode(rest);
        return decoded.into_owned();
    }

    if let Some(encoding) = sniff_declared_encoding(bytes) {
        if encoding == encoding_rs::UTF_8 {
            if let Ok(valid) = std::str::from_utf8(bytes) {
                return valid.to_owned();
            }
        } else {
            let (decoded, _, had_errors) = encoding.decode(bytes);
            if !had_errors {
                return decoded.into_owned();
            }
        }
    }

    if let Ok(valid) = std::str::from_utf8(bytes) {
        return valid.to_owned();
    }

    // Try East-Asian multi-byte encodings before single-byte Windows-1252, because
    // Windows-1252 maps every byte and never reports replacement characters.
    for encoding in [GB18030, BIG5, SHIFT_JIS, EUC_KR] {
        let (decoded, _, had_errors) = encoding.decode(bytes);
        if !had_errors && has_plausible_east_asian_text(&decoded) {
            return decoded.into_owned();
        }
    }

    // Compare lossy UTF-8 against GB18030 and Windows-1252 as final fallback.
    let utf8_lossy = String::from_utf8_lossy(bytes);
    let utf8_bad = count_replacement(&utf8_lossy);
    let (gb_decoded, _, _) = GB18030.decode(bytes);
    let gb_bad = count_replacement(&gb_decoded);
    if gb_bad < utf8_bad && has_plausible_east_asian_text(&gb_decoded) {
        return gb_decoded.into_owned();
    }

    let (latin_decoded, _, _) = WINDOWS_1252.decode(bytes);
    if looks_like_western_latin(&latin_decoded) {
        return latin_decoded.into_owned();
    }

    if gb_bad < utf8_bad {
        return gb_decoded.into_owned();
    }
    utf8_lossy.into_owned()
}

fn count_replacement(value: &str) -> usize {
    value.chars().filter(|&ch| ch == '\u{FFFD}').count()
}

fn has_plausible_east_asian_text(text: &str) -> bool {
    let mut non_ascii = 0usize;
    let mut east_asian = 0usize;
    let mut control = 0usize;
    for ch in text.chars().take(16_384) {
        if ch.is_control() && !matches!(ch, '\n' | '\r' | '\t') {
            control += 1;
        }
        if !ch.is_ascii() {
            non_ascii += 1;
            if is_cjk_or_kana_or_hangul(ch) {
                east_asian += 1;
            }
        }
    }
    non_ascii > 0 && east_asian * 4 >= non_ascii && control * 20 <= non_ascii.max(1)
}

fn looks_like_western_latin(text: &str) -> bool {
    let mut non_ascii = 0usize;
    let mut latin_like = 0usize;
    for ch in text.chars().take(16_384) {
        if !ch.is_ascii() {
            non_ascii += 1;
            if matches!(
                ch,
                '\u{00A0}'..='\u{00FF}'
                    | '\u{2013}'
                    | '\u{2014}'
                    | '\u{2018}'..='\u{201F}'
                    | '\u{2022}'
                    | '\u{2026}'
                    | '\u{20AC}'
            ) {
                latin_like += 1;
            }
        }
    }
    non_ascii > 0 && latin_like * 2 >= non_ascii
}

fn is_cjk_or_kana_or_hangul(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3000..=0x30FF
            | 0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xAC00..=0xD7AF
            | 0xF900..=0xFAFF
            | 0xFF00..=0xFFEF
    )
}

fn sniff_declared_encoding(bytes: &[u8]) -> Option<&'static Encoding> {
    let head_len = bytes.len().min(1024);
    let head = String::from_utf8_lossy(&bytes[..head_len]);
    let lower = head.to_ascii_lowercase();

    for key in ["encoding=", "charset="] {
        if let Some(pos) = lower.find(key) {
            let after = &head[pos + key.len()..];
            let trimmed = after.trim_start();
            let label = if let Some(quote) = trimmed.chars().next().filter(|&c| c == '"' || c == '\'') {
                trimmed[1..].split(quote).next().unwrap_or("")
            } else {
                trimmed
                    .split(|c: char| c.is_ascii_whitespace() || matches!(c, ';' | '"' | '\'' | '>' | '?'))
                    .next()
                    .unwrap_or("")
            };
            let label = label.trim();
            if !label.is_empty() {
                if let Some(enc) = Encoding::for_label(label.as_bytes()) {
                    return Some(enc);
                }
            }
        }
    }
    None
}

/// Extract structured plain text, best title, and `#id` character offsets from XHTML/HTML.
pub(crate) fn extract_html_document(raw: &str) -> ExtractedHtml {
    if let Ok(doc) = Document::parse(raw) {
        return extract_from_xml(&doc);
    }
    extract_from_loose_html(raw)
}

fn extract_from_xml(doc: &Document<'_>) -> ExtractedHtml {
    let root = doc.root_element();
    let head_title = root
        .descendants()
        .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("title"))
        .map(collect_plain_node_text)
        .filter(|t| !t.is_empty());

    let body = root
        .children()
        .find(|n| n.is_element() && n.tag_name().name().eq_ignore_ascii_case("body"))
        .unwrap_or(root);

    let mut builder = TextBuilder::new();
    let mut heading_title: Option<String> = None;
    walk_xml_node(body, &mut builder, &mut heading_title, false);
    let (text, id_offsets) = builder.finish();
    let title = heading_title.or(head_title);
    ExtractedHtml {
        title,
        text,
        id_offsets,
    }
}

fn collect_plain_node_text(node: Node<'_, '_>) -> String {
    let mut out = String::new();
    for desc in node.descendants() {
        if desc.is_text() {
            if let Some(t) = desc.text() {
                out.push_str(t);
            }
        }
    }
    collapse_inline_whitespace(&out).trim().to_string()
}

fn walk_xml_node(
    node: Node<'_, '_>,
    builder: &mut TextBuilder,
    heading_title: &mut Option<String>,
    in_pre: bool,
) {
    if node.is_text() {
        if let Some(text) = node.text() {
            if in_pre {
                builder.push_preformatted(text);
            } else {
                builder.push_inline_text(text);
            }
        }
        return;
    }

    if !node.is_element() {
        return;
    }

    let tag = node.tag_name().name().to_ascii_lowercase();
    if is_ignored_tag(&tag) || node.has_attribute("hidden") {
        return;
    }

    if let Some(id) = node.attribute("id").or_else(|| {
        if tag == "a" {
            node.attribute("name")
        } else {
            None
        }
    }) {
        builder.record_anchor(id);
    }

    if tag == "br" {
        builder.push_line_break();
        return;
    }
    if tag == "hr" {
        builder.start_paragraph();
        return;
    }

    if heading_title.is_none() && matches!(tag.as_str(), "h1" | "h2" | "h3") {
        let candidate = collect_plain_node_text(node);
        if !candidate.is_empty() && candidate.chars().count() <= 160 {
            *heading_title = Some(candidate);
        }
    }

    let is_block = is_block_tag(&tag);
    let is_list_item = tag == "li";
    let is_cell = matches!(tag.as_str(), "td" | "th");
    let is_row = tag == "tr";
    let next_pre = in_pre || tag == "pre";

    if is_list_item {
        builder.start_list_item();
    } else if is_row {
        builder.start_line();
    } else if is_cell {
        builder.start_table_cell();
    } else if is_block {
        builder.start_paragraph();
    }

    for child in node.children() {
        walk_xml_node(child, builder, heading_title, next_pre);
    }

    if is_list_item || is_row {
        builder.end_line();
    } else if is_cell {
        builder.end_table_cell();
    } else if is_block {
        builder.end_paragraph();
    }
}

fn is_ignored_tag(tag: &str) -> bool {
    matches!(
        tag,
        "head"
            | "script"
            | "style"
            | "noscript"
            | "template"
            | "svg"
            | "canvas"
            | "iframe"
            | "audio"
            | "video"
            | "meta"
            | "link"
    )
}

fn is_block_tag(tag: &str) -> bool {
    matches!(
        tag,
        "p" | "div"
            | "section"
            | "article"
            | "header"
            | "footer"
            | "main"
            | "aside"
            | "nav"
            | "blockquote"
            | "figure"
            | "figcaption"
            | "pre"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "ul"
            | "ol"
            | "dl"
            | "dt"
            | "dd"
            | "table"
            | "thead"
            | "tbody"
            | "tfoot"
            | "caption"
            | "address"
    )
}

/// Resilient streaming HTML extractor for non-well-formed HTML (HTML4, MOBI HTML, legacy EPUB).
fn extract_from_loose_html(raw: &str) -> ExtractedHtml {
    let bytes = raw.as_bytes();
    let len = bytes.len();
    let mut pos = 0usize;
    let mut builder = TextBuilder::new();
    let mut heading_title: Option<String> = None;
    let mut head_title: Option<String> = None;

    let mut ignore_stack: Vec<String> = Vec::new();
    let mut in_title_tag = false;
    let mut title_buf = String::new();
    let mut heading_tag: Option<String> = None;
    let mut heading_buf = String::new();
    let mut pre_depth = 0usize;

    while pos < len {
        if bytes[pos] == b'<' {
            // Comments: <!-- ... -->
            if raw[pos..].starts_with("<!--") {
                if let Some(end) = raw[pos + 4..].find("-->") {
                    pos = pos + 4 + end + 3;
                } else {
                    break;
                }
                continue;
            }
            // CDATA: <![CDATA[ ... ]]>
            if raw[pos..].starts_with("<![CDATA[") {
                if let Some(end) = raw[pos + 9..].find("]]>") {
                    let cdata = &raw[pos + 9..pos + 9 + end];
                    if ignore_stack.is_empty() {
                        if pre_depth > 0 {
                            builder.push_preformatted(cdata);
                        } else {
                            builder.push_inline_text(cdata);
                        }
                    }
                    pos = pos + 9 + end + 3;
                } else {
                    break;
                }
                continue;
            }
            // Processing instructions or DOCTYPE: <?...?> or <!...>
            if raw[pos..].starts_with("<?") || raw[pos..].starts_with("<!") {
                if let Some(end) = find_tag_end(raw, pos + 1) {
                    pos = end + 1;
                } else {
                    break;
                }
                continue;
            }

            let Some(tag_end) = find_tag_end(raw, pos + 1) else {
                // Lone '<' in text
                if ignore_stack.is_empty() {
                    builder.push_inline_text(&raw[pos..]);
                }
                break;
            };
            let inside = raw[pos + 1..tag_end].trim();
            pos = tag_end + 1;

            if inside.is_empty() {
                continue;
            }

            let is_closing = inside.starts_with('/');
            let is_self_closing = inside.ends_with('/');
            let body = inside
                .trim_start_matches('/')
                .trim_end_matches('/')
                .trim();
            let mut split = body.splitn(2, |c: char| c.is_ascii_whitespace() || c == '/');
            let raw_tag_name = split.next().unwrap_or("");
            let attrs = split.next().unwrap_or("");
            let tag = raw_tag_name
                .rsplit(':')
                .next()
                .unwrap_or(raw_tag_name)
                .to_ascii_lowercase();

            if tag.is_empty() || !tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
                continue;
            }

            // Capture <title> inside <head> even though <head> is ignored.
            if tag == "title" {
                if !is_closing && !is_self_closing {
                    in_title_tag = true;
                    title_buf.clear();
                } else if is_closing && in_title_tag {
                    in_title_tag = false;
                    let candidate = collapse_inline_whitespace(&decode_html_entities(&title_buf))
                        .trim()
                        .to_string();
                    if head_title.is_none() && !candidate.is_empty() {
                        head_title = Some(candidate);
                    }
                }
                continue;
            }

            if !ignore_stack.is_empty() {
                if is_closing {
                    if let Some(idx) = ignore_stack.iter().rposition(|open| open == &tag) {
                        ignore_stack.truncate(idx);
                    }
                } else if !is_self_closing && is_ignored_container(&tag) {
                    ignore_stack.push(tag);
                }
                continue;
            }

            if !is_closing && !is_self_closing && is_ignored_container(&tag) {
                ignore_stack.push(tag);
                continue;
            }
            if is_ignored_tag(&tag) {
                continue;
            }

            if !is_closing {
                if let Some(id) = extract_attr(attrs, "id")
                    .or_else(|| (tag == "a").then(|| extract_attr(attrs, "name")).flatten())
                {
                    builder.record_anchor(&decode_html_entities(&id));
                }
                if has_boolean_attr(attrs, "hidden") && !is_self_closing {
                    ignore_stack.push(tag);
                    continue;
                }
            }

            if tag == "br" || tag == "pagebreak" {
                if tag == "pagebreak" {
                    builder.start_paragraph();
                } else {
                    builder.push_line_break();
                }
                continue;
            }
            if tag == "hr" {
                builder.start_paragraph();
                continue;
            }
            if tag == "pre" {
                if !is_closing && !is_self_closing {
                    builder.start_paragraph();
                    pre_depth += 1;
                } else if is_closing {
                    pre_depth = pre_depth.saturating_sub(1);
                    builder.end_paragraph();
                }
                continue;
            }

            if matches!(tag.as_str(), "h1" | "h2" | "h3") {
                if !is_closing && !is_self_closing {
                    builder.start_paragraph();
                    if heading_title.is_none() && heading_tag.is_none() {
                        heading_tag = Some(tag);
                        heading_buf.clear();
                    }
                } else if is_closing {
                    builder.end_paragraph();
                    if heading_tag.as_deref() == Some(tag.as_str()) {
                        heading_tag = None;
                        let candidate = collapse_inline_whitespace(&heading_buf).trim().to_string();
                        if !candidate.is_empty() && candidate.chars().count() <= 160 {
                            heading_title = Some(candidate);
                        }
                    }
                }
                continue;
            }

            if tag == "li" {
                if !is_closing {
                    builder.start_list_item();
                } else {
                    builder.end_line();
                }
            } else if tag == "tr" {
                if !is_closing {
                    builder.start_line();
                } else {
                    builder.end_line();
                }
            } else if matches!(tag.as_str(), "td" | "th") {
                if !is_closing {
                    builder.start_table_cell();
                } else {
                    builder.end_table_cell();
                }
            } else if is_block_tag(&tag) {
                if !is_closing {
                    builder.start_paragraph();
                } else {
                    builder.end_paragraph();
                }
            }
        } else {
            let next_lt = raw[pos..].find('<').map(|offset| pos + offset).unwrap_or(len);
            let chunk = &raw[pos..next_lt];
            pos = next_lt;

            if in_title_tag {
                title_buf.push_str(chunk);
                continue;
            }
            if !ignore_stack.is_empty() {
                continue;
            }

            let decoded = decode_html_entities(chunk);
            if heading_tag.is_some() {
                heading_buf.push_str(&decoded);
            }
            if pre_depth > 0 {
                builder.push_preformatted(&decoded);
            } else {
                builder.push_inline_text(&decoded);
            }
        }
    }

    let (text, id_offsets) = builder.finish();
    ExtractedHtml {
        title: heading_title.or(head_title),
        text,
        id_offsets,
    }
}

fn is_ignored_container(tag: &str) -> bool {
    matches!(
        tag,
        "head" | "script" | "style" | "noscript" | "template" | "svg" | "canvas" | "iframe"
    )
}

fn find_tag_end(raw: &str, start: usize) -> Option<usize> {
    let bytes = raw.as_bytes();
    let mut quote: Option<u8> = None;
    let mut i = start;
    while i < bytes.len() {
        let b = bytes[i];
        match quote {
            Some(q) => {
                if b == q {
                    quote = None;
                }
            }
            None => match b {
                b'"' | b'\'' => quote = Some(b),
                b'>' => return Some(i),
                _ => {}
            },
        }
        i += 1;
    }
    None
}

fn extract_attr(attrs: &str, name: &str) -> Option<String> {
    let bytes = attrs.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    while i < len {
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        let key_start = i;
        while i < len && !bytes[i].is_ascii_whitespace() && bytes[i] != b'=' {
            i += 1;
        }
        let key = &attrs[key_start..i];
        while i < len && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i < len && bytes[i] == b'=' {
            i += 1;
            while i < len && bytes[i].is_ascii_whitespace() {
                i += 1;
            }
            let val = if i < len && (bytes[i] == b'"' || bytes[i] == b'\'') {
                let q = bytes[i];
                i += 1;
                let start = i;
                while i < len && bytes[i] != q {
                    i += 1;
                }
                let out = &attrs[start..i];
                if i < len {
                    i += 1;
                }
                out
            } else {
                let start = i;
                while i < len && !bytes[i].is_ascii_whitespace() {
                    i += 1;
                }
                &attrs[start..i]
            };
            if key.eq_ignore_ascii_case(name) {
                return Some(val.to_string());
            }
        }
    }
    None
}

fn has_boolean_attr(attrs: &str, name: &str) -> bool {
    attrs
        .split_ascii_whitespace()
        .any(|tok| tok.split('=').next().is_some_and(|k| k.eq_ignore_ascii_case(name)))
}

/// Decode named and numeric (`&#123;`, `&#x1A;`) HTML entities.
pub(crate) fn decode_html_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_owned();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after_amp = &rest[amp + 1..];
        if let Some(semi) = after_amp.find(';').filter(|&idx| idx > 0 && idx <= 16) {
            let entity = &after_amp[..semi];
            if let Some(decoded) = resolve_entity(entity) {
                out.push_str(&decoded);
                rest = &after_amp[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after_amp;
    }
    out.push_str(rest);
    out
}

fn resolve_entity(entity: &str) -> Option<String> {
    if let Some(num) = entity.strip_prefix('#') {
        let code = if let Some(hex) = num.strip_prefix('x').or_else(|| num.strip_prefix('X')) {
            u32::from_str_radix(hex, 16).ok()?
        } else {
            num.parse::<u32>().ok()?
        };
        if code == 0 {
            return None;
        }
        return char::from_u32(code).map(|c| c.to_string());
    }
    let mapped = match entity {
        "nbsp" => " ",
        "ensp" => " ",
        "emsp" => " ",
        "thinsp" => " ",
        "amp" | "AMP" => "&",
        "lt" | "LT" => "<",
        "gt" | "GT" => ">",
        "quot" | "QUOT" => "\"",
        "apos" => "'",
        "mdash" => "\u{2014}",
        "ndash" => "\u{2013}",
        "hellip" => "\u{2026}",
        "ldquo" => "\u{201C}",
        "rdquo" => "\u{201D}",
        "lsquo" => "\u{2018}",
        "rsquo" => "\u{2019}",
        "laquo" => "\u{00AB}",
        "raquo" => "\u{00BB}",
        "bull" => "\u{2022}",
        "middot" => "\u{00B7}",
        "copy" | "COPY" => "\u{00A9}",
        "reg" | "REG" => "\u{00AE}",
        "trade" => "\u{2122}",
        "times" => "\u{00D7}",
        "divide" => "\u{00F7}",
        "plusmn" => "\u{00B1}",
        "deg" => "\u{00B0}",
        "sect" => "\u{00A7}",
        "para" => "\u{00B6}",
        "euro" => "\u{20AC}",
        "pound" => "\u{00A3}",
        "yen" => "\u{00A5}",
        "cent" => "\u{00A2}",
        "shy" => "",
        _ => return None,
    };
    Some(mapped.to_string())
}

fn collapse_inline_whitespace(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_space = false;
    for ch in value.chars() {
        if ch.is_whitespace() {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out
}

/// Accumulates structured plain text while tracking exact Unicode character offsets for `#id` anchors.
struct TextBuilder {
    out: String,
    char_len: usize,
    pending_newlines: usize,
    pending_space: bool,
    pending_anchors: Vec<String>,
    id_offsets: HashMap<String, usize>,
    row_has_cell: bool,
    just_started_bullet: bool,
}

impl TextBuilder {
    fn new() -> Self {
        Self {
            out: String::new(),
            char_len: 0,
            pending_newlines: 0,
            pending_space: false,
            pending_anchors: Vec::new(),
            id_offsets: HashMap::new(),
            row_has_cell: false,
            just_started_bullet: false,
        }
    }

    fn record_anchor(&mut self, id: &str) {
        let trimmed = id.trim();
        if !trimmed.is_empty() && !self.id_offsets.contains_key(trimmed) {
            self.pending_anchors.push(trimmed.to_string());
        }
    }

    fn start_list_item(&mut self) {
        self.start_line();
        self.push_literal("- ");
        self.just_started_bullet = true;
    }

    fn start_paragraph(&mut self) {
        if self.just_started_bullet {
            return;
        }
        if self.char_len > 0 {
            self.pending_newlines = self.pending_newlines.max(2);
        }
        self.pending_space = false;
        self.row_has_cell = false;
    }

    fn end_paragraph(&mut self) {
        self.just_started_bullet = false;
        if self.char_len > 0 {
            self.pending_newlines = self.pending_newlines.max(2);
        }
        self.pending_space = false;
        self.row_has_cell = false;
    }

    fn start_line(&mut self) {
        if self.just_started_bullet {
            return;
        }
        if self.char_len > 0 {
            self.pending_newlines = self.pending_newlines.max(1);
        }
        self.pending_space = false;
        self.row_has_cell = false;
    }

    fn end_line(&mut self) {
        self.just_started_bullet = false;
        if self.char_len > 0 {
            self.pending_newlines = self.pending_newlines.max(1);
        }
        self.pending_space = false;
        self.row_has_cell = false;
    }

    fn start_table_cell(&mut self) {
        if self.row_has_cell {
            self.pending_space = false;
            self.push_literal(" | ");
        }
    }

    fn end_table_cell(&mut self) {
        self.row_has_cell = true;
        self.pending_space = false;
    }

    fn push_line_break(&mut self) {
        if self.char_len > 0 {
            self.pending_newlines = self.pending_newlines.max(1);
        }
        self.pending_space = false;
    }

    fn flush_separators_before_content(&mut self) {
        if self.char_len > 0 {
            if self.pending_newlines > 0 {
                let count = self.pending_newlines.min(2);
                for _ in 0..count {
                    self.out.push('\n');
                }
                self.char_len += count;
            } else if self.pending_space {
                self.out.push(' ');
                self.char_len += 1;
            }
        }
        self.pending_newlines = 0;
        self.pending_space = false;
        if !self.pending_anchors.is_empty() {
            let offset = self.char_len;
            for id in self.pending_anchors.drain(..) {
                self.id_offsets.entry(id).or_insert(offset);
            }
        }
    }

    fn push_literal(&mut self, literal: &str) {
        if literal.is_empty() {
            return;
        }
        self.flush_separators_before_content();
        self.out.push_str(literal);
        self.char_len += literal.chars().count();
    }

    fn push_inline_text(&mut self, text: &str) {
        for ch in text.chars() {
            if ch == '\u{00AD}' {
                // Soft hyphen
                continue;
            }
            if ch.is_whitespace() {
                if self.char_len > 0 && self.pending_newlines == 0 {
                    self.pending_space = true;
                }
            } else {
                self.flush_separators_before_content();
                self.just_started_bullet = false;
                self.out.push(ch);
                self.char_len += 1;
            }
        }
    }

    fn push_preformatted(&mut self, text: &str) {
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        let trimmed = normalized.trim_matches('\n');
        if trimmed.is_empty() {
            return;
        }
        self.flush_separators_before_content();
        self.just_started_bullet = false;
        self.out.push_str(trimmed);
        self.char_len += trimmed.chars().count();
    }

    fn finish(mut self) -> (String, HashMap<String, usize>) {
        if !self.pending_anchors.is_empty() {
            let offset = self.char_len;
            for id in self.pending_anchors.drain(..) {
                self.id_offsets.entry(id).or_insert(offset);
            }
        }
        (self.out, self.id_offsets)
    }
}
