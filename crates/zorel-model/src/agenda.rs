// Agenda (spec 031): where an item sits on the calendar grid, which meeting the strip shows and how the arrows step
// through them, and the small readings the meeting modals need (a link's name, the typed people, the times offered).
// Pure: no GPUI, tested here. The server's items (GET /api/agenda) are the only input.
use jiff::civil::Date;

use crate::{
    format,
    types::{AgendaItem, AgendaItemKind},
};

pub const DAY_MS: f64 = 86_400_000.;
/// The shortest a block is drawn, in minutes (a 5-minute call still has to be readable and pressable).
pub const MIN_SPAN: f64 = 30.;
/// The time pickers' step, in minutes.
pub const STEP: u32 = 15;

/// What the grid shows: one day (Hoje) or the week (kept in Prefs).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Span {
    Day,
    #[default]
    Week,
}

impl Span {
    pub fn days(self) -> usize {
        match self {
            Span::Day => 1,
            Span::Week => 7,
        }
    }
}

/// The first midnight shown: `offset` spans from now (a week starts on Monday).
pub fn window_start(span: Span, offset: i64, now: f64) -> f64 {
    match span {
        Span::Week => format::week_start(now, offset),
        Span::Day => format::today_at(now, 0.) + offset as f64 * DAY_MS,
    }
}

/// Where an item sits: its day (0 = the first shown), the minutes after midnight it starts and how many it covers.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Placed {
    pub day: i64,
    pub minutes: f64,
    pub span: f64,
}

/// The item's place among `days` days from `from`; none when it starts outside them. A block is at least `MIN_SPAN`
/// long and ends with its day (one that runs past midnight is cut there).
pub fn place(item: &AgendaItem, from: f64, days: usize) -> Option<Placed> {
    let day = ((item.start - from) / DAY_MS).floor() as i64;
    if !(0..days as i64).contains(&day) {
        return None;
    }
    let minutes = format::minutes_of(item.start);
    let span = ((item.end - item.start) / 60_000.)
        .max(MIN_SPAN)
        .min(24. * 60. - minutes);
    Some(Placed { day, minutes, span })
}

/// Blocks that overlap cascade, like a calendar: each takes the first lane free among the earlier ones it overlaps.
/// `spans`: (start, end) of each block in the same unit; the answer is each block's lane, in the same order.
pub fn lanes(spans: &[(f64, f64)]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..spans.len()).collect();
    order.sort_by(|a, b| spans[*a].0.total_cmp(&spans[*b].0));
    let mut out = vec![0; spans.len()];
    for (k, &i) in order.iter().enumerate() {
        let busy: Vec<usize> = order[..k]
            .iter()
            .filter(|&&j| spans[j].1 > spans[i].0)
            .map(|&j| out[j])
            .collect();
        out[i] = (0..).find(|l| !busy.contains(l)).unwrap_or(0);
    }
    out
}

/// The meetings among the items, earliest first.
pub fn meetings(items: &[AgendaItem]) -> Vec<AgendaItem> {
    let mut out: Vec<AgendaItem> = items
        .iter()
        .filter(|i| i.kind == AgendaItemKind::Meeting)
        .cloned()
        .collect();
    out.sort_by(|a, b| a.start.total_cmp(&b.start));
    out
}

/// The meeting the strip opens on: the first that has not ended; when all have, the last. None with no meetings.
pub fn current(meetings: &[AgendaItem], now: f64) -> Option<usize> {
    meetings
        .iter()
        .position(|m| m.end > now)
        .or_else(|| meetings.len().checked_sub(1))
}

/// The arrows: `at` moved by `delta` meetings, kept inside the list.
pub fn step(at: usize, len: usize, delta: i32) -> usize {
    (at as i64 + i64::from(delta)).clamp(0, len.saturating_sub(1) as i64) as usize
}

/// How far a meeting is from now, as the strip words it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Until {
    /// It has started and not ended.
    Now,
    /// It starts within a day: the milliseconds left.
    In(f64),
    /// Later than a day, or over: said by its day.
    On,
}

