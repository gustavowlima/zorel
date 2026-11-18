// The month grid a date picker draws (parity 5.17): one month's days in weeks, Monday first, as the calendar on screen
// lays them out. Pure: the caller passes today's day, so nothing here reads the clock. The span rules of a day-range field
// (ui/date_range.rs) live here too: picking its two ends, the quick spans, typed days in the locale's order, the bounds.
use jiff::{Span, Timestamp, civil::Date, tz::TimeZone};

use crate::format::{self, Lang};

/// One week of the grid: seven days from Monday; `None` where the day falls outside the month.
pub type Week = [Option<Date>; 7];

/// The first day of the month `day` falls in.
pub fn month_start(day: Date) -> Date {
    day.first_of_month()
}

/// The first day of the month `months` away from the one `start` falls in (back when negative).
pub fn shift_month(start: Date, months: i32) -> Date {
    start.checked_add(Span::new().months(months)).map_or(start, month_start)
}

/// The weeks of the month `start` falls in, the rows of the grid.
pub fn weeks(start: Date) -> Vec<Week> {
    let first = month_start(start);
    let mut cells: Vec<Option<Date>> = vec![None; first.weekday().to_monday_zero_offset() as usize];
    cells.extend(
        first
            .series(Span::new().days(1))
            .take_while(|d| d.month() == first.month())
            .map(Some),
    );
    cells.resize(cells.len().div_ceil(7) * 7, None);
    cells.chunks(7).map(|week| std::array::from_fn(|i| week[i])).collect()
}

/// The day as the routine keeps it ("2026-12-24").
pub fn key(day: Date) -> String {
    day.to_string()
}

/// The day a key names; None for any other text.
pub fn parse_key(key: &str) -> Option<Date> {
    Date::strptime("%Y-%m-%d", key).ok()
}

/// Today, the local day of `now` (epoch ms). An instant the clock cannot read is the earliest day, so nothing is
/// refused by mistake.
pub fn today(now: f64) -> Date {
    Timestamp::from_millisecond(now as i64).map_or(Date::MIN, |at| at.to_zoned_datetime(TimeZone::system()).date())
}

/// The day at noon, local time (epoch ms): what a day's name is read from, whatever the clock does at midnight.
pub fn at_noon(day: Date) -> f64 {
    format::earliest(day.at(12, 0, 0, 0)).map_or(0., |noon| noon.as_millisecond() as f64)
}

/// Whether `day` lies within the bounds (either may be open).
pub fn within(day: Date, min: Option<Date>, max: Option<Date>) -> bool {
    min.is_none_or(|min| day >= min) && max.is_none_or(|max| day <= max)
}

/// The nearest day to `day` within the bounds.
pub fn clamp(day: Date, min: Option<Date>, max: Option<Date>) -> Date {
    let day = min.map_or(day, |min| day.max(min));
    max.map_or(day, |max| day.min(max))
}

/// Two days as a span: the earlier first.
pub fn ordered(a: Date, b: Date) -> (Date, Date) {
    if a <= b { (a, b) } else { (b, a) }
}

/// A span being chosen: its first pick, then its second. Either may still be open.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Draft {
    pub start: Option<Date>,
    pub end: Option<Date>,
}

impl Draft {
    /// A span already chosen.
    pub fn of(span: Option<(Date, Date)>) -> Self {
        Self {
            start: span.map(|s| s.0),
            end: span.map(|s| s.1),
        }
    }

    /// A pick on the grid: with no start, or a whole span, it starts a new span; with a start only, it ends it (the
    /// earlier day becomes the start).
    pub fn pick(self, day: Date) -> Self {
        match (self.start, self.end) {
            (Some(start), None) => {
                let (start, end) = ordered(start, day);
                Self {
                    start: Some(start),
                    end: Some(end),
                }
            }
            _ => Self {
                start: Some(day),
                end: None,
            },
        }
    }

    /// The whole span, earlier day first; None while an end is open.
    pub fn complete(self) -> Option<(Date, Date)> {
        Some(ordered(self.start?, self.end?))
    }

    /// The span to draw: the whole one, or, while only the start is set, from it to the day under the pointer.
    pub fn shown(self, probe: Option<Date>) -> Option<(Date, Date)> {
        self.complete()
            .or_else(|| Some(ordered(self.start?, probe.or(self.start)?)))
    }
}

/// The quick spans a day-range field offers.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Preset {
    Today,
    Last7,
    Last30,
    ThisMonth,
}

impl Preset {
    pub const ALL: [Preset; 4] = [Preset::Today, Preset::Last7, Preset::Last30, Preset::ThisMonth];

