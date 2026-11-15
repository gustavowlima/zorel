// Usage (apps/web/src/features/usage.tsx, ARCHITECTURE §10.2): what the agents consumed, from Zorel's own records.
// The strip holds the metric (cost, or tokens with the dev tools) and the range (this month, 7 or 30 days). Below: the
// headline number beside the days as stacked areas by provider (each provider its colour, its logo, its share), four
// quiet totals in tokens (dev tools only: design spec phase 3 §1 keeps the unit there), each subscription's limit windows as rings with when they reset, where it went (model, agent, project or
// account, as ranked bars) and the most expensive turns (each opens its chat). Subscriptions show the API equivalent.
use std::rc::Rc;

use gpui_kit::{prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    labels,
    net::types::{ProviderAccountKind, SettingsTopTurnsSuccessItem, UsageRow, UsageSample},
    route::Route,
    runtime,
    screens::model_picker::mark,
    state::{remote::Remote, store::Store},
    theme::{self, tokens},
    ui::{
        chart,
        scene::{self, Moment},
        segmented::{self, Segmented},
        space,
    },
};

const DAY: f64 = 86_400_000.;

/// The providers in a fixed order: the stack's order and the series colours (a provider keeps its colour whatever
/// the filter shows).
const HARNESSES: [&str; 7] = [
    "codex-cli",
    "claude-cli",
    "anthropic",
    "openai",
    "openrouter",
    "ollama",
    "lmstudio",
];

/// What the numbers count, and over how long; where it went is grouped by.
const RANGES: [&str; 3] = ["month", "7", "30"];
const GROUPS: [&str; 4] = ["byModel", "byAgent", "byProject", "byAccount"];

pub enum UsageEvent {
    Navigate(Route),
}

impl EventEmitter<UsageEvent> for Usage {}

pub struct Usage {
    store: Entity<Store>,
    rows: Remote<Vec<UsageRow>>,
    top: Vec<SettingsTopTurnsSuccessItem>,
    /// The last 24 hours of readings (the engine's every 5 minutes): the limit windows' lines.
    history: Vec<UsageSample>,
    /// Cost (0) or tokens (1).
    metric: usize,
    range: usize,
    group: usize,
}

fn tokens_of(r: &UsageRow) -> f64 {
    r.input_tokens + r.output_tokens
}

/// Where the range starts (epoch ms): the month's first UTC day, or so many days back.
fn start_of(range: &str, now: f64) -> f64 {
    match range.parse::<f64>() {
        Ok(days) => now - days * DAY,
        Err(_) => {
            let day = (now / DAY).floor() * DAY;
            let day_of_month = chrono::DateTime::from_timestamp_millis(day as i64).map_or(1, |d| {
                use chrono::Datelike;
                d.day()
            });
            day - (day_of_month - 1) as f64 * DAY
        }
    }
}

/// The seven chart series colours, in order (`--z-series-1…7`).
fn series(p: &tokens::Palette, i: usize) -> Rgba {
    [
        p.series_1, p.series_2, p.series_3, p.series_4, p.series_5, p.series_6, p.series_7,
    ][i % 7]
}

fn colour_of(harness: &str, p: &tokens::Palette) -> Rgba {
    HARNESSES
        .iter()
        .position(|h| *h == harness)
        .map_or(p.series_7, |i| series(p, i))
}

