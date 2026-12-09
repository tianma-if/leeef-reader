use super::note::{
    bold, heading, managed_region_for, one_line, paragraph, replace_markdown, text, DIVIDER,
    MARKDOWN_DIVIDER, SOURCE,
};
use crate::db::{self, parse_stored_time, AppState, Book, Bookmark, Excerpt, Session};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use time::{Date, Duration, Month, OffsetDateTime, UtcOffset, Weekday};

pub(super) const HEADING: &str = "阅读统计";
pub(super) const TITLE: &str = "阅读统计";
pub(super) const EXTERNAL_ID: &str = "leeef-reader:reading-stats";
pub(super) const FORMAT_VERSION: &str = "stats-v1:";

const MAX_RECENT_DAYS: usize = 14;
const MAX_BOOKS_PER_DAY: usize = 3;
const MAX_LISTED_BOOKS: usize = 200;

const WEEKDAY_LABELS: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

const TIME_SLOTS: [(&str, &str); 4] = [
    ("清晨", "05:00–11:00"),
    ("午后", "11:00–17:00"),
    ("夜晚", "17:00–22:00"),
    ("深夜", "22:00–05:00"),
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
    pub nodes: Vec<Value>,
    pub markdown: String,
    managed_markdown: String,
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

fn escape_inline_markdown(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for ch in value.chars() {
        if matches!(
            ch,
            '\\' | '`' | '*' | '_' | '[' | ']' | '<' | '>' | '~' | '#' | '|'
        ) {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

fn kv_card(rows: &[(&str, String)]) -> (Value, String) {
    let mut content = Vec::with_capacity(rows.len() * 3);
    let mut md_lines = Vec::with_capacity(rows.len());
    for (index, (label, detail)) in rows.iter().enumerate() {
        if index > 0 {
            content.push(json!({ "type": "hardBreak" }));
        }
        let clean_label = one_line(label);
        let clean_label = if clean_label.is_empty() {
            "—".to_string()
        } else {
            clean_label
        };
        let clean_detail = one_line(detail);
        content.push(bold(&clean_label));
        if !clean_detail.is_empty() {
            content.push(text(&format!(" {clean_detail}")));
            md_lines.push(format!(
                "**{}** {}",
                escape_inline_markdown(&clean_label),
                escape_inline_markdown(&clean_detail)
            ));
        } else {
            md_lines.push(format!("**{}**", escape_inline_markdown(&clean_label)));
        }
    }
    (paragraph(content), md_lines.join("  \n"))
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
        let mut daily_books = BTreeMap::<Date, (i64, HashMap<String, i64>)>::new();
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

            let day_entry = daily_books.entry(day).or_default();
            day_entry.0 += secs;
            *day_entry
                .1
                .entry(item.session.book_id.clone())
                .or_default() += secs;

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
        let mut unread_books = 0usize;
        for book in books {
            let book_secs = book_accum
                .get(&book.id)
                .map_or(0, |accum| accum.reading_seconds);
            if book.progress >= 0.999 {
                finished_books += 1;
            } else if book.progress > 0.01 || book_secs > 0 {
                reading_books += 1;
            } else {
                unread_books += 1;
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

        let mut nodes = vec![json!({ "type": DIVIDER }), heading(2, HEADING)];
        let mut markdown = vec![MARKDOWN_DIVIDER.to_owned(), format!("## {HEADING}")];

        // 1. 总览
        nodes.push(heading(3, "总览"));
        markdown.push("### 总览".into());
        let cumulative_detail = if active_days_count > 0 {
            format!(
                "{}（活跃 {} 天 · 日均 {} · 共 {} 次）",
                format_duration(total_seconds),
                active_days_count,
                format_duration(avg_daily_seconds),
                total_sessions
            )
        } else {
            "0 分钟（暂无阅读时长记录）".into()
        };
        let streak_detail = match (streaks.longest_start, streaks.longest_end) {
            (Some(start), Some(end)) if streaks.longest > 0 => format!(
                "当前连续 {} 天 · 最长连续 {} 天（{} 至 {}）",
                streaks.current,
                streaks.longest,
                format_date(start),
                format_date(end)
            ),
            _ => "当前连续 0 天 · 最长连续 0 天".into(),
        };
        let library_detail = if total_books > 0 {
            format!(
                "共 {} 本（{} 本在读 · {} 本已读完 · {} 本未读 · 完读率 {}%）",
                total_books, reading_books, finished_books, unread_books, completion_rate
            )
        } else {
            "书架暂无藏书".into()
        };
        let excerpt_detail = if total_excerpts > 0 || total_bookmarks > 0 {
            let mut parts = vec![format!(
                "{} 条书摘（含 {} 条批注 · 覆盖 {} 本书）",
                total_excerpts,
                total_notes,
                excerpt_books.len()
            )];
            if total_bookmarks > 0 {
                parts.push(format!("{total_bookmarks} 个书签"));
            }
            parts.join(" · ")
        } else {
            "0 条书摘".into()
        };
        let overview_rows = [
            ("累计阅读", cumulative_detail),
            ("连续阅读", streak_detail),
            ("书库藏书", library_detail),
            ("摘录笔记", excerpt_detail),
            ("统计截至", synced_day.clone()),
        ];
        let (overview_node, overview_md) = kv_card(&overview_rows);
        nodes.push(overview_node);
        markdown.push(overview_md);

        // 2. 周期时长
        nodes.push(heading(3, "周期时长"));
        markdown.push("### 周期时长".into());
        let format_today = |p: &PeriodAccum| -> String {
            if p.seconds <= 0 && p.excerpts == 0 {
                return "暂未阅读".into();
            }
            let mut parts = vec![format_duration(p.seconds)];
            if !p.books.is_empty() {
                parts.push(format!("{} 本书", p.books.len()));
            }
            if p.excerpts > 0 {
                parts.push(format!("新增 {} 条书摘", p.excerpts));
            }
            parts.join(" · ")
        };
        let format_period = |p: &PeriodAccum| -> String {
            if p.seconds <= 0 && p.excerpts == 0 {
                return "暂无记录".into();
            }
            let mut parts = vec![
                format_duration(p.seconds),
                format!("活跃 {} 天", p.active_days.len()),
                format!("{} 本书", p.books.len()),
            ];
            if p.excerpts > 0 {
                parts.push(format!("新增 {} 条书摘", p.excerpts));
            }
            parts.join(" · ")
        };
        let period_rows = [
            ("今日", format_today(&today_period)),
            ("本周", format_period(&week_period)),
            ("本月", format_period(&month_period)),
            ("今年", format_period(&year_period)),
        ];
        let (period_node, period_md) = kv_card(&period_rows);
        nodes.push(period_node);
        markdown.push(period_md);

        // 3. 阅读习惯
        nodes.push(heading(3, "阅读习惯"));
        markdown.push("### 阅读习惯".into());
        let slot_total: i64 = slot_seconds.iter().sum();
        if slot_total > 0 {
            let (top_slot_idx, _) = slot_seconds
                .iter()
                .enumerate()
                .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
                .expect("4 time slots");
            let (top_wd_idx, _) = weekday_seconds
                .iter()
                .enumerate()
                .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
                .expect("7 weekdays");
            let summary = format!(
                "偏爱{}阅读 · {}最投入",
                TIME_SLOTS[top_slot_idx].0, WEEKDAY_LABELS[top_wd_idx]
            );
            let slot_line = TIME_SLOTS
                .iter()
                .enumerate()
                .map(|(idx, (label, _))| {
                    let secs = slot_seconds[idx];
                    let share = ((secs as f64 / slot_total as f64) * 100.0).round() as i64;
                    format!("{label} {share}%（{}）", format_duration(secs))
                })
                .collect::<Vec<_>>()
                .join(" · ");
            let weekday_line = WEEKDAY_LABELS
                .iter()
                .enumerate()
                .map(|(idx, label)| format!("{label} {}", format_duration(weekday_seconds[idx])))
                .collect::<Vec<_>>()
                .join(" · ");
            let habit_rows = [
                ("偏好画像", summary),
                ("时段分布", slot_line),
                ("星期分布", weekday_line),
            ];
            let (habit_node, habit_md) = kv_card(&habit_rows);
            nodes.push(habit_node);
            markdown.push(habit_md);
        } else {
            let empty_habit = "积累阅读时长后生成偏好画像";
            nodes.push(paragraph(vec![text(empty_habit)]));
            markdown.push(empty_habit.into());
        }

        // 4. 近期足迹 (up to latest 14 active days)
        if !daily_books.is_empty() {
            nodes.push(heading(3, "近期足迹"));
            markdown.push("### 近期足迹".into());
            let mut recent_rows = Vec::new();
            for (&day, (day_secs, day_book_map)) in daily_books.iter().rev().take(MAX_RECENT_DAYS) {
                let wd_label = WEEKDAY_LABELS[weekday_monday_index(day.weekday())];
                let day_label = format!("{}（{}）", format_date(day), wd_label);
                let mut ordered_books: Vec<(&str, i64)> = day_book_map
                    .iter()
                    .filter_map(|(book_id, &secs)| {
                        let book = books_by_id.get(book_id.as_str())?;
                        Some((book.title.as_str(), secs))
                    })
                    .collect();
                ordered_books.sort_unstable_by(|(a_title, a_secs), (b_title, b_secs)| {
                    b_secs.cmp(a_secs).then_with(|| a_title.cmp(b_title))
                });
                let total_day_books = ordered_books.len();
                let titles: Vec<String> = ordered_books
                    .into_iter()
                    .take(MAX_BOOKS_PER_DAY)
                    .map(|(title, _)| {
                        let clean = one_line(title);
                        if clean.is_empty() {
                            "未命名书籍".into()
                        } else {
                            clean
                        }
                    })
                    .collect();
                let books_summary = if titles.is_empty() {
                    String::new()
                } else if total_day_books > MAX_BOOKS_PER_DAY {
                    format!(" · {} 等 {} 本", titles.join("、"), total_day_books)
                } else {
                    format!(" · {}", titles.join("、"))
                };
                recent_rows.push((
                    day_label,
                    format!("{}{}", format_duration(*day_secs), books_summary),
                ));
            }
            let recent_refs: Vec<(&str, String)> = recent_rows
                .iter()
                .map(|(label, detail)| (label.as_str(), detail.clone()))
                .collect();
            let (recent_node, recent_md) = kv_card(&recent_refs);
            nodes.push(recent_node);
            markdown.push(recent_md);
        }

        // 5. 书籍阅读清单
        nodes.push(heading(3, "书籍阅读清单"));
        markdown.push("### 书籍阅读清单".into());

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

        if active_books.is_empty() {
            let empty_books = "暂无在读或已记录时长的书籍";
            nodes.push(paragraph(vec![text(empty_books)]));
            markdown.push(empty_books.into());
        } else {
            let total_active = active_books.len();
            for (book, accum) in active_books.into_iter().take(MAX_LISTED_BOOKS) {
                let title = {
                    let clean = one_line(&book.title);
                    if clean.is_empty() {
                        "未命名书籍".to_string()
                    } else {
                        clean
                    }
                };
                let status_label = if book.progress >= 0.999 {
                    "已读完 100%".to_string()
                } else if book.progress > 0.01 || accum.reading_seconds > 0 {
                    let pct = (book.progress.clamp(0.0, 1.0) * 100.0).round() as i64;
                    format!("在读 {pct}%")
                } else {
                    "未读 0%".to_string()
                };

                let mut metrics = vec![status_label];
                if accum.reading_seconds > 0 {
                    metrics.push(format!(
                        "累计 {}（{} 天）",
                        format_duration(accum.reading_seconds),
                        accum.active_days.len()
                    ));
                }
                if accum.excerpt_count > 0 {
                    if accum.note_count > 0 {
                        metrics.push(format!(
                            "{} 条书摘（{} 条批注）",
                            accum.excerpt_count, accum.note_count
                        ));
                    } else {
                        metrics.push(format!("{} 条书摘", accum.excerpt_count));
                    }
                }
                if let Some(last_read) = accum.last_read_at {
                    metrics.push(format!(
                        "最近阅读 {}",
                        format_date(last_read.to_offset(offset).date())
                    ));
                }

                let author_prefix = book
                    .author
                    .as_deref()
                    .map(one_line)
                    .filter(|value| !value.is_empty())
                    .map(|author| format!(" · {author} — "))
                    .unwrap_or_else(|| " — ".into());
                let suffix = format!("{author_prefix}{}", metrics.join(" · "));

                nodes.push(paragraph(vec![bold(&title), text(&suffix)]));
                markdown.push(format!(
                    "**{}**{}",
                    escape_inline_markdown(&title),
                    escape_inline_markdown(&suffix)
                ));
            }
            if total_active > MAX_LISTED_BOOKS {
                let omitted = format!("另有 {} 本已记录书籍未展开", total_active - MAX_LISTED_BOOKS);
                nodes.push(paragraph(vec![text(&omitted)]));
                markdown.push(omitted);
            }
        }

        nodes.push(paragraph(vec![text(SOURCE)]));
        markdown.push(SOURCE.into());
        nodes.push(json!({ "type": DIVIDER }));
        markdown.push(MARKDOWN_DIVIDER.to_owned());

        let managed_markdown = markdown.join("\n\n");
        Self {
            nodes,
            markdown: managed_markdown.clone(),
            managed_markdown,
            data_fingerprint,
            synced_day,
        }
    }

    pub fn merge(&self, remote: &Value, remote_markdown: &str) -> Result<(Value, Option<String>), String> {
        let mut doc = remote.clone();
        let blocks = doc
            .get_mut("content")
            .and_then(Value::as_array_mut)
            .ok_or("EdgeEver 未返回可编辑的笔记正文")?;

        let markdown = if let Some(region) = managed_region_for(
            blocks,
            HEADING,
            "EdgeEver 笔记中有多个 Leeef Reader 阅读统计区",
        )? {
            blocks.splice(region, self.nodes.iter().cloned());
            let start = format!("{MARKDOWN_DIVIDER}\n\n## {HEADING}\n");
            let end = format!("\n{SOURCE}\n\n{MARKDOWN_DIVIDER}");
            replace_markdown(remote_markdown, &start, &end, &self.managed_markdown)
        } else if remote_markdown.trim().is_empty()
            && blocks.iter().all(|block| {
                block["type"] == "paragraph"
                    && block
                        .get("content")
                        .and_then(Value::as_array)
                        .is_none_or(Vec::is_empty)
            })
        {
            *blocks = self.nodes.clone();
            Some(self.managed_markdown.clone())
        } else {
            blocks.extend(self.nodes.iter().cloned());
            Some(format!("{remote_markdown}\n\n{}", self.managed_markdown))
        };

        Ok((doc, markdown))
    }
}
