// The one progress bar (Usage's agents, accounts, limits, projects and the models' proportion): 6 px tall, fully
// rounded, on the controls' tone. A limit's fill follows one colour rule (`tone`): the accent, the warning from 60% or
// when the pace crosses the limit, the danger from 80%. Where the pace leads (`pace`) is the same colour, light and
// solid, behind the used part: never stripes. A share (`share`) is always the accent; `stacked` lays parts side by side
// in their own colours. Widths spring to a new value (`motion::SETTLE_MS`), still under reduced motion.
use gpui_kit::{base::spring, prelude::FluentBuilder, *};

use crate::theme::{self, tokens::Palette};
use crate::ui::{motion, space};

/// The fill's colour by the rule above.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone {
    Accent,
    Warning,
    Danger,
}

/// Used from this share on, the fill is a warning; from `DANGER`, a danger.
pub const WARNING: f64 = 0.6;
pub const DANGER: f64 = 0.8;
/// The pace's light tone: this share of the fill's colour.
const PACE_ALPHA: f32 = 0.3;

/// The colour rule: `used` is a share of the limit (0..1, more once over); `crosses` says the pace passes the limit.
pub fn tone(used: f64, crosses: bool) -> Tone {
    if used >= DANGER {
        Tone::Danger
    } else if used >= WARNING || crosses {
        Tone::Warning
    } else {
        Tone::Accent
    }
}

pub fn color(tone: Tone, p: &Palette) -> Rgba {
    match tone {
        Tone::Accent => p.accent,
        Tone::Warning => p.warning,
        Tone::Danger => p.danger,
    }
}

enum Fill {
    /// A share of a limit, and where the pace leads (a share too).
    Limit {
        used: f32,
        pace: Option<f32>,
        crosses: bool,
    },
    /// A share of a whole: the accent, no rule.
    Share(f32),
    /// Parts of a whole, side by side, each its share and colour.
    Stacked(Vec<(f32, Rgba)>),
}

#[derive(IntoElement)]
pub struct Meter {
    id: SharedString,
    fill: Fill,
}

impl Meter {
    /// A share of a limit, coloured by `tone`.
    pub fn limit(id: impl Into<SharedString>, used: f64) -> Self {
        Self {
            id: id.into(),
            fill: Fill::Limit {
                used: used as f32,
                pace: None,
                crosses: false,
            },
        }
    }

    /// Where the current pace leads, as a share of the limit; above 1 it crosses the limit (the warning, at least).
    pub fn pace(mut self, projected: f64) -> Self {
        if let Fill::Limit { pace, crosses, .. } = &mut self.fill {
            *pace = Some(projected as f32);
            *crosses |= projected > 1.;
        }
        self
    }

    /// The pace empties the limit before it resets (a subscription's window), with no projection drawn.
    pub fn crosses(mut self, yes: bool) -> Self {
        if let Fill::Limit { crosses, .. } = &mut self.fill {
            *crosses |= yes;
        }
        self
    }

    /// A share of a whole, in the accent.
    pub fn share(id: impl Into<SharedString>, share: f64) -> Self {
        Self {
            id: id.into(),
            fill: Fill::Share(share as f32),
        }
    }

    /// Parts of a whole, side by side (a proportion bar).
    pub fn stacked(id: impl Into<SharedString>, parts: Vec<(f64, Rgba)>) -> Self {
        Self {
            id: id.into(),
            fill: Fill::Stacked(parts.into_iter().map(|(s, c)| (s as f32, c)).collect()),
        }
    }
}

/// A width that springs to `share` (0..1) under `key`.
fn width(key: String, share: f32, window: &mut Window, cx: &mut App) -> f32 {
    spring(
        SharedString::from(key),
        share.clamp(0., 1.),
        motion::settle(motion::SETTLE_MS),
        window,
        cx,
    )
}

impl RenderOnce for Meter {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let id = self.id;
        let track = div()
            .id(ElementId::from(id.clone()))
            .test_support()
            .relative()
            .w_full()
            .h(px(space::X1_5))
            .flex_none()
            .rounded_full()
            .overflow_hidden()
            .bg(p.bg_control);
        let bar = |share: f32, color: Rgba| {
            div()
                .absolute()
                .top_0()
                .left_0()
                .h_full()
                .w(relative(share))
                .rounded_full()
                .bg(color)
        };
        match self.fill {
            Fill::Limit { used, pace, crosses } => {
                let tone = tone(used as f64, crosses);
                let fill = color(tone, p);
                let used_w = width(format!("{id}-used"), used, window, cx);
                let pace_w = pace.map(|v| width(format!("{id}-pace"), v, window, cx));
                track
                    .aria_label(format!("{:.0}%", used * 100.))
                    .when_some(pace_w.filter(|w| *w > used_w), |t, w| {
                        t.child(bar(w, motion::fade(fill, PACE_ALPHA)))
                    })
                    .child(bar(used_w, fill))
            }
            Fill::Share(share) => {
                let w = width(format!("{id}-share"), share, window, cx);
                track.child(bar(w, p.accent))
            }
            Fill::Stacked(parts) => {
                let widths: Vec<(f32, Rgba)> = parts
                    .into_iter()
                    .enumerate()
                    .filter(|(_, (s, _))| *s > 0.)
                    .map(|(n, (s, c))| (width(format!("{id}-part-{n}"), s, window, cx), c))
                    .collect();
                track
                    .flex()
                    .gap(px(space::X0_5))
                    .children(widths.into_iter().map(|(w, c)| div().h_full().w(relative(w)).bg(c)))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Tone, tone};

    #[test]
    fn the_fill_warns_from_60_or_a_crossing_pace_and_is_a_danger_from_80() {
        assert_eq!(tone(0.2, false), Tone::Accent);
        assert_eq!(tone(0.59, false), Tone::Accent);
        assert_eq!(tone(0.6, false), Tone::Warning);
        assert_eq!(tone(0.3, true), Tone::Warning, "the pace crosses the limit");
        assert_eq!(tone(0.79, true), Tone::Warning);
        assert_eq!(tone(0.8, false), Tone::Danger);
        assert_eq!(tone(1.2, true), Tone::Danger, "over the limit");
    }
}
