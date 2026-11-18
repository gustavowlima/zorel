// Usage (the web app's src/features/usage.tsx, limits.tsx): what the numbers stand for. Cost is what the replies would cost at
// API prices; a provider with no known price reads as such, never as $0; a row whose agent, project or account is gone
// reads "Removed"; a subscription with a window at 80% or more of its limit, or rate-limited, is flagged. An agent's
// monthly token limit is read against the month's pace (`month_pace`): where the month closes at the current rate.
use zorel_wire::types::{AccountWindow, ProviderAccount, ProviderAccountKind, UsageRow};

/// A window at this share of its limit (or more) is flagged; the web's LIMIT_ALERT.
pub const LIMIT_ALERT: f64 = 0.8;

/// The windows an account read last (none before its first reading).
pub fn windows(a: &ProviderAccount) -> &[AccountWindow] {
    match &a.usage {
        Some(usage) => usage.windows.as_slice(),
        None => &[],
    }
}

/// The fullest of some windows, 0..1 (0 with no reading).
pub fn fullest(windows: &[AccountWindow]) -> f64 {
    windows.iter().map(|w| w.used_percent / 100.).fold(0., f64::max)
}

/// A subscription Usage flags: a window at 80% or more of its limit, or rate-limited now.
pub fn flagged(a: &ProviderAccount) -> bool {
    matches!(a.kind, ProviderAccountKind::Subscription)
        && (a.limited_until.is_some() || fullest(windows(a)) >= LIMIT_ALERT)
}

/// The known prices of some replies added up. None when no reply has a known price: an unknown price is never $0.
pub fn known_cost(costs: impl IntoIterator<Item = Option<f64>>) -> Option<f64> {
    costs.into_iter().flatten().reduce(|a, b| a + b)
}

/// What a row's agent, project or account reads as: its name while it exists, "Removed" once its id is gone, `none`
/// when the row has no owner at all.
pub fn owner(id: Option<&str>, name: Option<String>, none: String, removed: String) -> String {
    match (id, name) {
        (None, _) => none,
        (Some(_), Some(name)) => name,
        (Some(_), None) => removed,
    }
}

/// A part of a whole, as a share (0 when the whole is nothing).
pub fn share(part: f64, whole: f64) -> f64 {
    if whole > 0. { part / whole } else { 0. }
}

const DAY: f64 = 86_400_000.;

/// The month `now` falls in (UTC, as the engine's days are): its first day (epoch ms) and how many days it has.
pub fn month_of(now: f64) -> (f64, u32) {
    let day = (now / DAY).floor() * DAY;
    let (day_of_month, days) = jiff::Timestamp::from_millisecond(day as i64).map_or((1, 30), |at| {
        let z = at.to_zoned_datetime(jiff::tz::TimeZone::UTC);
        (z.day(), z.days_in_month())
    });
    (day - (day_of_month - 1) as f64 * DAY, days as u32)
}

/// Where an agent's month is going against its monthly token limit.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonthPace {
    /// The month so far, as a share of the limit (above 1 once it is over).
    pub used: f64,
    /// Where the month closes at the pace so far, as a share of the limit.
    pub projected: f64,
    /// The day of the month (1-based) the limit is reached at this pace, when that is before the month ends and it
    /// isn't reached yet.
    pub hits_on: Option<u32>,
}

impl MonthPace {
    /// The pace crosses the limit (or already has): the warning colour.
    pub fn over(&self) -> bool {
        self.projected > 1. || self.used >= 1.
    }
}

/// The pace of `tokens` used this month against `limit`, at `now`. The pace is the tokens over the days elapsed (at
/// least one, so the first hours of the month don't read as a runaway pace) carried to the month's last day.
pub fn month_pace(tokens: f64, limit: f64, now: f64) -> MonthPace {
    if limit <= 0. {
        return MonthPace {
            used: 0.,
            projected: 0.,
            hits_on: None,
        };
    }
    let (start, days) = month_of(now);
    let elapsed = ((now - start) / DAY).max(1.);
    let rate = tokens / elapsed;
    let projected = rate * days as f64 / limit;
    let hits_on = (tokens < limit && rate > 0.)
        .then(|| (limit / rate).floor() as u32 + 1)
        .filter(|day| *day <= days);
    MonthPace {
        used: tokens / limit,
        projected,
        hits_on,
    }
}