pub fn until(item: &AgendaItem, now: f64) -> Until {
    match (item.start <= now, item.end > now) {
        (true, true) => Until::Now,
        (false, _) if item.start - now < DAY_MS => Until::In(item.start - now),
        _ => Until::On,
    }
}

/// A call link's name: the well-known services by name, any other by its host.
pub fn link_name(link: &str) -> String {
    const KNOWN: [(&str, &str); 4] = [
        ("meet.google.com", "Google Meet"),
        ("zoom.us", "Zoom"),
        ("teams.microsoft.com", "Microsoft Teams"),
        ("teams.live.com", "Microsoft Teams"),
    ];
    let rest = link.split_once("://").map_or(link, |(_, r)| r);
    let host = rest.split(['/', '?', '#']).next().unwrap_or(rest);
    let host = host.strip_prefix("www.").unwrap_or(host);
    KNOWN
        .iter()
        .find(|(h, _)| host == *h || host.ends_with(&format!(".{h}")))
        .map_or_else(|| host.to_string(), |(_, name)| (*name).to_string())
}

/// What the link opens: a bare address gets https, as a browser's address bar does.
pub fn link_url(link: &str) -> String {
    if link.contains("://") {
        link.to_string()
    } else {
        format!("https://{link}")
    }
}

/// An invitee's answer worth saying (`declined`, `tentative`); the usual ones say nothing.
pub fn answer_key(answer: &str) -> Option<&'static str> {
    match answer {
        "declined" => Some("declined"),
        "tentative" => Some("tentative"),
        _ => None,
    }
}

/// The e-mail addresses typed in the people field: split at commas, semicolons and spaces, no repeats.
pub fn people_of(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in text
        .split([',', ';', ' ', '\n'])
        .map(str::trim)
        .filter(|w| !w.is_empty())
    {
        if !out.iter().any(|o| o.eq_ignore_ascii_case(word)) {
            out.push(word.to_string());
        }
    }
    out
}

/// The times a picker offers: every `STEP` minutes, plus `current` when it is not on the step (a meeting that begins at 10:10).
pub fn time_options(current: Option<u32>) -> Vec<u32> {
    let mut out: Vec<u32> = (0..24 * 60).step_by(STEP as usize).collect();
    if let Some(c) = current.filter(|c| *c < 24 * 60 && !out.contains(c)) {
        out.push(c);
        out.sort_unstable();
    }
    out
}

