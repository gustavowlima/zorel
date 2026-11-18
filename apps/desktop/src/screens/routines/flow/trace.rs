// One routine run, step by step (the web app's src/features/run-trace.tsx): when it started, how long it took, what it
// cost and which version of the steps ran; then each step with its state, how long and how many tries, what it gave
// (the first lines, all of it on request) and why it failed. A step waiting for you points to Notifications; a write
// that may have gone out when Zorel stopped asks here: send again, skip or stop. A run still going is read again.
use std::time::Duration;

use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{editor::FlowEvent, kinds, model::Graph};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    net::types::{RoutineRunOutcome, RoutineRunState, RoutinesRunDetailSuccess, RunStep, RunStepState},
    route::Route,
    runtime,
    screens::settings::{list, note},
    state::{remote::Remote, store::Store},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        code::code_block,
        space,
    },
};

const LIVE: Duration = Duration::from_secs(2);
const PREVIEW_LINES: usize = 8;

pub struct RunTrace {
    store: Entity<Store>,
    routine: String,
    run: String,
    detail: Remote<RoutinesRunDetailSuccess>,
    graph: Option<Graph>,
    /// Why the last choice on an uncertain step didn't go through.
    failed: bool,
    /// Bumped on every open: an older run's polling stops.
    generation: u64,
}

impl EventEmitter<FlowEvent> for RunTrace {}

/// A step's state as a tone: its pill's colour.
fn tone(state: &RunStepState, p: &Palette) -> Rgba {
    match state {
        RunStepState::Running => p.accent,
        RunStepState::Done => p.success,
        RunStepState::Failed => p.danger,
        RunStepState::Skipped => p.text_muted,
        RunStepState::Waiting | RunStepState::Uncertain => p.warning,
    }
}

fn state_key(state: &RunStepState) -> &'static str {
    match state {
        RunStepState::Running => "running",
        RunStepState::Done => "done",
        RunStepState::Failed => "failed",
        RunStepState::Skipped => "skipped",
        RunStepState::Waiting => "waiting",
        RunStepState::Uncertain => "uncertain",
    }
}

fn pill(text: String, color: Rgba) -> Div {
    div()
        .flex_none()
        .px(px(space::X2))
        .py(px(1.))
        .rounded_full()
        .bg(crate::ui::motion::fade(color, 0.14))
        .type_size(Step::Label)
        .font_weight(FontWeight::MEDIUM)
        .text_color(color)
        .child(text)
}

