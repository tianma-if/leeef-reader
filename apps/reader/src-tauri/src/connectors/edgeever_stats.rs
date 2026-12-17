use super::snapshot::{
    format_compact_duration, format_date, format_duration, format_short_date, one_line,
    ReadingStatsSnapshot, STATS_TITLE, TIME_SLOTS, WEEKDAY_LABELS, WEEKDAY_SHORT,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde_json::{json, Value};

pub(super) const EXTERNAL_ID: &str = "leeef-reader:reading-stats";
pub(super) const FORMAT_VERSION: &str = "stats-poster-v1:";

const POSTER_MARKER: &str = "edgeever-poster-v1";
const CANVAS_WIDTH: i64 = 1080;
const CANVAS_HEIGHT: i64 = 1440;
const FONT_SERIF: &str = "思源宋体";
const FONT_SANS: &str = "思源黑体";

const BG_PAPER: &str = "#f5f0e6";
const BG_CARD: &str = "#ffffff";
const BG_TRACK: &str = "#f0ebe0";
const BG_PILL: &str = "#e8e0cf";
const BORDER_WARM: &str = "#e6dfd1";
const INK_PRIMARY: &str = "#14211a";
const INK_SECONDARY: &str = "#4a5b51";
const INK_MUTED: &str = "#7b8a80";
const INK_EMPTY: &str = "#a3afa7";
const ACCENT_EMERALD: &str = "#16a06e";
const ACCENT_SOFT_GREEN: &str = "#8ec4ab";
const ACCENT_SAGE: &str = "#2f7d65";
const ACCENT_SLATE: &str = "#5b7a6a";
const ACCENT_AMBER: &str = "#c9963b";
const ACCENT_AMBER_DARK: &str = "#b68025";
const BADGE_EMERALD_BG: &str = "#eaf5ef";
const BADGE_AMBER_BG: &str = "#f7efe0";
const CARD_SHADOW_COLOR: &str = "rgba(20, 33, 26, 0.06)";

const MAX_TOP_BOOKS: usize = 3;

pub(super) struct EdgeEverStatsPoster {
    pub document: Value,
    pub markdown: String,
    pub data_fingerprint: String,
    pub synced_day: String,
}

fn display_units(ch: char) -> usize {
    if ch.is_ascii() {
        1
    } else {
        2
    }
}

fn truncate_display_width(value: &str, max_units: usize) -> String {
    let clean = one_line(value);
    let total: usize = clean.chars().map(display_units).sum();
    if total <= max_units {
        return clean;
    }
    let budget = max_units.saturating_sub(2);
    let mut used = 0usize;
    let mut out = String::new();
    for ch in clean.chars() {
        let w = display_units(ch);
        if used + w > budget {
            break;
        }
        out.push(ch);
        used += w;
    }
    out.push('…');
    out
}

fn escape_poster_fallback(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(
            ch,
            '\\' | '`' | '*' | '_' | '{' | '}' | '[' | ']' | '<' | '>' | '#' | '!'
        ) {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

fn serialize_poster_document(document: &Value) -> String {
    let fallback = document["elements"]
        .as_array()
        .map(|elements| {
            elements
                .iter()
                .filter(|el| el["type"] == "text")
                .filter_map(|el| el["text"].as_str())
                .map(escape_poster_fallback)
                .filter(|text| !text.is_empty())
                .collect::<Vec<_>>()
                .join("\n\n")
        })
        .unwrap_or_default();
    let encoded = URL_SAFE_NO_PAD.encode(
        serde_json::to_vec(document).expect("poster document always serializes to JSON"),
    );
    let marker = format!("<!-- {POSTER_MARKER}:{encoded} -->");
    if fallback.is_empty() {
        marker
    } else {
        format!("{fallback}\n\n{marker}")
    }
}

pub(super) fn parse_poster_markdown(markdown: &str) -> Option<Value> {
    let prefix = format!("{POSTER_MARKER}:");
    let mut search = markdown;
    while let Some(comment_start) = search.find("<!--") {
        let after_open = &search[comment_start + 4..];
        let Some(comment_end) = after_open.find("-->") else {
            break;
        };
        let inner = after_open[..comment_end].trim();
        if let Some(encoded) = inner.strip_prefix(&prefix) {
            let encoded = encoded.trim();
            if !encoded.is_empty()
                && encoded.len() <= 2_000_000
                && encoded
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                let bytes = URL_SAFE_NO_PAD.decode(encoded).ok()?;
                return serde_json::from_slice(&bytes).ok();
            }
        }
        search = &after_open[comment_end + 3..];
    }
    None
}

fn rect_el(
    id: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    fill: &str,
    radius: Option<f64>,
    group: Option<&str>,
) -> Value {
    let mut obj = json!({
        "id": id,
        "name": id,
        "type": "rect",
        "role": "decor",
        "x": x,
        "y": y,
        "width": width.max(1.0),
        "height": height.max(1.0),
        "fill": fill,
        "rotation": 0,
        "opacity": 1,
        "locked": false
    });
    if let Some(r) = radius {
        obj["radius"] = json!(r);
    }
    if let Some(group_id) = group {
        obj["groupId"] = json!(group_id);
    }
    obj
}

fn card_el(id: &str, x: f64, y: f64, width: f64, height: f64, group: &str) -> Value {
    json!({
        "id": id,
        "name": id,
        "type": "rect",
        "role": "decor",
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "fill": BG_CARD,
        "radius": 22,
        "stroke": BORDER_WARM,
        "strokeWidth": 1.5,
        "shadow": {
            "color": CARD_SHADOW_COLOR,
            "blur": 18,
            "offsetX": 0,
            "offsetY": 6
        },
        "rotation": 0,
        "opacity": 1,
        "locked": false,
        "groupId": group
    })
}

#[allow(clippy::too_many_arguments)]
fn text_el(
    id: &str,
    content: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    font_size: f64,
    font_family: &str,
    bold: bool,
    fill: &str,
    align: &str,
    role: Option<&str>,
    group: Option<&str>,
) -> Value {
    let mut obj = json!({
        "id": id,
        "name": id,
        "type": "text",
        "text": content,
        "sourceText": content,
        "x": x,
        "y": y,
        "width": width.max(1.0),
        "height": height.max(1.0),
        "fill": fill,
        "fontSize": font_size,
        "fontFamily": font_family,
        "fontWeight": if bold { "bold" } else { "normal" },
        "textAlign": align,
        "lineHeight": 1.25,
        "rotation": 0,
        "opacity": 1,
        "locked": false
    });
    if let Some(role) = role {
        obj["role"] = json!(role);
    }
    if let Some(group_id) = group {
        obj["groupId"] = json!(group_id);
    }
    obj
}

impl EdgeEverStatsPoster {
    pub fn from_snapshot(s: &ReadingStatsSnapshot) -> Self {
        let badge_text = "LEEEF READER · 阅读统计";
        let subtitle_text = if s.slot_total_seconds > 0 {
            format!(
                "累计 {} · 活跃 {} 天 · 偏爱{}阅读",
                format_duration(s.total_seconds),
                s.active_days_count,
                TIME_SLOTS[s.top_slot_idx].0
            )
        } else if s.total_books > 0 {
            format!("书库共 {} 本藏书 · 开始阅读后将自动记录阅读足迹", s.total_books)
        } else {
            "开始阅读后，这里会自动记录你的阅读足迹".into()
        };

        let mut elements: Vec<Value> = Vec::with_capacity(120);

        // --- Header Zone ---
        elements.push(rect_el(
            "header-accent",
            64.0,
            58.0,
            68.0,
            8.0,
            ACCENT_EMERALD,
            Some(4.0),
            Some("header"),
        ));
        elements.push(text_el(
            "header-badge",
            badge_text,
            146.0,
            47.0,
            560.0,
            30.0,
            21.0,
            FONT_SANS,
            true,
            ACCENT_EMERALD,
            "left",
            Some("badge"),
            Some("header"),
        ));
        elements.push(rect_el(
            "header-date-pill",
            778.0,
            42.0,
            238.0,
            38.0,
            BG_PILL,
            Some(19.0),
            Some("header"),
        ));
        elements.push(text_el(
            "header-date",
            &format!("截至 {}", s.synced_day),
            778.0,
            49.0,
            238.0,
            26.0,
            19.0,
            FONT_SANS,
            false,
            INK_SECONDARY,
            "center",
            Some("decor"),
            Some("header"),
        ));
        elements.push(text_el(
            "header-title",
            STATS_TITLE,
            64.0,
            90.0,
            620.0,
            68.0,
            54.0,
            FONT_SERIF,
            true,
            INK_PRIMARY,
            "left",
            Some("title"),
            Some("header"),
        ));
        elements.push(text_el(
            "header-subtitle",
            &truncate_display_width(&subtitle_text, 70),
            64.0,
            164.0,
            952.0,
            32.0,
            23.0,
            FONT_SANS,
            false,
            INK_SECONDARY,
            "left",
            Some("subtitle"),
            Some("header"),
        ));

        // --- Section 1: Core KPI 2x2 Grid ---
        let kpi_total_val = format_duration(s.total_seconds);
        let kpi_total_sub = if s.active_days_count > 0 {
            format!(
                "活跃 {} 天 · 日均 {} · 共 {} 次",
                s.active_days_count,
                format_duration(s.avg_daily_seconds),
                s.total_sessions
            )
        } else {
            "暂无阅读时长记录".into()
        };

        let kpi_streak_val = format!("{} 天", s.current_streak);
        let kpi_streak_sub = match (s.longest_streak_start, s.longest_streak_end) {
            (Some(start), Some(end)) if s.longest_streak > 0 => format!(
                "最长连续 {} 天（{}–{}）",
                s.longest_streak,
                format_short_date(start),
                format_short_date(end)
            ),
            _ => "等待开启连续阅读记录".into(),
        };

        let kpi_library_val = format!("{} 本藏书", s.total_books);
        let kpi_library_sub = if s.total_books > 0 {
            format!(
                "在读 {} · 已读完 {} · 完读率 {}%",
                s.reading_books, s.finished_books, s.completion_rate
            )
        } else {
            "书架暂无藏书".into()
        };

        let kpi_excerpts_val = format!("{} 条书摘", s.total_excerpts);
        let kpi_excerpts_sub = if s.total_excerpts > 0 || s.total_bookmarks > 0 {
            if s.total_bookmarks > 0 {
                format!(
                    "含 {} 条批注 · 覆盖 {} 本 · {} 书签",
                    s.total_notes, s.excerpt_books_count, s.total_bookmarks
                )
            } else {
                format!("含 {} 条批注 · 覆盖 {} 本书", s.total_notes, s.excerpt_books_count)
            }
        } else {
            "暂无书摘与书签".into()
        };

        let kpi_cards = [
            ("kpi-total", 64.0, 222.0, ACCENT_EMERALD, "累计阅读", kpi_total_val, kpi_total_sub),
            ("kpi-streak", 550.0, 222.0, ACCENT_AMBER, "连续阅读", kpi_streak_val, kpi_streak_sub),
            ("kpi-library", 64.0, 378.0, ACCENT_SAGE, "书库进度", kpi_library_val, kpi_library_sub),
            ("kpi-excerpts", 550.0, 378.0, ACCENT_SLATE, "书摘批注", kpi_excerpts_val, kpi_excerpts_sub),
        ];

        for (group, x, y, accent, label, value, caption) in kpi_cards {
            elements.push(card_el(&format!("{group}-card"), x, y, 466.0, 136.0, group));
            elements.push(rect_el(
                &format!("{group}-bar"),
                x + 24.0,
                y + 24.0,
                6.0,
                22.0,
                accent,
                Some(3.0),
                Some(group),
            ));
            elements.push(text_el(
                &format!("{group}-label"),
                label,
                x + 40.0,
                y + 21.0,
                396.0,
                26.0,
                20.0,
                FONT_SANS,
                true,
                INK_MUTED,
                "left",
                Some("decor"),
                Some(group),
            ));
            elements.push(text_el(
                &format!("{group}-value"),
                &truncate_display_width(&value, 20),
                x + 24.0,
                y + 54.0,
                418.0,
                46.0,
                38.0,
                FONT_SERIF,
                true,
                INK_PRIMARY,
                "left",
                Some("decor"),
                Some(group),
            ));
            elements.push(text_el(
                &format!("{group}-sub"),
                &truncate_display_width(&caption, 40),
                x + 24.0,
                y + 104.0,
                418.0,
                24.0,
                18.0,
                FONT_SANS,
                false,
                INK_SECONDARY,
                "left",
                Some("decor"),
                Some(group),
            ));
        }

        // --- Section 2: Period Strip ---
        elements.push(card_el("period-card", 64.0, 534.0, 952.0, 130.0, "period-strip"));

        let period_items = [
            (
                "today",
                "今日",
                &s.today_period,
                if s.today_period.seconds > 0 {
                    if s.today_period.excerpts > 0 {
                        format!("{} 本 · {} 书摘", s.today_period.books.max(1), s.today_period.excerpts)
                    } else {
                        format!("{} 本书", s.today_period.books.max(1))
                    }
                } else if s.today_period.excerpts > 0 {
                    format!("新增 {} 条书摘", s.today_period.excerpts)
                } else {
                    "暂未阅读".into()
                },
            ),
            (
                "week",
                "本周",
                &s.week_period,
                if s.week_period.seconds > 0 {
                    format!("活跃 {} 天 · {} 本", s.week_period.active_days, s.week_period.books)
                } else if s.week_period.excerpts > 0 {
                    format!("新增 {} 条书摘", s.week_period.excerpts)
                } else {
                    "暂无记录".into()
                },
            ),
            (
                "month",
                "本月",
                &s.month_period,
                if s.month_period.seconds > 0 {
                    format!("活跃 {} 天 · {} 本", s.month_period.active_days, s.month_period.books)
                } else if s.month_period.excerpts > 0 {
                    format!("新增 {} 条书摘", s.month_period.excerpts)
                } else {
                    "暂无记录".into()
                },
            ),
            (
                "year",
                "今年",
                &s.year_period,
                if s.year_period.seconds > 0 {
                    format!("活跃 {} 天 · {} 本", s.year_period.active_days, s.year_period.books)
                } else if s.year_period.excerpts > 0 {
                    format!("新增 {} 条书摘", s.year_period.excerpts)
                } else {
                    "暂无记录".into()
                },
            ),
        ];

        for (idx, (key, label, period, detail)) in period_items.into_iter().enumerate() {
            let col_x = 64.0 + (idx as f64) * 238.0;
            if idx > 0 {
                elements.push(rect_el(
                    &format!("period-div-{idx}"),
                    col_x,
                    562.0,
                    1.5,
                    74.0,
                    BORDER_WARM,
                    None,
                    Some("period-strip"),
                ));
            }
            elements.push(text_el(
                &format!("period-{key}-label"),
                label,
                col_x + 12.0,
                552.0,
                214.0,
                26.0,
                19.0,
                FONT_SANS,
                true,
                INK_MUTED,
                "center",
                Some("decor"),
                Some("period-strip"),
            ));
            let val_text = if period.seconds > 0 {
                format_duration(period.seconds)
            } else {
                "—".into()
            };
            elements.push(text_el(
                &format!("period-{key}-val"),
                &val_text,
                col_x + 12.0,
                582.0,
                214.0,
                38.0,
                29.0,
                FONT_SERIF,
                true,
                if period.seconds > 0 { INK_PRIMARY } else { INK_EMPTY },
                "center",
                Some("decor"),
                Some("period-strip"),
            ));
            elements.push(text_el(
                &format!("period-{key}-sub"),
                &truncate_display_width(&detail, 22),
                col_x + 10.0,
                626.0,
                218.0,
                24.0,
                17.0,
                FONT_SANS,
                false,
                INK_SECONDARY,
                "center",
                Some("decor"),
                Some("period-strip"),
            ));
        }

        // --- Section 3: Habits Visual Charts ---
        elements.push(card_el("weekday-card", 64.0, 684.0, 466.0, 310.0, "weekday-chart"));
        elements.push(text_el(
            "weekday-title",
            "星期分布",
            90.0,
            708.0,
            200.0,
            30.0,
            22.0,
            FONT_SANS,
            true,
            INK_PRIMARY,
            "left",
            Some("decor"),
            Some("weekday-chart"),
        ));
        let wd_badge = if s.max_weekday_seconds > 0 {
            format!("{}最投入", WEEKDAY_LABELS[s.top_weekday_idx])
        } else {
            "待积累".into()
        };
        elements.push(text_el(
            "weekday-badge",
            &wd_badge,
            290.0,
            710.0,
            214.0,
            26.0,
            18.0,
            FONT_SANS,
            true,
            if s.max_weekday_seconds > 0 { ACCENT_EMERALD } else { INK_MUTED },
            "right",
            Some("decor"),
            Some("weekday-chart"),
        ));

        for (i, &short_label) in WEEKDAY_SHORT.iter().enumerate() {
            let col_x = 92.0 + (i as f64) * 59.0;
            let bar_x = col_x + 15.0;
            let secs = s.weekday_seconds[i];
            let is_top = s.max_weekday_seconds > 0 && i == s.top_weekday_idx;

            elements.push(rect_el(
                &format!("weekday-track-{i}"),
                bar_x,
                786.0,
                26.0,
                142.0,
                BG_TRACK,
                Some(8.0),
                Some("weekday-chart"),
            ));

            if secs > 0 && s.max_weekday_seconds > 0 {
                let ratio = (secs as f64 / s.max_weekday_seconds as f64).clamp(0.0, 1.0);
                let bar_h = (ratio * 142.0).round().clamp(10.0, 142.0);
                let bar_y = 786.0 + (142.0 - bar_h);
                elements.push(rect_el(
                    &format!("weekday-bar-{i}"),
                    bar_x,
                    bar_y,
                    26.0,
                    bar_h,
                    if is_top { ACCENT_EMERALD } else { ACCENT_SOFT_GREEN },
                    Some(8.0),
                    Some("weekday-chart"),
                ));
                elements.push(text_el(
                    &format!("weekday-val-{i}"),
                    &format_compact_duration(secs),
                    col_x,
                    758.0,
                    56.0,
                    22.0,
                    15.0,
                    FONT_SANS,
                    is_top,
                    if is_top { ACCENT_EMERALD } else { INK_MUTED },
                    "center",
                    Some("decor"),
                    Some("weekday-chart"),
                ));
            }

            elements.push(text_el(
                &format!("weekday-lbl-{i}"),
                short_label,
                col_x,
                940.0,
                56.0,
                26.0,
                19.0,
                FONT_SANS,
                is_top,
                if is_top { ACCENT_EMERALD } else { INK_SECONDARY },
                "center",
                Some("decor"),
                Some("weekday-chart"),
            ));
        }

        // Right card: Time-of-day
        elements.push(card_el("timeslot-card", 550.0, 684.0, 466.0, 310.0, "timeslot-chart"));
        elements.push(text_el(
            "timeslot-title",
            "时段分布",
            576.0,
            708.0,
            200.0,
            30.0,
            22.0,
            FONT_SANS,
            true,
            INK_PRIMARY,
            "left",
            Some("decor"),
            Some("timeslot-chart"),
        ));
        let slot_badge = if s.slot_total_seconds > 0 {
            format!("偏爱{}", TIME_SLOTS[s.top_slot_idx].0)
        } else {
            "待积累".into()
        };
        elements.push(text_el(
            "timeslot-badge",
            &slot_badge,
            776.0,
            710.0,
            214.0,
            26.0,
            18.0,
            FONT_SANS,
            true,
            if s.slot_total_seconds > 0 { ACCENT_AMBER_DARK } else { INK_MUTED },
            "right",
            Some("decor"),
            Some("timeslot-chart"),
        ));

        for (i, &(label, range)) in TIME_SLOTS.iter().enumerate() {
            let row_y = 758.0 + (i as f64) * 56.0;
            let secs = s.slot_seconds[i];
            let is_top = s.slot_total_seconds > 0 && i == s.top_slot_idx;
            let share = if s.slot_total_seconds > 0 {
                ((secs as f64 / s.slot_total_seconds as f64) * 100.0).round() as i64
            } else {
                0
            };

            elements.push(text_el(
                &format!("timeslot-lbl-{i}"),
                &format!("{label} {range}"),
                576.0,
                row_y,
                190.0,
                24.0,
                18.0,
                FONT_SANS,
                is_top,
                if is_top { INK_PRIMARY } else { INK_SECONDARY },
                "left",
                Some("decor"),
                Some("timeslot-chart"),
            ));
            let val_str = if secs > 0 {
                format!("{share}% · {}", format_duration(secs))
            } else {
                "0%".into()
            };
            elements.push(text_el(
                &format!("timeslot-val-{i}"),
                &val_str,
                766.0,
                row_y + 1.0,
                224.0,
                24.0,
                17.0,
                FONT_SANS,
                is_top,
                if is_top { INK_PRIMARY } else { INK_MUTED },
                "right",
                Some("decor"),
                Some("timeslot-chart"),
            ));
            elements.push(rect_el(
                &format!("timeslot-track-{i}"),
                576.0,
                row_y + 30.0,
                414.0,
                12.0,
                BG_TRACK,
                Some(6.0),
                Some("timeslot-chart"),
            ));
            if secs > 0 && s.slot_total_seconds > 0 {
                let ratio = (secs as f64 / s.slot_total_seconds as f64).clamp(0.0, 1.0);
                let fill_w = (ratio * 414.0).round().clamp(12.0, 414.0);
                elements.push(rect_el(
                    &format!("timeslot-bar-{i}"),
                    576.0,
                    row_y + 30.0,
                    fill_w,
                    12.0,
                    if is_top { ACCENT_EMERALD } else { ACCENT_SOFT_GREEN },
                    Some(6.0),
                    Some("timeslot-chart"),
                ));
            }
        }

        // --- Section 4: Top Books ---
        elements.push(card_el("books-card", 64.0, 1014.0, 952.0, 340.0, "top-books"));
        elements.push(text_el(
            "books-title",
            "常读书籍",
            92.0,
            1038.0,
            260.0,
            30.0,
            22.0,
            FONT_SANS,
            true,
            INK_PRIMARY,
            "left",
            Some("decor"),
            Some("top-books"),
        ));
        let books_right = if s.total_active_books > 0 {
            format!("按累计时长 · 共 {} 本有记录", s.total_active_books)
        } else {
            "暂无阅读记录".into()
        };
        elements.push(text_el(
            "books-summary",
            &books_right,
            360.0,
            1041.0,
            628.0,
            26.0,
            18.0,
            FONT_SANS,
            false,
            INK_MUTED,
            "right",
            Some("decor"),
            Some("top-books"),
        ));
        elements.push(rect_el(
            "books-divider",
            92.0,
            1080.0,
            896.0,
            1.5,
            BORDER_WARM,
            None,
            Some("top-books"),
        ));

        if s.top_books.is_empty() {
            elements.push(text_el(
                "books-empty",
                "开始阅读后，这里会自动展示你的常读书籍与阅读进度",
                92.0,
                1190.0,
                896.0,
                32.0,
                22.0,
                FONT_SANS,
                false,
                INK_MUTED,
                "center",
                Some("decor"),
                Some("top-books"),
            ));
        } else {
            for (idx, book) in s.top_books.iter().take(MAX_TOP_BOOKS).enumerate() {
                let row_y = 1102.0 + (idx as f64) * 80.0;
                let progress = book.progress.clamp(0.0, 1.0);
                let finished = progress >= 0.999;
                let pct = (progress * 100.0).round() as i64;

                let display_title = match book.author.as_deref() {
                    Some(author) => truncate_display_width(&format!("{} · {author}", book.title), 40),
                    None => truncate_display_width(&book.title, 40),
                };

                let status_str = if finished {
                    "已读完".to_string()
                } else {
                    format!("在读 {pct}%")
                };
                let metric_str = if book.reading_seconds > 0 {
                    format!("{} · {status_str}", format_duration(book.reading_seconds))
                } else if book.excerpt_count > 0 {
                    format!("{status_str} · {} 条书摘", book.excerpt_count)
                } else {
                    status_str
                };

                elements.push(rect_el(
                    &format!("book-{idx}-rank-bg"),
                    92.0,
                    row_y + 2.0,
                    46.0,
                    32.0,
                    if finished { BADGE_AMBER_BG } else { BADGE_EMERALD_BG },
                    Some(10.0),
                    Some("top-books"),
                ));
                elements.push(text_el(
                    &format!("book-{idx}-rank"),
                    &format!("{:02}", idx + 1),
                    92.0,
                    row_y + 7.0,
                    46.0,
                    24.0,
                    17.0,
                    FONT_SANS,
                    true,
                    if finished { ACCENT_AMBER_DARK } else { ACCENT_EMERALD },
                    "center",
                    Some("decor"),
                    Some("top-books"),
                ));
                elements.push(text_el(
                    &format!("book-{idx}-title"),
                    &display_title,
                    152.0,
                    row_y + 2.0,
                    516.0,
                    30.0,
                    22.0,
                    FONT_SANS,
                    true,
                    INK_PRIMARY,
                    "left",
                    Some("decor"),
                    Some("top-books"),
                ));
                elements.push(text_el(
                    &format!("book-{idx}-metric"),
                    &truncate_display_width(&metric_str, 26),
                    676.0,
                    row_y + 5.0,
                    312.0,
                    26.0,
                    19.0,
                    FONT_SANS,
                    false,
                    INK_SECONDARY,
                    "right",
                    Some("decor"),
                    Some("top-books"),
                ));
                elements.push(rect_el(
                    &format!("book-{idx}-track"),
                    152.0,
                    row_y + 44.0,
                    836.0,
                    10.0,
                    BG_TRACK,
                    Some(5.0),
                    Some("top-books"),
                ));
                if pct > 0 {
                    let fill_w = (progress * 836.0).round().clamp(10.0, 836.0);
                    elements.push(rect_el(
                        &format!("book-{idx}-fill"),
                        152.0,
                        row_y + 44.0,
                        fill_w,
                        10.0,
                        if finished { ACCENT_AMBER } else { ACCENT_EMERALD },
                        Some(5.0),
                        Some("top-books"),
                    ));
                }
            }
        }

        // --- Footer Zone ---
        elements.push(text_el(
            "footer-brand",
            "来自 Leeef Reader · 自动同步阅读统计",
            64.0,
            1380.0,
            580.0,
            26.0,
            18.0,
            FONT_SANS,
            false,
            INK_MUTED,
            "left",
            Some("decor"),
            Some("footer"),
        ));
        let footer_right = match s.last_active_day {
            Some(last_day) => format!("最近活跃 {}", format_date(last_day)),
            None => format!("统计截至 {}", s.synced_day),
        };
        elements.push(text_el(
            "footer-meta",
            &footer_right,
            650.0,
            1380.0,
            366.0,
            26.0,
            18.0,
            FONT_SANS,
            false,
            INK_MUTED,
            "right",
            Some("decor"),
            Some("footer"),
        ));

        let document = json!({
            "schemaVersion": 1,
            "width": CANVAS_WIDTH,
            "height": CANVAS_HEIGHT,
            "background": BG_PAPER,
            "templateId": "editorial",
            "platformId": "portrait",
            "copy": {
                "badge": badge_text,
                "title": STATS_TITLE,
                "subtitle": subtitle_text
            },
            "elements": elements
        });
        let markdown = serialize_poster_document(&document);

        Self {
            document,
            markdown,
            data_fingerprint: s.data_fingerprint.clone(),
            synced_day: s.synced_day.clone(),
        }
    }

    pub fn matches_remote_poster(&self, remote_markdown: &str) -> bool {
        let Some(mut parsed) = parse_poster_markdown(remote_markdown) else {
            return false;
        };
        if let Some(obj) = parsed.as_object_mut() {
            obj.remove("previewResourceId");
        }
        parsed == self.document
    }
}
