use super::snapshot::{
    format_date, format_duration, format_short_date, BookExcerptsSnapshot, ReadingStatsSnapshot,
    EXCERPTS_HEADING, SOURCE_FOOTER, STATS_TITLE, TIME_SLOTS, WEEKDAY_LABELS,
};
use super::types::{
    sha256_hex, ObsidianConnectorConfig, ObsidianFilenameTemplate, StatsLinkMetadata,
    ENTITY_BOOK_EXCERPTS, ENTITY_READING_STATS, STATS_ENTITY_ID,
};
use crate::db::ConnectorSyncLink;
use crate::export;
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use time::OffsetDateTime;

const EXCERPTS_START_MARKER: &str = "<!-- leeef-reader:excerpts:start -->";
const EXCERPTS_END_MARKER: &str = "<!-- leeef-reader:excerpts:end -->";
const STATS_START_MARKER: &str = "<!-- leeef-reader:stats:start -->";
const STATS_END_MARKER: &str = "<!-- leeef-reader:stats:end -->";
const EXCERPTS_FORMAT_VERSION: &str = "obsidian-excerpts-v1:";
pub(super) const STATS_FORMAT_VERSION: &str = "obsidian-stats-v1:";

pub fn is_configured(cfg: &ObsidianConnectorConfig) -> bool {
    !cfg.vault_path.trim().is_empty()
}

pub fn target_summary(cfg: &ObsidianConnectorConfig) -> Option<String> {
    let vault = cfg.vault_path.trim();
    if vault.is_empty() {
        return None;
    }
    let vault_name = Path::new(vault)
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| !name.is_empty())
        .unwrap_or(vault);
    let folder = cfg.excerpts_folder.trim().trim_matches(['/', '\\']);
    if folder.is_empty() {
        Some(vault_name.to_string())
    } else {
        Some(format!("{vault_name} / {folder}"))
    }
}

fn validate_vault_dir(cfg: &ObsidianConnectorConfig) -> Result<PathBuf, String> {
    let raw = cfg.vault_path.trim();
    if raw.is_empty() {
        return Err("Obsidian Vault 路径未填写".into());
    }
    let path = PathBuf::from(raw);
    if !path.exists() {
        return Err("Obsidian Vault 目录不存在".into());
    }
    if !path.is_dir() {
        return Err("Obsidian Vault 路径不是文件夹".into());
    }
    Ok(path)
}

fn sanitize_relative_path(raw: &str, allow_empty: bool) -> Result<PathBuf, String> {
    let trimmed = raw.trim().replace('\\', "/");
    let trimmed = trimmed.trim_matches('/');
    if trimmed.is_empty() {
        if allow_empty {
            return Ok(PathBuf::new());
        }
        return Err("相对路径不能为空".into());
    }
    let mut out = PathBuf::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." || segment.contains('\0') {
            return Err("路径不能包含上级目录跳转（..）".into());
        }
        let candidate = Path::new(segment);
        let mut components = candidate.components();
        match (components.next(), components.next()) {
            (Some(Component::Normal(part)), None) => out.push(part),
            _ => return Err("路径包含非法目录片段".into()),
        }
    }
    if out.as_os_str().is_empty() && !allow_empty {
        return Err("相对路径不能为空".into());
    }
    Ok(out)
}

fn relative_slash(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

fn resolve_stats_relative_path(cfg: &ObsidianConnectorConfig) -> Result<PathBuf, String> {
    let raw = cfg.stats_file_path.trim();
    let mut rel = if raw.is_empty() {
        let mut dir = sanitize_relative_path(&cfg.excerpts_folder, true)?;
        dir.push(format!("{STATS_TITLE}.md"));
        dir
    } else {
        sanitize_relative_path(raw, false)?
    };
    let has_md = rel
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
    if !has_md {
        let mut name = rel
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| STATS_TITLE.into());
        name.push_str(".md");
        rel.set_file_name(name);
    }
    Ok(rel)
}

fn target_fingerprint(vault: &Path, excerpts_folder: &Path) -> String {
    sha256_hex(&format!(
        "{}\n{}",
        vault.to_string_lossy(),
        relative_slash(excerpts_folder)
    ))
}