impl Usage {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            rows: Remote::Loading,
            top: Vec::new(),
            history: Vec::new(),
            metric: 0,
            range: 0,
            group: 0,
        };
        this.reload(cx);
        this
    }

    /// Reads the days and the most expensive turns again (each time the screen opens).
    pub fn reload(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let since = start_of(RANGES[self.range], format::now_ms());
        cx.spawn(async move |this, cx| {
            let top_path = format!("/api/usage/top?since={}", since as i64);
            let Ok((rows, top, history)) = runtime::spawn(async move {
                tokio::join!(
                    http.get::<Vec<UsageRow>>("/api/usage"),
                    http.get::<Vec<SettingsTopTurnsSuccessItem>>(&top_path),
                    http.get::<Vec<UsageSample>>("/api/processes/history"),
                )
            })
            .await
            else {
                return;
            };
            let _ = this.update(cx, |this, cx| {
                this.rows = match rows {
                    Ok(r) => Remote::Ready(r),
                    Err(e) => {
                        eprintln!("usage: {e}");
                        Remote::Failed
                    }
                };
                this.top = top.unwrap_or_default();
                this.history = history.unwrap_or_default();
                cx.notify();
            });
        })
        .detach();
    }

    /// The strip's controls: the metric and the range, quiet, on its right.
    pub fn tabs(usage: &Entity<Self>, cx: &App) -> AnyElement {
        let this = usage.read(cx);
        let dev = crate::state::prefs::Prefs::get(cx).dev_tools;
        let (v1, v2) = (usage.downgrade(), usage.downgrade());
        let metric: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = v1.update(cx, |this, cx| {
                this.metric = ix;
                cx.notify();
            });
        });
        let range: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = v2.update(cx, |this, cx| {
                this.range = ix;
                this.reload(cx);
                cx.notify();
            });
        });
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            // Cost or tokens: the unit is a dev tool; without them the page is in money only.
            .when(dev, |d| {
                d.child(
                    Segmented::new(
                        "usage-metric",
                        t!("usage.metric").into_owned(),
                        vec![
                            t!("usage.metricCost").into_owned().into(),
                            t!("usage.metricTokens").into_owned().into(),
                        ],
                        this.metric,
                        metric,
                    )
                    .quiet(),
                )
            })
            .child(
                Segmented::new(
                    "usage-range",
                    t!("usage.range").into_owned(),
                    vec![
                        t!("usage.thisMonth").into_owned().into(),
                        tn("usage.days", 7).into(),
                        tn("usage.days", 30).into(),
                    ],
                    this.range,
                    range,
                )
                .quiet(),
            )
            .into_any_element()
    }

    fn value(&self, r: &UsageRow) -> f64 {
        if self.metric == 0 {
            r.cost.unwrap_or(0.)
        } else {
            tokens_of(r)
        }
    }

    fn show(&self, v: f64) -> String {
        if self.metric == 0 {
            format::cost(v)
        } else {
            format::compact(v)
        }
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let dev = crate::state::prefs::Prefs::get(cx).dev_tools;
        if !dev {
            self.metric = 0;
        }
        let now = format::now_ms();
        let since = start_of(RANGES[self.range], now);
        let rows: Vec<UsageRow> = match &self.rows {
            Remote::Ready(r) => r.iter().filter(|r| r.day + DAY > since).cloned().collect(),
            // The page's shape while the days come.
            Remote::Loading => {
                return div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X8))
                    .w_full()
                    .max_w(px(crate::ui::layout::PANEL_W))
                    .mx_auto()
                    .px(px(space::X8))
                    .py(px(space::X6))
                    .child(crate::ui::skeleton::card("usage-sk-headline", 340., window, cx))
                    .when(dev, |d| {
                        d.child(crate::ui::skeleton::tiles("usage-sk-tiles", 4, window, cx))
                    })
                    .child(crate::ui::skeleton::card("usage-sk-limits", 280., window, cx))
                    .into_any_element();
            }
            Remote::Failed => Vec::new(),
        };
        let turns: f64 = rows.iter().map(|r| r.turns).sum();
        let page = div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .w_full()
            .max_w(px(crate::ui::layout::PANEL_W))
            .mx_auto()
            .px(px(space::X8))
            .py(px(space::X6));
        let page = if turns == 0. {
            page.child(scene::empty(
                "usage-empty",
                Moment::Meter,
                t!("usage.empty").into_owned(),
                None,
                window,
                cx,
            ))
        } else {
            page.child(self.headline(&rows, since, now, window, cx))
                .when(dev, |d| d.child(self.totals(&rows, window)))
                .children(self.subscriptions(now, window, cx))
                .child(self.breakdown(&rows, window, cx))
                .child(self.top_turns(window, cx))
        };
        div()
            .id("usage")
            .size_full()
            .overflow_y_scroll()
            .child(page)
            .into_any_element()
    }

    /// The number, its providers with their share, and the days as stacked areas.
    fn headline(&self, rows: &[UsageRow], since: f64, now: f64, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let total: f64 = rows.iter().map(|r| self.value(r)).sum();
        let turns = rows.iter().map(|r| r.turns).sum::<f64>();
        let harnesses: Vec<(&str, f64)> = HARNESSES
            .iter()
            .map(|h| {
                let v = rows
                    .iter()
                    .filter(|r| labels::split_model(&r.model).0 == *h)
                    .map(|r| self.value(r))
                    .sum::<f64>();
                (*h, v)
            })
            .filter(|(h, _)| rows.iter().any(|r| labels::split_model(&r.model).0 == *h))
            .collect();
        // One column per day from the range's start to today.
        let first = (since / DAY).floor() * DAY;
        let days = (((now / DAY).floor() * DAY - first) / DAY) as usize + 1;
        // The chart: one line per model (the five that weigh most), one column per day.
        let mut models: Vec<(String, f64)> = Vec::new();
        for r in rows {
            let v = self.value(r);
            match models.iter_mut().find(|(m, _)| *m == r.model) {
                Some(m) => m.1 += v,
                None => models.push((r.model.clone(), v)),
            }
        }
        models.sort_by(|a, b| b.1.total_cmp(&a.1));
        models.truncate(5);
        let model_names = self.store.read(cx).models.clone();
        let series: Vec<chart::Series> = models
            .iter()
            .enumerate()
            .map(|(n, (model, _))| {
                let mut values = vec![0f32; days];
                for r in rows.iter().filter(|r| r.model == *model) {
                    let i = ((r.day - first) / DAY).round() as isize;
                    if (0..days as isize).contains(&i) {
                        values[i as usize] += self.value(r) as f32;
                    }
                }
                chart::Series {
                    name: labels::model_name(model, &model_names).into(),
                    color: series(p, n),
                    values,
                    tips: Vec::new(),
                }
            })
            .collect();
        let peak = series
            .iter()
            .flat_map(|s| s.values.iter().copied())
            .fold(0f32, f32::max);
        let day_labels: Vec<SharedString> = (0..days)
            .map(|i| format::day_month(first + i as f64 * DAY + DAY / 2., format::lang()).into())
            .collect();
        let metric = self.metric;
        let show: Rc<dyn Fn(f32) -> String> = Rc::new(move |v| {
            if metric == 0 {
                format::cost(v as f64)
            } else {
                format::compact(v as f64)
            }
        });
        let chart = chart::lines("usage-days", day_labels, series, peak * 1.15, show, window, cx);
        let legend = harnesses.iter().map(|(h, v)| {
            let share = if total > 0. { v / total } else { 0. };
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2_5))
                        .child(mark(h, 18., p.text))
                        .child(div().flex_1().min_w_0().truncate().child(labels::provider_label(h)))
                        .child(div().font_weight(FontWeight::SEMIBOLD).child(self.show(*v))),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .child(
                            div().flex_1().h(px(4.)).rounded_full().bg(p.bg_control).child(
                                div()
                                    .h_full()
                                    .w(relative(share as f32))
                                    .rounded_full()
                                    .bg(colour_of(h, p)),
                            ),
                        )
                        .child(
                            div()
                                .w(px(40.))
                                .text_right()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(format::percent(share)),
                        ),
                )
        });
        div()
            .flex()
            .gap(px(space::X8))
            .p(px(crate::ui::layout::CONTENT_PAD))
            .rounded(px(tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X5))
                    .w(px(300.))
                    .flex_none()
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(space::X1))
                            .child(div().type_step(Step::Display).tabular_nums().child(self.show(total)))
                            .child(div().type_size(Step::Body).text_color(p.text_muted).child(format!(
                                "{} · {}",
                                tn("usage.turnCount", turns as i64),
                                if self.metric == 0 {
                                    t!("usage.apiEstimate")
                                } else {
                                    t!("usage.tokensInOut")
                                }
                            ))),
                    )
                    .child(div().flex().flex_col().gap(px(space::X4)).children(legend)),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(if self.metric == 0 {
                                t!("usage.chart.cost").into_owned()
                            } else {
                                t!("usage.chart.tokens").into_owned()
                            }),
                    )
                    .child(div().flex_1().min_h(px(260.)).child(chart)),
            )
            .into_any_element()
    }

    /// Four quiet totals: tokens in and out, read from the cache, written out, and the average turn.
    fn totals(&self, rows: &[UsageRow], window: &Window) -> AnyElement {
        let p = theme::palette(window);
        let input: f64 = rows.iter().map(|r| r.input_tokens).sum();
        let cached: f64 = rows.iter().map(|r| r.cached_tokens).sum();
        let output: f64 = rows.iter().map(|r| r.output_tokens).sum();
        let turns: f64 = rows.iter().map(|r| r.turns).sum::<f64>().max(1.);
        let total: f64 = rows.iter().map(|r| self.value(r)).sum();
        let tile = |label: String, value: String| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .gap(px(space::X1))
                .p(px(crate::ui::layout::CONTENT_PAD))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .child(div().type_step(Step::Small).text_color(p.text_muted).child(label))
                .child(div().type_step(Step::Title).tabular_nums().child(value))
        };
        div()
            .flex()
            .gap(px(space::X3))
            .child(tile(
                t!("usage.totalTokens").into_owned(),
                format::compact(input + output),
            ))
            .child(tile(
                t!("usage.cacheShare").into_owned(),
                format::percent(if input > 0. { cached / input } else { 0. }),
            ))
            .child(tile(t!("usage.output").into_owned(), format::compact(output)))
            .child(tile(t!("usage.avgTurn").into_owned(), self.show(total / turns)))
            .into_any_element()
    }

    /// Each subscription: its limit windows, one per line — how full now, when it resets, and the last 24 hours as
    /// a line with a tooltip.
    fn subscriptions(&self, now: f64, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
        let p = theme::palette(window);
        let subs: Vec<_> = self
            .store
            .read(cx)
            .accounts
            .iter()
            .filter(|a| a.logged_in && matches!(a.kind, ProviderAccountKind::Subscription))
            .cloned()
            .collect();
        if subs.is_empty() {
            return None;
        }
        let mut cards: Vec<AnyElement> = Vec::new();
        for a in &subs {
            let windows: Vec<_> = a
                .usage
                .iter()
                .flat_map(|u| u.windows.iter())
                .filter(|w| labels::window_minutes(&w.id).is_some())
                .cloned()
                .collect();
            // The day's readings (the engine's every 5 minutes), then now: one column each, one line per window.
            // Only readings that saw this account's windows (older ones predate them: no false zeros).
            let samples: Vec<&UsageSample> = self
                .history
                .iter()
                .filter(|s| now - s.at <= DAY && s.limits.iter().flatten().any(|l| l.account == a.id))
                .collect();
            let mut times: Vec<f64> = samples.iter().map(|s| s.at).collect();
            times.push(now);
            // Every other series first, so neighbouring windows read apart.
            const ORDER: [usize; 5] = [0, 2, 4, 1, 3];
            let series: Vec<chart::Series> = windows
                .iter()
                .enumerate()
                .map(|(n, w)| {
                    let mut values: Vec<f32> = samples
                        .iter()
                        .map(|s| {
                            s.limits
                                .iter()
                                .flatten()
                                .find(|l| l.account == a.id && l.window == w.id)
                                .map_or(0., |l| l.used as f32)
                        })
                        .collect();
                    values.push(w.used_percent as f32);
                    chart::Series {
                        name: labels::window_label(&w.id).into(),
                        color: series(p, ORDER[n % ORDER.len()]),
                        values,
                        tips: Vec::new(),
                    }
                })
                .collect();
            let time_labels: Vec<SharedString> = times
                .iter()
                .map(|at| format::clock(*at, format::lang()).into())
                .collect();
            let show: Rc<dyn Fn(f32) -> String> = Rc::new(|v| format::percent(v as f64 / 100.));
            let resets: Vec<String> = windows
                .iter()
                .filter_map(|w| {
                    w.resets_at.map(|at| {
                        format!(
                            "{} {}",
                            labels::window_label(&w.id),
                            t!("usage.resets", time = format::time(at, now, format::lang()))
                        )
                    })
                })
                .collect();
            let chart = (!windows.is_empty())
                .then(|| chart::lines(format!("limits-{}", a.id), time_labels, series, 100., show, window, cx));
            cards.push(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .p(px(crate::ui::layout::CONTENT_PAD))
                    .rounded(px(tokens::RADIUS_CARD))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border)
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2_5))
                            .child(mark(&a.provider, 24., p.text))
                            .child(div().font_weight(FontWeight::MEDIUM).child(a.label.clone()))
                            .child(
                                div()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(a.identity.clone().unwrap_or_default()),
                            ),
                    )
                    .child(match chart {
                        Some(chart) => div()
                            .flex()
                            .flex_col()
                            .gap(px(space::X3))
                            .child(div().h(px(220.)).child(chart))
                            .child(
                                div()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(resets.join(" · ")),
                            )
                            .into_any_element(),
                        None => div()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("usage.noReading").into_owned())
                            .into_any_element(),
                    })
                    .into_any_element(),
            );
        }
        Some(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .child(section_title(t!("usage.subscriptions").into_owned(), p))
                .children(cards)
                .into_any_element(),
        )
    }

    /// Where it went: grouped by model, agent, project or account, as ranked bars with their share.
    fn breakdown(&self, rows: &[UsageRow], window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let key_of = |r: &UsageRow| -> String {
            match GROUPS[self.group] {
                "byModel" => labels::model_name(&r.model, &store.models),
                "byAgent" => r
                    .agent_id
                    .as_deref()
                    .map_or_else(|| t!("usage.noAgent").into_owned(), |id| store.agent_name(Some(id))),
                "byProject" => r
                    .project_id
                    .as_deref()
                    .and_then(|id| store.projects.iter().find(|pr| pr.id == id))
                    .map_or_else(|| t!("usage.looseChats").into_owned(), |pr| pr.name.clone()),
                _ => r
                    .account_id
                    .as_deref()
                    .and_then(|id| store.accounts.iter().find(|a| a.id == id))
                    .map_or_else(|| t!("usage.defaultAccount").into_owned(), |a| a.label.clone()),
            }
        };
        let mut groups: Vec<(String, f64)> = Vec::new();
        for r in rows {
            let key = key_of(r);
            let v = self.value(r);
            match groups.iter_mut().find(|(k, _)| *k == key) {
                Some(g) => g.1 += v,
                None => groups.push((key, v)),
            }
        }
        groups.sort_by(|a, b| b.1.total_cmp(&a.1));
        groups.truncate(8);
        let total: f64 = groups.iter().map(|(_, v)| v).sum::<f64>().max(f64::MIN_POSITIVE);
        let top = groups.first().map_or(1., |(_, v)| v.max(f64::MIN_POSITIVE));
        let view = cx.entity().downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.group = ix;
                cx.notify();
            });
        });
        let bars = groups.iter().map(|(name, v)| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(
                    div()
                        .w(px(200.))
                        .flex_none()
                        .truncate()
                        .type_size(Step::Body)
                        .child(name.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .h(px(8.))
                        .rounded_full()
                        .bg(p.bg_control)
                        .child(div().h_full().w(relative((v / top) as f32)).rounded_full().bg(p.accent)),
                )
                .child(
                    div()
                        .w(px(80.))
                        .text_right()
                        .type_size(Step::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .child(self.show(*v)),
                )
                .child(
                    div()
                        .w(px(44.))
                        .text_right()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(format::percent(v / total)),
                )
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .p(px(crate::ui::layout::CONTENT_PAD))
            .rounded(px(tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .items_center()
                    .child(
                        div()
                            .flex_1()
                            .font_weight(FontWeight::MEDIUM)
                            .child(t!("usage.breakdown").into_owned()),
                    )
                    .child(
                        Segmented::new(
                            "usage-group",
                            t!("usage.groupBy").into_owned(),
                            GROUPS
                                .iter()
                                .map(|g| t!(format!("usage.{g}")).into_owned().into())
                                .collect(),
                            self.group,
                            pick,
                        )
                        .quiet(),
                    ),
            )
            .child(div().flex().flex_col().gap(px(space::X2_5)).children(bars))
            .into_any_element()
    }

    /// The most expensive turns in the range: chat, agent and model, tokens, cost; a row opens its chat.
    fn top_turns(&self, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let dev = crate::state::prefs::Prefs::get(cx).dev_tools;
        let store = self.store.read(cx);
        let rows: Vec<AnyElement> = self
            .top
            .iter()
            .take(6)
            .map(|turn| {
                let chat = turn.chat_id.clone();
                let mut detail = format!(
                    "{} · {}",
                    store.agent_name(turn.agent_id.as_deref()),
                    labels::model_name(&turn.model, &store.models),
                );
                // Its size in tokens, a dev tool.
                if dev {
                    detail = format!("{detail} · {}", format::compact(turn.input_tokens + turn.output_tokens));
                }
                div()
                    .id(SharedString::from(format!("top-turn-{}", turn.turn_id)))
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2_5))
                    .rounded(px(tokens::RADIUS_ROW))
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control))
                    .child(mark(labels::split_model(&turn.model).0, 20., p.text))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(div().truncate().child(turn.chat_title.clone()))
                            .child(
                                div()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(detail),
                            ),
                    )
                    .child(
                        div()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(format::cost(turn.cost)),
                    )
                    .on_click(
                        cx.listener(move |_, _, _, cx| cx.emit(UsageEvent::Navigate(Route::Chat { id: chat.clone() }))),
                    )
                    .into_any_element()
            })
            .collect();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(section_title(t!("usage.topTurns").into_owned(), p))
            .child(if rows.is_empty() {
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("usage.noTopTurns").into_owned())
                    .into_any_element()
            } else {
                div()
                    .flex()
                    .flex_col()
                    .p(px(tokens::INSET_CARD))
                    .rounded(px(tokens::RADIUS_CARD))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border)
                    .children(rows)
                    .into_any_element()
            })
            .into_any_element()
    }
}

fn section_title(text: String, p: &tokens::Palette) -> Div {
    div()
        .type_size(Step::Body)
        .font_weight(FontWeight::MEDIUM)
        .text_color(p.text_muted)
        .child(text)
}

impl Render for Usage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::{DAY, start_of};

    #[test]
    fn a_range_starts_on_its_first_day() {
        let now = 1_794_528_000_000. + 5. * 3_600_000.; // a day 5 hours in
        assert_eq!(start_of("7", now), now - 7. * DAY);
        let month = start_of("month", now);
        assert!(month <= now && now - month < 31. * DAY && month % DAY == 0.);
    }
}
