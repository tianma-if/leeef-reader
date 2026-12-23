use std::sync::OnceLock;

use regex::Regex;

const MAX_TXT_CHAPTER_CHARS: usize = 40_000;

static LEADING_DECORATION_RE: OnceLock<Regex> = OnceLock::new();
static LEADING_NUMBER_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
static STRONG_ZH_RE: OnceLock<Regex> = OnceLock::new();
static WEAK_ZH_RE: OnceLock<Regex> = OnceLock::new();
static SPECIAL_ZH_RE: OnceLock<Regex> = OnceLock::new();
static EN_HEADING_RE: OnceLock<Regex> = OnceLock::new();
static EN_INTERNAL_SENTENCE_RE: OnceLock<Regex> = OnceLock::new();

pub(super) fn is_txt_chapter_heading(raw: &str) -> bool {
    let line = raw.trim();
    if line.is_empty() {
        return false;
    }
    let char_len = line.chars().count();
    if char_len > 70 {
        return false;
    }
    if line.contains(['。', '“', '”', '"', ';', '；']) {
        return false;
    }
    if line.ends_with(',') || line.ends_with('，') {
        return false;
    }

    let terminators = line
        .chars()
        .filter(|ch| matches!(ch, '！' | '？' | '!' | '?'))
        .count();
    if terminators >= 3 {
        return false;
    }

    let deco_re = LEADING_DECORATION_RE
        .get_or_init(|| Regex::new(r"^(?:[#*•·\-—=]+\s*)?(?:[【\[]\s*)?").expect("deco regex"));
    let num_re = LEADING_NUMBER_PREFIX_RE.get_or_init(|| {
        Regex::new(r"^(?:[1-9]\d{0,5}|0\d{1,5})\s*(?:[.、．)\]]\s*|\s+)").expect("num prefix regex")
    });

    let after_deco = deco_re.replace(line, "");
    let after_deco = after_deco.trim();
    let core = num_re.replace(after_deco, "");
    let core = core.trim();
    if core.is_empty() {
        return false;
    }

    let strong_re = STRONG_ZH_RE.get_or_init(|| {
        Regex::new(r"^第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*([章节卷回])(.*)$")
            .expect("strong zh regex")
    });
    if let Some(caps) = strong_re.captures(core) {
        if char_len > 65 || (char_len > 35 && terminators >= 2) {
            return false;
        }
        let unit = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let rest = caps.get(2).map(|m| m.as_str()).unwrap_or("");
        if unit == "回" {
            if let Some(first) = rest.chars().next() {
                if matches!(
                    first,
                    '合' | '事' | '头' | '来' | '去' | '到' | '答' | '复' | '顾' | '避' | '报'
                        | '音' | '忆' | '的' | '了'
                ) {
                    return false;
                }
            }
        }
        return true;
    }

    let en_re = EN_HEADING_RE.get_or_init(|| {
        Regex::new(concat!(
            r"(?i)^(?:",
            r"(?:chapter|part|book|section|volume|vol\.?|act)\s+",
            r"(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)",
            r"|(?:prologue|epilogue|preface|introduction|afterword|foreword)",
            r")(?:$|[\s:.\-—–].*)$"
        ))
        .expect("en heading regex")
    });
    if en_re.is_match(core) {
        if char_len > 65 {
            return false;
        }
        let internal_sentence = EN_INTERNAL_SENTENCE_RE
            .get_or_init(|| Regex::new(r"[.!?]\s+[A-Z]").expect("en sentence regex"));
        return !internal_sentence.is_match(core);
    }

    let weak_re = WEAK_ZH_RE.get_or_init(|| {
        Regex::new(r"^第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*[部篇集话幕](?:$|[\s：:、·.\-—（(【\[《】\]])")
            .expect("weak zh regex")
    });
    let special_re = SPECIAL_ZH_RE.get_or_init(|| {
        Regex::new(concat!(
            r"^(?:序章|序言|前言|引言|楔子|引子|后记|後記|尾声|尾聲|终章|終章|大结局|大結局|完本感言|全书完|全書完|番外|",
            r"卷\s*[零〇一二三四五六七八九十百千万两0-9]+|[上中下前后端终]卷)",
            r"(?:$|[\s：:、·.\-—（(【\[《】\]0-9零〇一二三四五六七八九十百千万两])"
        ))
        .expect("special zh regex")
    });

    if weak_re.is_match(core) || special_re.is_match(core) {
        return char_len <= 40 && !line.contains([',', '，']) && terminators < 2;
    }

    false
}

pub(super) fn split_oversized_section(title: &str, body: &str) -> Vec<(String, String)> {
    if body.chars().count() <= MAX_TXT_CHAPTER_CHARS {
        return vec![(title.to_owned(), body.to_owned())];
    }
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut current_chars = 0usize;

    for line in body.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let line_chars = trimmed.chars().count();
        if current_chars > 0 && current_chars + 1 + line_chars > MAX_TXT_CHAPTER_CHARS {
            parts.push(std::mem::take(&mut current));
            current_chars = 0;
        }
        if !current.is_empty() {
            current.push('\n');
            current_chars += 1;
        }
        current.push_str(trimmed);
        current_chars += line_chars;
    }
    if !current.is_empty() {
        parts.push(current);
    }
    if parts.len() <= 1 {
        return vec![(title.to_owned(), body.to_owned())];
    }
    parts
        .into_iter()
        .enumerate()
        .map(|(idx, text)| {
            let part_title = if idx == 0 {
                title.to_owned()
            } else {
                format!("{title} ({})", idx + 1)
            };
            (part_title, text)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_numbered_prefix_chapters_and_rejects_prose() {
        assert!(is_txt_chapter_heading("1.第1章真实恐怖电影"));
        assert!(is_txt_chapter_heading("1946.第1940章大结局（下）"));
        assert!(is_txt_chapter_heading("1948.完本感言"));
        assert!(is_txt_chapter_heading("863.第863章夜王侯爵，宿命决战！"));
        assert!(is_txt_chapter_heading("Chapter 12: Into the Dark"));

        assert!(!is_txt_chapter_heading(
            "第四部恐怖片！也熬过来了！而且，鬼差的技能还多了一个鬼枷！对叶想来说，他已经有着越来越强的保命手段。"
        ));
        assert!(!is_txt_chapter_heading(
            "第一部电影的结局，大家终于可以确定，这个梦魇诅咒，一共有九层。而第九层梦境，就是所有人的葬身之地。"
        ));
        assert!(!is_txt_chapter_heading("第一回合……叶想和侯爵，不分上下！"));
        assert!(!is_txt_chapter_heading("0.1秒？0.01秒？0.001秒？"));
    }

    #[test]
    fn splits_oversized_sections_within_char_budget() {
        let big = (0..2000)
            .map(|i| format!("这是第{i}段测试正文内容，用于验证超长章节会被安全拆分。"))
            .collect::<Vec<_>>()
            .join("\n");
        let parts = split_oversized_section("第一章", &big);
        assert!(parts.len() >= 2);
        assert_eq!(parts[0].0, "第一章");
        assert_eq!(parts[1].0, "第一章 (2)");
    }
}
