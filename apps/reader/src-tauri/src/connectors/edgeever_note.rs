use super::snapshot::{BookExcerptsSnapshot, EXCERPTS_HEADING, SOURCE_FOOTER};
use serde_json::{json, Value};
use std::ops::Range;

pub(super) const DIVIDER: &str = "edgeeverMergeDivider";
pub(super) const MARKDOWN_DIVIDER: &str = "<!-- edgeever:merge-divider -->\n\n---";

pub(super) struct ExcerptNote {
    pub nodes: Vec<Value>,
    pub markdown: String,
    managed_markdown: String,
    pub author: Option<Value>,
}

pub(super) enum LegacyBody {
    Unknown,
    Edited,
    Unchanged,
}

fn text(value: &str) -> Value {
    json!({ "type": "text", "text": value })
}

fn bold(value: &str) -> Value {
    json!({ "type": "text", "text": value, "marks": [{ "type": "bold" }] })
}

fn heading(level: u8, value: &str) -> Value {
    json!({ "type": "heading", "attrs": { "level": level }, "content": [text(value)] })
}

fn paragraph(content: Vec<Value>) -> Value {
    if content.is_empty() {
        json!({ "type": "paragraph" })
    } else {
        json!({ "type": "paragraph", "content": content })
    }
}

fn inline_lines(value: &str) -> Vec<Value> {
    let mut content = Vec::new();
    for (index, line) in value.split('\n').enumerate() {
        if index != 0 {
            content.push(json!({ "type": "hardBreak" }));
        }
        if !line.is_empty() {
            content.push(text(line));
        }
    }
    content
}

