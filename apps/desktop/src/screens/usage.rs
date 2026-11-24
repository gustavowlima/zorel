// Usage (ARCHITECTURE §10.2): what the agents consumed, from Zorel's own records; the owner's approved prototype
// (2026-11-17). The strip holds the agent, the metric (cost or tokens) and the range (this month, 7 or
// 30 days; a select when the page is narrow). The page, top to bottom, 40 px between sections, each title 12 px over
// its body:
// - the hero card: the total with its range, replies, average time and tokens and one line of context, beside the days
//   as lines by model or by agent (a toggle; with an agent chosen, its own days by model), today named on the axis;
//   below `NARROW_W` of content the two stack;
// - the totals;
// - by agent: one card, a row per agent with its bar against its monthly limit (the pace's light tone behind the used
//   part) and where the month closes at this pace; a row filters the page to that agent (pressed again, every agent);
// - subscriptions: one card, a small label per provider, one line per account with its fullest window; a line opens
//   the account's sheet (its windows, the last day's readings as lines, this month on it, read again, manage);
// - by model (a proportion bar and the rows) beside by project (rows with a bar), wrapping when narrow;
// - the most expensive replies as a table (a row opens its chat; narrow, the agent and model columns go).
// Every bar is `ui/meter.rs`. Subscriptions show the API equivalent, not a charge. The rules (unknown prices, removed
// owners, the month's pace) are zorel_model::home::usage.
use std::{cell::Cell, rc::Rc};

use gpui_kit::{assets::IconName, component::tooltip::Tooltip, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;
use zorel_model::home::usage as rules;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    labels,
    net::types::{
        ProviderAccount, ProviderAccountKind, SettingsTopTurnsSuccessItem, UsageRow, UsageRowBilling, UsageSample,
    },
    route::Route,
    runtime,
    screens::model_picker::mark,
    screens::settings::Section,
    screens::sidebar_foot::{LimitWindow, windows_of},
    state::{remote::Remote, store::Store},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        chart,
        dialog::{self, Width},
        face::{self, AgentFace},
        icon::{self, icon},
        layout,
        meter::{self, Meter},
        scene::{self, Moment},
        segmented::{self, Segmented},
        select::{Mark, OnPick as SelectPick, Select, SelectOption},
        space,
    },
};

const DAY: f64 = 86_400_000.;

/// The providers in a fixed order: the order subscriptions are listed in.
const HARNESSES: [&str; 7] = [
    "codex-cli",
    "claude-cli",
    "anthropic",
    "openai",
    "openrouter",
    "ollama",
    "lmstudio",
];

/// What the numbers count, and over how long.
const RANGES: [&str; 3] = ["month", "7", "30"];
/// The day chart draws this many models or agents; the rest are one "Others" line.
const LINES: usize = 5;
/// Below this content width the hero stacks and tables drop their secondary columns.
const NARROW_W: f32 = layout::PAGE_W;

pub enum UsageEvent {
    Navigate(Route),
}

impl EventEmitter<UsageEvent> for Usage {}

pub struct Usage {
    store: Entity<Store>,
    rows: Remote<Vec<UsageRow>>,
    top: Vec<SettingsTopTurnsSuccessItem>,
    /// The last 24 hours of readings (the engine's every 5 minutes): an account's sheet draws them.
    history: Vec<UsageSample>,
    /// Cost (0) or tokens (1).
    metric: usize,
    range: usize,
    /// The day chart's lines: by model (0) or by agent (1). With an agent chosen it is always by model.
    split: usize,
    /// Only this agent's replies (its page opens Usage this way); None: every agent.
    agent: Option<String>,
    /// The accounts whose limits are being read now.
    reading: Vec<String>,
    /// Whether the page's content is narrower than `NARROW_W`, as last laid out (the strip reads it too).
    narrow: Rc<Cell<bool>>,
}

/// Where the range starts (epoch ms): the month's first UTC day, or so many days back.
fn start_of(range: &str, now: f64) -> f64 {
    match range.parse::<f64>() {
        Ok(days) => now - days * DAY,
        Err(_) => rules::month_of(now).0,
    }
}

/// The replies of the range (a day counts when it ends after the range starts), of one agent when one is chosen.
fn scoped(rows: &[UsageRow], since: f64, agent: Option<&str>) -> Vec<UsageRow> {
    rows.iter()
        .filter(|r| r.day + DAY > since && agent.is_none_or(|a| r.agent_id.as_deref() == Some(a)))
        .cloned()
        .collect()
}

fn tokens_of(r: &UsageRow) -> f64 {
    r.input_tokens + r.output_tokens
}

/// The seven chart series colours, in order (`--z-series-1…7`).
fn series(p: &tokens::Palette, i: usize) -> Rgba {
    [
        p.series_1, p.series_2, p.series_3, p.series_4, p.series_5, p.series_6, p.series_7,
    ][i % 7]
}

/// A titled section of the page: the lead title with a muted hint beside it, an action on the right, the body 12 px
/// under it.
fn section(
    p: &tokens::Palette,
    title: String,
    hint: Option<String>,
    action: Option<AnyElement>,
    body: impl IntoElement,
) -> Div {
    let hint = hint.map(|h| {
        div()
            .min_w_0()
            .truncate()
            .type_size(Step::Small)
            .text_color(p.text_muted)
            .child(h)
    });
    layout::lead_section(p, title, hint, action, body)
}

/// A small label over a block of the account's sheet.
fn label(p: &tokens::Palette, text: String) -> Div {
    div().type_step(Step::Label).text_color(p.text_muted).child(text)
}

/// A provider's logo on its tile: small (a provider's label in the card) or large (an account's sheet).
fn logo(p: &tokens::Palette, provider: &str, large: bool) -> Div {
    let glyph = if large { space::X4 } else { space::X3 };
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .when(large, |d| d.size(px(space::X6)))
        .when(!large, |d| d.size(px(space::X5)))
        .rounded(px(tokens::RADIUS_TAG))
        .bg(p.bg_control)
        .child(mark(provider, glyph, p.text))
}

/// A window's name in two parts ("Claude", "Weekly"), when its label has them.
fn window_parts(id: &str) -> (String, String) {
    let name = labels::window_label(id);
    match name.split_once(" · ") {
        Some((a, b)) => (b.to_string(), a.to_string()),
        None => (name, String::new()),
    }
}

