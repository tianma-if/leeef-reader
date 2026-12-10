use super::note::one_line;
use crate::db::{self, parse_stored_time, AppState, Book, Bookmark, Excerpt, Session};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use time::{Date, Duration, Month, OffsetDateTime, UtcOffset, Weekday};

pub(super) const TITLE: &str = "阅读统计";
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

const WEEKDAY_LABELS: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const WEEKDAY_SHORT: [&str; 7] = ["一", "二", "三", "四", "五", "六", "日"];

const TIME_SLOTS: [(&str, &str); 4] = [
    ("清晨", "05–11"),
    ("午后", "11–17"),
    ("夜晚", "17–22"),
    ("深夜", "22–05"),
];

pub(super) struct StatsProbe {
    pub data_fingerprint: String,
    pub has_activity: bool,
    pub has_any_library_data: bool,
    pub latest_session_ended_at: Option<i64>,
    pub today: String,
    pub now_unix: i64,
}

pub(super) struct StatsNote {
    pub document: Value,
    pub markdown: String,
    pub data_fingerprint: String,
    pub synced_day: String,
}

struct ParsedSession<'a> {
    session: &'a Session,
    start: OffsetDateTime,
    end: OffsetDateTime,
}

#[derive(Default)]
struct PeriodAccum {
    seconds: i64,
    active_days: BTreeSet<Date>,
    books: BTreeSet<String>,
    excerpts: usize,
}

#[derive(Default)]
struct BookAccum {
    reading_seconds: i64,
    active_days: BTreeSet<Date>,
    excerpt_count: usize,
    note_count: usize,
    last_read_at: Option<OffsetDateTime>,
}

pub(super) fn current_local_offset(now: OffsetDateTime) -> UtcOffset {
    UtcOffset::local_offset_at(now)
        .or_else(|_| UtcOffset::current_local_offset())
        .unwrap_or(UtcOffset::UTC)
}