    /// Its catalog key under `dateRange.presets`.
    pub fn key(self) -> &'static str {
        match self {
            Preset::Today => "today",
            Preset::Last7 => "last7",
            Preset::Last30 => "last30",
            Preset::ThisMonth => "thisMonth",
        }
    }

    /// The span it names, counted back from `today` (the person's own day) and ending on it.
    pub fn span(self, today: Date) -> (Date, Date) {
        let back = |days: i64| today.checked_sub(Span::new().days(days)).unwrap_or(today);
        let start = match self {
            Preset::Today => today,
            Preset::Last7 => back(6),
            Preset::Last30 => back(29),
            Preset::ThisMonth => month_start(today),
        };
        (start, today)
    }
}

/// A span kept within the bounds: each end is moved to the nearest day allowed.
pub fn clamp_span(span: (Date, Date), min: Option<Date>, max: Option<Date>) -> (Date, Date) {
    ordered(clamp(span.0, min, max), clamp(span.1, min, max))
}

/// The order a person types a day in, the locale's: 16/11/2026 in pt-BR, 11/16/2026 in English.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DateOrder {
    DayFirst,
    MonthFirst,
}

impl DateOrder {
    pub fn of(lang: Lang) -> Self {
        match lang {
            Lang::En => DateOrder::MonthFirst,
            Lang::PtBr => DateOrder::DayFirst,
        }
    }
}

/// A day as it is typed in the locale's order, with slashes ("16/11/2026").
pub fn typed(day: Date, order: DateOrder) -> String {
    let (a, b) = match order {
        DateOrder::DayFirst => (day.day(), day.month()),
        DateOrder::MonthFirst => (day.month(), day.day()),
    };
    format!("{a:02}/{b:02}/{:04}", day.year())
}

