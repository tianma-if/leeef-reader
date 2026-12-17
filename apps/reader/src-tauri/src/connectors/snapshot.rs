use crate::cfi::position;
use crate::db::{self, parse_stored_time, AppState, Book, Bookmark, Excerpt, ExcerptChapter, Session};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use time::{macros::format_description, Date, Duration, Month, OffsetDateTime, UtcOffset, Weekday};

pub const SOURCE_FOOTER: &str = "来自 Leeef Reader";
pub const EXCERPTS_HEADING: &str = "书摘";
pub const STATS_TITLE: &str = "阅读统计";
pub const UNCHAPTERED_LABEL: &str = "未分章";

pub const WEEKDAY_LABELS: [&str; 7] = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
pub const WEEKDAY_SHORT: [&str; 7] = ["一", "二", "三", "四", "五", "六", "日"];
pub const TIME_SLOTS: [(&str, &str); 4] = [
    ("清晨", "05–11"),
    ("午后", "11–17"),
    ("夜晚", "17–22"),
    ("深夜", "22–05"),
];

pub fn normalize_lines(value: &str) -> String {
    value.replace("\r\n", "\n").replace('\r', "\n")
}

pub fn one_line(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn current_local_offset(now: OffsetDateTime) -> UtcOffset {
    UtcOffset::local_offset_at(now)
        .or_else(|_| UtcOffset::current_local_offset())
        .unwrap_or(UtcOffset::UTC)
}

pub fn format_date(date: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

pub fn format_short_date(date: Date) -> String {
    format!("{:02}/{:02}", u8::from(date.month()), date.day())
}

pub fn format_duration(seconds: i64) -> String {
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

pub fn format_compact_duration(seconds: i64) -> String {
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

fn excerpt_timestamp(created_at: &str) -> Option<String> {
    let date = parse_stored_time(created_at)?;
    let offset = UtcOffset::local_offset_at(date).ok()?;
    let date = date
        .checked_to_offset(offset)?
        .format(format_description!("[year]-[month]-[day]"))
        .ok()?;
    Some(date)
}

fn is_legacy_volume_segment(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("chapter ") || trimmed.contains('章') || trimmed.contains('节') || trimmed.contains('回')
    {
        return false;
    }
    if let Some(rest) = trimmed.strip_prefix('第') {
        let rest = rest.trim_start();
        let num_len = rest
            .char_indices()
            .take_while(|(_, ch)| {
                ch.is_ascii_digit()
                    || matches!(
                        ch,
                        '零' | '〇'
                            | '一'
                            | '二'
                            | '三'
                            | '四'
                            | '五'
                            | '六'
                            | '七'
                            | '八'
                            | '九'
                            | '十'
                            | '百'
                            | '千'
                            | '万'
                            | '两'
                    )
            })
            .map(|(index, ch)| index + ch.len_utf8())
            .last()
            .unwrap_or(0);
        if num_len > 0 {
            let after_num = rest[num_len..].trim_start();
            if let Some(after_unit) = after_num
                .strip_prefix('卷')
                .or_else(|| after_num.strip_prefix('部'))
                .or_else(|| after_num.strip_prefix('册'))
                .or_else(|| after_num.strip_prefix('辑'))
                .or_else(|| after_num.strip_prefix('篇'))
            {
                let tail = after_unit.trim_start();
                let is_afterword = [
                    "后记", "後記", "感言", "总结", "總結", "小结", "小結", "尾声", "尾聲", "序",
                    "前言", "引子", "说明", "說明", "番外",
                ]
                .iter()
                .any(|suffix| tail.starts_with(suffix));
                return !is_afterword;
            }
        }
    }
    for prefix in ["卷", "部", "册", "辑"] {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let rest = rest.trim_start();
            if rest.chars().next().is_some_and(|ch| {
                ch.is_ascii_digit()
                    || matches!(
                        ch,
                        '零' | '〇'
                            | '一'
                            | '二'
                            | '三'
                            | '四'
                            | '五'
                            | '六'
                            | '七'
                            | '八'
                            | '九'
                            | '十'
                            | '百'
                            | '千'
                            | '万'
                            | '两'
                    )
            }) {
                return true;
            }
        }
    }
    if let Some(after_part) = trimmed
        .strip_prefix(['上', '中', '下'])
        .and_then(|rest| rest.strip_prefix('部'))
    {
        return after_part.is_empty()
            || after_part.chars().next().is_some_and(|ch| {
                ch.is_whitespace()
                    || matches!(
                        ch,
                        ':' | '：'
                            | '、'
                            | '，'
                            | ','
                            | '·'
                            | '.'
                            | '-'
                            | '—'
                            | '（'
                            | '('
                            | '【'
                            | '['
                    )
            });
    }
    for prefix in ["book ", "part ", "volume ", "vol ", "vol. ", "act "] {
        if lower.starts_with(prefix) {
            return true;
        }
    }
    false
}

fn split_legacy_title(title: &str) -> Vec<String> {
    title
        .split(" · ")
        .map(one_line)
        .filter(|segment| !segment.is_empty())
        .collect()
}

fn shared_legacy_prefixes(excerpts: &[&Excerpt]) -> HashSet<String> {
    let mut keys_by_prefix: HashMap<String, HashSet<String>> = HashMap::new();
    for excerpt in excerpts {
        let Some(chapter) = excerpt.chapter.as_ref() else {
            continue;
        };
        if !chapter.path.is_empty() {
            continue;
        }
        let title = one_line(&chapter.title);
        let parts = split_legacy_title(&title);
        if parts.len() > 1 {
            let key = if chapter.key.trim().is_empty() {
                title
            } else {
                chapter.key.trim().to_string()
            };
            keys_by_prefix
                .entry(parts[0].clone())
                .or_default()
                .insert(key);
        }
    }
    keys_by_prefix
        .into_iter()
        .filter(|(_, keys)| keys.len() > 1)
        .map(|(prefix, _)| prefix)
        .collect()
}

fn chapter_segments(chapter: &ExcerptChapter, shared_prefixes: &HashSet<String>) -> Vec<String> {
    let from_path: Vec<String> = chapter
        .path
        .iter()
        .map(|segment| one_line(segment))
        .filter(|segment| !segment.is_empty())
        .collect();
    if !from_path.is_empty() {
        return from_path;
    }
    let title = one_line(&chapter.title);
    if title.is_empty() {
        return Vec::new();
    }
    let split = split_legacy_title(&title);
    if split.len() > 1
        && (is_legacy_volume_segment(&split[0]) || shared_prefixes.contains(&split[0]))
    {
        split
    } else {
        vec![title]
    }
}

#[derive(Clone, Debug)]
pub struct ExcerptHeading {
    /// Heading depth starting from 3 (`###`) up to 6 (`######`).
    pub level: u8,
    pub label: String,
}

#[derive(Clone, Debug)]
pub struct CanonicalExcerptEntry {
    pub headings: Vec<ExcerptHeading>,
    pub quote: String,
    pub note: Option<String>,
    pub date: Option<String>,
}

#[derive(Clone, Debug)]
pub struct BookExcerptsSnapshot {
    pub book: Book,
    pub clean_title: String,
    pub clean_author: Option<String>,
    pub entries: Vec<CanonicalExcerptEntry>,
}

impl BookExcerptsSnapshot {
    pub fn build(book: Book, excerpts: &[Excerpt]) -> Self {
        let mut ordered: Vec<_> = excerpts
            .iter()
            .map(|excerpt| (position(&excerpt.locator), excerpt))
            .collect();
        ordered.sort_by(|(left_position, left), (right_position, right)| {
            match (left_position, right_position) {
                (Some(left), Some(right)) => left.cmp(right),
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                (None, None) => Ordering::Equal,
            }
            .then_with(|| left.created_at.cmp(&right.created_at))
            .then_with(|| left.id.cmp(&right.id))
        });

        let ordered_refs: Vec<&Excerpt> = ordered.iter().map(|(_, excerpt)| *excerpt).collect();
        let shared_prefixes = shared_legacy_prefixes(&ordered_refs);

        let mut entries = Vec::with_capacity(ordered.len());
        let mut previous_chapter_key: Option<&str> = None;
        let mut previous_path: Vec<String> = Vec::new();

        for (_, excerpt) in ordered {
            let mut headings = Vec::new();
            let chapter = excerpt
                .chapter
                .as_ref()
                .map(|chapter| {
                    (
                        chapter.key.as_str(),
                        chapter_segments(chapter, &shared_prefixes),
                    )
                })
                .filter(|(_, segments)| !segments.is_empty());

            match chapter {
                Some((chapter_key, path)) => {
                    let same_chapter =
                        previous_chapter_key == Some(chapter_key) && previous_path == path;
                    if !same_chapter {
                        let common = previous_path
                            .iter()
                            .zip(&path)
                            .take_while(|(left, right)| left == right)
                            .count();
                        let start = if common == path.len() {
                            path.len() - 1
                        } else {
                            common
                        };
                        for (depth, label) in path.iter().enumerate().skip(start) {
                            let level = (3 + depth).min(6) as u8;
                            headings.push(ExcerptHeading {
                                level,
                                label: label.clone(),
                            });
                        }
                        previous_chapter_key = Some(chapter_key);
                        previous_path = path;
                    }
                }
                None => {
                    if previous_chapter_key.is_some() {
                        headings.push(ExcerptHeading {
                            level: 3,
                            label: UNCHAPTERED_LABEL.to_string(),
                        });
                        previous_chapter_key = None;
                        previous_path.clear();
                    }
                }
            }

            let quote = normalize_lines(&excerpt.quote).trim_matches('\n').to_string();
            let note = excerpt
                .note
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(normalize_lines);
            let date = excerpt_timestamp(&excerpt.created_at);

            entries.push(CanonicalExcerptEntry {
                headings,
                quote,
                note,
                date,
            });
        }

        let clean_title = {
            let trimmed = book.title.trim();
            if trimmed.is_empty() {
                "未命名书籍".to_string()
            } else {
                trimmed.to_string()
            }
        };
        let clean_author = book
            .author
            .as_deref()
            .map(one_line)
            .filter(|value| !value.is_empty());

        Self {
            book,
            clean_title,
            clean_author,
            entries,
        }
    }
}

#[derive(Clone, Debug)]
pub struct StatsProbe {
    pub data_fingerprint: String,
    pub has_activity: bool,
    pub has_any_library_data: bool,
    pub latest_session_ended_at: Option<i64>,
    pub today: String,
    pub now_unix: i64,
}

#[derive(Clone, Debug, Default)]
pub struct PeriodStats {
    pub seconds: i64,
    pub active_days: usize,
    pub books: usize,
    pub excerpts: usize,
}

#[derive(Clone, Debug)]
pub struct TopBookStats {
    pub title: String,
    pub author: Option<String>,
    pub progress: f64,
    pub reading_seconds: i64,
    pub excerpt_count: usize,
}

#[derive(Clone, Debug)]
pub struct ReadingStatsSnapshot {
    pub data_fingerprint: String,
    pub synced_day: String,
    pub total_seconds: i64,
    pub total_sessions: usize,
    pub active_days_count: usize,
    pub avg_daily_seconds: i64,
    pub current_streak: usize,
    pub longest_streak: usize,
    pub longest_streak_start: Option<Date>,
    pub longest_streak_end: Option<Date>,
    pub total_books: usize,
    pub reading_books: usize,
    pub finished_books: usize,
    pub completion_rate: usize,
    pub total_excerpts: usize,
    pub total_notes: usize,
    pub excerpt_books_count: usize,
    pub total_bookmarks: usize,
    pub today_period: PeriodStats,
    pub week_period: PeriodStats,
    pub month_period: PeriodStats,
    pub year_period: PeriodStats,
    pub weekday_seconds: [i64; 7],
    pub top_weekday_idx: usize,
    pub max_weekday_seconds: i64,
    pub slot_seconds: [i64; 4],
    pub slot_total_seconds: i64,
    pub top_slot_idx: usize,
    pub total_active_books: usize,
    pub top_books: Vec<TopBookStats>,
    pub last_active_day: Option<Date>,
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

impl PeriodAccum {
    fn into_stats(self) -> PeriodStats {
        PeriodStats {
            seconds: self.seconds,
            active_days: self.active_days.len(),
            books: self.books.len(),
            excerpts: self.excerpts,
        }
    }
}

#[derive(Default)]
struct BookAccum {
    reading_seconds: i64,
    active_days: BTreeSet<Date>,
    excerpt_count: usize,
    note_count: usize,
    last_read_at: Option<OffsetDateTime>,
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

pub fn probe_stats(state: &AppState, now: OffsetDateTime) -> Result<StatsProbe, String> {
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

impl ReadingStatsSnapshot {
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

        let books_by_id: HashMap<&str, &Book> = books.iter().map(|b| (b.id.as_str(), b)).collect();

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
        let next_year_first = Date::from_calendar_date(today.year() + 1, Month::January, 1)
            .expect("valid next Jan 1");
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

        let slot_total_seconds: i64 = slot_seconds.iter().sum();
        let (top_slot_idx, _) = slot_seconds
            .iter()
            .enumerate()
            .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
            .expect("4 time slots");
        let (top_weekday_idx, &max_weekday_seconds) = weekday_seconds
            .iter()
            .enumerate()
            .max_by_key(|(idx, &secs)| (secs, std::cmp::Reverse(*idx)))
            .expect("7 weekdays");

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

        let total_active_books = active_books.len();
        let top_books: Vec<TopBookStats> = active_books
            .into_iter()
            .take(5)
            .map(|(book, accum)| TopBookStats {
                title: {
                    let t = one_line(&book.title);
                    if t.is_empty() {
                        "未命名书籍".to_string()
                    } else {
                        t
                    }
                },
                author: book
                    .author
                    .as_deref()
                    .map(one_line)
                    .filter(|a| !a.is_empty()),
                progress: book.progress.clamp(0.0, 1.0),
                reading_seconds: accum.reading_seconds,
                excerpt_count: accum.excerpt_count,
            })
            .collect();

        let last_active_day = daily_seconds.keys().next_back().copied();

        Self {
            data_fingerprint,
            synced_day,
            total_seconds,
            total_sessions,
            active_days_count,
            avg_daily_seconds,
            current_streak: streaks.current,
            longest_streak: streaks.longest,
            longest_streak_start: streaks.longest_start,
            longest_streak_end: streaks.longest_end,
            total_books,
            reading_books,
            finished_books,
            completion_rate,
            total_excerpts,
            total_notes,
            excerpt_books_count: excerpt_books.len(),
            total_bookmarks,
            today_period: today_period.into_stats(),
            week_period: week_period.into_stats(),
            month_period: month_period.into_stats(),
            year_period: year_period.into_stats(),
            weekday_seconds,
            top_weekday_idx,
            max_weekday_seconds,
            slot_seconds,
            slot_total_seconds,
            top_slot_idx,
            total_active_books,
            top_books,
            last_active_day,
        }
    }
}