fn format_date(date: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

fn format_short_date(date: Date) -> String {
    format!("{:02}/{:02}", u8::from(date.month()), date.day())
}

fn weekday_monday_index(weekday: Weekday) -> usize {
    match weekday {
        Weekday::Monday => 0,
        Weekday::Tuesday => 1,
        Weekday::Wednesday => 2,
        Weekday::Thursday => 3,
        Weekday::Friday => 4,
        Weekday::Saturday => 5,
        Weekday::Sunday => 6,
    }
}

fn slot_for_hour(hour: u8) -> usize {
    match hour {
        5..=10 => 0,
        11..=16 => 1,
        17..=21 => 2,
        _ => 3,
    }
}

fn date_midnight(date: Date, offset: UtcOffset) -> OffsetDateTime {
    date.with_hms(0, 0, 0)
        .expect("midnight is always valid")
        .assume_offset(offset)
}

fn next_month_first(date: Date) -> Date {
    if date.month() == Month::December {
        Date::from_calendar_date(date.year() + 1, Month::January, 1)
            .expect("valid January 1 of next year")
    } else {
        Date::from_calendar_date(date.year(), date.month().next(), 1)
            .expect("valid first day of next month")
    }
}

fn has_note(excerpt: &Excerpt) -> bool {
    excerpt
        .note
        .as_deref()
        .is_some_and(|note| !note.trim().is_empty())
}

pub(super) fn format_duration(seconds: i64) -> String {
    if seconds <= 0 {
        return "0 分钟".into();
    }
    let minutes = ((seconds as f64) / 60.0).round().max(1.0) as i64;
    if minutes < 60 {
        return format!("{minutes} 分钟");
    }
    let tenths = (((seconds as f64) / 3600.0) * 10.0).round() as i64;
    if tenths >= 100 && tenths % 10 == 0 {
        format!("{} 小时", tenths / 10)
    } else {
        format!("{}.{} 小时", tenths / 10, tenths.rem_euclid(10))
    }
}

fn format_compact_duration(seconds: i64) -> String {
    if seconds <= 0 {
        return String::new();
    }
    let minutes = ((seconds as f64) / 60.0).round().max(1.0) as i64;
    if minutes < 60 {
        return format!("{minutes}m");
    }
    let tenths = (((seconds as f64) / 3600.0) * 10.0).round() as i64;
    if tenths >= 100 || tenths % 10 == 0 {
        format!("{}h", (tenths + 5) / 10)
    } else {
        format!("{}.{}h", tenths / 10, tenths.rem_euclid(10))
    }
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

/// Escape text matching EdgeEver's `posterFallbackMarkdown`.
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

fn compute_data_fingerprint(
    books: &[Book],
    sessions: &[Session],
    excerpts: &[Excerpt],
    bookmarks: &[Bookmark],
) -> (String, bool, Option<i64>) {
    let visible_ids: BTreeSet<&str> = books.iter().map(|book| book.id.as_str()).collect();
    let mut hasher = Sha256::new();
    let mut has_activity = false;

    let mut sorted_books: Vec<&Book> = books.iter().collect();
    sorted_books.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    hasher.update(b"books\n");
    for book in sorted_books {
        if book.progress > 0.01 {
            has_activity = true;
        }
        let progress_permille = (book.progress.clamp(0.0, 1.0) * 1000.0).round() as i64;
        hasher.update(book.id.as_bytes());
        hasher.update(b"\t");
        hasher.update(one_line(&book.title).as_bytes());
        hasher.update(b"\t");
        if let Some(author) = book.author.as_deref() {
            hasher.update(one_line(author).as_bytes());
        }
        hasher.update(b"\t");
        hasher.update(progress_permille.to_string().as_bytes());
        hasher.update(b"\t");
        if let Some(chapter) = book.chapter_title.as_deref() {
            hasher.update(one_line(chapter).as_bytes());
        }
        hasher.update(b"\n");
    }

    let mut valid_sessions: Vec<&Session> = sessions
        .iter()
        .filter(|s| s.duration_seconds > 0 && visible_ids.contains(s.book_id.as_str()))
        .collect();
    valid_sessions.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    if !valid_sessions.is_empty() {
        has_activity = true;
    }

    let mut latest_session_ended_at: Option<i64> = None;
    hasher.update(b"sessions\n");
    for session in valid_sessions {
        if let Some(ended) =
            parse_stored_time(&session.ended_at).or_else(|| parse_stored_time(&session.started_at))
        {
            let ts = ended.unix_timestamp();
            latest_session_ended_at = Some(latest_session_ended_at.map_or(ts, |prev| prev.max(ts)));
        }
        hasher.update(session.id.as_bytes());
        hasher.update(b"\t");
        hasher.update(session.book_id.as_bytes());
        hasher.update(b"\t");
        hasher.update(session.started_at.as_bytes());
        hasher.update(b"\t");
        hasher.update(session.ended_at.as_bytes());
        hasher.update(b"\t");
        hasher.update(session.duration_seconds.to_string().as_bytes());
        hasher.update(b"\n");
    }

    let mut visible_excerpts: Vec<&Excerpt> = excerpts
        .iter()
        .filter(|e| visible_ids.contains(e.book_id.as_str()))
        .collect();
    visible_excerpts.sort_unstable_by(|a, b| a.id.cmp(&b.id));
    if !visible_excerpts.is_empty() {
        has_activity = true;
    }
    hasher.update(b"excerpts\n");
    for excerpt in visible_excerpts {
        hasher.update(excerpt.id.as_bytes());
        hasher.update(b"\t");
        hasher.update(excerpt.book_id.as_bytes());
        hasher.update(b"\t");
        hasher.update(excerpt.created_at.as_bytes());
        hasher.update(b"\t");
        hasher.update(if has_note(excerpt) { b"1" } else { b"0" });
        hasher.update(b"\n");
    }

    let bookmark_count = bookmarks
        .iter()
        .filter(|b| visible_ids.contains(b.book_id.as_str()))
        .count();
    hasher.update(b"bookmarks:");
    hasher.update(bookmark_count.to_string().as_bytes());
    hasher.update(b"\n");

    (
        hex::encode(hasher.finalize()),
        has_activity,
        latest_session_ended_at,
    )
}

pub(super) fn probe(state: &AppState, now: OffsetDateTime) -> Result<StatsProbe, String> {
    let books = db::list_books(state)?;
    let sessions = db::list_sessions(state)?;
    let excerpts = db::list_excerpts(state, None)?;
    let bookmarks = db::list_bookmarks(state, None)?;
    let (data_fingerprint, has_activity, latest_session_ended_at) =
        compute_data_fingerprint(&books, &sessions, &excerpts, &bookmarks);
    let offset = current_local_offset(now);
    let today = format_date(now.to_offset(offset).date());
    Ok(StatsProbe {
        data_fingerprint,
        has_activity,
        has_any_library_data: has_activity || !books.is_empty(),
        latest_session_ended_at,
        today,
        now_unix: now.unix_timestamp(),
    })
}

fn distribute_session(
    start: OffsetDateTime,
    seconds: i64,
    offset: UtcOffset,
    slot_seconds: &mut [i64; 4],
    weekday_seconds: &mut [i64; 7],
) {
    if seconds <= 0 {
        return;
    }
    if seconds > 60 && seconds <= 86_400 {
        let mut cursor = start.to_offset(offset);
        let end = cursor + Duration::seconds(seconds);
        while cursor < end {
            let next_hour_base = cursor
                .date()
                .with_hms(cursor.hour(), 0, 0)
                .expect("current hour is valid")
                .assume_offset(offset)
                + Duration::hours(1);
            let step_end = end.min(next_hour_base);
            let chunk = (step_end - cursor).whole_seconds().max(0);
            slot_seconds[slot_for_hour(cursor.hour())] += chunk;
            weekday_seconds[weekday_monday_index(cursor.weekday())] += chunk;
            if step_end <= cursor {
                break;
            }
            cursor = step_end;
        }
        return;
    }
    let local = start.to_offset(offset);
    slot_seconds[slot_for_hour(local.hour())] += seconds;
    weekday_seconds[weekday_monday_index(local.weekday())] += seconds;
}

struct Streaks {
    current: usize,
    longest: usize,
    longest_start: Option<Date>,
    longest_end: Option<Date>,
}

fn compute_streaks(active_dates: &BTreeSet<Date>, today: Date) -> Streaks {
    let mut current = 0usize;
    let mut cursor = if active_dates.contains(&today) {
        Some(today)
    } else {
        today.previous_day()
    };
    while let Some(day) = cursor {
        if active_dates.contains(&day) {
            current += 1;
            cursor = day.previous_day();
        } else {
            break;
        }
    }

    let mut longest = 0usize;
    let mut longest_start = None;
    let mut longest_end = None;
    let mut run_len = 0usize;
    let mut run_start = None;
    let mut prev: Option<Date> = None;

    for &date in active_dates {
        if prev.and_then(Date::next_day) == Some(date) {
            run_len += 1;
        } else {
            run_len = 1;
            run_start = Some(date);
        }
        if run_len >= longest {
            longest = run_len;
            longest_start = run_start;
            longest_end = Some(date);
        }
        prev = Some(date);
    }

    Streaks {
        current,
        longest,
        longest_start,
        longest_end,
    }
}

impl StatsNote {
    pub fn from_state(state: &AppState, now: OffsetDateTime) -> Result<Self, String> {
        let books = db::list_books(state)?;
        let sessions = db::list_sessions(state)?;
        let excerpts = db::list_excerpts(state, None)?;
        let bookmarks = db::list_bookmarks(state, None)?;
        let offset = current_local_offset(now);
        Ok(Self::build(
            &books, &sessions, &excerpts, &bookmarks, now, offset,
        ))
    }

    pub fn build(
        books: &[Book],
        sessions: &[Session],
        excerpts: &[Excerpt],
        bookmarks: &[Bookmark],
        now: OffsetDateTime,
        offset: UtcOffset,
    ) -> Self {
        let (data_fingerprint, _, _) =
            compute_data_fingerprint(books, sessions, excerpts, bookmarks);
        let today = now.to_offset(offset).date();
        let synced_day = format_date(today);

        let books_by_id: HashMap<&str, &Book> =
            books.iter().map(|b| (b.id.as_str(), b)).collect();

        let today_start = date_midnight(today, offset);
        let today_end = date_midnight(today.next_day().unwrap_or(today), offset);

        let monday = today - Duration::days(weekday_monday_index(today.weekday()) as i64);
        let week_start = date_midnight(monday, offset);
        let week_end = date_midnight(monday + Duration::days(7), offset);

        let month_first = Date::from_calendar_date(today.year(), today.month(), 1)
            .expect("valid first day of month");
        let month_start = date_midnight(month_first, offset);
        let month_end = date_midnight(next_month_first(today), offset);

        let year_first =
            Date::from_calendar_date(today.year(), Month::January, 1).expect("valid Jan 1");
        let next_year_first =
            Date::from_calendar_date(today.year() + 1, Month::January, 1).expect("valid next Jan 1");
        let year_start = date_midnight(year_first, offset);
        let year_end = date_midnight(next_year_first, offset);

        let mut parsed_sessions = Vec::new();
        for session in sessions {
            if session.duration_seconds <= 0 || !books_by_id.contains_key(session.book_id.as_str())
            {
                continue;
            }
            let Some(start) = parse_stored_time(&session.started_at) else {
                continue;
            };
            let end = parse_stored_time(&session.ended_at)
                .unwrap_or_else(|| start + Duration::seconds(session.duration_seconds));
            parsed_sessions.push(ParsedSession {
                session,
                start,
                end,
            });
        }

        let mut total_seconds = 0i64;
        let mut total_sessions = 0usize;
        let mut all_active_dates = BTreeSet::<Date>::new();
        let mut daily_seconds = BTreeMap::<Date, i64>::new();
        let mut slot_seconds = [0i64; 4];
        let mut weekday_seconds = [0i64; 7];
        let mut book_accum = HashMap::<String, BookAccum>::new();

        let mut today_period = PeriodAccum::default();
        let mut week_period = PeriodAccum::default();
        let mut month_period = PeriodAccum::default();
        let mut year_period = PeriodAccum::default();

        let record_period = |period: &mut PeriodAccum,
                             p_start: OffsetDateTime,
                             p_end: OffsetDateTime,
                             item: &ParsedSession<'_>| {
            let clipped_start = item.start.max(p_start);
            let clipped_end = item.end.min(p_end);
            let overlap = (clipped_end - clipped_start)
                .whole_seconds()
                .min(item.session.duration_seconds);
            if overlap > 0 {
                period.seconds += overlap;
                period
                    .active_days
                    .insert(clipped_start.to_offset(offset).date());
                period.books.insert(item.session.book_id.clone());
            }
        };

        for item in &parsed_sessions {
            let secs = item.session.duration_seconds;
            let day = item.start.to_offset(offset).date();

            total_seconds += secs;
            total_sessions += 1;
            all_active_dates.insert(day);
            *daily_seconds.entry(day).or_default() += secs;

            distribute_session(
                item.start,
                secs,
                offset,
                &mut slot_seconds,
                &mut weekday_seconds,
            );

            let entry = book_accum
                .entry(item.session.book_id.clone())
                .or_default();
            entry.reading_seconds += secs;
            entry.active_days.insert(day);
            let read_mark = item.end.max(item.start);
            entry.last_read_at = Some(
                entry
                    .last_read_at
                    .map_or(read_mark, |prev| prev.max(read_mark)),
            );

            record_period(&mut today_period, today_start, today_end, item);
            record_period(&mut week_period, week_start, week_end, item);
            record_period(&mut month_period, month_start, month_end, item);
            record_period(&mut year_period, year_start, year_end, item);
        }

        let mut total_excerpts = 0usize;
        let mut total_notes = 0usize;
        let mut excerpt_books = BTreeSet::<&str>::new();
        for excerpt in excerpts {
            if !books_by_id.contains_key(excerpt.book_id.as_str()) {
                continue;
            }
            let is_note = has_note(excerpt);
            total_excerpts += 1;
            if is_note {
                total_notes += 1;
            }
            excerpt_books.insert(excerpt.book_id.as_str());

            let entry = book_accum.entry(excerpt.book_id.clone()).or_default();
            entry.excerpt_count += 1;
            if is_note {
                entry.note_count += 1;
            }

            if let Some(created) = parse_stored_time(&excerpt.created_at) {
                if created >= today_start && created < today_end {
                    today_period.excerpts += 1;
                }
                if created >= week_start && created < week_end {
                    week_period.excerpts += 1;
                }
                if created >= month_start && created < month_end {
                    month_period.excerpts += 1;
                }
                if created >= year_start && created < year_end {
                    year_period.excerpts += 1;
                }
            }
        }

        let total_bookmarks = bookmarks
            .iter()
            .filter(|b| books_by_id.contains_key(b.book_id.as_str()))
            .count();

        let mut finished_books = 0usize;
        let mut reading_books = 0usize;
        for book in books {
            let book_secs = book_accum
                .get(&book.id)
                .map_or(0, |accum| accum.reading_seconds);
            if book.progress >= 0.999 {
                finished_books += 1;
            } else if book.progress > 0.01 || book_secs > 0 {
                reading_books += 1;
            }
        }
        let total_books = books.len();
        let completion_rate = if total_books > 0 {
            ((finished_books as f64 / total_books as f64) * 100.0).round() as usize
        } else {
            0
        };

        let active_days_count = all_active_dates.len();
        let avg_daily_seconds = if active_days_count > 0 {
            total_seconds / active_days_count as i64
        } else {
            0
        };
        let streaks = compute_streaks(&all_active_dates, today);

        let slot_total: i64 = slot_seconds.iter().sum();
        let (top_slot_idx, _) = slot_seconds
            .iter()
            .enumerate()
            .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
            .expect("4 time slots");
        let (top_wd_idx, &max_wd_secs) = weekday_seconds
            .iter()
            .enumerate()
            .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
            .expect("7 weekdays");

        let badge_text = "LEEEF READER · 阅读统计";
        let subtitle_text = if slot_total > 0 {
            format!(
                "累计 {} · 活跃 {} 天 · 偏爱{}阅读",
                format_duration(total_seconds),
                active_days_count,
                TIME_SLOTS[top_slot_idx].0
            )
        } else if total_books > 0 {
            format!("书库共 {total_books} 本藏书 · 开始阅读后将自动记录阅读足迹")
        } else {
            "开始阅读后，这里会自动记录你的阅读足迹".into()
        };

        let mut elements: Vec<Value> = Vec::with_capacity(120);

        // --- Header Zone (y = 42..196) ---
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
            &format!("截至 {synced_day}"),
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
            TITLE,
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

        // --- Section 1: Core KPI 2x2 Grid (y = 222..514) ---
        let kpi_total_val = format_duration(total_seconds);
        let kpi_total_sub = if active_days_count > 0 {
            format!(
                "活跃 {} 天 · 日均 {} · 共 {} 次",
                active_days_count,
                format_duration(avg_daily_seconds),
                total_sessions
            )
        } else {
            "暂无阅读时长记录".into()
        };

        let kpi_streak_val = format!("{} 天", streaks.current);
        let kpi_streak_sub = match (streaks.longest_start, streaks.longest_end) {
            (Some(start), Some(end)) if streaks.longest > 0 => format!(
                "最长连续 {} 天（{}–{}）",
                streaks.longest,
                format_short_date(start),
                format_short_date(end)
            ),
            _ => "等待开启连续阅读记录".into(),
        };

        let kpi_library_val = format!("{total_books} 本藏书");
        let kpi_library_sub = if total_books > 0 {
            format!("在读 {reading_books} · 已读完 {finished_books} · 完读率 {completion_rate}%")
        } else {
            "书架暂无藏书".into()
        };

        let kpi_excerpts_val = format!("{total_excerpts} 条书摘");
        let kpi_excerpts_sub = if total_excerpts > 0 || total_bookmarks > 0 {
            if total_bookmarks > 0 {
                format!(
                    "含 {} 条批注 · 覆盖 {} 本 · {} 书签",
                    total_notes,
                    excerpt_books.len(),
                    total_bookmarks
                )
            } else {
                format!("含 {} 条批注 · 覆盖 {} 本书", total_notes, excerpt_books.len())
            }
        } else {
            "暂无书摘与书签".into()
        };

        let kpi_cards = [
            (
                "kpi-total",
                64.0,
                222.0,
                ACCENT_EMERALD,
                "累计阅读",
                kpi_total_val,
                kpi_total_sub,
            ),
            (
                "kpi-streak",
                550.0,
                222.0,
                ACCENT_AMBER,
                "连续阅读",
                kpi_streak_val,
                kpi_streak_sub,
            ),
            (
                "kpi-library",
                64.0,
                378.0,
                ACCENT_SAGE,
                "书库进度",
                kpi_library_val,
                kpi_library_sub,
            ),
            (
                "kpi-excerpts",
                550.0,
                378.0,
                ACCENT_SLATE,
                "书摘批注",
                kpi_excerpts_val,
                kpi_excerpts_sub,
            ),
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

        // --- Section 2: Period Strip (y = 534..664) ---
        elements.push(card_el(
            "period-card",
            64.0,
            534.0,
            952.0,
            130.0,
            "period-strip",
        ));

        let period_items = [
            (
                "today",
                "今日",
                &today_period,
                if today_period.seconds > 0 {
                    if today_period.excerpts > 0 {
                        format!(
                            "{} 本 · {} 书摘",
                            today_period.books.len().max(1),
                            today_period.excerpts
                        )
                    } else {
                        format!("{} 本书", today_period.books.len().max(1))
                    }
                } else if today_period.excerpts > 0 {
                    format!("新增 {} 条书摘", today_period.excerpts)
                } else {
                    "暂未阅读".into()
                },
            ),
            (
                "week",
                "本周",
                &week_period,
                if week_period.seconds > 0 {
                    format!(
                        "活跃 {} 天 · {} 本",
                        week_period.active_days.len(),
                        week_period.books.len()
                    )
                } else if week_period.excerpts > 0 {
                    format!("新增 {} 条书摘", week_period.excerpts)
                } else {
                    "暂无记录".into()
                },
            ),
            (
                "month",
                "本月",
                &month_period,
                if month_period.seconds > 0 {
                    format!(
                        "活跃 {} 天 · {} 本",
                        month_period.active_days.len(),
                        month_period.books.len()
                    )
                } else if month_period.excerpts > 0 {
                    format!("新增 {} 条书摘", month_period.excerpts)
                } else {
                    "暂无记录".into()
                },
            ),
            (
                "year",
                "今年",
                &year_period,
                if year_period.seconds > 0 {
                    format!(
                        "活跃 {} 天 · {} 本",
                        year_period.active_days.len(),
                        year_period.books.len()
                    )
                } else if year_period.excerpts > 0 {
                    format!("新增 {} 条书摘", year_period.excerpts)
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
                if period.seconds > 0 {
                    INK_PRIMARY
                } else {
                    INK_EMPTY
                },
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

        // --- Section 3: Habits Visual Charts (y = 684..994) ---
        // Left card: Weekday vertical bar chart
        elements.push(card_el(
            "weekday-card",
            64.0,
            684.0,
            466.0,
            310.0,
            "weekday-chart",
        ));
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
        let wd_badge = if max_wd_secs > 0 {
            format!("{}最投入", WEEKDAY_LABELS[top_wd_idx])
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
            if max_wd_secs > 0 {
                ACCENT_EMERALD
            } else {
                INK_MUTED
            },
            "right",
            Some("decor"),
            Some("weekday-chart"),
        ));

        for (i, &short_label) in WEEKDAY_SHORT.iter().enumerate() {
            let col_x = 92.0 + (i as f64) * 59.0;
            let bar_x = col_x + 15.0;
            let secs = weekday_seconds[i];
            let is_top = max_wd_secs > 0 && i == top_wd_idx;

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

            if secs > 0 && max_wd_secs > 0 {
                let ratio = (secs as f64 / max_wd_secs as f64).clamp(0.0, 1.0);
                let bar_h = (ratio * 142.0).round().clamp(10.0, 142.0);
                let bar_y = 786.0 + (142.0 - bar_h);
                elements.push(rect_el(
                    &format!("weekday-bar-{i}"),
                    bar_x,
                    bar_y,
                    26.0,
                    bar_h,
                    if is_top {
                        ACCENT_EMERALD
                    } else {
                        ACCENT_SOFT_GREEN
                    },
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
                if is_top {
                    ACCENT_EMERALD
                } else {
                    INK_SECONDARY
                },
                "center",
                Some("decor"),
                Some("weekday-chart"),
            ));
        }

        // Right card: Time-of-day horizontal distribution bars
        elements.push(card_el(
            "timeslot-card",
            550.0,
            684.0,
            466.0,
            310.0,
            "timeslot-chart",
        ));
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
        let slot_badge = if slot_total > 0 {
            format!("偏爱{}", TIME_SLOTS[top_slot_idx].0)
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
            if slot_total > 0 {
                ACCENT_AMBER_DARK
            } else {
                INK_MUTED
            },
            "right",
            Some("decor"),
            Some("timeslot-chart"),
        ));

        for (i, &(label, range)) in TIME_SLOTS.iter().enumerate() {
            let row_y = 758.0 + (i as f64) * 56.0;
            let secs = slot_seconds[i];
            let is_top = slot_total > 0 && i == top_slot_idx;
            let share = if slot_total > 0 {
                ((secs as f64 / slot_total as f64) * 100.0).round() as i64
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
            if secs > 0 && slot_total > 0 {
                let ratio = (secs as f64 / slot_total as f64).clamp(0.0, 1.0);
                let fill_w = (ratio * 414.0).round().clamp(12.0, 414.0);
                elements.push(rect_el(
                    &format!("timeslot-bar-{i}"),
                    576.0,
                    row_y + 30.0,
                    fill_w,
                    12.0,
                    if is_top {
                        ACCENT_EMERALD
                    } else {
                        ACCENT_SOFT_GREEN
                    },
                    Some(6.0),
                    Some("timeslot-chart"),
                ));
            }
        }

        // --- Section 4: Top Books Progress Card (y = 1014..1354) ---
        let mut active_books: Vec<(&Book, BookAccum)> = books
            .iter()
            .filter_map(|book| {
                let accum = book_accum.remove(&book.id).unwrap_or_default();
                if accum.reading_seconds > 0 || book.progress > 0.01 || accum.excerpt_count > 0 {
                    Some((book, accum))
                } else {
                    None
                }
            })
            .collect();

        active_books.sort_unstable_by(|(a_book, a), (b_book, b)| {
            let a_prog = (a_book.progress.clamp(0.0, 1.0) * 10_000.0).round() as i64;
            let b_prog = (b_book.progress.clamp(0.0, 1.0) * 10_000.0).round() as i64;
            b.reading_seconds
                .cmp(&a.reading_seconds)
                .then_with(|| b_prog.cmp(&a_prog))
                .then_with(|| b.last_read_at.cmp(&a.last_read_at))
                .then_with(|| a_book.title.cmp(&b_book.title))
                .then_with(|| a_book.id.cmp(&b_book.id))
        });

        let total_active = active_books.len();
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
        let books_right = if total_active > 0 {
            format!("按累计时长 · 共 {total_active} 本有记录")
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

        if active_books.is_empty() {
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
            for (idx, (book, accum)) in active_books.into_iter().take(MAX_TOP_BOOKS).enumerate() {
                let row_y = 1102.0 + (idx as f64) * 80.0;
                let progress = book.progress.clamp(0.0, 1.0);
                let finished = progress >= 0.999;
                let pct = (progress * 100.0).round() as i64;

                let clean_title = {
                    let t = one_line(&book.title);
                    if t.is_empty() {
                        "未命名书籍".to_string()
                    } else {
                        t
                    }
                };
                let display_title = match book
                    .author
                    .as_deref()
                    .map(one_line)
                    .filter(|a| !a.is_empty())
                {
                    Some(author) => truncate_display_width(&format!("{clean_title} · {author}"), 40),
                    None => truncate_display_width(&clean_title, 40),
                };

                let status_str = if finished {
                    "已读完".to_string()
                } else {
                    format!("在读 {pct}%")
                };
                let metric_str = if accum.reading_seconds > 0 {
                    format!("{} · {status_str}", format_duration(accum.reading_seconds))
                } else if accum.excerpt_count > 0 {
                    format!("{status_str} · {} 条书摘", accum.excerpt_count)
                } else {
                    status_str
                };

                elements.push(rect_el(
                    &format!("book-{idx}-rank-bg"),
                    92.0,
                    row_y + 2.0,
                    46.0,
                    32.0,
                    if finished {
                        BADGE_AMBER_BG
                    } else {
                        BADGE_EMERALD_BG
                    },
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
                    if finished {
                        ACCENT_AMBER_DARK
                    } else {
                        ACCENT_EMERALD
                    },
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
                        if finished {
                            ACCENT_AMBER
                        } else {
                            ACCENT_EMERALD
                        },
                        Some(5.0),
                        Some("top-books"),
                    ));
                }
            }
        }

        // --- Footer Zone (y = 1380..1408) ---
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
        let footer_right = match daily_seconds.keys().next_back() {
            Some(&last_day) => format!("最近活跃 {}", format_date(last_day)),
            None => format!("统计截至 {synced_day}"),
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
                "title": TITLE,
                "subtitle": subtitle_text
            },
            "elements": elements
        });
        let markdown = serialize_poster_document(&document);

        Self {
            document,
            markdown,
            data_fingerprint,
            synced_day,
        }
    }

    /// Returns `true` when `remote_markdown` already stores an equivalent poster
    /// document (ignoring EdgeEver's client-rendered `previewResourceId`).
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