/// The instant `minutes` after midnight on `day`, local time; none when the clock skips it.
pub fn at(day: Date, minutes: u32) -> Option<f64> {
    format::earliest(day.at((minutes / 60) as i8, (minutes % 60) as i8, 0, 0)).map(|t| t.as_millisecond() as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn item(kind: &str, start: f64, end: f64) -> AgendaItem {
        serde_json::from_value(
            json!({ "id": format!("{kind}{start}"), "kind": kind, "title": "T", "start": start, "end": end }),
        )
        .expect("an item")
    }

    /// Monday 00:00 of this week and the minutes a time of day is read at there.
    fn monday() -> f64 {
        format::week_start(format::now_ms(), 0)
    }

    #[test]
    fn an_item_lands_on_its_day_with_its_length() {
        let from = monday();
        // Wednesday around noon, 45 minutes (noon stays on its day through any time change).
        let start = from + 2. * DAY_MS + 12. * 3_600_000.;
        let p = place(&item("meeting", start, start + 45. * 60_000.), from, 7).expect("inside the week");
        assert_eq!((p.day, p.span), (2, 45.));
        assert_eq!(p.minutes, format::minutes_of(start));
    }

    #[test]
    fn a_short_item_gets_the_minimum_and_one_outside_the_days_none() {
        let from = monday();
        let start = from + 12. * 3_600_000.;
        assert_eq!(
            place(&item("routine", start, start), from, 7).map(|p| p.span),
            Some(MIN_SPAN)
        );
        assert_eq!(
            place(&item("meeting", from - 1., from + 1.), from, 7),
            None,
            "before the first day"
        );
        assert_eq!(
            place(&item("meeting", from + 7. * DAY_MS, from + 8. * DAY_MS), from, 7),
            None
        );
        // Hoje: one day, so the second day is outside it.
        assert_eq!(
            place(
                &item("meeting", from + DAY_MS + 3_600_000., from + DAY_MS + 7_200_000.),
                from,
                1
            ),
            None
        );
    }

    #[test]
    fn a_block_that_runs_past_midnight_ends_with_its_day() {
        let from = monday();
        let start = from + 22. * 3_600_000.;
        let p = place(&item("meeting", start, start + 6. * 3_600_000.), from, 7).expect("placed");
        assert_eq!(p.span, 24. * 60. - p.minutes);
    }

    #[test]
    fn the_strip_opens_on_the_next_meeting_and_the_arrows_stay_inside_the_list() {
        let now = 1_000_000_000_000.;
        let hour = 3_600_000.;
        let all = vec![
            item("routine", now + 0.5 * hour, now + hour),
            item("meeting", now + 3. * hour, now + 4. * hour),
            item("meeting", now - 2. * hour, now - hour),
            item("meeting", now - 0.5 * hour, now + 0.5 * hour),
        ];
        let ms = meetings(&all);
        assert_eq!(ms.len(), 3, "routines are not meetings");
        assert!(ms.windows(2).all(|w| w[0].start <= w[1].start), "earliest first");
        // The one running now is the first that has not ended.
        assert_eq!(current(&ms, now), Some(1));
        assert_eq!(current(&ms, now + 10. * hour), Some(2), "all over: the last");
        assert_eq!(current(&[], now), None);
        assert_eq!(
            (step(1, 3, 1), step(2, 3, 1), step(0, 3, -1), step(1, 3, -1)),
            (2, 2, 0, 0)
        );
        assert_eq!(step(0, 0, 1), 0);
    }

    #[test]
    fn overlapping_blocks_cascade_and_apart_ones_start_over() {
        // 09:00-10:00, 09:30-10:30, 09:45-10:00, 12:00-13:00 (minutes after midnight, given out of order).
        let l = lanes(&[(570., 630.), (540., 600.), (12. * 60., 13. * 60.), (585., 600.)]);
        assert_eq!(l, [1, 0, 0, 2]);
    }

    #[test]
    fn until_says_now_soon_or_by_day() {
        let now = 1_000_000_000_000.;
        let m = |a: f64, b: f64| item("meeting", now + a, now + b);
        assert_eq!(until(&m(-1., 1.), now), Until::Now);
        assert_eq!(until(&m(1_800_000., 2_000_000.), now), Until::In(1_800_000.));
        assert_eq!(until(&m(2. * DAY_MS, 2. * DAY_MS + 1.), now), Until::On);
        assert_eq!(until(&m(-2000., -1000.), now), Until::On, "over");
    }

    #[test]
    fn a_link_is_named_by_its_service_or_its_host() {
        assert_eq!(link_name("https://meet.google.com/xpa-qmtz-kfd"), "Google Meet");
        assert_eq!(link_name("https://us02web.zoom.us/j/123?pwd=x"), "Zoom");
        assert_eq!(link_name("https://www.example.com/room"), "example.com");
        assert_eq!(link_name("meet.google.com/abc"), "Google Meet");
        assert_eq!(link_url("meet.google.com/abc"), "https://meet.google.com/abc");
        assert_eq!(link_url("https://a.b/c"), "https://a.b/c");
    }

    #[test]
    fn typed_people_split_on_separators_without_repeats() {
        assert_eq!(
            people_of("rui@x.com, ana@x.com;RUI@x.com  mb@x.com\n"),
            ["rui@x.com", "ana@x.com", "mb@x.com"]
        );
        assert!(people_of("  , ").is_empty());
    }

    #[test]
    fn the_time_picker_offers_the_step_and_keeps_an_off_step_time() {
        assert_eq!(time_options(None).len(), 96);
        let with = time_options(Some(10 * 60 + 10));
        assert_eq!(with.len(), 97);
        assert!(with.windows(2).all(|w| w[0] < w[1]));
        assert_eq!(time_options(Some(600)).len(), 96, "on the step: nothing added");
    }
}