pub fn test_connection(cfg: &ObsidianConnectorConfig) -> Result<String, String> {
    let vault = validate_vault_dir(cfg)?;
    let folder = sanitize_relative_path(&cfg.excerpts_folder, true)?;
    let _ = resolve_stats_relative_path(cfg)?;
    let target_dir = if folder.as_os_str().is_empty() {
        vault.clone()
    } else {
        vault.join(&folder)
    };
    // Verify write permission without leaving residual files.
    let probe_dir = if target_dir.exists() {
        target_dir
    } else {
        vault.clone()
    };
    let probe_file = probe_dir.join(format!(".leeef-probe-{}", uuid::Uuid::new_v4()));
    fs::write(&probe_file, b"").map_err(|e| format!("Obsidian 目录不可写：{e}"))?;
    let _ = fs::remove_file(&probe_file);

    if vault.join(".obsidian").is_dir() {
        Ok("连接成功，已检测到 Obsidian Vault 且目录可写".into())
    } else {
        Ok("连接成功，本地 Markdown 目录可写".into())
    }
}

fn yaml_quote(value: &str) -> String {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', " ")
        .replace('\r', "");
    format!("\"{escaped}\"")
}

fn extract_frontmatter_sha256(content: &str) -> Option<String> {
    let normalized = content.replace("\r\n", "\n");
    let rest = normalized.strip_prefix("---\n")?;
    let end = rest.find("\n---\n").or_else(|| rest.find("\n---"))?;
    let fm = &rest[..end];
    for line in fm.lines() {
        let trimmed = line.trim();
        if let Some(value) = trimmed.strip_prefix("leeef_book_sha256:") {
            let cleaned = value.trim().trim_matches('"').trim_matches('\'').trim();
            if !cleaned.is_empty() {
                return Some(cleaned.to_string());
            }
        }
    }
    None
}

fn split_frontmatter(content: &str) -> Option<(&str, &str)> {
    let rest = content.strip_prefix("---\n")?;
    if let Some(end) = rest.find("\n---\n") {
        Some((&rest[..end], &rest[end + 5..]))
    } else if let Some(fm) = rest.strip_suffix("\n---") {
        Some((fm, ""))
    } else {
        None
    }
}

fn merge_frontmatter(
    existing_fm: &str,
    managed_updates: &[(&str, String)],
    managed_removals: &[&str],
) -> String {
    let remove_set: HashSet<&str> = managed_removals.iter().copied().collect();
    let update_map: std::collections::HashMap<&str, &str> = managed_updates
        .iter()
        .map(|(k, v)| (*k, v.as_str()))
        .collect();
    let mut seen = HashSet::new();
    let mut out_lines = Vec::new();

    for line in existing_fm.lines() {
        let is_top_level = !line.starts_with(' ') && !line.starts_with('\t') && !line.starts_with('-');
        if is_top_level {
            if let Some((key_raw, _)) = line.split_once(':') {
                let key = key_raw.trim();
                if remove_set.contains(key) {
                    seen.insert(key.to_string());
                    continue;
                }
                if let Some(new_val) = update_map.get(key) {
                    out_lines.push(format!("{key}: {new_val}"));
                    seen.insert(key.to_string());
                    continue;
                }
            }
        }
        out_lines.push(line.to_string());
    }

    for (key, value) in managed_updates {
        if !seen.contains(*key) {
            out_lines.push(format!("{key}: {value}"));
        }
    }
    out_lines.join("\n")
}

fn render_book_frontmatter(snapshot: &BookExcerptsSnapshot, today: &str) -> String {
    let progress_pct = (snapshot.book.progress.clamp(0.0, 1.0) * 100.0).round() as i64;
    let mut lines = vec![format!("title: {}", yaml_quote(&snapshot.clean_title))];
    if let Some(author) = snapshot.clean_author.as_deref() {
        lines.push(format!("author: {}", yaml_quote(author)));
    }
    lines.push(format!("progress: {progress_pct}"));
    lines.push(format!("excerpts: {}", snapshot.entries.len()));
    if let Some(rating) = snapshot.book.rating {
        lines.push(format!("rating: {rating}"));
    }
    lines.push("tags:".into());
    lines.push("  - leeef-reader".into());
    lines.push("  - 书摘".into());
    lines.push(format!(
        "leeef_book_sha256: {}",
        yaml_quote(&snapshot.book.sha256)
    ));
    lines.push(format!("updated_at: {}", yaml_quote(today)));
    format!("---\n{}\n---\n", lines.join("\n"))
}

