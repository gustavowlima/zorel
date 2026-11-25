// The Routines week's and schedule's rules (the web app's src/features/flow-schedule.ts, week-lanes.ts and routine-week.tsx):
// a weekly schedule as a cron pattern and back, a coming run dragged to another day or time (the routine's schedule
// moves with it), where a drop lands, the week's counts, what became of a run's telling, and whether a once time is
// already gone.
use jiff::civil::DateTime;
use zorel_wire::types::{RoutineRun, RoutineRunOutcome, RoutineRunState};

use crate::format;

/// Minutes a drag moves by (the web's SNAP).
pub const SNAP: u32 = 15;
/// The latest minute a drag lands on: 23:00 (the web keeps a drop inside the shown hours).
const LAST_MINUTE: u32 = 23 * 60;

/// A weekly schedule a person reads at a glance: "0 9 * * 1-5" → (days 1..=5, 9, 0). None for anything a time on some
/// days can't say (every hour, a day of the month): the cron itself shows then.
pub fn weekly(cron: &str) -> Option<(Vec<u32>, u32, u32)> {
    let parts: Vec<&str> = cron.split_whitespace().collect();
    let [m, h, "*", "*", days] = parts.as_slice() else {
        return None;
    };
    let (m, h) = (
        m.parse::<u32>().ok().filter(|m| *m < 60)?,
        h.parse::<u32>().ok().filter(|h| *h < 24)?,
    );
    let mut out = Vec::new();
    for part in days.split(',') {
        match part.split_once('-') {
            _ if part == "*" => out.extend(0..7),
            Some((a, b)) => out.extend(a.parse::<u32>().ok()?..=b.parse::<u32>().ok()?),
            None => out.push(part.parse::<u32>().ok()?),
        }
    }
    let mut days: Vec<u32> = out.into_iter().map(|d| d % 7).collect();
    days.sort_unstable();
    days.dedup();
    Some((days, h, m))
}

/// The cron of a time on some days (cron counts Sunday as 0; every day is "*").
pub fn weekly_cron(days: &[u32], h: u32, m: u32) -> String {
    let list = if days.len() == 7 {
        "*".to_string()
    } else {
        days.iter().map(u32::to_string).collect::<Vec<_>>().join(",")
    };
    format!("{m} {h} * * {list}")
}

/// A coming run dragged to another day and time: the routine's schedule moves with it. A time on one weekday takes the
/// drop's weekday; a time on a set of days ("*", "1-5", "1,3") keeps its days and only the time moves. Anything else
/// (every hour, a day of the month, a step) doesn't move: None.
pub fn move_cron(cron: &str, weekday: u32, minutes: u32) -> Option<String> {
    let fields: Vec<&str> = cron.split_whitespace().collect();
    let [m, h, "*", "*", days] = fields.as_slice() else {
        return None;
    };
    if !two_digits(m) || !two_digits(h) {
        return None;
    }
    let days = if *days == "*" {
        "*".to_string()
    } else if day_digit(days) {
        (weekday % 7).to_string()
    } else if day_list(days) {
        (*days).to_string()
    } else {
        return None;
    };
    Some(format!("{} {} * * {days}", minutes % 60, minutes / 60))
}

/// One or two ASCII digits (the web's \d{1,2}).
fn two_digits(s: &str) -> bool {
    !s.is_empty() && s.len() <= 2 && s.bytes().all(|b| b.is_ascii_digit())
}

/// One weekday, as cron counts it (0 to 7, where 7 is Sunday too).
fn day_digit(s: &str) -> bool {
    s.len() == 1 && (b'0'..=b'7').contains(&s.as_bytes()[0])
}

/// Days joined by "," or "-" (ranges), each a weekday as cron counts it: "1-5", "1,3", "0,6".
fn day_list(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty()
        && b.len() % 2 == 1
        && b.iter().enumerate().all(|(i, c)| {
            if i % 2 == 0 {
                (b'0'..=b'7').contains(c)
            } else {
                *c == b'-' || *c == b','
            }
        })
}

