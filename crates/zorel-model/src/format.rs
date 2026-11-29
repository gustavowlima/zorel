// Numbers, ages, times and dates as the web shows them (packages/i18n formatAge / formatTime / formatDuration and the
// browser's Intl), per catalog language. Intl isn't available natively, so each language's forms are spelled here;
// the tests pin them to what Intl prints (checked with Bun on 2026-11-12).
use jiff::{
    Timestamp, ZonedDateTime,
    civil::{Date, DateTime},
    tz::{AmbiguousOffset, TimeZone},
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
/// Also the row in the month and weekday tables (`l as usize`).
pub enum Lang {
    En = 0,
    PtBr = 1,
}

pub fn lang() -> Lang {
    if rust_i18n::locale().starts_with("pt") {
        Lang::PtBr
    } else {
        Lang::En
    }
}

const MONTHS_SHORT: [[&str; 12]; 2] = [
    [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ],
    [
        "jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez.",
    ],
];
const MONTHS_LONG: [[&str; 12]; 2] = [
    [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ],
    [
        "janeiro",
        "fevereiro",
        "março",
        "abril",
        "maio",
        "junho",
        "julho",
        "agosto",
        "setembro",
        "outubro",
        "novembro",
        "dezembro",
    ],
];
const WEEKDAYS: [[&str; 7]; 2] = [
    [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ],
    [
        "segunda-feira",
        "terça-feira",
        "quarta-feira",
        "quinta-feira",
        "sexta-feira",
        "sábado",
        "domingo",
    ],
];

/// An instant (epoch ms) as this computer's clock shows it; now, for an instant jiff cannot hold.
fn local(ms: f64) -> ZonedDateTime {
    Timestamp::from_millisecond(ms as i64)
        .map(|at| at.to_zoned_datetime(TimeZone::system()))
        .unwrap_or_else(|_| ZonedDateTime::now())
}

pub fn now_ms() -> f64 {
    Timestamp::now().as_millisecond() as f64
}

/// A count with a narrow unit: 14s, 5m / 5min, 3d / 3 dias, 2w / 2 sem.
fn unit(l: Lang, u: char, n: i64) -> String {
    match (l, u) {
        (Lang::En, 's') => format!("{n}s"),
        (Lang::En, 'm') => format!("{n}m"),
        (Lang::En, 'h') => format!("{n}h"),
        (Lang::En, 'd') => format!("{n}d"),
        (Lang::En, _) => format!("{n}w"),
        (Lang::PtBr, 's') => format!("{n}s"),
        (Lang::PtBr, 'm') => format!("{n}min"),
        (Lang::PtBr, 'h') => format!("{n}h"),
        (Lang::PtBr, 'd') => format!("{n} {}", if n == 1 { "dia" } else { "dias" }),
        (Lang::PtBr, _) => format!("{n} sem."),
    }
}

const SANE_SINCE: f64 = 946_684_800_000.; // 2000-01-01: older is not a real timestamp here

/// Short age for lists: now, 5m, 2h, 3d, 2w; older than 8 weeks the date (Mar 4, or Mar 4, 2025).
pub fn age(at: f64, now: f64, l: Lang) -> String {
    if at.is_nan() || at < SANE_SINCE {
        return String::new();
    }
    let s = ((now - at) / 1000.).max(0.);
    match s {
        s if s < 60. => rust_i18n::t!("time.now").into_owned(),
        s if s < 3600. => unit(l, 'm', (s / 60.) as i64),
        s if s < 86_400. => unit(l, 'h', (s / 3600.) as i64),
        s if s < 86_400. * 14. => unit(l, 'd', (s / 86_400.) as i64),
        s if s < 86_400. * 56. => unit(l, 'w', (s / (86_400. * 7.)) as i64),
        _ if local(at).year() == local(now).year() => day_month(at, l),
        _ => date(at, l),
    }
}

pub fn day_month(at: f64, l: Lang) -> String {
    let d = local(at);
    let month = MONTHS_SHORT[l as usize][(d.month() - 1) as usize];
    match l {
        Lang::En => format!("{month} {}", d.day()),
        Lang::PtBr => format!("{} de {month}", d.day()),
    }
}

/// A medium date: Mar 4, 2025 / 4 de mar. de 2025.
pub fn date(at: f64, l: Lang) -> String {
    let d = local(at);
    match l {
        Lang::En => format!("{}, {}", day_month(at, l), d.year()),
        Lang::PtBr => format!("{} de {}", day_month(at, l), d.year()),
    }
}

pub fn clock(at: f64, l: Lang) -> String {
    let d = local(at);
    match l {
        Lang::En => {
            let h = d.hour();
            let h12 = if h % 12 == 0 { 12 } else { h % 12 };
            format!("{h12:02}:{:02} {}", d.minute(), if h < 12 { "AM" } else { "PM" })
        }
        Lang::PtBr => format!("{:02}:{:02}", d.hour(), d.minute()),
    }
}

/// 14:30 today; Mar 4 at 02:30 PM / 4 de mar., 14:30 on another day.
pub fn time(at: f64, now: f64, l: Lang) -> String {
    if local(at).date() == local(now).date() {
        return clock(at, l);
    }
    match l {
        Lang::En => format!("{} at {}", day_month(at, l), clock(at, l)),
        Lang::PtBr => format!("{}, {}", day_month(at, l), clock(at, l)),
    }
}

/// The greeting's date: Thursday, November 12 / quinta-feira, 12 de novembro.
pub fn weekday_date(at: f64, l: Lang) -> String {
    let d = local(at);
    let (weekday, month) = (
        WEEKDAYS[l as usize][d.weekday().to_monday_zero_offset() as usize],
        MONTHS_LONG[l as usize][(d.month() - 1) as usize],
    );
    match l {
        Lang::En => format!("{weekday}, {month} {}", d.day()),
        Lang::PtBr => format!("{weekday}, {} de {month}", d.day()),
    }
}

/// A month and its year, a calendar's heading: December 2026 / dezembro de 2026.
pub fn month_title(first: Date, l: Lang) -> String {
    let month = MONTHS_LONG[l as usize][(first.month() - 1) as usize];
    match l {
        Lang::En => format!("{month} {}", first.year()),
        Lang::PtBr => format!("{month} de {}", first.year()),
    }
}

/// A span of days, short (a day-range field's text): Nov 16 – Nov 22, 2026 / 16 nov – 22 nov 2026. The year is written
/// once when both ends share it; one day is that day alone.
pub fn day_span(start: Date, end: Date, l: Lang) -> String {
    let short = |d: Date| {
        let month = MONTHS_SHORT[l as usize][(d.month() - 1) as usize].trim_end_matches('.');
        match l {
            Lang::En => format!("{month} {}", d.day()),
            Lang::PtBr => format!("{} {month}", d.day()),
        }
    };
    let full = |d: Date| match l {
        Lang::En => format!("{}, {}", short(d), d.year()),
        Lang::PtBr => format!("{} {}", short(d), d.year()),
    };
    if start == end {
        full(start)
    } else if start.year() == end.year() {
        format!("{} – {}", short(start), full(end))
    } else {
        format!("{} – {}", full(start), full(end))
    }
}

/// A weekday's name as cron counts it (0 = Sunday): Monday / segunda-feira.
pub fn weekday_name(cron_day: u32) -> String {
    WEEKDAYS[lang() as usize][((cron_day + 6) % 7) as usize].to_string()
}

/// A weekday's short name as cron counts it (0 = Sunday): Mon / seg.
pub fn weekday_abbr(cron_day: u32) -> String {
    WEEKDAYS[lang() as usize][((cron_day + 6) % 7) as usize]
        .chars()
        .take(3)
        .collect()
}

/// A weekday's short name (Mon / seg) and the day of the month, for a calendar's column head.
pub fn weekday_short(at: f64) -> (String, u32) {
    let d = local(at);
    let name: String = WEEKDAYS[lang() as usize][d.weekday().to_monday_zero_offset() as usize]
        .chars()
        .take(3)
        .collect();
    (name, d.day() as u32)
}

/// The weekday of a timestamp, 0 = Monday.
pub fn weekday_index(at: f64) -> i64 {
    i64::from(local(at).weekday().to_monday_zero_offset())
}

/// Minutes after midnight as a 24-hour clock: 9:30 → "09:30".
pub fn hm(minutes: u32) -> String {
    format!("{:02}:{:02}", minutes / 60, minutes % 60)
}

/// A day's times every `step` minutes ("00:00", "00:15", …): what a time picker offers.
pub fn day_times(step: u32) -> impl Iterator<Item = String> {
    (0..24 * 60).step_by(step as usize).map(hm)
}

/// Minutes after local midnight.
pub fn minutes_of(at: f64) -> f64 {
    let d = local(at);
    f64::from(i32::from(d.hour()) * 60 + i32::from(d.minute()))
}

/// Monday 00:00 (local) of the week `offset` weeks from this one, in ms.
pub fn week_start(now: f64, offset: i64) -> f64 {
    let d = local(now);
    let back = i64::from(d.weekday().to_monday_zero_offset());
    today_at(now, 0.) + ((offset * 7 - back) as f64) * 86_400_000.
}

/// The local date of a timestamp as YYYY-MM-DD (the engine's `dayRanOn`).
pub fn day_key(at: f64) -> String {
    local(at).date().to_string()
}

/// The instant a civil time names in `tz`: the earlier one when the clock repeats it, None when the clock skips it.
/// The gap is checked first: jiff's `earlier()` would move a skipped time back by the gap instead of giving none.
pub fn earliest_in(at: DateTime, tz: &TimeZone) -> Option<Timestamp> {
    let zoned = tz.to_ambiguous_zoned_datetime(at);
    if matches!(zoned.offset(), AmbiguousOffset::Gap { .. }) {
        return None;
    }
    zoned.earlier().ok().map(|at| at.timestamp())
}

/// `earliest_in` on this computer's clock.
pub fn earliest(at: DateTime) -> Option<Timestamp> {
    earliest_in(at, &TimeZone::system())
}

/// Today's local midnight plus `minutes` (when the person's day starts), in ms.
pub fn today_at(now: f64, minutes: f64) -> f64 {
    let midnight = local(now).date().at(0, 0, 0, 0);
    let start = earliest(midnight).map_or(now, |at| at.as_millisecond() as f64);
    start + minutes * 60_000.
}

/// The hour of a timestamp in local time (the greeting's morning/afternoon/evening).
pub fn hour(at: f64) -> u32 {
    local(at).hour() as u32
}

/// A step's time in a trace (spec 035): tenths under ten seconds ("0,7s", "1,5s"), then as `duration`. Tested in
/// `step_duration_tests` below.
pub fn step_duration(ms: f64, l: Lang) -> String {
    if ms >= 9_950. {
        return duration(ms, l);
    }
    let tenths = format!("{:.1}s", ms / 1000.);
    if l == Lang::PtBr {
        tenths.replace('.', ",")
    } else {
        tenths
    }
}

/// 14s · 2m 10s · 1h 40m.
pub fn duration(ms: f64, l: Lang) -> String {
    let s = (ms / 1000.).round() as i64;
    if s < 60 {
        return unit(l, 's', s);
    }
    let m = s / 60;
    if m < 60 {
        return if s % 60 != 0 {
            format!("{} {}", unit(l, 'm', m), unit(l, 's', s % 60))
        } else {
            unit(l, 'm', m)
        };
    }
    let h = m / 60;
    if m % 60 != 0 {
        format!("{} {}", unit(l, 'h', h), unit(l, 'm', m % 60))
    } else {
        unit(l, 'h', h)
    }
}

/// 42% (the same in both catalog languages).
/// 512 B · 3.4 KB · 1.2 GB (decimal units, as the system's file sizes read).
pub fn bytes(n: f64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = n.max(0.);
    let mut i = 0;
    while v >= 1000. && i + 1 < UNITS.len() {
        v /= 1000.;
        i += 1;
    }
    match i {
        0 => format!("{v:.0} {}", UNITS[i]),
        _ if v >= 100. => format!("{v:.0} {}", UNITS[i]),
        _ => format!("{v:.1} {}", UNITS[i]),
    }
}

pub fn percent(ratio: f64) -> String {
    format!("{}%", (ratio * 100.).round() as i64)
}

/// "Ana, Rex, and Leo" / "Ana, Rex e Leo".
pub fn list(items: &[String], l: Lang) -> String {
    let and = match l {
        Lang::En => "and",
        Lang::PtBr => "e",
    };
    match items {
        [] => String::new(),
        [one] => one.clone(),
        [a, b] => format!("{a} {and} {b}"),
        [rest @ .., last] => match l {
            Lang::En => format!("{}, and {last}", rest.join(", ")),
            Lang::PtBr => format!("{} e {last}", rest.join(", ")),
        },
    }
}

#[cfg(test)]
mod tests {
    use jiff::{Timestamp, civil, tz::TimeZone};

    use super::{Lang, date, day_span, duration, earliest_in, list, month_title, unit, weekday_date};

    #[test]
    fn a_span_of_days_reads_short_with_its_year_once() {
        let (a, b) = (civil::date(2026, 11, 16), civil::date(2026, 11, 22));
        assert_eq!(day_span(a, b, Lang::PtBr), "16 nov – 22 nov 2026");
        assert_eq!(day_span(a, b, Lang::En), "Nov 16 – Nov 22, 2026");
        assert_eq!(day_span(a, a, Lang::PtBr), "16 nov 2026", "one day");
        let (c, d) = (civil::date(2025, 12, 28), civil::date(2026, 1, 3));
        assert_eq!(day_span(c, d, Lang::PtBr), "28 dez 2025 – 3 jan 2026", "across a year");
        assert_eq!(day_span(c, d, Lang::En), "Dec 28, 2025 – Jan 3, 2026");
    }

    #[test]
    fn a_month_heading_names_the_month_and_its_year() {
        let first = civil::date(2026, 12, 1);
        assert_eq!(month_title(first, Lang::En), "December 2026");
        assert_eq!(month_title(first, Lang::PtBr), "dezembro de 2026");
    }

    fn at(y: i16, m: i8, d: i8, h: i8, min: i8) -> f64 {
        super::earliest(civil::date(y, m, d).at(h, min, 0, 0))
            .expect("a local time")
            .as_millisecond() as f64
    }

    fn instant(rfc3339: &str) -> Option<Timestamp> {
        Some(rfc3339.parse().expect("an instant"))
    }

    #[test]
    fn match_intl() {
        assert_eq!([unit(Lang::En, 'm', 5), unit(Lang::PtBr, 'm', 5)], ["5m", "5min"]);
        assert_eq!(
            [
                unit(Lang::En, 'd', 3),
                unit(Lang::PtBr, 'd', 3),
                unit(Lang::PtBr, 'w', 2)
            ],
            ["3d", "3 dias", "2 sem."]
        );
        assert_eq!(date(at(2025, 3, 4, 9, 0), Lang::En), "Mar 4, 2025");
        assert_eq!(date(at(2025, 3, 4, 9, 0), Lang::PtBr), "4 de mar. de 2025");
        assert_eq!(weekday_date(at(2026, 11, 12, 9, 0), Lang::En), "Thursday, November 12");
        assert_eq!(
            weekday_date(at(2026, 11, 12, 9, 0), Lang::PtBr),
            "quinta-feira, 12 de novembro"
        );
        let three = ["Ana".to_string(), "Rex".to_string(), "Leo".to_string()];
        assert_eq!(
            [list(&three, Lang::En), list(&three, Lang::PtBr)],
            ["Ana, Rex, and Leo", "Ana, Rex e Leo"]
        );
        assert_eq!(duration(130_000., Lang::En), "2m 10s");
        assert_eq!(
            super::time(at(2026, 3, 4, 14, 30), at(2026, 3, 5, 9, 0), Lang::En),
            "Mar 4 at 02:30 PM"
        );
        assert_eq!(
            super::time(at(2026, 3, 4, 14, 30), at(2026, 3, 5, 9, 0), Lang::PtBr),
            "4 de mar., 14:30"
        );
    }

    /// Brazil's clocks jumped from 00:00 to 01:00 on 4 November 2018 and went back at midnight on 18 February 2018.
    #[test]
    fn a_skipped_local_time_has_no_instant_and_a_repeated_one_takes_the_earlier() {
        let sao_paulo = TimeZone::get("America/Sao_Paulo").expect("the zone");
        let skipped = civil::date(2018, 11, 4);
        assert_eq!(
            earliest_in(skipped.at(0, 0, 0, 0), &sao_paulo),
            None,
            "midnight never comes that day"
        );
        assert_eq!(earliest_in(skipped.at(0, 30, 0, 0), &sao_paulo), None);
        assert_eq!(
            earliest_in(skipped.at(1, 30, 0, 0), &sao_paulo),
            instant("2018-11-04T03:30:00Z")
        );
        assert_eq!(
            earliest_in(civil::date(2018, 2, 17).at(23, 30, 0, 0), &sao_paulo),
            instant("2018-02-18T01:30:00Z"),
            "the first 23:30 is still on summer time"
        );

        let lisbon = TimeZone::get("Europe/Lisbon").expect("the zone");
        // The clocks spring forward at 01:00 UTC on 29 March 2026, so 01:30 that day never comes.
        assert_eq!(earliest_in(civil::date(2026, 3, 29).at(1, 30, 0, 0), &lisbon), None);
        assert_eq!(
            earliest_in(civil::date(2026, 3, 29).at(2, 30, 0, 0), &lisbon),
            instant("2026-03-29T01:30:00Z")
        );
        // They fall back at 01:00 UTC on 25 October 2026: 01:30 comes twice, and the first is on summer time.
        assert_eq!(
            earliest_in(civil::date(2026, 10, 25).at(1, 30, 0, 0), &lisbon),
            instant("2026-10-25T00:30:00Z")
        );
    }
}

/// A number with the language's decimal mark (a comma in Portuguese).
fn mark(text: String) -> String {
    match lang() {
        Lang::PtBr => text.replace('.', ","),
        Lang::En => text,
    }
}

/// A count kept short: 950, 1.2k, 34k, 1.5M (Portuguese: 1,2k, 34k, 1,5 M).
pub fn compact(n: f64) -> String {
    let m = if lang() == Lang::PtBr { " M" } else { "M" };
    mark(match n {
        n if n >= 1_000_000. => format!("{:.1}", n / 1_000_000.).replace(".0", "") + m,
        n if n >= 10_000. => format!("{:.0}k", n / 1000.),
        n if n >= 1000. => format!("{:.1}k", n / 1000.).replace(".0k", "k"),
        n => format!("{n:.0}"),
    })
}

/// Money in dollars: cents below a dollar keep more digits ($0.0042), above it two (Portuguese: $ 0,0042, $ 1,50).
pub fn cost(usd: f64) -> String {
    let digits = if usd > 0. && usd < 0.01 { 4 } else { 2 };
    let sign = if lang() == Lang::PtBr { "$ " } else { "$" };
    mark(format!("{sign}{usd:.digits$}"))
}

#[cfg(test)]
mod compact_tests {
    #[test]
    fn counts_and_costs_read_short() {
        assert_eq!(super::compact(950.), "950");
        assert_eq!(super::compact(1200.), "1.2k");
        assert_eq!(super::compact(34_000.), "34k");
        assert_eq!(super::compact(1_500_000.), "1.5M");
        assert_eq!(super::cost(0.0042), "$0.0042");
        assert_eq!(super::cost(1.5), "$1.50");

        // Portuguese in the same test: the language is global, so two tests would race on it.
        rust_i18n::set_locale("pt-BR");
        assert_eq!(super::compact(1_500_000.), "1,5 M");
        assert_eq!(super::compact(1200.), "1,2k");
        assert_eq!(super::cost(41.93), "$ 41,93");
        assert_eq!(super::cost(0.0042), "$ 0,0042");
        rust_i18n::set_locale("en");
    }
}

#[cfg(test)]
mod step_duration_tests {
    use super::*;

    #[test]
    fn a_steps_time_keeps_tenths_under_ten_seconds() {
        assert_eq!(step_duration(700., Lang::PtBr), "0,7s");
        assert_eq!(step_duration(1_500., Lang::En), "1.5s");
        assert_eq!(step_duration(33_500., Lang::En), duration(33_500., Lang::En));
    }
}