fn render_excerpts_managed_block(snapshot: &BookExcerptsSnapshot) -> String {
    let mut sections = vec![
        EXCERPTS_START_MARKER.to_string(),
        format!("## {EXCERPTS_HEADING}"),
    ];

    for entry in &snapshot.entries {
        for h in &entry.headings {
            let hashes = "#".repeat(h.level as usize);
            sections.push(format!("{hashes} {}", h.label));
        }

        let mut quote_lines: Vec<String> = entry
            .quote
            .split('\n')
            .map(|line| {
                if line.is_empty() {
                    ">".to_string()
                } else {
                    format!("> {line}")
                }
            })
            .collect();
        if let Some(date) = entry.date.as_deref() {
            quote_lines.push(">".to_string());
            quote_lines.push(format!("> {date}"));
        }
        sections.push(quote_lines.join("\n"));

        if let Some(note) = entry.note.as_deref() {
            let formatted = note.split('\n').collect::<Vec<_>>().join("  \n");
            sections.push(format!("**批注** {formatted}"));
        }
    }

    sections.push(SOURCE_FOOTER.to_string());
    sections.push(EXCERPTS_END_MARKER.to_string());
    sections.join("\n\n")
}

fn replace_managed_markers(
    body: &str,
    start_marker: &str,
    end_marker: &str,
    replacement: &str,
    duplicate_error: &str,
) -> Result<String, String> {
    let starts: Vec<usize> = body.match_indices(start_marker).map(|(idx, _)| idx).collect();
    let ends: Vec<usize> = body.match_indices(end_marker).map(|(idx, _)| idx).collect();
    if starts.len() > 1 || ends.len() > 1 {
        return Err(duplicate_error.into());
    }
    match (starts.first().copied(), ends.first().copied()) {
        (Some(s), Some(e)) if s < e => {
            let after_end = e + end_marker.len();
            Ok(format!("{}{replacement}{}", &body[..s], &body[after_end..]))
        }
        (None, None) => {
            let trimmed = body.trim_end();
            if trimmed.is_empty() {
                Ok(format!("{replacement}\n"))
            } else {
                Ok(format!("{trimmed}\n\n{replacement}\n"))
            }
        }
        _ => Err(duplicate_error.into()),
    }
}

fn find_book_file_by_sha(dir: &Path, sha256: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_md = path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
        if !is_md {
            continue;
        }
        if let Ok(content) = fs::read_to_string(&path) {
            if extract_frontmatter_sha256(&content).as_deref() == Some(sha256) {
                return Some(path);
            }
        }
    }
    None
}

fn choose_book_file_path(
    vault: &Path,
    excerpts_dir: &Path,
    cfg: &ObsidianConnectorConfig,
    snapshot: &BookExcerptsSnapshot,
    existing: Option<&ConnectorSyncLink>,
    target_fp: &str,
) -> PathBuf {
    if let Some(link) = existing {
        if link.target_fingerprint == target_fp {
            if let Ok(rel) = sanitize_relative_path(&link.remote_id, false) {
                let candidate = vault.join(&rel);
                if candidate.is_file() {
                    return candidate;
                }
            }
        }
    }

    if excerpts_dir.is_dir() {
        if let Some(found) = find_book_file_by_sha(excerpts_dir, &snapshot.book.sha256) {
            return found;
        }
    }

    let base_stem = match cfg.filename_template {
        ObsidianFilenameTemplate::Title => {
            export::sanitize_segment(&snapshot.clean_title, "book", 100)
        }
        ObsidianFilenameTemplate::TitleAuthor => {
            export::suggested_book_stem(&snapshot.clean_title, snapshot.clean_author.as_deref())
        }
    };

    let primary = excerpts_dir.join(format!("{base_stem}.md"));
    if !primary.exists() {
        return primary;
    }
    if let Ok(existing_text) = fs::read_to_string(&primary) {
        if extract_frontmatter_sha256(&existing_text).as_deref() == Some(snapshot.book.sha256.as_str())
        {
            return primary;
        }
    }

    let short_sha: String = snapshot.book.sha256.chars().take(6).collect();
    let with_sha = excerpts_dir.join(format!("{base_stem} ({short_sha}).md"));
    if !with_sha.exists() {
        return with_sha;
    }
    let mut idx = 2usize;
    loop {
        let candidate = excerpts_dir.join(format!("{base_stem} ({short_sha}-{idx}).md"));
        if !candidate.exists() {
            return candidate;
        }
        idx += 1;
    }
}

fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建 Obsidian 目录失败：{e}"))?;
    }
    let temp = path.with_extension(format!("md.leeef-tmp-{}", uuid::Uuid::new_v4()));
    fs::write(&temp, content.as_bytes()).map_err(|e| format!("写入 Obsidian 笔记失败：{e}"))?;
    if let Err(err) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        // Fallback for cross-device / Windows edge cases
        fs::write(path, content.as_bytes())
            .map_err(|e| format!("写入 Obsidian 笔记失败：{err} / {e}"))?;
    }
    Ok(())
}

pub fn sync_book(
    cfg: &ObsidianConnectorConfig,
    snapshot: &BookExcerptsSnapshot,
    existing: Option<&ConnectorSyncLink>,
    now: OffsetDateTime,
) -> Result<(ConnectorSyncLink, bool), String> {
    let vault = validate_vault_dir(cfg)?;
    let excerpts_rel_dir = sanitize_relative_path(&cfg.excerpts_folder, true)?;
    let excerpts_dir = if excerpts_rel_dir.as_os_str().is_empty() {
        vault.clone()
    } else {
        vault.join(&excerpts_rel_dir)
    };
    let target_fp = target_fingerprint(&vault, &excerpts_rel_dir);

    let file_path = choose_book_file_path(&vault, &excerpts_dir, cfg, snapshot, existing, &target_fp);
    let rel_path = file_path
        .strip_prefix(&vault)
        .unwrap_or(&file_path)
        .to_path_buf();
    let rel_str = relative_slash(&rel_path);

    let today = format_date(
        now.to_offset(super::snapshot::current_local_offset(now))
            .date(),
    );
    let managed = render_excerpts_managed_block(snapshot);
    let local_hash = format!(
        "{EXCERPTS_FORMAT_VERSION}{}",
        sha256_hex(&format!(
            "{}\n{}\n{:?}\n{}\n{managed}",
            cfg.include_frontmatter,
            (snapshot.book.progress.clamp(0.0, 1.0) * 100.0).round() as i64,
            snapshot.book.rating,
            snapshot.entries.len(),
        ))
    );

    let existing_content = if file_path.is_file() {
        Some(
            fs::read_to_string(&file_path)
                .map_err(|e| format!("读取 Obsidian 笔记失败：{e}"))?,
        )
    } else {
        None
    };

    if let (Some(link), Some(disk_text)) = (existing, existing_content.as_deref()) {
        if link.target_fingerprint == target_fp
            && link.remote_id == rel_str
            && link.local_content_hash == local_hash
            && link.remote_content_hash == sha256_hex(disk_text)
        {
            return Ok((link.clone(), false));
        }
    }

    let next_content = if let Some(raw) = existing_content.as_deref() {
        let normalized = raw.replace("\r\n", "\n");
        let progress_pct = (snapshot.book.progress.clamp(0.0, 1.0) * 100.0).round() as i64;
        let mut updates = vec![
            ("progress", progress_pct.to_string()),
            ("excerpts", snapshot.entries.len().to_string()),
            ("leeef_book_sha256", yaml_quote(&snapshot.book.sha256)),
            ("updated_at", yaml_quote(&today)),
        ];
        if let Some(rating) = snapshot.book.rating {
            updates.push(("rating", rating.to_string()));
        }
        if let Some((fm, body)) = split_frontmatter(&normalized) {
            let merged_body = replace_managed_markers(
                body,
                EXCERPTS_START_MARKER,
                EXCERPTS_END_MARKER,
                &managed,
                "Obsidian 笔记中有多个 Leeef Reader 书摘区",
            )?;
            let next_fm = if cfg.include_frontmatter {
                merge_frontmatter(fm, &updates, &[])
            } else {
                fm.to_string()
            };
            format!("---\n{next_fm}\n---\n{merged_body}")
        } else {
            let merged_body = replace_managed_markers(
                &normalized,
                EXCERPTS_START_MARKER,
                EXCERPTS_END_MARKER,
                &managed,
                "Obsidian 笔记中有多个 Leeef Reader 书摘区",
            )?;
            if cfg.include_frontmatter {
                format!("{}\n{merged_body}", render_book_frontmatter(snapshot, &today))
            } else {
                merged_body
            }
        }
    } else {
        let mut doc = String::new();
        if cfg.include_frontmatter {
            doc.push_str(&render_book_frontmatter(snapshot, &today));
            doc.push('\n');
        }
        doc.push_str(&format!("# {}\n\n", snapshot.clean_title));
        if let Some(author) = snapshot.clean_author.as_deref() {
            doc.push_str(&format!("作者：{author}\n\n"));
        }
        doc.push_str(&managed);
        doc.push('\n');
        doc
    };

    let changed = existing_content.as_deref() != Some(next_content.as_str());
    if changed {
        atomic_write(&file_path, &next_content)?;
    }

    let remote_hash = sha256_hex(&next_content);
    let next_rev = existing.map_or(1, |link| link.remote_revision + i64::from(changed));

    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_BOOK_EXCERPTS.into(),
            entity_id: snapshot.book.id.clone(),
            target_fingerprint: target_fp,
            remote_id: rel_str,
            remote_revision: next_rev,
            remote_content_hash: remote_hash,
            local_content_hash: local_hash,
            metadata_json: "{}".into(),
            last_error: None,
        },
        changed,
    ))
}