/// One row of a breakdown: the replies of one model, agent, project, account or day, and their totals.
#[derive(Clone, Debug)]
pub struct Group {
    pub key: String,
    pub label: String,
    /// The latest day among its replies (the day view orders by it).
    pub day: f64,
    /// The metric shown: cost or tokens, summed.
    pub value: f64,
    /// The known prices summed; None when none of its replies has one.
    pub cost: Option<f64>,
    pub tokens: f64,
}

/// Groups the replies by `key` (a key and its label), summing the metric `value` and the tokens. Every group is kept:
/// the shares are taken over all of them, never over the first few.
pub fn group_by(
    rows: &[UsageRow],
    key: impl Fn(&UsageRow) -> (String, String),
    value: impl Fn(&UsageRow) -> f64,
) -> Vec<Group> {
    let mut groups: Vec<Group> = Vec::new();
    for r in rows {
        let (k, label) = key(r);
        let tokens = r.input_tokens + r.output_tokens;
        match groups.iter_mut().find(|g| g.key == k) {
            Some(g) => {
                g.value += value(r);
                g.tokens += tokens;
                g.cost = known_cost([g.cost, r.cost]);
                g.day = g.day.max(r.day);
            }
            None => groups.push(Group {
                key: k,
                label,
                day: r.day,
                value: value(r),
                cost: known_cost([r.cost]),
                tokens,
            }),
        }
    }
    groups
}