/// The day a typed text names in the locale's order: three numbers, the year in four digits. None for anything else,
/// a day that does not exist (31/02) included.
pub fn parse_typed(text: &str, order: DateOrder) -> Option<Date> {
    let parts: Vec<&str> = text.trim().split(['/', '-', '.']).collect();
    let [a, b, y] = parts.as_slice() else {
        return None;
    };
    if y.len() != 4
        || [a, b, y]
            .iter()
            .any(|p| p.is_empty() || !p.bytes().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    let (a, b, y): (i8, i8, i16) = (a.parse().ok()?, b.parse().ok()?, y.parse().ok()?);
    let (day, month) = match order {
        DateOrder::DayFirst => (a, b),
        DateOrder::MonthFirst => (b, a),
    };
    Date::new(y, month, day).ok()
}

#[cfg(test)]
mod tests {
    use jiff::civil::{Date, date};

    use super::{
        DateOrder, Draft, Preset, clamp, clamp_span, key, month_start, ordered, parse_key, parse_typed, shift_month,
        typed, weeks, within,
    };

    fn day(y: i16, m: i8, d: i8) -> Date {
        date(y, m, d)
    }

    #[test]
    fn a_month_is_laid_out_in_weeks_from_monday() {
        // 1 December 2026 is a Tuesday: one blank cell before it, and the last week ends on a blank.
        let rows = weeks(day(2026, 12, 17));
        assert_eq!(rows.len(), 5);
        assert_eq!(rows[0][0], None);
        assert_eq!(rows[0][1], Some(day(2026, 12, 1)));
        assert_eq!(rows[4][3], Some(day(2026, 12, 31)));
        assert_eq!(rows[4][4], None);
        assert_eq!(rows.iter().flatten().flatten().count(), 31, "each day once");
    }

    #[test]
    fn a_month_that_starts_on_a_monday_has_no_blank_before_it() {
        // 1 June 2026 is a Monday.
        assert_eq!(weeks(day(2026, 6, 20))[0][0], Some(day(2026, 6, 1)));
    }

    #[test]
    fn the_month_moves_a_step_and_lands_on_its_first_day() {
        assert_eq!(shift_month(day(2026, 12, 9), 1), day(2027, 1, 1));
        assert_eq!(shift_month(day(2027, 1, 31), -1), day(2026, 12, 1));
        assert_eq!(
            shift_month(day(2026, 1, 31), 1),
            day(2026, 2, 1),
            "a shorter month takes its first day"
        );
        assert_eq!(month_start(day(2026, 3, 5)), day(2026, 3, 1));
    }

    #[test]
    fn a_day_is_kept_as_its_date_and_reads_back() {
        assert_eq!(key(day(2026, 3, 5)), "2026-03-05");
        assert_eq!(parse_key("2026-03-05"), Some(day(2026, 3, 5)));
        assert_eq!(parse_key("5/3/2026"), None);
    }

    #[test]
    fn the_first_pick_starts_a_span_and_the_second_ends_it_earlier_day_first() {
        let (a, b) = (day(2026, 11, 10), day(2026, 11, 16));
        let started = Draft::default().pick(b);
        assert_eq!(
            started,
            Draft {
                start: Some(b),
                end: None
            }
        );
        assert_eq!(started.complete(), None, "an open end is not a span yet");
        assert_eq!(
            started.pick(a).complete(),
            Some((a, b)),
            "a day before the start swaps them"
        );
        assert_eq!(Draft::default().pick(a).pick(b).complete(), Some((a, b)));
        assert_eq!(
            Draft::of(Some((a, b))).pick(b),
            Draft {
                start: Some(b),
                end: None
            },
            "a pick on a whole span starts a new one"
        );
        assert_eq!(
            Draft::default().pick(a).pick(a).complete(),
            Some((a, a)),
            "one day is a span"
        );
    }

    #[test]
    fn the_span_shown_follows_the_pointer_until_the_end_is_picked() {
        let (a, b, c) = (day(2026, 11, 10), day(2026, 11, 16), day(2026, 11, 5));
        let started = Draft::default().pick(a);
        assert_eq!(started.shown(Some(b)), Some((a, b)));
        assert_eq!(
            started.shown(Some(c)),
            Some((c, a)),
            "a day before the start previews backwards"
        );
        assert_eq!(started.shown(None), Some((a, a)));
        assert_eq!(
            started.pick(b).shown(Some(c)),
            Some((a, b)),
            "a whole span ignores the pointer"
        );
        assert_eq!(Draft::default().shown(Some(a)), None);
    }

    #[test]
    fn the_quick_spans_end_today_and_count_back_from_it() {
        let today = day(2026, 11, 17);
        assert_eq!(Preset::Today.span(today), (today, today));
        assert_eq!(
            Preset::Last7.span(today),
            (day(2026, 11, 11), today),
            "seven days, today included"
        );
        assert_eq!(Preset::Last30.span(today), (day(2026, 10, 19), today));
        assert_eq!(Preset::ThisMonth.span(today), (day(2026, 11, 1), today));
        assert_eq!(
            Preset::Last7.span(day(2026, 1, 3)).0,
            day(2025, 12, 28),
            "across a year"
        );
    }

    #[test]
    fn the_bounds_keep_days_and_spans_inside_them() {
        let (min, max) = (Some(day(2026, 11, 1)), Some(day(2026, 11, 17)));
        assert!(within(day(2026, 11, 17), min, max));
        assert!(!within(day(2026, 11, 18), min, max), "after the last day");
        assert!(!within(day(2026, 10, 31), min, max), "before the first day");
        assert!(within(day(1999, 1, 1), None, None), "open bounds take any day");
        assert_eq!(clamp(day(2026, 12, 25), min, max), day(2026, 11, 17));
        assert_eq!(clamp(day(2026, 10, 2), min, max), day(2026, 11, 1));
        assert_eq!(
            clamp_span((day(2026, 10, 19), day(2026, 11, 30)), min, max),
            (day(2026, 11, 1), day(2026, 11, 17))
        );
        assert_eq!(
            ordered(day(2026, 11, 9), day(2026, 11, 2)),
            (day(2026, 11, 2), day(2026, 11, 9))
        );
    }

    #[test]
    fn a_typed_day_is_read_in_the_locale_order_and_nothing_else_is_a_day() {
        let (pt, en) = (DateOrder::DayFirst, DateOrder::MonthFirst);
        assert_eq!(parse_typed("16/11/2026", pt), Some(day(2026, 11, 16)));
        assert_eq!(parse_typed("11/16/2026", en), Some(day(2026, 11, 16)));
        assert_eq!(
            parse_typed(" 1/2/2026 ", pt),
            Some(day(2026, 2, 1)),
            "one digit and spaces are fine"
        );
        assert_eq!(parse_typed("16/11/2026", en), None, "no month 16");
        assert_eq!(parse_typed("31/02/2026", pt), None, "no such day");
        assert_eq!(parse_typed("2222222222", pt), None, "digits alone are not a day");
        assert_eq!(parse_typed("22/22/2222", pt), None);
        assert_eq!(parse_typed("16/11/26", pt), None, "the year has four digits");
        assert_eq!(parse_typed("16/11/", pt), None, "half typed");
        assert_eq!(typed(day(2026, 3, 5), pt), "05/03/2026");
        assert_eq!(typed(day(2026, 3, 5), en), "03/05/2026");
        assert_eq!(
            parse_typed(&typed(day(2026, 3, 5), en), en),
            Some(day(2026, 3, 5)),
            "reads back"
        );
    }
}