fn bar_meter(ratio: f64, width: usize) -> String {
    let filled = (ratio.clamp(0.0, 1.0) * width as f64).round() as usize;
    let empty = width.saturating_sub(filled);
    format!("{}{}", "█".repeat(filled), "░".repeat(empty))
}

fn render_stats_frontmatter(s: &ReadingStatsSnapshot) -> String {
    let hours = ((s.total_seconds as f64 / 3600.0) * 10.0).round() / 10.0;
    let lines = vec![
        format!("title: {}", yaml_quote(STATS_TITLE)),
        format!("updated_at: {}", yaml_quote(&s.synced_day)),
        format!("total_reading_hours: {hours}"),
        format!("active_days: {}", s.active_days_count),
        format!("current_streak: {}", s.current_streak),
        format!("longest_streak: {}", s.longest_streak),
        format!("total_books: {}", s.total_books),
        format!("reading_books: {}", s.reading_books),
        format!("finished_books: {}", s.finished_books),
        format!("total_excerpts: {}", s.total_excerpts),
        format!("total_notes: {}", s.total_notes),
        "tags:".into(),
        "  - leeef-reader".into(),
        "  - 阅读统计".into(),
    ];
    format!("---\n{}\n---\n", lines.join("\n"))
}

pub(crate) fn render_stats_markdown_body(s: &ReadingStatsSnapshot) -> String {
    let mut lines = Vec::new();
    lines.push(STATS_START_MARKER.to_string());
    lines.push(format!("## {STATS_TITLE}（截至 {}）", s.synced_day));
    lines.push(String::new());

    let streak_detail = match (s.longest_streak_start, s.longest_streak_end) {
        (Some(start), Some(end)) if s.longest_streak > 0 => format!(
            "最长连续 {} 天（{}–{}）",
            s.longest_streak,
            format_short_date(start),
            format_short_date(end)
        ),
        _ => "暂无连续阅读记录".into(),
    };

    lines.push("> [!summary] 阅读概览".into());
    lines.push(format!(
        "> - **累计阅读**：{}（活跃 {} 天 · 日均 {} · 共 {} 次）",
        format_duration(s.total_seconds),
        s.active_days_count,
        format_duration(s.avg_daily_seconds),
        s.total_sessions
    ));
    lines.push(format!(
        "> - **连续阅读**：当前 {} 天（{streak_detail}）",
        s.current_streak
    ));
    lines.push(format!(
        "> - **书库进度**：共 {} 本（在读 {} · 已读完 {} · 完读率 {}%）",
        s.total_books, s.reading_books, s.finished_books, s.completion_rate
    ));
    lines.push(format!(
        "> - **书摘批注**：{} 条书摘（含 {} 条批注 · 覆盖 {} 本 · {} 个书签）",
        s.total_excerpts, s.total_notes, s.excerpt_books_count, s.total_bookmarks
    ));
    lines.push(String::new());

    lines.push("### 周期时长".into());
    lines.push(String::new());
    lines.push("| 周期 | 阅读时长 | 活跃天数 | 书籍 | 新增书摘 |".into());
    lines.push("| --- | --- | ---: | ---: | ---: |".into());
    for (label, period) in [
        ("今日", &s.today_period),
        ("本周", &s.week_period),
        ("本月", &s.month_period),
        ("今年", &s.year_period),
    ] {
        let dur = if period.seconds > 0 {
            format_duration(period.seconds)
        } else {
            "—".into()
        };
        lines.push(format!(
            "| {label} | {dur} | {} | {} | {} |",
            period.active_days, period.books, period.excerpts
        ));
    }
    lines.push(String::new());

    lines.push("### 星期分布".into());
    lines.push(String::new());
    lines.push("| 星期 | 分布 | 时长 |".into());
    lines.push("| --- | --- | --- |".into());
    for (i, label) in WEEKDAY_LABELS.iter().enumerate() {
        let secs = s.weekday_seconds[i];
        let ratio = if s.max_weekday_seconds > 0 {
            secs as f64 / s.max_weekday_seconds as f64
        } else {
            0.0
        };
        let dur = if secs > 0 {
            format_duration(secs)
        } else {
            "—".into()
        };
        lines.push(format!("| {label} | `{}` | {dur} |", bar_meter(ratio, 12)));
    }
    lines.push(String::new());

    lines.push("### 时段分布".into());
    lines.push(String::new());
    lines.push("| 时段 | 占比 | 分布 | 时长 |".into());
    lines.push("| --- | ---: | --- | --- |".into());
    for (i, (label, range)) in TIME_SLOTS.iter().enumerate() {
        let secs = s.slot_seconds[i];
        let ratio = if s.slot_total_seconds > 0 {
            secs as f64 / s.slot_total_seconds as f64
        } else {
            0.0
        };
        let pct = (ratio * 100.0).round() as i64;
        let dur = if secs > 0 {
            format_duration(secs)
        } else {
            "—".into()
        };
        lines.push(format!(
            "| {label}（{range}） | {pct}% | `{}` | {dur} |",
            bar_meter(ratio, 12)
        ));
    }
    lines.push(String::new());

    lines.push("### 常读书籍".into());
    lines.push(String::new());
    if s.top_books.is_empty() {
        lines.push("暂无阅读记录。".into());
    } else {
        lines.push("| # | 书名 | 作者 | 进度 | 阅读时长 | 书摘 |".into());
        lines.push("| ---: | --- | --- | ---: | --- | ---: |".into());
        for (idx, book) in s.top_books.iter().take(5).enumerate() {
            let pct = (book.progress * 100.0).round() as i64;
            let status = if book.progress >= 0.999 {
                "已读完".into()
            } else {
                format!("{pct}%")
            };
            let dur = if book.reading_seconds > 0 {
                format_duration(book.reading_seconds)
            } else {
                "—".into()
            };
            let title = book.title.replace('|', "\\|");
            let author = book
                .author
                .as_deref()
                .unwrap_or("—")
                .replace('|', "\\|");
            lines.push(format!(
                "| {} | {title} | {author} | {status} | {dur} | {} |",
                idx + 1,
                book.excerpt_count
            ));
        }
    }
    lines.push(String::new());
    lines.push(SOURCE_FOOTER.to_string());
    lines.push(STATS_END_MARKER.to_string());
    lines.join("\n")
}