/// Where a drag lands: whole days sideways, kept inside the week (Monday 0 to Sunday 6), and SNAP minutes up or down,
/// kept inside the shown hours. The distances are what the drag moved (in days and in minutes); halves round up, as
/// the web's Math.round does.
pub fn landing(day: i64, minutes: u32, dx_days: f64, dy_minutes: f64) -> (i64, u32) {
    let day = (day + round(dx_days) as i64).clamp(0, 6);
    let snapped = round(dy_minutes / f64::from(SNAP)) as i64 * i64::from(SNAP);
    let minutes = (i64::from(minutes) + snapped).clamp(0, i64::from(LAST_MINUTE)) as u32;
    (day, minutes)
}

fn round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The week's counts above the grid: the runs that finished, those told, and those that need the person and are not
/// read yet.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WeekCounts {
    pub done: usize,
    pub told: usize,
    pub needs: usize,
}

pub fn week_counts(runs: &[RoutineRun]) -> WeekCounts {
    let mut counts = WeekCounts::default();
    for run in runs.iter().filter(|r| matches!(r.state, RoutineRunState::Done)) {
        counts.done += 1;
        if run.delivered_at.is_some() {
            counts.told += 1;
        }
        if matches!(run.outcome, Some(RoutineRunOutcome::Needs)) && run.read_at.is_none() {
            counts.needs += 1;
        }
    }
    counts
}

/// What became of the telling of a run (the web's toldOf): refused by the destination, a note from the delivery, held
/// for the brief, told, or nothing told.
#[derive(Clone, Debug, PartialEq)]
pub enum Told {
    Refused,
    Note(String),
    Held,
    Told,
    Nothing,
}

pub fn told_of(run: &RoutineRun) -> Told {
    match run.delivery_note.as_deref() {
        Some("refused") => Told::Refused,
        Some(note) if !note.is_empty() => Told::Note(note.to_string()),
        _ if run.held => Told::Held,
        _ if run.delivered_at.is_some() => Told::Told,
        _ => Told::Nothing,
    }
}

/// Whether a once time, on a local date ("YYYY-MM-DD") and a clock time ("HH:MM"), is gone at `now` (epoch ms). A time
/// that doesn't read is not gone: the checklist asks for it instead.
pub fn once_passed(date: &str, time: &str, now: f64) -> bool {
    DateTime::strptime("%Y-%m-%d %H:%M", format!("{date} {time}"))
        .ok()
        .and_then(format::earliest)
        .is_some_and(|at| at.as_millisecond() as f64 <= now)
}

#[cfg(test)]
mod tests {
    use super::{Told, WeekCounts, landing, move_cron, once_passed, told_of, week_counts, weekly, weekly_cron};
    use jiff::civil;
    use zorel_wire::types::RoutineRun;

    fn run(extra: serde_json::Value) -> RoutineRun {
        // The generated type wants every field present, the optional ones as null.
        let mut base = serde_json::json!({
            "id": "r1", "routineId": "rt", "trigger": "schedule", "state": "done", "summary": "",
            "triageTokens": 0, "held": false, "createdAt": 1.0, "label": null, "outcome": null,
            "turnId": null, "messageId": null, "cost": null, "deliveredAt": null, "deliveryNote": null,
            "readAt": null, "startedAt": null, "endedAt": null, "chatId": null, "version": null, "report": null
        });
        for (k, v) in extra.as_object().expect("an object") {
            base[k] = v.clone();
        }
        serde_json::from_value(base).expect("a run")
    }

    #[test]
    fn a_time_on_some_days_reads_back_and_forth() {
        assert_eq!(weekly("0 9 * * 1-5"), Some((vec![1, 2, 3, 4, 5], 9, 0)));
        assert_eq!(weekly("30 18 * * *"), Some(((0..7).collect(), 18, 30)));
        assert_eq!(weekly("0 9 * * 7"), Some((vec![0], 9, 0)));
        assert_eq!(weekly("*/15 * * * *"), None);
        assert_eq!(weekly("0 9 1 * *"), None);
        assert_eq!(weekly_cron(&[1, 3], 8, 5), "5 8 * * 1,3");
        assert_eq!(weekly_cron(&(0..7).collect::<Vec<_>>(), 8, 0), "0 8 * * *");
    }