/// A percent's colour: dim at nothing, the text while calm, the meter's warning or danger past them.
fn percent_color(used: f64, crosses: bool, p: &tokens::Palette) -> Rgba {
    match meter::tone(used, crosses) {
        _ if used <= 0. => p.text_dim,
        meter::Tone::Accent => p.text,
        tone => meter::color(tone, p),
    }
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
            split: 0,
            agent: None,
            reading: Vec::new(),
            narrow: Rc::new(Cell::new(false)),
        };
        this.reload(cx);
        this
    }

    /// Reads the days, the most expensive turns and the subscriptions' limits (each time the screen opens).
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
        self.read_limits(None, cx);
    }

    /// Reads subscriptions' limits again: one account (its sheet's button, fresh), or on open every signed-in
    /// subscription (the engine keeps a reading for four minutes). One at a time; the accounts are read again after.
    fn read_limits(&mut self, only: Option<String>, cx: &mut Context<Self>) {
        let store = self.store.read(cx);
        let ids: Vec<String> = match &only {
            Some(id) => vec![id.clone()],
            None => store
                .accounts
                .iter()
                .filter(|a| a.logged_in && matches!(a.kind, ProviderAccountKind::Subscription))
                .map(|a| a.id.clone())
                .collect(),
        };
        if ids.is_empty() {
            return;
        }
        let query = if only.is_some() { "?fresh=1" } else { "" };
        let http = store.http.clone();
        let store_entity = self.store.clone();
        self.reading.extend(ids.iter().cloned());
        cx.notify();
        let reading = ids.clone();
        cx.spawn(async move |this, cx| {
            let _ = runtime::spawn(async move {
                for id in &ids {
                    let path = format!("/api/accounts/{id}/limits{query}");
                    if let Err(e) = http.post::<_, serde_json::Value>(&path, &json!({})).await {
                        eprintln!("limits: {e}");
                    }
                }
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.reading.retain(|id| !reading.contains(id));
                cx.notify();
            });
            store_entity.update(cx, |s, cx| s.load(cx));
        })
        .detach();
    }

    /// Shows the replies of one agent (its page opens Usage this way), or of every agent.
    pub fn show_agent(&mut self, agent: Option<String>, cx: &mut Context<Self>) {
        self.agent = agent;
        cx.notify();
    }

    /// The strip's controls: the agent, the metric and the range.
    pub fn tabs(usage: &Entity<Self>, cx: &App) -> AnyElement {
        let this = usage.read(cx);
        let store = this.store.read(cx);
        let (v0, v1, v2) = (usage.downgrade(), usage.downgrade(), usage.downgrade());
        let metric: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = v0.update(cx, |this, cx| {
                this.metric = ix;
                cx.notify();
            });
        });
        let range: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = v1.update(cx, |this, cx| {
                this.range = ix;
                this.reload(cx);
                cx.notify();
            });
        });
        // The agents that have replies in the range, and "All agents" first.
        let since = start_of(RANGES[this.range], format::now_ms());
        let rows: &[UsageRow] = match &this.rows {
            Remote::Ready(r) => r.as_slice(),
            _ => &[],
        };
        let mut options = vec![SelectOption {
            id: String::new(),
            label: t!("usage.allAgents").into_owned().into(),
            mark: Mark::None,
            ..Default::default()
        }];
        options.extend(
            store
                .agents
                .iter()
                .filter(|a| {
                    rows.iter()
                        .any(|r| r.agent_id.as_deref() == Some(a.id.as_str()) && r.day + DAY > since)
                })
                .map(|a| SelectOption {
                    id: a.id.clone(),
                    label: a.name.clone().into(),
                    mark: Mark::None,
                    keys: crate::labels::model_keys(&a.model, &store.models),
                    ..Default::default()
                }),
        );
        let pick_agent: SelectPick = Rc::new(move |id, _, cx| {
            let agent = (!id.is_empty()).then(|| id.to_string());
            let _ = v2.update(cx, |this, cx| this.show_agent(agent, cx));
        });
        let names = [
            t!("usage.thisMonth").into_owned(),
            tn("usage.rangeDays", 7),
            tn("usage.rangeDays", 30),
        ];
        div()
            .flex()
            .items_center()
            .min_w_0()
            .gap(px(space::X3))
            .child(Select::new(
                "usage-agent",
                t!("usage.byAgent").into_owned(),
                options,
                this.agent.clone().unwrap_or_default(),
                pick_agent,
            ))
            // Cost or tokens.
            .child(Segmented::new(
                "usage-metric",
                t!("usage.metric").into_owned(),
                vec![
                    t!("usage.metricCost").into_owned().into(),
                    t!("usage.metricTokens").into_owned().into(),
                ],
                this.metric,
                metric,
            ))
            // Narrow, the range is a select: three tabs beside the agent overflow the strip.
            .child(if this.narrow.get() {
                let pick_range: SelectPick = Rc::new(move |id, window, cx| {
                    if let Ok(ix) = id.parse::<usize>() {
                        range(ix, window, cx);
                    }
                });
                Select::new(
                    "usage-range",
                    t!("usage.range").into_owned(),
                    names
                        .into_iter()
                        .enumerate()
                        .map(|(i, label)| SelectOption {
                            id: i.to_string(),
                            label: label.into(),
                            mark: Mark::None,
                            ..Default::default()
                        })
                        .collect(),
                    this.range.to_string(),
                    pick_range,
                )
                .into_any_element()
            } else {
                Segmented::new(
                    "usage-range",
                    t!("usage.range").into_owned(),
                    names.into_iter().map(SharedString::from).collect(),
                    this.range,
                    range,
                )
                .into_any_element()
            })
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

    /// A value, or "—" when it is cost and nothing in it has a known price (an unknown price is never $0).
    fn show_or_unpriced(&self, v: f64, known: Option<f64>) -> String {
        if self.metric == 0 && known.is_none() {
            "—".into()
        } else {
            self.show(v)
        }
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let now = format::now_ms();
        let since = start_of(RANGES[self.range], now);
        let narrow = self.narrow.get();
        // The page's column measures itself: crossing NARROW_W redraws the page and the strip (the app observes it).
        let flag = self.narrow.clone();
        let measure = canvas(
            move |b, window, cx| {
                let now_narrow = f32::from(b.size.width) < NARROW_W;
                if flag.replace(now_narrow) != now_narrow {
                    cx.notify(window.current_view());
                }
            },
            |_, _, _, _| (),
        )
        .w_full()
        .h_0();
        let page = div()
            .flex()
            .flex_col()
            .gap(px(space::X10))
            .w_full()
            .max_w(px(layout::PANEL_W))
            .mx_auto()
            .when(narrow, |d| d.px(px(space::X5)))
            .when(!narrow, |d| d.px(px(space::X8)))
            .py(px(space::X6))
            .child(measure);
        let all: Vec<UsageRow> = match &self.rows {
            Remote::Ready(r) => r.clone(),
            // The page's shape while the days come.
            Remote::Loading => {
                return div()
                    .id("usage")
                    .size_full()
                    .overflow_y_scroll()
                    .child(
                        page.child(crate::ui::skeleton::card("usage-sk-headline", 340., window, cx))
                            .child(crate::ui::skeleton::card("usage-sk-limits", 280., window, cx)),
                    )
                    .into_any_element();
            }
            Remote::Failed => {
                let p = theme::palette(window);
                let retry = cx.listener(|this, _, _, cx| {
                    this.rows = Remote::Loading;
                    this.reload(cx);
                    cx.notify();
                });
                return div()
                    .id("usage")
                    .size_full()
                    .overflow_y_scroll()
                    .child(page.child(layout::retry_row(
                        p,
                        "usage-retry",
                        t!("usage.failed").into_owned(),
                        retry,
                    )))
                    .into_any_element();
            }
        };
        let rows = scoped(&all, since, self.agent.as_deref());
        let turns: f64 = rows.iter().map(|r| r.turns).sum();
        let page = if turns == 0. {
            page.child(scene::empty(
                "usage-empty",
                Moment::Meter,
                t!("usage.empty").into_owned(),
                None,
                window,
                cx,
            ))
            .children(self.subscriptions(now, narrow, window, cx))
        } else {
            page.child(self.hero(&rows, since, now, narrow, window, cx))
                .child(
                    div()
                        .id("usage-totals")
                        .test_support()
                        .child(self.totals(&rows, narrow, window)),
                )
                .child(self.by_agent(&rows, &all, now, narrow, window, cx))
                .children(self.subscriptions(now, narrow, window, cx))
                .child(
                    div()
                        .flex()
                        .flex_wrap()
                        .gap(px(space::X10))
                        .child(self.by_model(&rows, window, cx))
                        .child(self.by_project(&rows, window, cx)),
                )
                .child(self.top_turns(narrow, window, cx))
        };
        div()
            .id("usage")
            .size_full()
            .overflow_y_scroll()
            .child(page)
            .into_any_element()
    }

    /// The day chart's lines: (key, name, colour) of the biggest few by the metric. By agent, each in its hue (no agent
    /// or a removed one in the dim tone); by model, the series colours in rank order.
    fn stacks(&self, rows: &[UsageRow], by_model: bool, p: &tokens::Palette, cx: &App) -> Vec<(String, String, Rgba)> {
        let store = self.store.read(cx);
        let groups = rules::ranked(
            rules::group_by(rows, |r| self.stack_key(r, by_model, cx), |r| self.value(r)),
            false,
        );
        groups
            .iter()
            .take(LINES)
            .enumerate()
            .map(|(n, g)| {
                let color = match (by_model, store.agent(&g.key)) {
                    (true, _) => series(p, n),
                    (false, Some(_)) => face::hue(p, store.tone(Some(&g.key))),
                    (false, None) => p.text_dim,
                };
                (g.key.clone(), g.label.clone(), color)
            })
            .collect()
    }

    /// A reply's line in the day chart, with its name: its model, or its agent ("No agent", "Removed").
    fn stack_key(&self, r: &UsageRow, by_model: bool, cx: &App) -> (String, String) {
        let store = self.store.read(cx);
        if by_model {
            return (r.model.clone(), labels::model_name(&r.model, &store.models));
        }
        let name = r
            .agent_id
            .as_deref()
            .and_then(|id| store.agent(id))
            .map(|a| a.name.clone());
        (
            r.agent_id.clone().unwrap_or_default(),
            rules::owner(
                r.agent_id.as_deref(),
                name,
                t!("usage.noAgent").into_owned(),
                t!("usage.removed").into_owned(),
            ),
        )
    }

    /// The hero: the total with its range, replies, average time and tokens and a line of context, beside the days as
    /// lines (by model or agent; one agent's days by model). Narrow, they stack.
    fn hero(
        &self,
        rows: &[UsageRow],
        since: f64,
        now: f64,
        narrow: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let lang = format::lang();
        let total: f64 = rows.iter().map(|r| self.value(r)).sum();
        let turns = rows.iter().map(|r| r.turns).sum::<f64>();
        let tokens: f64 = rows.iter().map(tokens_of).sum();
        let duration: f64 = rows.iter().map(|r| r.duration_ms).sum();
        // The known cost of the range: none when no reply has a price (the number then reads "—").
        let known = rules::known_cost(rows.iter().map(|r| r.cost));
        // The providers the range holds, by share of the metric.
        let mut providers: Vec<(String, f64)> = Vec::new();
        for r in rows {
            let h = labels::split_model(&r.model).0.to_string();
            match providers.iter_mut().find(|(k, _)| *k == h) {
                Some(e) => e.1 += self.value(r),
                None => providers.push((h, self.value(r))),
            }
        }
        providers.sort_by(|a, b| b.1.total_cmp(&a.1));
        let mut context = match providers.as_slice() {
            [(h, _)] => t!("usage.allFrom", provider = labels::provider_label(h)).into_owned(),
            many => many
                .iter()
                .map(|(h, v)| {
                    format!(
                        "{} {}",
                        labels::provider_label(h),
                        format::percent(rules::share(*v, total))
                    )
                })
                .collect::<Vec<_>>()
                .join(" · "),
        };
        if self.metric == 0 && rows.iter().any(|r| matches!(r.billing, UsageRowBilling::Subscription)) {
            context = format!("{context}. {}", t!("usage.subscriptionNote"));
        }
        let range_name = match RANGES[self.range].parse::<i64>() {
            Ok(days) => tn("usage.days", days),
            Err(_) => t!("usage.thisMonth").into_owned(),
        };
        let unit = if self.metric == 0 {
            t!("usage.apiEstimate")
        } else {
            t!("usage.tokensInOut")
        };
        // The cost's hover hint: a subscription's cost is what the same use would cost by API, not a charge.
        let tip = t!("usage.costHint").into_owned();
        let number = div()
            .id("usage-total")
            .type_step(Step::Display)
            .tabular_nums()
            .child(self.show_or_unpriced(total, known))
            .when(self.metric == 0, |d| {
                d.tooltip(move |window, cx| Tooltip::new(tip.clone()).build(window, cx))
            });
        let stat = |label: String, value: String| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .gap(px(space::X0_5))
                .child(
                    div()
                        .type_step(Step::Label)
                        .text_color(p.text_muted)
                        .truncate()
                        .child(label),
                )
                .child(div().type_step(Step::Title).tabular_nums().child(value))
        };
        // The other unit: the tokens beside money, the API equivalent beside tokens.
        let other = if self.metric == 0 {
            stat(t!("usage.tokens").into_owned(), format::compact(tokens))
        } else {
            stat(
                t!("usage.apiEquivalent").into_owned(),
                known.map_or_else(|| "—".to_string(), format::cost),
            )
        };
        let summary = div()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .when(narrow, |d| d.w_full())
            .when(!narrow, |d| d.w(px(layout::MENU_W)).flex_none())
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(format!("{range_name} · {unit}")),
                    )
                    .child(number),
            )
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .child(stat(t!("usage.replies").into_owned(), format::compact(turns)))
                    .child(stat(
                        t!("usage.avgTime").into_owned(),
                        format::duration(duration / turns.max(1.), lang),
                    ))
                    .child(other),
            )
            .child(div().type_size(Step::Small).text_color(p.text_muted).child(context));
        let store = self.store.read(cx);
        let metric = if self.metric == 0 {
            t!("usage.metricCost")
        } else {
            t!("usage.metricTokens")
        };
        let title = match self.agent.as_deref() {
            Some(id) => t!("usage.chart.agent", metric = metric, agent = store.agent_name(Some(id))).into_owned(),
            None if self.split == 0 => t!("usage.chart.byModel", metric = metric).into_owned(),
            None => t!("usage.chart.byAgent", metric = metric).into_owned(),
        };
        let view = cx.entity().downgrade();
        let split: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.split = ix;
                this.agent = None;
                cx.notify();
            });
        });
        let chart = self.days_chart(rows, since, now, window, cx);
        let plot = div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .gap(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .min_w_0()
                            .truncate()
                            .type_size(Step::Small)
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(p.text_secondary)
                            .child(title),
                    )
                    .child(Segmented::new(
                        "usage-split",
                        t!("usage.splitBy").into_owned(),
                        vec![
                            t!("usage.byModel").into_owned().into(),
                            t!("usage.byAgent").into_owned().into(),
                        ],
                        self.split,
                        split,
                    )),
            )
            .child(div().h(px(space::X14 * 5.)).child(chart));
        layout::card(p)
            .flex()
            .p(px(layout::CONTENT_PAD))
            .when(narrow, |d| d.flex_col().gap(px(space::X6)))
            .when(!narrow, |d| d.gap(px(space::X7)))
            .child(summary)
            .child(plot)
            .into_any_element()
    }

    /// The days of the range as lines: one per model (or agent) of the biggest few and one for the rest, a column per
    /// day from the range's first to today (named "Today" and drawn stronger on the axis).
    fn days_chart(&self, rows: &[UsageRow], since: f64, now: f64, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let lang = format::lang();
        let first = (since / DAY).floor() * DAY;
        let days = (((now / DAY).floor() * DAY - first) / DAY) as usize + 1;
        let by_model = self.split == 0 || self.agent.is_some();
        let stacks = self.stacks(rows, by_model, p, cx);
        let mut lines: Vec<chart::Series> = stacks
            .iter()
            .map(|(_, name, color)| chart::Series {
                name: name.clone().into(),
                color: *color,
                values: vec![0.; days],
                tips: Vec::new(),
            })
            .collect();
        let mut others = vec![0f32; days];
        for r in rows {
            let i = ((r.day - first) / DAY).round() as isize;
            if !(0..days as isize).contains(&i) {
                continue;
            }
            let key = self.stack_key(r, by_model, cx).0;
            match stacks.iter().position(|(k, ..)| *k == key) {
                Some(n) => lines[n].values[i as usize] += self.value(r) as f32,
                None => others[i as usize] += self.value(r) as f32,
            }
        }
        if others.iter().any(|v| *v > 0.) {
            lines.push(chart::Series {
                name: t!("usage.others").into_owned().into(),
                color: p.border_strong,
                values: others,
                tips: Vec::new(),
            });
        }
        let peak = lines.iter().flat_map(|s| s.values.iter().copied()).fold(0f32, f32::max);
        let day_labels: Vec<SharedString> = (0..days)
            .map(|i| {
                if i + 1 == days {
                    t!("usage.today").into_owned().into()
                } else {
                    format::day_month(first + i as f64 * DAY + DAY / 2., lang).into()
                }
            })
            .collect();
        let metric = self.metric;
        let show: Rc<dyn Fn(f32) -> String> = Rc::new(move |v| {
            if metric == 0 {
                format::cost(v as f64)
            } else {
                format::compact(v as f64)
            }
        });
        chart::lines(
            "usage-days",
            day_labels,
            lines,
            chart::nice_top(peak),
            show,
            chart::Options {
                mark: Some(days - 1),
                total: Some(t!("usage.total").into_owned().into()),
                straight: false,
            },
            window,
            cx,
        )
    }

    /// Four quiet totals: tokens in and out, read from the cache, written out, and the average turn (two by
    /// two when narrow).
    fn totals(&self, rows: &[UsageRow], narrow: bool, window: &Window) -> AnyElement {
        let p = theme::palette(window);
        let input: f64 = rows.iter().map(|r| r.input_tokens).sum();
        let cached: f64 = rows.iter().map(|r| r.cached_tokens).sum();
        let output: f64 = rows.iter().map(|r| r.output_tokens).sum();
        let turns: f64 = rows.iter().map(|r| r.turns).sum::<f64>().max(1.);
        let total: f64 = rows.iter().map(|r| self.value(r)).sum();
        let tile = |label: String, value: String| {
            layout::card(p)
                .flex()
                .flex_col()
                .flex_1()
                .when(narrow, |d| d.min_w(px(layout::PILL_NARROW_W)))
                .gap(px(space::X1))
                .p(px(layout::CONTENT_PAD))
                .child(div().type_step(Step::Small).text_color(p.text_muted).child(label))
                .child(div().type_step(Step::Title).tabular_nums().child(value))
        };
        div()
            .flex()
            .flex_wrap()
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

    /// By agent: one card, a row per agent of the range: its face, name, harness, model and replies; its bar against its
    /// monthly token limit with the pace's light tone behind ("On pace, closes the month at 12%", or in amber "hits the
    /// limit on 21 Nov"); an agent without a limit shows its share of the range. A row filters the page to its agent;
    /// pressed again, every agent.
    fn by_agent(
        &self,
        rows: &[UsageRow],
        all: &[UsageRow],
        now: f64,
        narrow: bool,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let lang = format::lang();
        let store = self.store.read(cx);
        let groups = rules::ranked(
            rules::group_by(rows, |r| self.stack_key(r, false, cx), |r| self.value(r)),
            false,
        );
        let range_tokens: f64 = rows.iter().map(tokens_of).sum();
        let (month, _) = rules::month_of(now);
        let agent_rows: Vec<AnyElement> = groups
            .iter()
            .map(|g| {
                let agent = store.agent(&g.key);
                let key = if g.key.is_empty() { "none" } else { g.key.as_str() };
                let replies: f64 = rows
                    .iter()
                    .filter(|r| r.agent_id.as_deref().unwrap_or_default() == g.key)
                    .map(|r| r.turns)
                    .sum();
                let detail = match agent {
                    Some(a) => format!(
                        "{} · {} · {}",
                        labels::provider_label(labels::split_model(&a.model).0),
                        labels::model_name(&a.model, &store.models),
                        tn("usage.turnCount", replies as i64)
                    ),
                    None => tn("usage.turnCount", replies as i64),
                };
                let limit = agent.and_then(|a| a.monthly_tokens).filter(|l| *l > 0.);
                let (bar, figure, of, note, warn) = match limit {
                    Some(limit) => {
                        let month_tokens: f64 = all
                            .iter()
                            .filter(|r| r.day >= month && r.agent_id.as_deref() == Some(g.key.as_str()))
                            .map(tokens_of)
                            .sum();
                        let pace = rules::month_pace(month_tokens, limit, now);
                        let note = match (pace.used >= 1., pace.hits_on) {
                            (true, _) => t!("usage.overLimit").into_owned(),
                            (false, Some(day)) => t!(
                                "usage.paceHits",
                                date = format::day_month(month + (day as f64 - 0.5) * DAY, lang)
                            )
                            .into_owned(),
                            (false, None) => {
                                t!("usage.paceCloses", share = format::percent(pace.projected)).into_owned()
                            }
                        };
                        let of = t!(
                            "usage.ofLimit",
                            limit = format::compact(limit),
                            share = format::percent(pace.used)
                        )
                        .into_owned();
                        let bar = Meter::limit(format!("usage-agent-bar-{key}"), pace.used).pace(pace.projected);
                        (bar, format::compact(month_tokens), of, note, pace.over())
                    }
                    None => {
                        let share = rules::share(g.tokens, range_tokens);
                        (
                            Meter::share(format!("usage-agent-bar-{key}"), share),
                            format::compact(g.tokens),
                            t!("usage.tokens").into_owned(),
                            t!("usage.noLimitShare", share = format::percent(share)).into_owned(),
                            false,
                        )
                    }
                };
                let pick = agent.map(|a| a.id.clone());
                let chosen = self.agent.as_deref() == Some(g.key.as_str());
                let leading: AnyElement = match agent {
                    Some(_) => AgentFace::new(
                        SharedString::from(format!("usage-face-{}", g.key)),
                        store.tone(Some(&g.key)),
                    )
                    .size(face::FACE_M)
                    .into_any_element(),
                    None => div()
                        .size(px(face::FACE_M))
                        .flex_none()
                        .rounded_full()
                        .bg(p.bg_control)
                        .into_any_element(),
                };
                div()
                    .id(SharedString::from(format!("usage-agent-{key}")))
                    .test_support()
                    .role(Role::Button)
                    .aria_label(g.label.clone())
                    .aria_selected(chosen)
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap_x(px(space::X6))
                    .gap_y(px(space::X3))
                    .p(px(space::X3))
                    .rounded(px(tokens::RADIUS_ITEM))
                    .border_1()
                    .border_color(if chosen { p.accent_line } else { motion_clear(p) })
                    .when(chosen, |d| d.bg(p.accent_faint))
                    .when_some(pick, |d, id| {
                        d.cursor_pointer()
                            .when(!chosen, |d| d.hover(|d| d.bg(p.bg_control)))
                            .on_click(cx.listener(move |this, _, _, cx| {
                                let next = (this.agent.as_deref() != Some(id.as_str())).then(|| id.clone());
                                this.show_agent(next, cx)
                            }))
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X3))
                            .min_w_0()
                            .when(narrow, |d| d.w_full())
                            .when(!narrow, |d| d.w(px(layout::PILL_NARROW_W)).flex_none())
                            .child(leading)
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .min_w_0()
                                    .child(div().truncate().font_weight(FontWeight::MEDIUM).child(g.label.clone()))
                                    .child(
                                        div()
                                            .truncate()
                                            .type_size(Step::Small)
                                            .text_color(p.text_muted)
                                            .child(detail),
                                    ),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .gap(px(space::X1_5))
                            .child(bar)
                            .child(
                                div()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .when(warn, |d| d.font_weight(FontWeight::MEDIUM))
                                    .text_color(if warn { p.warning } else { p.text_muted })
                                    .child(note),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .items_end()
                            .flex_none()
                            .w(px(space::X14 * 2.))
                            .tabular_nums()
                            .child(div().font_weight(FontWeight::SEMIBOLD).child(figure))
                            .child(div().type_size(Step::Small).text_color(p.text_muted).child(of)),
                    )
                    .into_any_element()
            })
            .collect();
        section(
            p,
            t!("usage.agents").into_owned(),
            Some(t!("usage.agentsHint").into_owned()),
            None,
            layout::rows(p).children(agent_rows),
        )
        .into_any_element()
    }

    /// Every subscription, signed-out ones too, in one card: a small label per provider (its logo and name) and a
    /// hairline between providers; one line per account: its name and identity, its fullest window's name and bar, its
    /// percent and a chevron. A line opens the account's sheet. Manage opens Providers.
    fn subscriptions(&self, now: f64, narrow: bool, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let mut subs: Vec<ProviderAccount> = self
            .store
            .read(cx)
            .accounts
            .iter()
            .filter(|a| matches!(a.kind, ProviderAccountKind::Subscription))
            .cloned()
            .collect();
        if subs.is_empty() {
            return None;
        }
        let rank = |provider: &str| HARNESSES.iter().position(|h| *h == provider).unwrap_or(HARNESSES.len());
        subs.sort_by(|a, b| {
            rank(&a.provider)
                .cmp(&rank(&b.provider))
                .then(a.provider.cmp(&b.provider))
        });
        let manage = Button::new("usage-manage", t!("usage.manage").into_owned())
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(cx.listener(|_, _, _, cx| {
                cx.emit(UsageEvent::Navigate(Route::Settings {
                    section: Section::Providers,
                    provider: None,
                    skill: None,
                }))
            }));
        let mut providers: Vec<String> = Vec::new();
        for a in &subs {
            if !providers.contains(&a.provider) {
                providers.push(a.provider.clone());
            }
        }
        let blocks: Vec<AnyElement> = providers
            .iter()
            .enumerate()
            .map(|(n, provider)| {
                let lines: Vec<AnyElement> = subs
                    .iter()
                    .filter(|a| a.provider == *provider)
                    .map(|a| self.account_line(a, now, narrow, window, cx))
                    .collect();
                div()
                    .flex()
                    .flex_col()
                    .when(n > 0, |d| {
                        d.mt(px(space::X1))
                            .pt(px(space::X1))
                            .border_t_1()
                            .border_color(p.border)
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .px(px(space::X2_5))
                            .pt(px(space::X2_5))
                            .pb(px(space::X1_5))
                            .child(logo(p, provider, false))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text_secondary)
                                    .child(labels::provider_label(provider)),
                            ),
                    )
                    .children(lines)
                    .into_any_element()
            })
            .collect();
        Some(
            section(
                p,
                t!("usage.subscriptions").into_owned(),
                None,
                Some(manage.into_any_element()),
                layout::card(p).flex().flex_col().children(blocks),
            )
            .into_any_element(),
        )
    }

    /// One account's line: its name and identity, its fullest window (name and bar; "Nothing used" at nothing), its
    /// percent and a chevron; "Limited until …" when rate-limited, "No reading yet" before its first reading.
    fn account_line(
        &self,
        a: &ProviderAccount,
        now: f64,
        narrow: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let lang = format::lang();
        let windows: Vec<LimitWindow> = windows_of(a, now);
        let head = windows.iter().max_by(|x, y| x.1.total_cmp(&y.1));
        let middle: AnyElement = match (a.limited_until, head) {
            (Some(until), _) => div()
                .flex_1()
                .min_w_0()
                .truncate()
                .type_size(Step::Small)
                .text_color(p.warning)
                .child(t!("failover.limitedUntil", time = format::time(until, now, lang)).into_owned())
                .into_any_element(),
            (None, None) => div()
                .flex_1()
                .min_w_0()
                .truncate()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!("usage.noReading").into_owned())
                .into_any_element(),
            (None, Some((id, _, _, pace))) => {
                let name = if pace.used > 0. {
                    labels::window_label(id)
                } else {
                    t!("usage.nothingUsed").into_owned()
                };
                div()
                    .flex()
                    .flex_1()
                    .min_w_0()
                    .items_center()
                    .gap(px(space::X2_5))
                    .when(!narrow, |d| {
                        d.child(
                            div()
                                .w(px(space::X14 * 2.))
                                .flex_none()
                                .truncate()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(name),
                        )
                    })
                    .child(div().flex_1().min_w_0().child(
                        Meter::limit(format!("usage-sub-bar-{}", a.id), pace.used).crosses(pace.runs_out_at.is_some()),
                    ))
                    .into_any_element()
            }
        };
        let percent = head.map(|(_, _, _, pace)| {
            div()
                .w(px(space::X10))
                .flex_none()
                .text_right()
                .tabular_nums()
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(percent_color(pace.used, pace.runs_out_at.is_some(), p))
                .child(format::percent(pace.used))
        });
        let id = a.id.clone();
        div()
            .id(SharedString::from(format!("usage-sub-{}", a.id)))
            .test_support()
            .role(Role::Button)
            .aria_label(a.label.clone())
            .flex()
            .items_center()
            .gap(px(space::X4))
            .min_h(px(tokens::CONTROL_H_LG))
            .px(px(space::X2_5))
            .py(px(space::X1_5))
            .rounded(px(tokens::RADIUS_ITEM))
            .cursor_pointer()
            .hover(|d| d.bg(p.bg_control))
            .on_click(cx.listener(move |this, _, window, cx| this.open_account(id.clone(), window, cx)))
            .child(
                div()
                    .flex()
                    .items_baseline()
                    .gap(px(space::X1_5))
                    .min_w_0()
                    .when(narrow, |d| d.flex_1())
                    .when(!narrow, |d| d.w(px(layout::PILL_NARROW_W)).flex_none())
                    .child(div().flex_none().font_weight(FontWeight::MEDIUM).child(a.label.clone()))
                    .child(
                        div()
                            .min_w_0()
                            .truncate()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(a.identity.clone().unwrap_or_default()),
                    ),
            )
            .child(middle)
            .children(percent)
            .child(icon(IconName::ChevronRight, icon::XS).text_color(p.text_dim))
            .into_any_element()
    }

    /// Opens an account's sheet over the page. It draws from this screen each time (a new reading shows at once).
    fn open_account(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        use gpui_kit::component::WindowExt as _;
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, cx| {
            let dialog = dialog::frame(dialog, window, Width::Lg);
            match view.upgrade() {
                Some(view) => {
                    let body = view.update(cx, |this, cx| this.account_sheet(&id, window, cx));
                    dialog.child(body)
                }
                None => dialog,
            }
        });
    }

    /// An account's sheet: its logo, name and identity, Close; its limits (each window with its bar, percent and when
    /// it resets); the last day's readings as straight lines (a reset reads as a drop); this month on it (replies,
    /// tokens and the API equivalent, as far as the replies say); when it was read, Read again and Manage account.
    fn account_sheet(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let lang = format::lang();
        let now = format::now_ms();
        let Some(a) = self.store.read(cx).accounts.iter().find(|a| a.id == id).cloned() else {
            return div().into_any_element();
        };
        let windows = windows_of(&a, now);
        let header = div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .child(logo(p, &a.provider, true))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(div().truncate().type_step(Step::Title).child(a.label.clone()))
                    .child(
                        div().truncate().type_size(Step::Small).text_color(p.text_muted).child(
                            [a.identity.clone(), Some(labels::provider_label(&a.provider))]
                                .into_iter()
                                .flatten()
                                .collect::<Vec<_>>()
                                .join(" · "),
                        ),
                    ),
            )
            .child(
                Button::icon_only("usage-account-close", IconName::Close, t!("common.close").into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(|_, window, cx| {
                        use gpui_kit::component::WindowExt as _;
                        window.close_dialog(cx)
                    }),
            );
        let limit_rows: Vec<AnyElement> = windows
            .iter()
            .map(|(wid, _, resets, pace)| {
                let (family, span) = window_parts(wid);
                let crosses = pace.runs_out_at.is_some();
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X4))
                    .py(px(space::X2_5))
                    .border_t_1()
                    .border_color(p.border)
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .min_w_0()
                            .w(px(space::X14 * 2.))
                            .flex_none()
                            .child(div().truncate().font_weight(FontWeight::MEDIUM).child(family))
                            .child(
                                div()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(span),
                            ),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .child(Meter::limit(format!("usage-limit-{}-{wid}", a.id), pace.used).crosses(crosses)),
                    )
                    .child(
                        div()
                            .w(px(space::X12))
                            .flex_none()
                            .text_right()
                            .tabular_nums()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(percent_color(pace.used, crosses, p))
                            .child(format::percent(pace.used)),
                    )
                    .child(
                        div()
                            .w(px(space::X14 * 2.))
                            .flex_none()
                            .text_right()
                            .truncate()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(
                                resets
                                    .map(|at| t!("usage.resets", time = format::time(at, now, lang)).into_owned())
                                    .unwrap_or_default(),
                            ),
                    )
                    .into_any_element()
            })
            .collect();
        let limits = div()
            .flex()
            .flex_col()
            .child(label(p, t!("usage.limits").into_owned()).pb(px(space::X1_5)))
            .when_some(a.limited_until, |d, until| {
                d.child(
                    div()
                        .pb(px(space::X1_5))
                        .type_size(Step::Small)
                        .text_color(p.warning)
                        .child(t!("failover.limitedUntil", time = format::time(until, now, lang)).into_owned()),
                )
            })
            .when(windows.is_empty(), |d| {
                d.child(
                    div()
                        .py(px(space::X2_5))
                        .border_t_1()
                        .border_color(p.border)
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(t!("usage.noReading").into_owned()),
                )
            })
            .children(limit_rows);
        let history = self.limit_history(&a, &windows, now, window, cx).map(|chart| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2_5))
                .child(label(p, t!("usage.historyDay").into_owned()))
                .child(div().h(px(space::X14 * 3.)).child(chart))
        });
        // This month on the account, from the replies' records: what they say, nothing more.
        let (month, _) = rules::month_of(now);
        let month_rows: Vec<&UsageRow> = match &self.rows {
            Remote::Ready(rows) => rows
                .iter()
                .filter(|r| r.day >= month && r.account_id.as_deref() == Some(a.id.as_str()))
                .collect(),
            _ => Vec::new(),
        };
        let stat = |name: String, value: String| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().type_size(Step::Small).text_color(p.text_muted).child(name))
                .child(div().tabular_nums().font_weight(FontWeight::SEMIBOLD).child(value))
        };
        let replies: f64 = month_rows.iter().map(|r| r.turns).sum();
        let tokens: f64 = month_rows.iter().map(|r| tokens_of(r)).sum();
        let cost = rules::known_cost(month_rows.iter().map(|r| r.cost));
        let this_month = div()
            .flex()
            .flex_col()
            .child(label(p, t!("usage.thisMonthAccount").into_owned()).pb(px(space::X1_5)))
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .pt(px(space::X2_5))
                    .border_t_1()
                    .border_color(p.border)
                    .child(stat(t!("usage.replies").into_owned(), format::compact(replies)))
                    .child(stat(t!("usage.tokens").into_owned(), format::compact(tokens)))
                    .children(cost.map(|c| stat(t!("usage.apiEquivalent").into_owned(), format::cost(c)))),
            );
        let reading = self.reading.contains(&a.id);
        let (read_id, manage_provider) = (a.id.clone(), a.provider.clone());
        let footer = div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X2))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .type_size(Step::Small)
                    .text_color(p.text_muted)
                    .child(
                        a.usage
                            .as_ref()
                            .map(|u| t!("usage.readAgo", age = format::age(u.read_at, now, lang)).into_owned())
                            .unwrap_or_default(),
                    ),
            )
            .child(
                Button::new("usage-account-read", t!("usage.readAgain").into_owned())
                    .icon(IconName::RefreshCw)
                    .variant(Variant::Ghost)
                    .disabled(reading || !a.logged_in)
                    .on_click(cx.listener(move |this, _, _, cx| this.read_limits(Some(read_id.clone()), cx))),
            )
            .child(
                Button::new("usage-account-manage", t!("usage.manageAccount").into_owned())
                    .variant(Variant::Secondary)
                    .on_click(cx.listener(move |_, _, window, cx| {
                        use gpui_kit::component::WindowExt as _;
                        window.close_dialog(cx);
                        cx.emit(UsageEvent::Navigate(Route::Settings {
                            section: Section::Providers,
                            provider: Some(manage_provider.clone()),
                            skill: None,
                        }))
                    })),
            );
        div()
            .id("usage-account")
            .test_support()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .text_color(p.text)
            .child(header)
            .child(limits)
            .children(history)
            .child(this_month)
            .child(footer)
            .into_any_element()
    }

    /// An account's last day: one straight line per window, from the engine's readings (every 5 minutes) to now. Only
    /// readings that saw this account's windows (older ones predate them: no false zeros); None with no reading.
    fn limit_history(
        &self,
        a: &ProviderAccount,
        windows: &[LimitWindow],
        now: f64,
        window: &mut Window,
        cx: &mut App,
    ) -> Option<AnyElement> {
        let p = theme::palette(window);
        let lang = format::lang();
        let samples: Vec<&UsageSample> = self
            .history
            .iter()
            .filter(|s| now - s.at <= DAY && s.limits.iter().flatten().any(|l| l.account == a.id))
            .collect();
        if samples.is_empty() || windows.is_empty() {
            return None;
        }
        let mut times: Vec<f64> = samples.iter().map(|s| s.at).collect();
        times.push(now);
        // Every other series first, so neighbouring windows read apart.
        const ORDER: [usize; 5] = [0, 3, 2, 4, 1];
        let lines: Vec<chart::Series> = windows
            .iter()
            .enumerate()
            .map(|(n, (id, used, ..))| {
                let mut values: Vec<f32> = samples
                    .iter()
                    .map(|s| {
                        s.limits
                            .iter()
                            .flatten()
                            .find(|l| l.account == a.id && l.window == *id)
                            .map_or(0., |l| l.used as f32)
                    })
                    .collect();
                values.push(*used as f32);
                chart::Series {
                    name: labels::window_label(id).into(),
                    color: series(p, ORDER[n % ORDER.len()]),
                    values,
                    tips: Vec::new(),
                }
            })
            .collect();
        let time_labels: Vec<SharedString> = times.iter().map(|at| format::clock(*at, lang).into()).collect();
        let show: Rc<dyn Fn(f32) -> String> = Rc::new(|v| format::percent(v as f64 / 100.));
        Some(chart::lines(
            format!("limits-{}", a.id),
            time_labels,
            lines,
            100.,
            show,
            chart::Options {
                straight: true,
                ..Default::default()
            },
            window,
            cx,
        ))
    }

    /// By model: the models' shares as one stacked bar, then each model with its harness, value and share. The colours
    /// follow the day chart's by model.
    fn by_model(&self, rows: &[UsageRow], window: &Window, cx: &App) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let groups = rules::ranked(
            rules::group_by(
                rows,
                |r| (r.model.clone(), labels::model_name(&r.model, &store.models)),
                |r| self.value(r),
            ),
            false,
        );
        let total: f64 = groups.iter().map(|g| g.value).sum();
        let color = |n: usize| if n < LINES { series(p, n) } else { p.border_strong };
        let proportion = Meter::stacked(
            "usage-models-bar",
            groups
                .iter()
                .enumerate()
                .map(|(n, g)| (rules::share(g.value, total), color(n)))
                .collect(),
        );
        let model_rows = groups.iter().enumerate().map(|(n, g)| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .py(px(space::X2_5))
                .border_b_1()
                .border_color(p.border)
                .child(div().flex_none().size(px(space::X2)).rounded_full().bg(color(n)))
                .child(
                    div()
                        .flex()
                        .items_baseline()
                        .gap(px(space::X1_5))
                        .flex_1()
                        .min_w_0()
                        .child(div().flex_none().child(g.label.clone()))
                        .child(
                            div()
                                .min_w_0()
                                .truncate()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(labels::provider_label(labels::split_model(&g.key).0)),
                        ),
                )
                .child(
                    div()
                        .w(px(space::X14 * 2.))
                        .flex_none()
                        .text_right()
                        .tabular_nums()
                        .text_color(p.text_secondary)
                        .child(self.show_or_unpriced(g.value, g.cost)),
                )
                .child(
                    div()
                        .w(px(space::X12))
                        .flex_none()
                        .text_right()
                        .tabular_nums()
                        .text_color(p.text_muted)
                        .child(format::percent(rules::share(g.value, total))),
                )
        });
        div()
            .flex_1()
            .flex_basis(px(layout::LIST_W))
            .min_w_0()
            .child(section(
                p,
                t!("usage.models").into_owned(),
                None,
                None,
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(proportion)
                    .children(model_rows),
            ))
            .into_any_element()
    }

    /// By project: each project of the range with a bar against the biggest and its value ("No project" for the loose
    /// chats, "Removed" once a project is gone).
    fn by_project(&self, rows: &[UsageRow], window: &Window, cx: &App) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let groups = rules::ranked(
            rules::group_by(
                rows,
                |r| {
                    let name = r
                        .project_id
                        .as_deref()
                        .and_then(|id| store.projects.iter().find(|pr| pr.id == id))
                        .map(|pr| pr.name.clone());
                    (
                        r.project_id.clone().unwrap_or_default(),
                        rules::owner(
                            r.project_id.as_deref(),
                            name,
                            t!("usage.looseChats").into_owned(),
                            t!("usage.removed").into_owned(),
                        ),
                    )
                },
                |r| self.value(r),
            ),
            false,
        );
        let top = groups.first().map_or(1., |g| g.value.max(f64::MIN_POSITIVE));
        let project_rows = groups.iter().map(|g| {
            let key = if g.key.is_empty() { "none" } else { g.key.as_str() };
            div()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .py(px(space::X2_5))
                .border_b_1()
                .border_color(p.border)
                .child(div().flex_1().min_w_0().truncate().child(g.label.clone()))
                .child(
                    div()
                        .w(px(space::X14 * 2.))
                        .flex_none()
                        .child(Meter::share(format!("usage-project-bar-{key}"), g.value / top)),
                )
                .child(
                    div()
                        .w(px(space::X14 * 2.))
                        .flex_none()
                        .text_right()
                        .tabular_nums()
                        .text_color(p.text_secondary)
                        .child(self.show_or_unpriced(g.value, g.cost)),
                )
        });
        div()
            .flex_1()
            .flex_basis(px(layout::LIST_W))
            .min_w_0()
            .child(section(
                p,
                t!("usage.projects").into_owned(),
                None,
                None,
                div().flex().flex_col().children(project_rows),
            ))
            .into_any_element()
    }

    /// The most expensive replies in the range (the engine's top ten), as a table: the reply (its chat), the agent, the
    /// model, its tokens, its cost and when; narrow, the agent, model and tokens columns go. A row opens its
    /// chat.
    fn top_turns(&self, narrow: bool, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let now = format::now_ms();
        let lang = format::lang();
        let col = |w: Pixels, text: String| div().w(w).flex_none().truncate().child(text);
        let num = |w: Pixels, text: String| col(w, text).text_right().tabular_nums();
        let head = div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X2_5))
            .pb(px(space::X2))
            .border_b_1()
            .border_color(p.border)
            .type_step(Step::Label)
            .text_color(p.text_muted)
            .child(div().flex_1().child(t!("usage.colReply").into_owned()))
            .when(!narrow, |d| {
                d.child(col(px(space::X14 * 2.), t!("usage.byAgent").into_owned()))
                    .child(col(px(space::X14 * 2.), t!("usage.byModel").into_owned()))
            })
            .when(!narrow, |d| {
                d.child(num(px(space::X14), t!("usage.tokens").into_owned()))
            })
            .child(num(px(space::X14), t!("usage.metricCost").into_owned()))
            .child(num(px(space::X14), t!("usage.colWhen").into_owned()));
        let rows: Vec<AnyElement> = self
            .top
            .iter()
            .map(|turn| {
                let chat = turn.chat_id.clone();
                let agent = store.agent_name(turn.agent_id.as_deref());
                let hue = face::hue(p, store.tone(turn.agent_id.as_deref()));
                let model = labels::model_name(&turn.model, &store.models);
                let age = format::age(turn.at, now, lang);
                let size = format::compact(turn.input_tokens + turn.output_tokens);
                // Its accessible name: agent, model, age and its size in tokens.
                let detail = format!("{agent} · {model} · {age} · {size}");
                div()
                    .id(SharedString::from(format!("top-turn-{}", turn.turn_id)))
                    .test_support()
                    .role(Role::Link)
                    .aria_label(detail)
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X2_5))
                    .py(px(space::X2_5))
                    .border_b_1()
                    .border_color(p.border)
                    .rounded(px(tokens::RADIUS_ITEM))
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control))
                    .child(div().flex_1().min_w_0().truncate().child(turn.chat_title.clone()))
                    .when(!narrow, |d| {
                        d.child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X1_5))
                                .w(px(space::X14 * 2.))
                                .flex_none()
                                .text_color(p.text_secondary)
                                .child(div().flex_none().size(px(space::X3)).rounded_full().bg(hue))
                                .child(div().min_w_0().truncate().child(agent.clone())),
                        )
                        .child(col(px(space::X14 * 2.), model.clone()).text_color(p.text_secondary))
                    })
                    .when(!narrow, |d| {
                        d.child(num(px(space::X14), size.clone()).text_color(p.text_secondary))
                    })
                    .child(num(px(space::X14), format::cost(turn.cost)).font_weight(FontWeight::MEDIUM))
                    .child(num(px(space::X14), age).text_color(p.text_muted))
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(UsageEvent::Navigate(Route::Chat {
                            id: chat.clone(),
                            at: None,
                        }))
                    }))
                    .into_any_element()
            })
            .collect();
        let body = if rows.is_empty() {
            div()
                .text_color(p.text_muted)
                .child(t!("usage.noTopTurns").into_owned())
                .into_any_element()
        } else {
            div().flex().flex_col().child(head).children(rows).into_any_element()
        };
        section(
            p,
            t!("usage.topTurns").into_owned(),
            Some(t!("usage.topTurnsHint").into_owned()),
            None,
            body,
        )
        .into_any_element()
    }
}

