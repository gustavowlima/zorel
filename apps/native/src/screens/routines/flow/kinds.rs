// How each kind of step looks and reads (apps/web/src/features/flow-kinds.tsx), shared by the editor and a run's
// trace. Each kind reads at a glance by its colour: the trigger keeps the blue (where it starts), an "Ask me" the
// warning (the one step that waits for you), the end stays quiet; the steps between take the chart series.
use gpui_kit::{assets::IconName, *};
use rust_i18n::t;
use serde_json::Value;

use super::model::{Kind, Node};
use crate::{
    i18n::tn,
    net::types::McpServer,
    theme::tokens::Palette,
    ui::{icon::icon, motion::fade},
};

/// A kind's icon and colour.
fn look(kind: Kind, p: &Palette) -> (IconName, Rgba) {
    match kind {
        Kind::Trigger => (IconName::Zap, p.accent),
        Kind::Tool => (IconName::Wrench, p.series_3),
        Kind::Agent => (IconName::Bot, p.series_7),
        Kind::Check => (IconName::Funnel, p.series_5),
        Kind::Condition => (IconName::Split, p.series_2),
        Kind::Approval => (IconName::ShieldCheck, p.warning),
        Kind::End => (IconName::CircleStop, p.text_dim),
    }
}

/// The kind's tile: its icon on a soft wash of its colour.
pub fn tile(kind: Kind, size: f32, p: &Palette) -> Div {
    let (glyph, color) = look(kind, p);
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(px(size))
        .rounded(px((size * 0.3).round()))
        .bg(fade(color, if kind == Kind::End { 0.08 } else { 0.16 }))
        .child(icon(glyph, (size * 0.5).round()).text_color(color))
}

pub fn glyph(kind: Kind) -> IconName {
    look(kind, &crate::theme::tokens::DARK).0
}

/// What starts a routine, in the trigger's menu's order.
pub const ON: [&str; 8] = [
    "manual", "schedule", "once", "monthly", "dayStart", "watch", "message", "webhook",
];

fn first_line(s: &str) -> String {
    s.trim().lines().next().unwrap_or("").chars().take(80).collect()
}

/// A step's name: its own label, else what it does.
pub fn title(n: &Node) -> String {
    if let Some(l) = n.label.as_deref().filter(|l| !l.trim().is_empty()) {
        return l.to_string();
    }
    match n.kind {
        Kind::Trigger => t!(format!("flows.trigger.{}", n.text("on"))).into_owned(),
        Kind::Tool if !n.text("tool").is_empty() => n.text("tool").to_string(),
        k => t!(format!("flows.kind.{}", k.key())).into_owned(),
    }
}

/// One line about a step (what's still missing reads as the invitation to fill it).
pub fn detail(n: &Node, servers: &[McpServer]) -> String {
    let server = |id: &str| {
        servers
            .iter()
            .find(|s| s.id == id)
            .map_or_else(|| t!("flows.noConnector").into_owned(), |s| s.name.clone())
    };
    let or = |text: String, empty: &str| if text.is_empty() { t!(empty).into_owned() } else { text };
    match n.kind {
        Kind::Trigger => {
            let on = n.text("on");
            match on {
                "schedule" => schedule_words(n.text("cron")).unwrap_or_else(|| n.text("cron").to_string()),
                "once" => or(
                    [n.text("date"), n.text("time")].join(" ").trim().to_string(),
                    "flows.missing.date",
                ),
                "monthly" => match n.config.get("day").and_then(Value::as_i64) {
                    Some(day) => t!("flows.monthlyAt", day = day, time = n.text("time")).into_owned(),
                    None => t!("flows.missing.day").into_owned(),
                },
                "watch" | "message" => {
                    let every = n.config.get("every").and_then(Value::as_i64).unwrap_or(5);
                    let tool = or(n.text("tool").to_string(), "flows.pickTool");
                    format!("{} · {tool} · {}", server(n.text("serverId")), tn("flows.every", every))
                }
                _ => t!(format!("flows.triggerHint.{on}")).into_owned(),
            }
        }
        Kind::Tool if n.text("tool").is_empty() => t!("flows.pickTool").into_owned(),
        Kind::Tool => server(n.text("serverId")),
        Kind::Agent => or(first_line(n.text("prompt")), "flows.empty.agent"),
        Kind::Check => or(first_line(n.text("onlyWhen")), "flows.empty.check"),
        Kind::Condition if n.text("rule") == "ask" => or(first_line(n.text("arg")), "flows.empty.condition"),
        Kind::Condition => t!(format!("flows.rule.{}", n.text("rule"))).into_owned(),
        Kind::Approval => or(first_line(n.text("summary")), "flows.empty.approval"),
        Kind::End => t!("flows.endHint").into_owned(),
    }
}

/// What a required field left empty means, in words (the model names the field).
pub fn missing(field: &str) -> Option<String> {
    const MISSING: [(&str, &str); 11] = [
        ("serverId", "flows.missing.tool"),
        ("tool", "flows.missing.tool"),
        ("prompt", "flows.missing.prompt"),
        ("cron", "flows.missing.cron"),
        ("onlyWhen", "flows.missing.onlyWhen"),
        ("input", "flows.missing.input"),
        ("arg", "flows.missing.arg"),
        ("summary", "flows.missing.summary"),
        ("date", "flows.missing.date"),
        ("day", "flows.missing.day"),
        ("time", "flows.missing.time"),
    ];
    MISSING
        .iter()
        .find(|(f, _)| *f == field)
        .map(|(_, key)| t!(*key).into_owned())
}

/// A weekly schedule a person reads at a glance: "0 9 * * 1-5" → (the days 1..=5, 09:00). None for anything a time
/// on some days can't say (every hour, a day of the month): the cron itself shows then.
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

/// The cron of a time on some days (cron counts Sunday as 0).
pub fn weekly_cron(days: &[u32], h: u32, m: u32) -> String {
    let list = if days.len() == 7 {
        "*".to_string()
    } else {
        days.iter().map(u32::to_string).collect::<Vec<_>>().join(",")
    };
    format!("{m} {h} * * {list}")
}

/// "Mon–Fri · 09:00", "Every day · 18:30", "Mon, Wed · 08:00".
pub fn schedule_words(cron: &str) -> Option<String> {
    let (days, h, m) = weekly(cron)?;
    let which = match days.as_slice() {
        [0, 1, 2, 3, 4, 5, 6] => t!("newRoutine.everyDay").into_owned(),
        [1, 2, 3, 4, 5] => t!("newRoutine.weekdays").into_owned(),
        list => {
            let mut monday_first = list.to_vec();
            monday_first.sort_by_key(|d| (d + 6) % 7);
            monday_first
                .iter()
                .map(|d| crate::format::weekday_abbr(*d))
                .collect::<Vec<_>>()
                .join(", ")
        }
    };
    Some(format!("{which} · {h:02}:{m:02}"))
}

#[cfg(test)]
mod tests {
    use super::{weekly, weekly_cron};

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
}