    #[test]
    fn a_dragged_run_takes_the_drop_day_or_keeps_its_days() {
        // One weekday follows the drop's day (Wednesday = 3), the time goes where it lands.
        assert_eq!(move_cron("0 9 * * 1", 3, 14 * 60 + 30).as_deref(), Some("30 14 * * 3"));
        assert_eq!(move_cron("15 9 * * 0", 5, 9 * 60).as_deref(), Some("0 9 * * 5"));
        // A set of days keeps them; only the time moves.
        assert_eq!(move_cron("0 9 * * 1-5", 3, 10 * 60).as_deref(), Some("0 10 * * 1-5"));
        assert_eq!(
            move_cron("0 9 * * 1,3", 6, 8 * 60 + 15).as_deref(),
            Some("15 8 * * 1,3")
        );
        assert_eq!(move_cron("0 9 * * *", 6, 9 * 60).as_deref(), Some("0 9 * * *"));
        // Anything the drag can't say back stays where it is.
        assert_eq!(move_cron("0 */2 * * *", 1, 600), None);
        assert_eq!(move_cron("0 9 1 * *", 1, 600), None);
        assert_eq!(move_cron("0 9 * * 1-5/2", 1, 600), None);
    }

    #[test]
    fn a_drop_lands_in_the_week_and_snaps_to_quarter_hours() {
        // 25 minutes down snaps to 30 (two quarter hours); 1.4 days right is one day.
        assert_eq!(landing(2, 540, 1.4, 25.0), (3, 570));
        // Halves round up, as the web's Math.round does.
        assert_eq!(landing(0, 540, 0.0, 7.5), (0, 555));
        // Kept inside the week and the shown hours.
        assert_eq!(landing(6, 0, 3.0, 0.0), (6, 0));
        assert_eq!(landing(0, 1380, 0.0, 400.0), (0, 1380));
        assert_eq!(landing(1, 60, -4.0, -400.0), (0, 0));
    }

    #[test]
    fn the_week_counts_runs_told_and_needing_the_person() {
        let runs = vec![
            run(serde_json::json!({ "outcome": "needs", "deliveredAt": 5.0 })),
            run(serde_json::json!({ "outcome": "needs", "readAt": 6.0 })),
            run(serde_json::json!({ "outcome": "nothing", "state": "running" })),
            run(serde_json::json!({ "outcome": "something" })),
        ];
        assert_eq!(
            week_counts(&runs),
            WeekCounts {
                done: 3,
                told: 1,
                needs: 1
            }
        );
    }

    #[test]
    fn a_telling_says_what_became_of_it() {
        assert_eq!(
            told_of(&run(serde_json::json!({ "deliveryNote": "refused" }))),
            Told::Refused
        );
        assert_eq!(
            told_of(&run(serde_json::json!({ "deliveryNote": "page is full" }))),
            Told::Note("page is full".into())
        );
        assert_eq!(
            told_of(&run(serde_json::json!({ "deliveryNote": "", "held": true }))),
            Told::Held
        );
        assert_eq!(told_of(&run(serde_json::json!({ "deliveredAt": 9.0 }))), Told::Told);
        assert_eq!(told_of(&run(serde_json::json!({}))), Told::Nothing);
    }

    #[test]
    fn a_once_time_is_gone_only_after_it_passes() {
        // 2026-12-24 09:00 local, read back from the same local clock the check uses.
        let at = crate::format::earliest(civil::date(2026, 12, 24).at(9, 0, 0, 0))
            .expect("a local time")
            .as_millisecond() as f64;
        assert!(!once_passed("2026-12-24", "09:00", at - 1.0));
        assert!(once_passed("2026-12-24", "09:00", at));
        assert!(
            !once_passed("not a date", "09:00", at + 1e9),
            "a time that doesn't read is asked for, not past"
        );
    }

    #[test]
    fn a_once_time_later_today_is_still_offered() {
        let now = crate::format::earliest(civil::date(2026, 12, 31).at(15, 30, 0, 0))
            .expect("a local time")
            .as_millisecond() as f64;
        assert!(
            !once_passed("2026-12-31", "23:59", now),
            "a time later today has not passed"
        );
    }
}