/// A row's line while it isn't chosen: clear, so choosing never shifts it.
fn motion_clear(p: &tokens::Palette) -> Rgba {
    crate::ui::motion::fade(p.accent_line, 0.)
}

impl Render for Usage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, Entity, IntoElement, Render, TestAppContext, Window, WindowHandle, base::Root, div,
        prelude::*, px, size, test::TestWindowExt as _,
    };
    use serde_json::json;

    use super::{DAY, Usage, start_of};
    use crate::format;
    use crate::net::types::{Agent, ProviderAccount, SettingsTopTurnsSuccessItem, UsageRow};
    use crate::screens::agents::testing::{frame, host, recording_engine, store_at};
    use crate::state::{prefs::Prefs, remote::Remote, store::StoreData};
    use crate::ui::layout;

    #[test]
    fn a_range_starts_on_its_first_day() {
        let now = 1_794_528_000_000. + 5. * 3_600_000.; // a day 5 hours in
        assert_eq!(start_of("7", now), now - 7. * DAY);
        let month = start_of("month", now);
        assert!(month <= now && now - month < 31. * DAY && month % DAY == 0.);
    }

    /// The page as the app shows it: its strip (the agent, the metric and the range) over the screen.
    struct Page {
        usage: Entity<Usage>,
    }

    impl Render for Page {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            div()
                .size_full()
                .child(Usage::tabs(&self.usage, cx))
                .child(self.usage.clone())
        }
    }

    /// Whether an element with this id is on a frame drawn now.
    fn shows(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .expect("the window is open")
    }

    /// The page in a window, its store set by `setup` and its days by `rows` (the engine never answers, so they stay).
    fn page(
        cx: &mut TestAppContext,
        setup: impl FnOnce(&mut StoreData),
        rows: Vec<UsageRow>,
        top: Vec<SettingsTopTurnsSuccessItem>,
    ) -> (WindowHandle<Root>, Entity<Usage>) {
        let (url, _sent) = recording_engine();
        let store = store_at(cx, &url, |s| {
            s.loaded = true;
            setup(s);
        });
        cx.update(|cx| cx.set_global(Prefs::default()));
        let held = std::rc::Rc::new(std::cell::RefCell::new(None));
        let keep = held.clone();
        let window = host(cx, move |_, cx| {
            let usage = cx.new(|cx| Usage::new(store, cx));
            usage.update(cx, |u, _| {
                u.rows = Remote::Ready(rows);
                u.top = top;
            });
            *keep.borrow_mut() = Some(usage.clone());
            cx.new(|_| Page { usage })
        });
        let usage = held.borrow().clone().expect("the page's usage");
        (window, usage)
    }

    fn row(agent: Option<&str>, account: Option<&str>, now: f64) -> UsageRow {
        serde_json::from_value(json!({
            "day": (now / DAY).floor() * DAY, "projectId": null, "agentId": agent, "model": "claude-cli/sonnet",
            "accountId": account, "turns": 3, "inputTokens": 9000, "outputTokens": 1000, "cachedTokens": 0,
            "durationMs": 6000, "cost": 0.3, "billing": "subscription"
        }))
        .expect("a usage row")
    }

    fn agent(id: &str, name: &str, monthly: Option<f64>) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": monthly, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn subscription(id: &str, now: f64) -> ProviderAccount {
        serde_json::from_value(json!({
            "id": id, "label": "Work", "kind": "subscription", "provider": "claude-cli", "isDefault": true,
            "identity": "Claude Team", "installed": true, "loggedIn": false, "loggingIn": false, "limitedUntil": null,
            "createdAt": 0, "usage": { "readAt": now, "windows": [
                { "id": "five_hour", "usedPercent": 21, "resetsAt": now + 3_600_000. },
                { "id": "seven_day", "usedPercent": 72, "resetsAt": now + 3. * DAY }
            ] }
        }))
        .expect("an account")
    }

    /// Two agents' replies today (Ana with a monthly limit, Bia without) and one subscription.
    fn page_with_agents(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<Usage>) {
        let now = format::now_ms();
        page(
            cx,
            |s| {
                s.agents = vec![agent("ana", "Ana", Some(1_000_000.)), agent("bia", "Bia", None)];
                s.accounts = vec![subscription("work", now)];
            },
            vec![row(Some("ana"), Some("work"), now), row(Some("bia"), None, now)],
            Vec::new(),
        )
    }

    // The page offers the cost or tokens metric and the totals, and a top reply's name carries its size in tokens.
    #[gpui_kit::test]
    async fn the_metric_the_totals_and_the_reply_size_show(cx: &mut TestAppContext) {
        let now = format::now_ms();
        let top: SettingsTopTurnsSuccessItem = serde_json::from_value(json!({
            "turnId": "t1", "chatId": "c1", "chatTitle": "Ideas", "agentId": null, "model": "claude-cli/sonnet",
            "accountId": null, "inputTokens": 1200, "outputTokens": 300, "cost": 0.5, "billing": "api", "at": now
        }))
        .expect("a top reply");
        let (window, _) = page(cx, |_| {}, vec![row(None, Some("home"), now)], vec![top]);
        assert!(shows(cx, window, "usage-metric"), "the cost or tokens metric");
        assert!(shows(cx, window, "usage-totals"), "the totals");
        let reply_name = |cx: &mut TestAppContext| {
            frame(cx, window);
            cx.update_window(window.into(), |_, window, _| {
                window
                    .find("top-turn-t1".to_string())
                    .label()
                    .expect("the top reply has a name")
                    .to_string()
            })
            .expect("the window is open")
        };
        assert!(
            reply_name(cx).ends_with(&format!(" · {}", format::compact(1500.))),
            "a reply's name ends with its size in tokens"
        );
    }

    // A click on an agent's row filters the whole page to it, as the strip's select does; a second click shows every
    // agent again.
    #[gpui_kit::test]
    async fn a_click_on_an_agent_row_filters_the_page_and_a_second_click_clears_it(cx: &mut TestAppContext) {
        let (window, usage) = page_with_agents(cx);
        assert!(shows(cx, window, "usage-agent-ana") && shows(cx, window, "usage-agent-bia"));
        assert!(
            shows(cx, window, "usage-agent-bar-ana"),
            "a limited agent's bar is the meter"
        );
        cx.update_window(window.into(), |_, window, cx| window.click("usage-agent-ana", cx))
            .expect("the window is open");
        frame(cx, window);
        assert_eq!(usage.read_with(cx, |u, _| u.agent.clone()), Some("ana".to_string()));
        assert!(
            !shows(cx, window, "usage-agent-bia"),
            "only the chosen agent's replies are left"
        );
        cx.update_window(window.into(), |_, window, cx| window.click("usage-agent-ana", cx))
            .expect("the window is open");
        frame(cx, window);
        assert_eq!(
            usage.read_with(cx, |u, _| u.agent.clone()),
            None,
            "pressed again: every agent"
        );
        assert!(shows(cx, window, "usage-agent-bia"));
    }

    // An account's line opens its sheet: a dialog with its limits and the way to read it again or manage it.
    #[gpui_kit::test]
    async fn an_account_line_opens_its_sheet(cx: &mut TestAppContext) {
        use gpui_kit::component::WindowExt as _;
        let (window, _) = page_with_agents(cx);
        // Taller than the host's square: the totals above push the subscriptions past its fold.
        cx.simulate_window_resize(window.into(), size(px(layout::PANEL_W), px(layout::PANEL_W * 2.)));
        assert!(shows(cx, window, "usage-sub-work"), "the subscription has its line");
        assert!(
            shows(cx, window, "usage-sub-bar-work"),
            "with its fullest window's meter"
        );
        let open = |cx: &mut TestAppContext| {
            cx.update_window(window.into(), |_, window, cx| window.has_active_dialog(cx))
                .expect("the window is open")
        };
        assert!(!open(cx));
        cx.update_window(window.into(), |_, window, cx| window.click("usage-sub-work", cx))
            .expect("the window is open");
        frame(cx, window);
        assert!(open(cx), "the line opens a dialog");
        assert!(shows(cx, window, "usage-account"), "the account's sheet");
        assert!(
            shows(cx, window, "usage-limit-work-seven_day"),
            "each window has its meter"
        );
        assert!(shows(cx, window, "usage-account-manage") && shows(cx, window, "usage-account-read"));
    }

    /// Whether the range is shown as tabs (its options) rather than a select (its trigger).
    fn range_is_tabs(cx: &mut TestAppContext, window: WindowHandle<Root>) -> bool {
        frame(cx, window);
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            let tabs = window.try_find("usage-range-option-0".to_string()).is_some();
            let select = window.try_find("usage-range-trigger".to_string()).is_some();
            assert_ne!(tabs, select, "the range is drawn one way at a time");
            tabs
        })
        .expect("the window is open")
    }

    // Narrow (a 760 px window: under 720 px of content) the range is a select, so the strip keeps it whole beside the
    // agent, and the page stacks; wide again, tabs.
    #[gpui_kit::test]
    async fn a_narrow_page_turns_the_range_into_a_select(cx: &mut TestAppContext) {
        let (window, usage) = page_with_agents(cx);
        assert!(range_is_tabs(cx, window), "wide: the range's tabs");
        cx.simulate_window_resize(window.into(), size(px(layout::PAGE_W), px(layout::PANEL_W)));
        assert!(!range_is_tabs(cx, window), "narrow: a select");
        assert!(usage.read_with(cx, |u, _| u.narrow.get()));
        cx.simulate_window_resize(window.into(), size(px(layout::LIST_W * 4.), px(layout::PANEL_W)));
        assert!(range_is_tabs(cx, window), "wide again");
    }

    // The strip's controls stay inside the window at the width where the range turns from a select into tabs (the
    // tabs are the widest form), and a little wider: a regression here overflowed the strip.
    #[gpui_kit::test]
    async fn the_strip_fits_the_window_at_the_narrow_limit(cx: &mut TestAppContext) {
        let (window, _usage) = page_with_agents(cx);
        let page = px(layout::PAGE_W);
        for wide in [
            page,
            page + px(crate::ui::space::X10),
            page + px(crate::ui::space::X10 * 3.),
        ] {
            cx.simulate_window_resize(window.into(), size(wide, px(layout::PANEL_W)));
            let width = f32::from(wide);
            frame(cx, window);
            frame(cx, window);
            let right = cx
                .update_window(window.into(), |_, window, _| {
                    [
                        "usage-agent-trigger",
                        "usage-metric-option-1",
                        "usage-range-option-2",
                        "usage-range-trigger",
                    ]
                    .iter()
                    .filter_map(|id| window.try_find(id.to_string()))
                    .map(|s| f32::from(s.bounds().origin.x + s.bounds().size.width))
                    .fold(0.0_f32, f32::max)
                })
                .expect("the window is open");
            assert!(right <= width, "at {width} px the strip ends at {right} px");
        }
    }
}
