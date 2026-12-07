use std::collections::{BTreeMap, BTreeSet, HashMap};

use rmcp::schemars;
use serde::{Deserialize, Serialize};
use time::{format_description::well_known::Rfc3339, Date, Duration, OffsetDateTime, UtcOffset, Weekday};

use crate::cfi::position;
use crate::db::{self, AppState, Book, Excerpt, ReadingProgress};
use crate::reading_links::ReadingLink;

use super::content::text_before_locator;

pub(super) fn book_reading_status(progress: f64) -> &'static str {
    if progress >= 0.999 {
        "finished"
    } else if progress > 0.01 {
        "reading"
    } else {
        "unread"
    }
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExcerptSummary {
    id: String,
    book_id: String,
    book_title: Option<String>,
    chapter_title: Option<String>,
    locator: String,
    quote: String,
    note: Option<String>,
    color: String,
    created_at: String,
    open_url: Option<String>,
}

impl ExcerptSummary {
    fn new(excerpt: Excerpt, book: &Book) -> Self {
        let open_url = if book.is_available_locally && !excerpt.locator.is_empty() {
            ReadingLink::excerpt_url(&excerpt.id)
        } else {
            None
        };
        Self {
            id: excerpt.id,
            book_id: excerpt.book_id,
            book_title: excerpt.book_title,
            chapter_title: excerpt.chapter.map(|chapter| chapter.title),
            locator: excerpt.locator,
            quote: excerpt.quote,
            note: excerpt.note,
            color: excerpt.color,
            created_at: excerpt.created_at,
            open_url,
        }
    }
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingProgressOutput {
    book_id: String,
    locator: String,
    progress: f64,
    chapter_title: Option<String>,
    page: Option<i64>,
    device_id: String,
    updated_at: String,
    resume_url: Option<String>,
}

impl ReadingProgressOutput {
    pub(super) fn new(progress: ReadingProgress, book: &Book) -> Self {
        let resume_url = if book.is_available_locally && !progress.locator.is_empty() {
            ReadingLink::resume_url(&book.id)
        } else {
            None
        };
        Self {
            book_id: progress.book_id,
            locator: progress.locator,
            progress: progress.progress,
            chapter_title: progress.chapter_title,
            page: progress.page,
            device_id: progress.device_id,
            updated_at: progress.updated_at,
            resume_url,
        }
    }
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExcerptSearchInput {
    /// Case-insensitive substring to match against the quote or note.
    query: Option<String>,
    /// Alternative substrings. A match on any of the terms is enough.
    queries: Option<Vec<String>>,
    book_id: Option<String>,
    color: Option<String>,
    /// If true, include only excerpts with a non-empty reader note.
    notes_only: Option<bool>,
    /// Inclusive RFC 3339 creation time, with a timezone offset.
    from: Option<String>,
    /// Exclusive RFC 3339 creation time, with a timezone offset.
    to: Option<String>,
    /// Zero-based offset. Use nextOffset from the previous page.
    offset: Option<usize>,
    /// Page size from 1 to 100, defaults to 20.
    limit: Option<usize>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExcerptSearchOutput {
    excerpts: Vec<ExcerptSummary>,
    next_offset: Option<usize>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingRecapOutput {
    book_id: Option<String>,
    book_title: Option<String>,
    /// The latest saved location. It can move backwards when the reader revisits a passage.
    progress: Option<ReadingProgressOutput>,
    /// Nearby highlights whose entire selection ends before the saved location starts, in book order.
    excerpts: Vec<ExcerptSummary>,
    /// A short passage before the saved location in its EPUB spine item, if the position can be resolved.
    preceding_text: Option<String>,
}

#[derive(Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingActivityInput {
    /// Inclusive RFC 3339 timestamp with timezone, e.g. the local start of the previous week.
    from: String,
    /// Exclusive RFC 3339 timestamp with timezone, e.g. the local start of the current week.
    to: String,
    /// Zero-based book offset. Use nextOffset from the previous page.
    offset: Option<usize>,
    /// Book page size from 1 to 100, defaults to 20.
    limit: Option<usize>,
}

#[derive(Default, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct ActivityCounts {
    reading_seconds: i64,
    session_count: usize,
    excerpt_count: usize,
    note_count: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
struct BookActivity {
    book_id: String,
    title: String,
    author: Option<String>,
    progress: f64,
    status: String,
    #[serde(flatten)]
    counts: ActivityCounts,
    /// Up to five of the latest excerpts created in the period, notes first.
    excerpts: Vec<ExcerptSummary>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct DailyReadingStats {
    date: String,
    reading_seconds: i64,
    session_count: usize,
    books_read: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingActivityOutput {
    from: String,
    to: String,
    books_read: usize,
    active_days: usize,
    #[serde(flatten)]
    totals: ActivityCounts,
    daily: Vec<DailyReadingStats>,
    books: Vec<BookActivity>,
    next_offset: Option<usize>,
}

#[derive(Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingStatsInput {
    /// Optional inclusive RFC 3339 timestamp with timezone to scope totals, daily breakdown, habits, and top books. Omit for all-time stats.
    pub(super) from: Option<String>,
    /// Optional exclusive RFC 3339 timestamp with timezone to scope stats. Omit for up to now.
    pub(super) to: Option<String>,
    /// Optional UTC offset for local calendar days and reading-hour buckets, e.g. "+08:00", "-05:00", or "Z". Defaults to the offset of from/to, or the local machine timezone.
    pub(super) utc_offset: Option<String>,
    /// Number of recent calendar days to include in the daily breakdown (0 to 366). Defaults to 112 (16 weeks) for all-time stats, or the full [from, to) span (up to 366 active days) when a range is given.
    pub(super) recent_days: Option<usize>,
    /// Maximum number of books to return in topBooks (0 to 100), defaults to 10.
    pub(super) top_books_limit: Option<usize>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct LibraryReadingSummary {
    total_books: usize,
    finished_books: usize,
    reading_books: usize,
    unread_books: usize,
    completion_rate: f64,
    excerpts: usize,
    notes: usize,
    bookmarks: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingTotals {
    reading_seconds: i64,
    session_count: usize,
    active_days: usize,
    books_read: usize,
    average_daily_seconds: i64,
    average_session_seconds: i64,
    excerpt_count: usize,
    note_count: usize,
    first_session_at: Option<String>,
    last_session_at: Option<String>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingStreaks {
    current_streak_days: usize,
    longest_streak_days: usize,
    longest_streak_start: Option<String>,
    longest_streak_end: Option<String>,
    read_today: bool,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct WeekdayReadingStats {
    weekday: String,
    reading_seconds: i64,
    session_count: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct HourReadingStats {
    hour: u8,
    reading_seconds: i64,
    session_count: usize,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct BookReadingStats {
    book_id: String,
    title: String,
    author: Option<String>,
    progress: f64,
    status: String,
    reading_seconds: i64,
    session_count: usize,
    active_days: usize,
    excerpt_count: usize,
    note_count: usize,
    last_read_at: Option<String>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingStatsOutput {
    utc_offset: String,
    from: Option<String>,
    to: Option<String>,
    library: LibraryReadingSummary,
    totals: ReadingTotals,
    streaks: ReadingStreaks,
    by_weekday: Vec<WeekdayReadingStats>,
    by_hour: Vec<HourReadingStats>,
    daily: Vec<DailyReadingStats>,
    top_books: Vec<BookReadingStats>,
}

#[derive(Default, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingSessionsInput {
    /// Optional book ID to filter sessions for one book.
    book_id: Option<String>,
    /// Optional inclusive RFC 3339 timestamp with timezone. Sessions overlapping [from, to) are returned.
    from: Option<String>,
    /// Optional exclusive RFC 3339 timestamp with timezone.
    to: Option<String>,
    /// Zero-based offset. Use nextOffset from the previous page.
    offset: Option<usize>,
    /// Page size from 1 to 100, defaults to 50.
    limit: Option<usize>,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingSessionSummary {
    id: String,
    book_id: String,
    book_title: String,
    started_at: String,
    ended_at: String,
    duration_seconds: i64,
}

#[derive(Serialize, schemars::JsonSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct ReadingSessionsOutput {
    sessions: Vec<ReadingSessionSummary>,
    next_offset: Option<usize>,
}

pub(super) struct LibraryReadingSnapshot {
    pub(super) reading_books: usize,
    pub(super) finished_books: usize,
    pub(super) unread_books: usize,
    pub(super) total_reading_seconds: i64,
    pub(super) reading_days: usize,
}

fn required_time(value: &str, field: &str) -> Result<OffsetDateTime, String> {
    OffsetDateTime::parse(value, &Rfc3339)
        .map_err(|_| format!("{field} must be an RFC 3339 timestamp with a timezone"))
}

fn parse_utc_offset(value: &str) -> Result<UtcOffset, String> {
    let trimmed = value.trim();
    if trimmed.eq_ignore_ascii_case("Z") {
        return Ok(UtcOffset::UTC);
    }
    let sign = match trimmed.as_bytes().first() {
        Some(b'+') => 1i8,
        Some(b'-') => -1i8,
        _ => return Err("utcOffset must be 'Z' or '+HH:MM' / '-HH:MM'".into()),
    };
    let rest = &trimmed[1..];
    let (h_str, m_str) = if let Some((h, m)) = rest.split_once(':') {
        (h, m)
    } else if rest.len() == 4 {
        (&rest[..2], &rest[2..])
    } else {
        return Err("utcOffset must be 'Z' or '+HH:MM' / '-HH:MM'".into());
    };
    if h_str.len() != 2 || m_str.len() != 2 {
        return Err("utcOffset must be 'Z' or '+HH:MM' / '-HH:MM'".into());
    }
    let hours: i8 = h_str
        .parse()
        .map_err(|_| "utcOffset hours must be numeric".to_string())?;
    let minutes: i8 = m_str
        .parse()
        .map_err(|_| "utcOffset minutes must be numeric".to_string())?;
    if !(0..=23).contains(&hours) || !(0..=59).contains(&minutes) {
        return Err("utcOffset out of range".into());
    }
    UtcOffset::from_hms(sign * hours, sign * minutes, 0)
        .map_err(|_| "utcOffset out of range".into())
}

fn format_utc_offset(offset: UtcOffset) -> String {
    let (hours, minutes, _) = offset.as_hms();
    if hours == 0 && minutes == 0 {
        return "Z".into();
    }
    let sign = if offset.is_negative() { '-' } else { '+' };
    format!(
        "{sign}{:02}:{:02}",
        hours.unsigned_abs(),
        minutes.unsigned_abs()
    )
}

fn format_date(date: Date) -> String {
    format!(
        "{:04}-{:02}-{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

fn format_rfc3339(time: OffsetDateTime, offset: UtcOffset) -> String {
    time.to_offset(offset)
        .format(&Rfc3339)
        .unwrap_or_else(|_| time.unix_timestamp().to_string())
}

fn local_offset() -> UtcOffset {
    UtcOffset::current_local_offset().unwrap_or(UtcOffset::UTC)
}

fn weekday_index(weekday: Weekday) -> usize {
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

const WEEKDAY_NAMES: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

fn compute_streaks(active_dates: &BTreeSet<Date>, today: Date) -> ReadingStreaks {
    let read_today = active_dates.contains(&today);
    let mut current_streak_days = 0usize;
    let mut cursor = if read_today {
        Some(today)
    } else {
        today.previous_day()
    };
    while let Some(day) = cursor {
        if active_dates.contains(&day) {
            current_streak_days += 1;
            cursor = day.previous_day();
        } else {
            break;
        }
    }

    let mut longest_streak_days = 0usize;
    let mut longest_start: Option<Date> = None;
    let mut longest_end: Option<Date> = None;
    let mut run_len = 0usize;
    let mut run_start: Option<Date> = None;
    let mut prev: Option<Date> = None;

    for &date in active_dates {
        if prev.and_then(Date::next_day) == Some(date) {
            run_len += 1;
        } else {
            run_len = 1;
            run_start = Some(date);
        }
        if run_len >= longest_streak_days {
            longest_streak_days = run_len;
            longest_start = run_start;
            longest_end = Some(date);
        }
        prev = Some(date);
    }

    ReadingStreaks {
        current_streak_days,
        longest_streak_days,
        longest_streak_start: longest_start.map(format_date),
        longest_streak_end: longest_end.map(format_date),
        read_today,
    }
}

fn has_note(excerpt: &Excerpt) -> bool {
    excerpt
        .note
        .as_deref()
        .is_some_and(|note| !note.trim().is_empty())
}

fn page<T>(
    results: impl IntoIterator<Item = T>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<(Vec<T>, Option<usize>), String> {
    let offset = offset.unwrap_or(0);
    let limit = limit.unwrap_or(20);
    if !(1..=100).contains(&limit) {
        return Err("limit must be between 1 and 100".into());
    }
    let mut results = results
        .into_iter()
        .skip(offset)
        .take(limit + 1)
        .collect::<Vec<_>>();
    let next_offset = if results.len() > limit {
        results.pop();
        Some(offset + limit)
    } else {
        None
    };
    Ok((results, next_offset))
}

fn visible_books(state: &AppState) -> Result<HashMap<String, Book>, String> {
    Ok(db::list_books(state)?
        .into_iter()
        .map(|book| (book.id.clone(), book))
        .collect())
}

pub(super) fn list_excerpts(
    state: &AppState,
    book_id: Option<&str>,
) -> Result<Vec<ExcerptSummary>, String> {
    let books = visible_books(state)?;
    Ok(db::list_excerpts(state, book_id)?
        .into_iter()
        .filter_map(|excerpt| {
            let book = books.get(&excerpt.book_id)?;
            Some(ExcerptSummary::new(excerpt, book))
        })
        .collect())
}

pub(super) fn search_excerpts(
    state: &AppState,
    input: ExcerptSearchInput,
) -> Result<ExcerptSearchOutput, String> {
    let from = input
        .from
        .as_deref()
        .map(|value| required_time(value, "from"))
        .transpose()?;
    let to = input
        .to
        .as_deref()
        .map(|value| required_time(value, "to"))
        .transpose()?;
    if matches!((from, to), (Some(from), Some(to)) if from >= to) {
        return Err("from must be earlier than to".into());
    }
    let terms: Vec<_> = input
        .query
        .into_iter()
        .chain(input.queries.into_iter().flatten())
        .map(|value| value.trim().to_lowercase())
        .filter(|value| !value.is_empty())
        .collect();
    let books = visible_books(state)?;
    let matches = db::list_excerpts(state, input.book_id.as_deref())?
        .into_iter()
        .filter_map(|excerpt| {
            let book = books.get(&excerpt.book_id)?;
            if input.notes_only.unwrap_or(false) && !has_note(&excerpt)
                || input
                    .color
                    .as_ref()
                    .is_some_and(|color| color != &excerpt.color)
            {
                return None;
            }
            if from.is_some() || to.is_some() {
                let created = db::parse_stored_time(&excerpt.created_at)?;
                if from.is_some_and(|from| created < from) || to.is_some_and(|to| created >= to) {
                    return None;
                }
            }
            if !terms.is_empty() {
                let quote = excerpt.quote.to_lowercase();
                let note = excerpt.note.as_deref().unwrap_or_default().to_lowercase();
                if !terms
                    .iter()
                    .any(|term| quote.contains(term) || note.contains(term))
                {
                    return None;
                }
            }
            Some(ExcerptSummary::new(excerpt, book))
        });
    let (excerpts, next_offset) = page(matches, input.offset, input.limit)?;
    Ok(ExcerptSearchOutput {
        excerpts,
        next_offset,
    })
}

pub(super) fn recap(state: &AppState, book_id: Option<&str>) -> Result<ReadingRecapOutput, String> {
    let mut books = db::list_books(state)?.into_iter();
    let book = match book_id {
        Some(id) => Some(
            books
                .find(|book| book.id == id)
                .ok_or("book does not exist")?,
        ),
        None => books.find(|book| {
            book.locator
                .as_ref()
                .is_some_and(|locator| !locator.is_empty())
        }),
    };
    let mut output = ReadingRecapOutput {
        book_id: book.as_ref().map(|book| book.id.clone()),
        book_title: book.as_ref().map(|book| book.title.clone()),
        progress: None,
        excerpts: Vec::new(),
        preceding_text: None,
    };
    let Some(book) = book else { return Ok(output) };
    let Some(progress) = db::find_reading_progress(state, &book.id)? else {
        return Ok(output);
    };
    if let Some(stop) = position(&progress.locator) {
        let mut excerpts: Vec<_> = db::list_excerpts(state, Some(&book.id))?
            .into_iter()
            .filter_map(|excerpt| {
                let anchor = position(&excerpt.locator)?;
                (anchor.start < anchor.end && anchor.end <= stop.start).then_some((anchor, excerpt))
            })
            .collect();
        excerpts.sort_unstable_by(|(left, a), (right, b)| {
            left.cmp(right).then_with(|| a.id.cmp(&b.id))
        });
        let last = excerpts.len().saturating_sub(5);
        output.excerpts = excerpts
            .into_iter()
            .skip(last)
            .map(|(_, excerpt)| ExcerptSummary::new(excerpt, &book))
            .collect();
        if book.media_type == "application/epub+zip" {
            output.preceding_text = book
                .file_path
                .as_deref()
                .and_then(|path| text_before_locator(path, &stop));
        }
    }
    output.progress = Some(ReadingProgressOutput::new(progress, &book));
    Ok(output)
}

pub(super) fn activity(
    state: &AppState,
    input: ReadingActivityInput,
) -> Result<ReadingActivityOutput, String> {
    let from = required_time(&input.from, "from")?;
    let to = required_time(&input.to, "to")?;
    if from >= to {
        return Err("from must be earlier than to".into());
    }
    let offset = from.offset();
    let mut books = visible_books(state)?;
    let mut totals = ActivityCounts::default();
    let mut counts_by_book =
        HashMap::<String, (ActivityCounts, Vec<(OffsetDateTime, Excerpt)>)>::new();
    let mut daily_map = BTreeMap::<Date, (i64, usize, BTreeSet<String>)>::new();

    for session in db::list_sessions(state)? {
        if !books.contains_key(&session.book_id) {
            continue;
        }
        let (Some(start), Some(end)) = (
            db::parse_stored_time(&session.started_at),
            db::parse_stored_time(&session.ended_at),
        ) else {
            continue;
        };
        let seconds = (end.min(to) - start.max(from))
            .whole_seconds()
            .min(session.duration_seconds);
        if seconds > 0 {
            let day = start.max(from).to_offset(offset).date();
            let entry = daily_map.entry(day).or_default();
            entry.0 += seconds;
            entry.1 += 1;
            entry.2.insert(session.book_id.clone());

            let (counts, _) = counts_by_book.entry(session.book_id).or_default();
            counts.reading_seconds += seconds;
            counts.session_count += 1;
            totals.reading_seconds += seconds;
            totals.session_count += 1;
        }
    }

    for excerpt in db::list_excerpts(state, None)? {
        if !books.contains_key(&excerpt.book_id) {
            continue;
        }
        let Some(created) = db::parse_stored_time(&excerpt.created_at)
            .filter(|created| *created >= from && *created < to)
        else {
            continue;
        };
        let (counts, excerpts) = counts_by_book.entry(excerpt.book_id.clone()).or_default();
        let note = usize::from(has_note(&excerpt));
        counts.excerpt_count += 1;
        counts.note_count += note;
        totals.excerpt_count += 1;
        totals.note_count += note;
        excerpts.push((created, excerpt));
    }

    let books_read = counts_by_book
        .values()
        .filter(|(counts, _)| counts.reading_seconds > 0)
        .count();
    let active_days = daily_map.len();
    let daily = daily_map
        .into_iter()
        .map(|(date, (reading_seconds, session_count, day_books))| DailyReadingStats {
            date: format_date(date),
            reading_seconds,
            session_count,
            books_read: day_books.len(),
        })
        .collect();
    let mut rows: Vec<_> = counts_by_book.into_iter().collect();
    rows.sort_unstable_by(|(a, (left, _)), (b, (right, _))| {
        right
            .reading_seconds
            .cmp(&left.reading_seconds)
            .then_with(|| books[a].title.cmp(&books[b].title))
            .then_with(|| a.cmp(b))
    });
    let (rows, next_offset) = page(rows, input.offset, input.limit)?;
    let books = rows
        .into_iter()
        .map(|(id, (counts, mut excerpts))| {
            let book = books
                .remove(&id)
                .expect("activity rows reference visible books");
            excerpts.sort_unstable_by(|(a_time, a), (b_time, b)| {
                has_note(b)
                    .cmp(&has_note(a))
                    .then_with(|| b_time.cmp(a_time))
                    .then_with(|| a.id.cmp(&b.id))
            });
            let excerpts = excerpts
                .into_iter()
                .take(5)
                .map(|(_, item)| ExcerptSummary::new(item, &book))
                .collect();
            let status = book_reading_status(book.progress).to_string();
            BookActivity {
                book_id: id,
                title: book.title,
                author: book.author,
                progress: book.progress,
                status,
                counts,
                excerpts,
            }
        })
        .collect();
    Ok(ReadingActivityOutput {
        from: input.from,
        to: input.to,
        books_read,
        active_days,
        totals,
        daily,
        books,
        next_offset,
    })
}

pub(super) fn library_reading_snapshot(state: &AppState) -> Result<LibraryReadingSnapshot, String> {
    let books = visible_books(state)?;
    let mut finished_books = 0usize;
    let mut reading_books = 0usize;
    let mut unread_books = 0usize;
    for book in books.values() {
        match book_reading_status(book.progress) {
            "finished" => finished_books += 1,
            "reading" => reading_books += 1,
            _ => unread_books += 1,
        }
    }
    let offset = local_offset();
    let mut total_reading_seconds = 0i64;
    let mut days = BTreeSet::<Date>::new();
    for session in db::list_sessions(state)? {
        if session.duration_seconds <= 0 || !books.contains_key(&session.book_id) {
            continue;
        }
        total_reading_seconds += session.duration_seconds;
        if let Some(start) = db::parse_stored_time(&session.started_at) {
            days.insert(start.to_offset(offset).date());
        }
    }
    Ok(LibraryReadingSnapshot {
        reading_books,
        finished_books,
        unread_books,
        total_reading_seconds,
        reading_days: days.len(),
    })
}

pub(super) fn stats(
    state: &AppState,
    input: ReadingStatsInput,
) -> Result<ReadingStatsOutput, String> {
    stats_at(state, input, OffsetDateTime::now_utc())
}

pub(super) fn stats_at(
    state: &AppState,
    input: ReadingStatsInput,
    now: OffsetDateTime,
) -> Result<ReadingStatsOutput, String> {
    let from = input
        .from
        .as_deref()
        .map(|value| required_time(value, "from"))
        .transpose()?;
    let to = input
        .to
        .as_deref()
        .map(|value| required_time(value, "to"))
        .transpose()?;
    if matches!((from, to), (Some(from), Some(to)) if from >= to) {
        return Err("from must be earlier than to".into());
    }
    let offset = match input.utc_offset.as_deref() {
        Some(value) => parse_utc_offset(value)?,
        None => from
            .or(to)
            .map(OffsetDateTime::offset)
            .unwrap_or_else(local_offset),
    };
    let top_books_limit = input.top_books_limit.unwrap_or(10);
    if top_books_limit > 100 {
        return Err("topBooksLimit must be between 0 and 100".into());
    }
    if let Some(days) = input.recent_days {
        if days > 366 {
            return Err("recentDays must be between 0 and 366".into());
        }
    }

    let books = visible_books(state)?;
    let all_excerpts = db::list_excerpts(state, None)?;
    let all_bookmarks = db::list_bookmarks(state, None)?;
    let all_sessions = db::list_sessions(state)?;

    let mut finished_books = 0usize;
    let mut reading_books = 0usize;
    let mut unread_books = 0usize;
    for book in books.values() {
        match book_reading_status(book.progress) {
            "finished" => finished_books += 1,
            "reading" => reading_books += 1,
            _ => unread_books += 1,
        }
    }
    let total_books = books.len();
    let completion_rate = if total_books > 0 {
        ((finished_books as f64 / total_books as f64) * 10_000.0).round() / 10_000.0
    } else {
        0.0
    };
    let mut total_library_excerpts = 0usize;
    let mut total_library_notes = 0usize;
    let mut scoped_excerpts = 0usize;
    let mut scoped_notes = 0usize;
    let mut book_excerpt_counts = HashMap::<String, (usize, usize)>::new();

    for excerpt in &all_excerpts {
        if !books.contains_key(&excerpt.book_id) {
            continue;
        }
        let note = usize::from(has_note(excerpt));
        total_library_excerpts += 1;
        total_library_notes += note;
        let in_range = if from.is_some() || to.is_some() {
            db::parse_stored_time(&excerpt.created_at).is_some_and(|created| {
                from.is_none_or(|f| created >= f) && to.is_none_or(|t| created < t)
            })
        } else {
            true
        };
        if in_range {
            scoped_excerpts += 1;
            scoped_notes += note;
            let entry = book_excerpt_counts
                .entry(excerpt.book_id.clone())
                .or_default();
            entry.0 += 1;
            entry.1 += note;
        }
    }
    let total_library_bookmarks = all_bookmarks
        .iter()
        .filter(|item| books.contains_key(&item.book_id))
        .count();

    let mut all_active_dates = BTreeSet::<Date>::new();
    let mut scoped_daily = BTreeMap::<Date, (i64, usize, BTreeSet<String>)>::new();
    let mut weekday_buckets = [(0i64, 0usize); 7];
    let mut hour_buckets = [(0i64, 0usize); 24];
    let mut scoped_seconds = 0i64;
    let mut scoped_sessions = 0usize;
    let mut first_session_at: Option<OffsetDateTime> = None;
    let mut last_session_at: Option<OffsetDateTime> = None;

    #[derive(Default)]
    struct BookAccum {
        reading_seconds: i64,
        session_count: usize,
        days: BTreeSet<Date>,
        last_read_at: Option<OffsetDateTime>,
    }
    let mut by_book = HashMap::<String, BookAccum>::new();

    for session in all_sessions {
        if session.duration_seconds <= 0 || !books.contains_key(&session.book_id) {
            continue;
        }
        let Some(start) = db::parse_stored_time(&session.started_at) else {
            continue;
        };
        let end = db::parse_stored_time(&session.ended_at)
            .unwrap_or_else(|| start + Duration::seconds(session.duration_seconds));

        all_active_dates.insert(start.to_offset(offset).date());

        let (effective_start, seconds) = if from.is_some() || to.is_some() {
            let clipped_start = from.map_or(start, |f| start.max(f));
            let clipped_end = to.map_or(end, |t| end.min(t));
            let overlap = (clipped_end - clipped_start)
                .whole_seconds()
                .min(session.duration_seconds);
            (clipped_start, overlap)
        } else {
            (start, session.duration_seconds)
        };
        if seconds <= 0 {
            continue;
        }

        let local_start = effective_start.to_offset(offset);
        let day = local_start.date();

        scoped_seconds += seconds;
        scoped_sessions += 1;
        first_session_at = Some(match first_session_at {
            Some(prev) => prev.min(effective_start),
            None => effective_start,
        });
        last_session_at = Some(match last_session_at {
            Some(prev) => prev.max(effective_start),
            None => effective_start,
        });

        let day_entry = scoped_daily.entry(day).or_default();
        day_entry.0 += seconds;
        day_entry.1 += 1;
        day_entry.2.insert(session.book_id.clone());

        let wd = weekday_index(local_start.weekday());
        weekday_buckets[wd].0 += seconds;
        weekday_buckets[wd].1 += 1;

        let hr = usize::from(local_start.hour());
        hour_buckets[hr].0 += seconds;
        hour_buckets[hr].1 += 1;

        let book_entry = by_book.entry(session.book_id).or_default();
        book_entry.reading_seconds += seconds;
        book_entry.session_count += 1;
        book_entry.days.insert(day);
        book_entry.last_read_at = Some(match book_entry.last_read_at {
            Some(prev) => prev.max(effective_start),
            None => effective_start,
        });
    }

    let today = now.to_offset(offset).date();
    let streaks = compute_streaks(&all_active_dates, today);

    let active_days = scoped_daily.len();
    let books_read = by_book.len();
    let average_daily_seconds = if active_days > 0 {
        scoped_seconds / active_days as i64
    } else {
        0
    };
    let average_session_seconds = if scoped_sessions > 0 {
        scoped_seconds / scoped_sessions as i64
    } else {
        0
    };

    let daily_all: Vec<(Date, DailyReadingStats)> = scoped_daily
        .into_iter()
        .map(|(date, (reading_seconds, session_count, day_books))| {
            (
                date,
                DailyReadingStats {
                    date: format_date(date),
                    reading_seconds,
                    session_count,
                    books_read: day_books.len(),
                },
            )
        })
        .collect();

    let daily: Vec<DailyReadingStats> = match input.recent_days {
        Some(0) => Vec::new(),
        Some(days) => {
            let end_day = to
                .map(|t| (t - Duration::seconds(1)).to_offset(offset).date())
                .unwrap_or(today);
            let cutoff = end_day - Duration::days((days - 1) as i64);
            daily_all
                .into_iter()
                .filter(|(date, _)| *date >= cutoff && *date <= end_day)
                .map(|(_, item)| item)
                .collect()
        }
        None if from.is_none() && to.is_none() => {
            let cutoff = today - Duration::days(111);
            daily_all
                .into_iter()
                .filter(|(date, _)| *date >= cutoff && *date <= today)
                .map(|(_, item)| item)
                .collect()
        }
        None => {
            let skip = daily_all.len().saturating_sub(366);
            daily_all
                .into_iter()
                .skip(skip)
                .map(|(_, item)| item)
                .collect()
        }
    };

    let by_weekday = WEEKDAY_NAMES
        .iter()
        .enumerate()
        .map(|(idx, name)| WeekdayReadingStats {
            weekday: (*name).to_string(),
            reading_seconds: weekday_buckets[idx].0,
            session_count: weekday_buckets[idx].1,
        })
        .collect();

    let by_hour = hour_buckets
        .iter()
        .enumerate()
        .map(|(hour, &(reading_seconds, session_count))| HourReadingStats {
            hour: hour as u8,
            reading_seconds,
            session_count,
        })
        .collect();

    let mut top_books: Vec<BookReadingStats> = by_book
        .into_iter()
        .filter_map(|(book_id, accum)| {
            let book = books.get(&book_id)?;
            let (excerpt_count, note_count) = book_excerpt_counts
                .get(&book_id)
                .copied()
                .unwrap_or_default();
            Some(BookReadingStats {
                book_id,
                title: book.title.clone(),
                author: book.author.clone(),
                progress: book.progress,
                status: book_reading_status(book.progress).to_string(),
                reading_seconds: accum.reading_seconds,
                session_count: accum.session_count,
                active_days: accum.days.len(),
                excerpt_count,
                note_count,
                last_read_at: accum
                    .last_read_at
                    .map(|time| format_rfc3339(time, offset)),
            })
        })
        .collect();
    top_books.sort_unstable_by(|a, b| {
        b.reading_seconds
            .cmp(&a.reading_seconds)
            .then_with(|| a.title.cmp(&b.title))
            .then_with(|| a.book_id.cmp(&b.book_id))
    });
    top_books.truncate(top_books_limit);

    Ok(ReadingStatsOutput {
        utc_offset: format_utc_offset(offset),
        from: input.from,
        to: input.to,
        library: LibraryReadingSummary {
            total_books,
            finished_books,
            reading_books,
            unread_books,
            completion_rate,
            excerpts: total_library_excerpts,
            notes: total_library_notes,
            bookmarks: total_library_bookmarks,
        },
        totals: ReadingTotals {
            reading_seconds: scoped_seconds,
            session_count: scoped_sessions,
            active_days,
            books_read,
            average_daily_seconds,
            average_session_seconds,
            excerpt_count: scoped_excerpts,
            note_count: scoped_notes,
            first_session_at: first_session_at.map(|time| format_rfc3339(time, offset)),
            last_session_at: last_session_at.map(|time| format_rfc3339(time, offset)),
        },
        streaks,
        by_weekday,
        by_hour,
        daily,
        top_books,
    })
}

pub(super) fn list_sessions(
    state: &AppState,
    input: ReadingSessionsInput,
) -> Result<ReadingSessionsOutput, String> {
    let from = input
        .from
        .as_deref()
        .map(|value| required_time(value, "from"))
        .transpose()?;
    let to = input
        .to
        .as_deref()
        .map(|value| required_time(value, "to"))
        .transpose()?;
    if matches!((from, to), (Some(from), Some(to)) if from >= to) {
        return Err("from must be earlier than to".into());
    }
    let offset_tz = from
        .or(to)
        .map(OffsetDateTime::offset)
        .unwrap_or_else(local_offset);
    let books = visible_books(state)?;
    let mut matched = Vec::<(Option<OffsetDateTime>, ReadingSessionSummary)>::new();

    for session in db::list_sessions(state)? {
        if session.duration_seconds <= 0 {
            continue;
        }
        if let Some(book_id) = input.book_id.as_deref() {
            if session.book_id != book_id {
                continue;
            }
        }
        let Some(book) = books.get(&session.book_id) else {
            continue;
        };
        let parsed_start = db::parse_stored_time(&session.started_at);
        let parsed_end = db::parse_stored_time(&session.ended_at);
        if from.is_some() || to.is_some() {
            let (Some(start), Some(end)) = (parsed_start, parsed_end) else {
                continue;
            };
            if from.is_some_and(|f| end <= f) || to.is_some_and(|t| start >= t) {
                continue;
            }
        }
        let started_at = parsed_start
            .map(|t| format_rfc3339(t, offset_tz))
            .unwrap_or(session.started_at);
        let ended_at = parsed_end
            .map(|t| format_rfc3339(t, offset_tz))
            .unwrap_or(session.ended_at);
        matched.push((
            parsed_start,
            ReadingSessionSummary {
                id: session.id,
                book_id: session.book_id,
                book_title: book.title.clone(),
                started_at,
                ended_at,
                duration_seconds: session.duration_seconds,
            },
        ));
    }

    matched.sort_unstable_by(|(a_time, a), (b_time, b)| {
        b_time.cmp(a_time).then_with(|| a.id.cmp(&b.id))
    });
    let limit = input.limit.unwrap_or(50);
    let (paged, next_offset) = page(
        matched.into_iter().map(|(_, item)| item),
        input.offset,
        Some(limit),
    )?;
    Ok(ReadingSessionsOutput {
        sessions: paged,
        next_offset,
    })
}