pub fn sync_stats(
    cfg: &ObsidianConnectorConfig,
    snapshot: &ReadingStatsSnapshot,
    existing: Option<&ConnectorSyncLink>,
    now: OffsetDateTime,
) -> Result<(ConnectorSyncLink, bool), String> {
    let vault = validate_vault_dir(cfg)?;
    let stats_rel = resolve_stats_relative_path(cfg)?;
    let stats_path = vault.join(&stats_rel);
    let rel_str = relative_slash(&stats_rel);
    let target_fp = sha256_hex(&format!("{}\n{rel_str}", vault.to_string_lossy()));

    let managed = render_stats_markdown_body(snapshot);
    let local_hash = format!(
        "{STATS_FORMAT_VERSION}{}",
        sha256_hex(&format!("{}\n{managed}", cfg.include_frontmatter))
    );

    let existing_content = if stats_path.is_file() {
        Some(
            fs::read_to_string(&stats_path)
                .map_err(|e| format!("读取 Obsidian 阅读统计失败：{e}"))?,
        )
    } else {
        None
    };

    if let (Some(link), Some(disk_text)) = (existing, existing_content.as_deref()) {
        if link.target_fingerprint == target_fp
            && link.local_content_hash == local_hash
            && link.remote_content_hash == sha256_hex(disk_text)
        {
            return Ok((link.clone(), false));
        }
    }

    let hours = ((snapshot.total_seconds as f64 / 3600.0) * 10.0).round() / 10.0;
    let next_content = if let Some(raw) = existing_content.as_deref() {
        let normalized = raw.replace("\r\n", "\n");
        let updates = vec![
            ("updated_at", yaml_quote(&snapshot.synced_day)),
            ("total_reading_hours", hours.to_string()),
            ("active_days", snapshot.active_days_count.to_string()),
            ("current_streak", snapshot.current_streak.to_string()),
            ("longest_streak", snapshot.longest_streak.to_string()),
            ("total_books", snapshot.total_books.to_string()),
            ("reading_books", snapshot.reading_books.to_string()),
            ("finished_books", snapshot.finished_books.to_string()),
            ("total_excerpts", snapshot.total_excerpts.to_string()),
            ("total_notes", snapshot.total_notes.to_string()),
        ];
        if let Some((fm, body)) = split_frontmatter(&normalized) {
            let merged_body = replace_managed_markers(
                body,
                STATS_START_MARKER,
                STATS_END_MARKER,
                &managed,
                "Obsidian 笔记中有多个 Leeef Reader 阅读统计区",
            )?;
            let next_fm = if cfg.include_frontmatter {
                merge_frontmatter(fm, &updates, &[])
            } else {
                fm.to_string()
            };
            format!("---\n{next_fm}\n---\n{merged_body}")
        } else {
            let merged_body = replace_managed_markers(
                &normalized,
                STATS_START_MARKER,
                STATS_END_MARKER,
                &managed,
                "Obsidian 笔记中有多个 Leeef Reader 阅读统计区",
            )?;
            if cfg.include_frontmatter {
                format!("{}\n{merged_body}", render_stats_frontmatter(snapshot))
            } else {
                merged_body
            }
        }
    } else {
        let mut doc = String::new();
        if cfg.include_frontmatter {
            doc.push_str(&render_stats_frontmatter(snapshot));
            doc.push('\n');
        }
        doc.push_str(&format!("# {STATS_TITLE}\n\n"));
        doc.push_str(&managed);
        doc.push('\n');
        doc
    };

    let changed = existing_content.as_deref() != Some(next_content.as_str());
    if changed {
        atomic_write(&stats_path, &next_content)?;
    }

    let metadata = StatsLinkMetadata {
        data_fingerprint: snapshot.data_fingerprint.clone(),
        synced_day: snapshot.synced_day.clone(),
        synced_at_unix: now.unix_timestamp(),
    };
    let remote_hash = sha256_hex(&next_content);
    let next_rev = existing.map_or(1, |link| link.remote_revision + i64::from(changed));

    Ok((
        ConnectorSyncLink {
            connector_id: cfg.id.clone(),
            entity_type: ENTITY_READING_STATS.into(),
            entity_id: STATS_ENTITY_ID.into(),
            target_fingerprint: target_fp,
            remote_id: rel_str,
            remote_revision: next_rev,
            remote_content_hash: remote_hash,
            local_content_hash: local_hash,
            metadata_json: serde_json::to_string(&metadata).unwrap_or_else(|_| "{}".into()),
            last_error: None,
        },
        changed,
    ))
}