pub(super) fn escape_markdown(value: &str) -> String {
    let mut escaped = String::new();
    for ch in value.chars() {
        if ch.is_ascii_punctuation() {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

impl ExcerptNote {
    pub fn from_snapshot(snapshot: &BookExcerptsSnapshot) -> Self {
        let author = snapshot
            .clean_author
            .as_deref()
            .map(|value| format!("作者：{value}"));
        let mut nodes = vec![json!({ "type": DIVIDER }), heading(2, EXCERPTS_HEADING)];
        let mut markdown = vec![MARKDOWN_DIVIDER.to_owned(), format!("## {EXCERPTS_HEADING}")];

        for entry in &snapshot.entries {
            for h in &entry.headings {
                nodes.push(heading(h.level, &h.label));
                let hashes = "#".repeat(h.level as usize);
                markdown.push(format!("{hashes} {}", escape_markdown(&h.label)));
            }

            let mut paragraphs: Vec<_> = entry
                .quote
                .split("\n\n")
                .map(|section| paragraph(inline_lines(section)))
                .collect();
            let mut quote_lines = entry.quote.split('\n').peekable();
            let mut quoted_markdown = Vec::new();
            while let Some(line) = quote_lines.next() {
                let line = if line.is_empty() {
                    ">".into()
                } else {
                    let hard_break = if quote_lines.peek().is_some_and(|next| !next.is_empty()) {
                        "  "
                    } else {
                        ""
                    };
                    format!("> {}{hard_break}", escape_markdown(line))
                };
                quoted_markdown.push(line);
            }
            if let Some(timestamp) = entry.date.as_deref() {
                paragraphs.push(paragraph(vec![text(timestamp)]));
                quoted_markdown.push(">".into());
                quoted_markdown.push(format!("> {timestamp}"));
            }
            nodes.push(json!({ "type": "blockquote", "content": paragraphs }));
            markdown.push(quoted_markdown.join("\n"));

            if let Some(note) = entry.note.as_deref() {
                let mut annotation = vec![bold("批注")];
                annotation.extend(inline_lines(&format!(" {note}")));
                nodes.push(paragraph(annotation));
                markdown.push(format!(
                    "**批注** {}",
                    note.split('\n')
                        .map(escape_markdown)
                        .collect::<Vec<_>>()
                        .join("  \n")
                ));
            }
        }

        nodes.push(paragraph(vec![text(SOURCE_FOOTER)]));
        markdown.push(SOURCE_FOOTER.into());
        nodes.push(json!({ "type": DIVIDER }));
        markdown.push(MARKDOWN_DIVIDER.to_owned());

        let managed_markdown = markdown.join("\n\n");
        let full_markdown = match &author {
            Some(author) => format!("{}\n\n{managed_markdown}", escape_markdown(author)),
            None => managed_markdown.clone(),
        };
        Self {
            nodes,
            markdown: full_markdown,
            managed_markdown,
            author: author.map(|value| paragraph(vec![text(&value)])),
        }
    }

    pub fn merge(
        &self,
        remote: &Value,
        remote_markdown: &str,
        legacy: LegacyBody,
    ) -> Result<(Value, Option<String>), String> {
        let mut doc = remote.clone();
        let blocks = doc
            .get_mut("content")
            .and_then(Value::as_array_mut)
            .ok_or("EdgeEver 未返回可编辑的笔记正文")?;
        let markdown = if let Some(region) = managed_region(blocks)? {
            blocks.splice(region, self.nodes.iter().cloned());
            let start = format!("{MARKDOWN_DIVIDER}\n\n## {EXCERPTS_HEADING}\n");
            let end = format!("\n{SOURCE_FOOTER}\n\n{MARKDOWN_DIVIDER}");
            replace_markdown(remote_markdown, &start, &end, &self.managed_markdown)
        } else if matches!(legacy, LegacyBody::Unchanged) {
            *blocks = self.author.iter().chain(&self.nodes).cloned().collect();
            Some(self.markdown.clone())
        } else if let Some(region) = matches!(legacy, LegacyBody::Edited)
            .then(|| legacy_region(blocks))
            .flatten()
        {
            let author = blocks
                .get(region.start + 1)
                .filter(|node| plain_text(node).starts_with("作者："))
                .cloned()
                .or_else(|| self.author.clone());
            let start = format!("# {}\n", plain_text(&blocks[region.start]));
            let end = format!("\n{}", plain_text(&blocks[region.end - 1]));
            let replacement = match &author {
                Some(author) => format!(
                    "{}\n\n{}",
                    escape_markdown(&plain_text(author)),
                    self.managed_markdown
                ),
                None => self.managed_markdown.clone(),
            };
            blocks.splice(region, author.into_iter().chain(self.nodes.iter().cloned()));
            replace_markdown(remote_markdown, &start, &end, &replacement)
        } else {
            blocks.extend(self.nodes.iter().cloned());
            Some(format!("{remote_markdown}\n\n{}", self.managed_markdown))
        };
        Ok((doc, markdown))
    }
}

fn replace_markdown(
    source: &str,
    start: &str,
    end: &str,
    replacement: &str,
) -> Option<String> {
    let mut starts = source
        .match_indices(start)
        .filter(|(index, _)| *index == 0 || source.as_bytes()[*index - 1] == b'\n');
    let (left, _) = starts.next()?;
    if starts.next().is_some() {
        return None;
    }
    let mut ends = source[left + start.len()..].match_indices(end);
    let (right, _) = ends.next()?;
    if ends.next().is_some() {
        return None;
    }
    let right = left + start.len() + right + end.len();
    if source
        .as_bytes()
        .get(right)
        .is_some_and(|byte| *byte != b'\n')
    {
        return None;
    }
    Some(format!(
        "{}{replacement}{}",
        &source[..left],
        &source[right..]
    ))
}

fn has_type(node: &Value, kind: &str) -> bool {
    node["type"] == kind
}

fn plain_text(node: &Value) -> String {
    if let Some(text) = node["text"].as_str() {
        return text.to_owned();
    }
    node["content"]
        .as_array()
        .into_iter()
        .flatten()
        .map(plain_text)
        .collect()
}

fn is_heading(node: &Value, level: u8, value: &str) -> bool {
    has_type(node, "heading") && node["attrs"]["level"] == level && plain_text(node) == value
}

fn managed_region(blocks: &[Value]) -> Result<Option<Range<usize>>, String> {
    managed_region_for(
        blocks,
        EXCERPTS_HEADING,
        "EdgeEver 笔记中有多个 Leeef Reader 书摘区",
    )
}

fn managed_region_for(
    blocks: &[Value],
    section_heading: &str,
    duplicate_error: &str,
) -> Result<Option<Range<usize>>, String> {
    let mut start = None;
    let mut region = None;
    for (index, block) in blocks.iter().enumerate() {
        if !has_type(block, DIVIDER) {
            continue;
        }
        if let Some(from) = start {
            if index > from + 2
                && has_type(&blocks[index - 1], "paragraph")
                && plain_text(&blocks[index - 1]) == SOURCE_FOOTER
            {
                if region.replace(from..index + 1).is_some() {
                    return Err(duplicate_error.into());
                }
                start = None;
                continue;
            }
        }
        if blocks
            .get(index + 1)
            .is_some_and(|next| is_heading(next, 2, section_heading))
        {
            start = Some(index);
        }
    }
    Ok(region)
}

fn legacy_region(blocks: &[Value]) -> Option<Range<usize>> {
    for (start, node) in blocks.iter().enumerate() {
        if !has_type(node, "heading") || node["attrs"]["level"] != 1 {
            continue;
        }
        let mut cursor = start + 1;
        if blocks
            .get(cursor)
            .is_some_and(|node| plain_text(node).starts_with("作者："))
        {
            cursor += 1;
        }
        let Some(count) = blocks.get(cursor).and_then(|node| {
            plain_text(node)
                .strip_prefix("书摘：")?
                .strip_suffix(" 条")?
                .parse::<usize>()
                .ok()
        }) else {
            continue;
        };
        if count > blocks.len() {
            continue;
        }
        cursor += 1;
        for index in 1..=count {
            if !blocks
                .get(cursor)
                .is_some_and(|node| is_heading(node, 2, &format!("书摘 {index}")))
                || !blocks
                    .get(cursor + 1)
                    .is_some_and(|node| has_type(node, "blockquote"))
            {
                return None;
            }
            cursor = (cursor + 2..blocks.len()).find(|&next| {
                has_type(&blocks[next], "paragraph")
                    && plain_text(&blocks[next]).starts_with("— 摘录于 ")
            })? + 1;
        }
        return Some(start..cursor);
    }
    None
}