impl RunTrace {
    pub fn new(store: Entity<Store>, routine: String, run: String, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            routine,
            run,
            detail: Remote::Loading,
            graph: None,
            failed: false,
            generation: 0,
        };
        this.load(cx);
        this
    }

    pub fn open(&mut self, routine: String, run: String, cx: &mut Context<Self>) {
        (self.routine, self.run, self.detail, self.graph, self.failed) = (routine, run, Remote::Loading, None, false);
        self.generation += 1;
        self.load(cx);
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/routines/{}/runs/{}", self.routine, self.run);
        let generation = self.generation;
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn({
                let http = http.clone();
                async move { http.get::<RoutinesRunDetailSuccess>(&path).await }
            })
            .await;
            let Ok(Ok(detail)) = got else {
                let _ = this.update(cx, |this, cx| {
                    if this.generation == generation {
                        this.detail = Remote::Failed;
                        cx.notify();
                    }
                });
                return;
            };
            // The steps of the version that ran, read once.
            let version = detail.run.version;
            let wants_graph = this.update(cx, |this, _| this.graph.is_none()).unwrap_or(false);
            let graph = match (version, wants_graph) {
                (Some(n), true) => {
                    let path = format!("/api/routines/{}/flow/versions/{}", detail.run.routine_id, n as i64);
                    runtime::spawn(async move { http.get::<Value>(&path).await })
                        .await
                        .ok()
                        .and_then(Result::ok)
                        .and_then(|v| serde_json::from_value::<Graph>(v["graph"].clone()).ok())
                }
                _ => None,
            };
            let live = !matches!(detail.run.state, RoutineRunState::Done);
            let go_on = this
                .update(cx, |this, cx| {
                    if this.generation != generation {
                        return false;
                    }
                    if graph.is_some() {
                        this.graph = graph;
                    }
                    this.detail = Remote::Ready(detail);
                    cx.notify();
                    live
                })
                .unwrap_or(false);
            if go_on {
                cx.background_executor().timer(LIVE).await;
                let _ = this.update(cx, |this, cx| {
                    if this.generation == generation {
                        this.load(cx);
                    }
                });
            }
        })
        .detach();
    }

    /// The strip's right side: how it ended, its chat, its steps.
    pub fn actions(page: &Entity<Self>, cx: &App) -> AnyElement {
        let this = page.read(cx);
        // No window here (app.rs builds the strip with `cx`): the same active palette `theme::palette` returns.
        let p = theme::current();
        let outcome = match &this.detail {
            Remote::Ready(d) => d.run.outcome.as_ref().map(|o| match o {
                RoutineRunOutcome::Nothing => ("nothing", p.text_muted),
                RoutineRunOutcome::Something => ("something", p.accent),
                RoutineRunOutcome::Needs => ("needs", p.warning),
            }),
            _ => None,
        };
        let chat = this
            .store
            .read(cx)
            .routines
            .iter()
            .find(|r| r.id == this.routine)
            .map(|r| r.chat_id.clone());
        let (to_chat, to_flow, routine) = (page.downgrade(), page.downgrade(), this.routine.clone());
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(back(page))
            .children(outcome.map(|(k, c)| pill(t!(format!("routines.runs.outcome.{k}")).into_owned(), c)))
            .when_some(chat, |d, chat| {
                d.child(
                    Button::new("trace-chat", t!("routines.openChat").into_owned())
                        .icon(IconName::MessageCircle)
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| {
                            let _ = to_chat.update(cx, |_, cx| {
                                cx.emit(FlowEvent::Navigate(Route::Chat {
                                    id: chat.clone(),
                                    at: None,
                                }))
                            });
                        }),
                )
            })
            .child(
                Button::new("trace-flow", t!("flows.edit").into_owned())
                    .icon(IconName::Workflow)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        let _ = to_flow.update(cx, |_, cx| {
                            cx.emit(FlowEvent::Navigate(Route::RoutineFlow { id: routine.clone() }))
                        });
                    }),
            )
            .into_any_element()
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let column = div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6));
        let detail = match &self.detail {
            Remote::Ready(d) => d.clone(),
            Remote::Loading => {
                return div()
                    .size_full()
                    .child(
                        column
                            .child(crate::ui::skeleton::tiles("trace-sk", 4, window, cx))
                            .child(crate::ui::skeleton::rows("trace-rows-sk", 3, window, cx)),
                    )
                    .into_any_element();
            }
            Remote::Failed => {
                return div()
                    .size_full()
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(crate::ui::scene::empty(
                        "trace-lost",
                        crate::ui::scene::Moment::Lost,
                        t!("notFound.title").into_owned(),
                        None,
                        window,
                        cx,
                    ))
                    .into_any_element();
            }
        };
        let run = &detail.run;
        let (now, l) = (format::now_ms(), format::lang());
        let took = run.started_at.map(|s| run.ended_at.unwrap_or(now) - s);
        let fact = |label: String, value: String| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .gap(px(space::X0_5))
                .child(div().type_size(Step::Body).text_color(p.text_dim).child(label))
                .child(div().truncate().child(value))
        };
        let facts = div()
            .flex()
            .gap(px(space::X4))
            .px(px(space::X4))
            .py(px(space::X3))
            .rounded(px(theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .child(fact(
                t!("flows.run.started").into_owned(),
                run.started_at
                    .map_or_else(|| t!("routines.runs.queued").into_owned(), |s| format::time(s, now, l)),
            ))
            .child(fact(
                t!("flows.run.took").into_owned(),
                took.map_or("—".into(), |ms| format::duration(ms, l)),
            ))
            .child(fact(
                t!("flows.run.cost").into_owned(),
                run.cost.filter(|c| *c > 0.).map_or_else(|| "—".into(), format::cost),
            ))
            .child(fact(
                t!("flows.run.version").into_owned(),
                run.version.map_or("—".into(), |v| format!("v{}", v as i64)),
            ));
        let steps: AnyElement = if run.version.is_none() {
            note(t!("flows.run.noSteps").into_owned(), p)
        } else if detail.steps.is_empty() {
            list(
                String::new(),
                vec![note(t!("flows.run.notYet").into_owned(), p)],
                space::X3,
                p,
            )
            .into_any_element()
        } else {
            let rows: Vec<AnyElement> = detail
                .steps
                .iter()
                .enumerate()
                .map(|(i, s)| self.step(i, s, window, cx))
                .collect();
            list(String::new(), rows, space::X3 + 28. + space::X3, p).into_any_element()
        };
        let live = !matches!(run.state, RoutineRunState::Done) && run.version.is_some() && !detail.steps.is_empty();
        let column = column
            .child(facts)
            .when(!run.summary.is_empty(), |c| {
                c.child(div().text_color(p.text_secondary).child(run.summary.clone()))
            })
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(crate::ui::layout::heading(p, t!("flows.run.steps").into_owned()))
                    .child(steps),
            )
            .when(live, |c| {
                c.child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_dim)
                        .child(t!("flows.run.resume", n = detail.steps.len().saturating_sub(1)).into_owned()),
                )
            });
        div()
            .id("trace")
            .size_full()
            .overflow_y_scroll()
            .child(column)
            .into_any_element()
    }

    /// One step: its kind, its number and name, when, how long and how many tries, its state; what it gave.
    fn step(&self, i: usize, s: &RunStep, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let (now, l) = (format::now_ms(), format::lang());
        let node = self.graph.as_ref().and_then(|g| g.node(&s.node_id)).cloned();
        let name = node.as_ref().map_or_else(|| s.node_id.clone(), kinds::title);
        let title = if i > 0 { format!("{i} · {name}") } else { name };
        let meta = [
            Some(format::time(s.started_at, now, l)),
            s.ended_at.map(|e| format::duration(e - s.started_at, l)),
            (s.attempt > 1.).then(|| tn("flows.run.tries", s.attempt as i64)),
            s.branch
                .as_deref()
                .filter(|b| matches!(*b, "yes" | "no"))
                .map(|b| t!(format!("flows.branch.{b}")).into_owned()),
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" · ");
        let lines: Vec<&str> = s.output.lines().collect();
        let cut = lines.len() > PREVIEW_LINES || s.full;
        let step_id = s.id.clone();
        div()
            .flex()
            .gap(px(space::X3))
            .px(px(space::X3))
            .py(px(space::X3))
            .child(match &node {
                Some(n) => kinds::tile(n.kind, 28., p).into_any_element(),
                None => div().size(px(28.)).into_any_element(),
            })
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X1_5))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2_5))
                            .child(div().truncate().font_weight(FontWeight::MEDIUM).child(title))
                            .child(
                                div()
                                    .flex_1()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .text_color(p.text_dim)
                                    .child(meta),
                            )
                            .child(pill(
                                t!(format!("flows.state.{}", state_key(&s.state))).into_owned(),
                                tone(&s.state, p),
                            )),
                    )
                    .when_some(node.as_ref(), |d, n| {
                        d.child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(kinds::detail(n, &[])),
                        )
                    })
                    .when_some(
                        s.error.clone().filter(|_| !matches!(s.state, RunStepState::Uncertain)),
                        |d, e| d.child(div().type_size(Step::Body).text_color(p.danger).child(e)),
                    )
                    .when(matches!(s.state, RunStepState::Waiting), |d| {
                        d.child(
                            div().flex().child(
                                Button::new(
                                    SharedString::from(format!("{}-waiting", s.id)),
                                    t!("flows.run.waiting").into_owned(),
                                )
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(|_, _, _, cx| cx.emit(FlowEvent::Navigate(Route::Inbox)))),
                            ),
                        )
                    })
                    .when(matches!(s.state, RunStepState::Uncertain), |d| {
                        d.child(self.uncertain(&s.id, p, cx))
                    })
                    .when(!s.output.is_empty(), |d| {
                        d.child(code_block(
                            &format!("{}-output", s.id),
                            p,
                            "",
                            lines.iter().take(PREVIEW_LINES).copied().collect::<Vec<_>>().join("\n"),
                        ))
                        .when(cut, |d| {
                            d.child(
                                div().flex().child(
                                    Button::new(
                                        SharedString::from(format!("{}-all", s.id)),
                                        t!("flows.run.showAll").into_owned(),
                                    )
                                    .variant(Variant::Ghost)
                                    .size(Size::Sm)
                                    .on_click(cx.listener(
                                        move |this, _, window, cx| this.show_all(step_id.clone(), window, cx),
                                    )),
                                ),
                            )
                        })
                    }),
            )
            .into_any_element()
    }

    /// A write that may have gone out: never sent again without the person's choice.
    fn uncertain(&self, step: &str, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let choice = |key: &'static str, variant: Variant, cx: &mut Context<Self>| {
            let step = step.to_string();
            Button::new(
                SharedString::from(format!("{step}-{key}")),
                t!(format!("flows.uncertain.{key}")).into_owned(),
            )
            .variant(variant)
            .size(Size::Sm)
            .on_click(cx.listener(move |this, _, _, cx| this.resolve(step.clone(), key, cx)))
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .px(px(space::X3))
            .py(px(space::X3))
            .rounded(px(theme::tokens::RADIUS_CONTROL))
            .bg(p.wait_soft)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .text_color(p.warning)
                    .font_weight(FontWeight::MEDIUM)
                    .child(crate::ui::icon::icon(IconName::ShieldAlert, 15.))
                    .child(t!("flows.uncertain.title").into_owned()),
            )
            .child(
                div().type_size(Step::Body).text_color(p.text_secondary).child(
                    if self.failed {
                        t!("flows.uncertain.failed")
                    } else {
                        t!("flows.uncertain.body")
                    }
                    .into_owned(),
                ),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(space::X1_5))
                    .child(choice("again", Variant::Primary, cx))
                    .child(choice("skip", Variant::Secondary, cx))
                    .child(choice("stop", Variant::Ghost, cx)),
            )
            .into_any_element()
    }

    fn resolve(&mut self, step: String, choice: &str, cx: &mut Context<Self>) {
        let path = format!("/api/routines/{}/runs/{}/resolve", self.routine, self.run);
        let sent = self.store.update(cx, |s, cx| {
            s.write(
                crate::state::store::Method::Post,
                path,
                json!({ "stepId": step, "choice": choice }),
                cx,
            )
        });
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.failed = !ok;
                this.load(cx);
            });
        })
        .detach();
    }

    /// The whole output, kept apart from the run, in a dialog.
    fn show_all(&mut self, step: String, window: &mut Window, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/routines/{}/runs/{}/steps/{step}/output", self.routine, self.run);
        cx.spawn_in(window, async move |_, cx| {
            let got = runtime::spawn(async move { http.get::<Value>(&path).await }).await;
            let text = got
                .ok()
                .and_then(Result::ok)
                .and_then(|v| v["text"].as_str().map(str::to_string));
            let Some(text) = text else { return };
            let _ = cx.update(|window, cx| {
                window.open_dialog(cx, move |dialog, window, _| {
                    let p = theme::palette(window);
                    crate::ui::dialog::sheet(
                        dialog,
                        window,
                        crate::ui::dialog::Width::Lg,
                        crate::ui::dialog::Sheet {
                            title: t!("flows.run.output").into_owned(),
                            description: None,
                            body: Some(
                                div()
                                    .id("trace-output")
                                    .max_h(px(480.))
                                    .overflow_y_scroll()
                                    .child(code_block("trace-output-text", p, "", text.clone()))
                                    .into_any_element(),
                            ),
                            actions: vec![
                                Button::new("close", t!("common.close").into_owned())
                                    .on_click(|_, window, cx| window.close_dialog(cx))
                                    .into_any_element(),
                            ],
                        },
                    )
                });
            });
        })
        .detach();
    }
}

/// The Back arrow: to Routines (the run's page has no other way back but the sidebar).
fn back(page: &Entity<RunTrace>) -> Button {
    let page = page.downgrade();
    Button::icon_only("trace-back", IconName::ArrowLeft, t!("flows.back").into_owned())
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(move |_, _, cx| {
            let _ = page.update(cx, |_, cx| cx.emit(FlowEvent::Navigate(Route::Routines)));
        })
}

impl Render for RunTrace {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}