/// The groups in reading order: the biggest first, or for the day view the latest day first.
pub fn ranked(mut groups: Vec<Group>, by_day: bool) -> Vec<Group> {
    if by_day {
        groups.sort_by(|a, b| b.day.total_cmp(&a.day));
    } else {
        groups.sort_by(|a, b| b.value.total_cmp(&a.value));
    }
    groups
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use zorel_wire::types::{ProviderAccount, UsageRow};

    use super::{DAY, flagged, fullest, group_by, known_cost, month_of, month_pace, owner, ranked, share};

    fn account(kind: &str, used: f64, limited: Option<f64>) -> ProviderAccount {
        serde_json::from_value(json!({
            "createdAt": 1.0, "id": "acc-1", "identity": null, "installed": true, "isDefault": false,
            "kind": kind, "label": "Work", "limitedUntil": limited, "loggedIn": true, "loggingIn": false,
            "provider": "claude-cli",
            "usage": { "readAt": 2.0, "windows": [{ "id": "five_hour", "resetsAt": null, "usedPercent": used }] }
        }))
        .expect("an account as the engine sends it")
    }

    fn reply(model: &str, day: f64, cost: Option<f64>, tokens: f64) -> UsageRow {
        serde_json::from_value(json!({
            "accountId": null, "agentId": null, "billing": "api", "cachedTokens": 0.0, "cost": cost, "day": day,
            "durationMs": 1.0, "inputTokens": tokens, "model": model, "outputTokens": 0.0, "projectId": null,
            "turns": 1.0
        }))
        .expect("a usage row as the engine sends it")
    }

    #[test]
    fn a_subscription_at_eighty_percent_or_rate_limited_is_flagged() {
        assert!(flagged(&account("subscription", 85., None)));
        assert!(!flagged(&account("subscription", 79.9, None)));
        assert!(flagged(&account("subscription", 10., Some(1_000.))), "rate-limited");
        assert!(
            !flagged(&account("api-key", 95., None)),
            "an API key has no limit window"
        );
        assert_eq!(fullest(&[]), 0.);
    }

    #[test]
    fn an_unknown_price_is_none_and_never_zero() {
        assert_eq!(known_cost([None, None]), None);
        assert_eq!(known_cost([Some(1.5), None, Some(2.)]), Some(3.5));
    }

    #[test]
    fn a_missing_owner_reads_removed_and_no_owner_reads_none() {
        assert_eq!(
            owner(Some("gone"), None, "No agent".into(), "Removed".into()),
            "Removed"
        );
        assert_eq!(
            owner(Some("ana"), Some("Ana".into()), "No agent".into(), "Removed".into()),
            "Ana"
        );
        assert_eq!(owner(None, None, "No agent".into(), "Removed".into()), "No agent");
        assert_eq!(share(1., 0.), 0.);
        assert_eq!(share(1., 4.), 0.25);
    }

    #[test]
    fn every_group_is_kept_and_ranked_by_its_value() {
        let rows = [
            reply("claude-cli/sonnet", 1., Some(1.), 10.),
            reply("ollama/llama", 2., None, 30.),
            reply("claude-cli/sonnet", 3., Some(2.), 5.),
            reply("openai/gpt", 1., Some(0.5), 1.),
        ];
        let groups = ranked(
            group_by(&rows, |r| (r.model.clone(), r.model.clone()), |r| r.input_tokens),
            false,
        );
        let keys: Vec<&str> = groups.iter().map(|g| g.key.as_str()).collect();
        assert_eq!(keys, ["ollama/llama", "claude-cli/sonnet", "openai/gpt"]);
        let local = &groups[0];
        assert_eq!(local.cost, None, "no price known for the local model");
        assert_eq!(groups[1].cost, Some(3.));
        assert_eq!(groups[1].tokens, 15.);
    }

    #[test]
    fn the_day_view_lists_the_latest_day_first() {
        let rows = [
            reply("a", 1., Some(1.), 1.),
            reply("a", 5., Some(1.), 1.),
            reply("b", 3., Some(1.), 1.),
        ];
        let days = ranked(group_by(&rows, |r| (r.day.to_string(), String::new()), |_| 1.), true);
        let order: Vec<f64> = days.iter().map(|g| g.day).collect();
        assert_eq!(order, [5., 3., 1.]);
    }

    /// 2026-11-11 at noon UTC: day 11 of a 30-day month, 10.5 days elapsed.
    const NOV_11_NOON: f64 = 1_794_398_400_000.;

    #[test]
    fn a_month_starts_on_its_first_utc_day_and_knows_its_length() {
        let (start, days) = month_of(NOV_11_NOON);
        assert_eq!(days, 30);
        assert_eq!(start, NOV_11_NOON - 10.5 * DAY, "1 November, midnight UTC");
        assert_eq!(month_of(start), (start, 30), "the first instant is in its own month");
    }

    #[test]
    fn the_pace_carries_the_month_so_far_to_its_last_day() {
        // 10.5 days, 1.05M tokens: 100k a day, 3M by the 30th; a 50M limit closes at 6%.
        let calm = month_pace(1_050_000., 50_000_000., NOV_11_NOON);
        assert!((calm.used - 0.021).abs() < 1e-9);
        assert!((calm.projected - 0.06).abs() < 1e-9);
        assert_eq!(calm.hits_on, None, "the month closes under the limit");
        assert!(!calm.over());
    }

    #[test]
    fn a_pace_that_crosses_the_limit_says_the_day_it_is_reached() {
        // 100k a day against a 2M limit: reached during day 20, so on the 21st it is over.
        let fast = month_pace(1_050_000., 2_000_000., NOV_11_NOON);
        assert!(fast.projected > 1.);
        assert_eq!(fast.hits_on, Some(21));
        assert!(fast.over());
        // Already past the limit: no day to warn about, but still over.
        let past = month_pace(3_000_000., 2_000_000., NOV_11_NOON);
        assert_eq!(past.hits_on, None);
        assert!(past.over());
    }

    #[test]
    fn the_first_hours_of_a_month_count_as_one_day_and_no_limit_reads_nothing() {
        let (start, _) = month_of(NOV_11_NOON);
        // One hour in: 10k tokens is 10k a day, not 240k.
        let early = month_pace(10_000., 1_000_000., start + 3_600_000.);
        assert!((early.projected - 0.3).abs() < 1e-9);
        assert_eq!(month_pace(5., 0., NOV_11_NOON).projected, 0.);
        assert_eq!(month_pace(0., 100., NOV_11_NOON).hits_on, None, "nothing used, no pace");
    }
}
