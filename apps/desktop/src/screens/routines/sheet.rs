// Routines › a routine at a glance (the web's RoutineSheet), opened from the week: whose it is and when it runs (and
// on/off), the run that was pressed, what you can do with it (run now, its chat, its history), and its runs, 50 at a
// time, which the person can clear. Nothing opens on its own: the chat only when asked.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;

use super::{Routines, RoutinesEvent, runs::run_row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{McpServer, Routine, RoutineRun},
    route::Route,
    runtime,
    screens::settings::{divider, list, note},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        long_list::LongList,
        space,
    },
};

/// The runs the server gives a page of (its history is 50 a page; a shorter page is the last one).
pub(super) const PAGE: usize = 50;
/// The history's box as a share of the window's height: the runs scroll inside it (a sheet has no height of its own).
const HISTORY_SHARE: f32 = 0.4;

/// When a routine runs, in a few words: off, when the day starts, what it watches (its connector and tool), its next
/// time, or on demand.
pub(crate) fn when_of(r: &Routine, now: f64, servers: &[McpServer]) -> String {
    if !r.enabled {
        return t!("routines.off").into_owned();
    }
    if r.on_day_start {
        return t!("routines.dayStart").into_owned();
    }
    if let Some(watch) = &r.watch {
        let server = servers
            .iter()
            .find(|s| s.id == watch.server_id)
            .map_or("?", |s| s.name.as_str());
        return t!("routines.watching", server = server, tool = watch.tool.as_str()).into_owned();
    }
    match r.next_run_at {
        Some(at) => t!("routines.next", when = format::time(at, now, format::lang())).into_owned(),
        None => t!("routines.onDemand").into_owned(),
    }
}

/// The history as the sheet holds it: the runs loaded so far (newest first; None while the first page is read), whether
/// older ones remain, whether a page is being read, the clear waiting for its confirmation, and the list that shows the
/// runs (ui/long_list: only the runs in view are built).
#[derive(Default)]
struct History {
    runs: Option<Vec<RoutineRun>>,
    more: bool,
    busy: bool,
    confirm: bool,
    list: LongList,
}

/// One run as a row of the history's list: what it shows, whether a hairline comes above it, and what pressing it does.
struct HistoryRow {
    run: RoutineRun,
    divided: bool,
    open: Option<crate::ui::Action>,
}

/// The runs as a long list in a box of their own: only the runs in view are built, and a page more is more rows. The
/// box is a share of the window's height, so the runs scroll inside the sheet.
fn history_box(
    history: &RefCell<History>,
    runs: &[RoutineRun],
    open_run: &dyn Fn(&RoutineRun) -> Option<crate::ui::Action>,
    window: &mut Window,
) -> AnyElement {
    let p = theme::palette(window);
    let now = format::now_ms();
    let rows: Vec<(String, HistoryRow)> = runs
        .iter()
        .enumerate()
        .map(|(i, run)| {
            let row = HistoryRow {
                run: run.clone(),
                divided: i > 0,
                open: open_run(run),
            };
            (run.id.clone(), row)
        })
        .collect();
    let listed = history
        .borrow_mut()
        .list
        .list(rows, move |row, _, _| history_row(row, now, p));
    let height = window.viewport_size().height * HISTORY_SHARE;
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(crate::ui::layout::heading(p, t!("routines.history").into_owned()))
        .child(
            div()
                .h(height)
                .p(px(tokens::INSET_CARD))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .child(listed.size_full()),
        )
        .into_any_element()
}

/// One run's row in the history: a hairline above it (unless it is the first), then the run.
fn history_row(row: &HistoryRow, now: f64, p: &theme::tokens::Palette) -> AnyElement {
    div()
        .id(SharedString::from(format!("sheet-run-{}", row.run.id)))
        .test_support()
        .flex()
        .flex_col()
        // The hairline is the top border of an empty box (no height of its own), starting past the run's dot.
        .when(row.divided, |d| {
            d.child(
                div()
                    .ml(px(space::X8))
                    .mr(px(space::X2))
                    .border_t_1()
                    .border_color(divider(p)),
            )
        })
        .child(run_row(&row.run, now, row.open.clone(), p))
        .into_any_element()
}

impl Routines {
    /// The routine's sheet; `run` is the run pressed on the week (none for a coming one).
    pub(crate) fn sheet_dialog(
        page: &Entity<Self>,
        routine: String,
        run: Option<String>,
        window: &mut Window,
        cx: &mut App,
    ) {
        let store = page.read(cx).store.clone();
        let Some(r) = store.read(cx).routines.iter().find(|r| r.id == routine).cloned() else {
            return;
        };
        let history: Rc<RefCell<History>> = Rc::default();
        let http = store.read(cx).http.clone();
        {
            let (http, path, filled) = (http.clone(), format!("/api/routines/{}/runs", r.id), history.clone());
            window
                .spawn(cx, async move |cx| {
                    let got = runtime::spawn(async move { http.get::<Vec<RoutineRun>>(&path).await }).await;
                    let runs = got.ok().and_then(Result::ok).unwrap_or_default();
                    {
                        let mut h = filled.borrow_mut();
                        h.more = runs.len() >= PAGE;
                        h.runs = Some(runs);
                    }
                    let _ = cx.update(|window, _| window.refresh());
                })
                .detach();
        }
        // Older runs: the page after the last one loaded (its createdAt is the cursor the server takes).
        let load_more: crate::ui::Action = {
            let (http, id, history) = (http.clone(), r.id.clone(), history.clone());
            Rc::new(move |window: &mut Window, cx: &mut App| {
                let before = {
                    let mut h = history.borrow_mut();
                    let Some(last) = h.runs.as_ref().and_then(|l| l.last()).map(|x| x.created_at as i64) else {
                        return;
                    };
                    if h.busy {
                        return;
                    }
                    h.busy = true;
                    last
                };
                let (http, path, history) = (
                    http.clone(),
                    format!("/api/routines/{id}/runs?before={before}"),
                    history.clone(),
                );
                window
                    .spawn(cx, async move |cx| {
                        let got = runtime::spawn(async move { http.get::<Vec<RoutineRun>>(&path).await }).await;
                        {
                            let mut h = history.borrow_mut();
                            h.busy = false;
                            if let Some(older) = got.ok().and_then(Result::ok) {
                                h.more = older.len() >= PAGE;
                                h.runs.get_or_insert_with(Vec::new).extend(older);
                            }
                        }
                        let _ = cx.update(|window, _| window.refresh());
                    })
                    .detach();
            })
        };
        // Clearing: asked first (inline, under the history), then DELETE; the list empties at once when it lands.
        let clear: crate::ui::Action = {
            let (http, id, history) = (http.clone(), r.id.clone(), history.clone());
            Rc::new(move |window: &mut Window, cx: &mut App| {
                {
                    let mut h = history.borrow_mut();
                    h.confirm = false;
                    h.busy = true;
                }
                let (http, path, history) = (http.clone(), format!("/api/routines/{id}/runs"), history.clone());
                window
                    .spawn(cx, async move |cx| {
                        let got = runtime::spawn(async move { http.delete(&path).await }).await;
                        {
                            let mut h = history.borrow_mut();
                            h.busy = false;
                            if got.ok().and_then(Result::ok).is_some() {
                                h.runs = Some(Vec::new());
                                h.more = false;
                            }
                        }
                        let _ = cx.update(|window, _| window.refresh());
                    })
                    .detach();
            })
        };
        let page = page.clone();
        window.open_dialog(cx, move |dialog, window, cx| {
            let p = theme::palette(window);
            let now = format::now_ms();
            // Read live: the switch and Run now change it while the sheet is open.
            let (r, agent, tone, servers) = {
                let s = store.read(cx);
                let r = s
                    .routines
                    .iter()
                    .find(|x| x.id == routine)
                    .cloned()
                    .unwrap_or_else(|| r.clone());
                let (agent, tone) = (s.agent_name(Some(&r.agent_id)), s.tone(Some(&r.agent_id)));
                (r, agent, tone, page.read(cx).servers.clone())
            };
            let error = page.read(cx).error.clone();
            let go = |route: Route| {
                let page = page.clone();
                move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
                    window.close_dialog(cx);
                    page.update(cx, |_, cx| cx.emit(RoutinesEvent::Navigate(route.clone())));
                }
            };
            let toggle: crate::ui::switch::OnToggle = {
                let (page, id) = (page.clone(), r.id.clone());
                Rc::new(move |on, _, cx| page.update(cx, |this, cx| this.patch(&id, json!({ "enabled": on }), cx)))
            };
            let who = div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(AgentFace::new("sheet-face", tone).size(32.))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .child(div().truncate().font_weight(FontWeight::MEDIUM).child(agent.clone()))
                        .child(
                            div()
                                .truncate()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(when_of(&r, now, &servers)),
                        ),
                )
                .child(crate::ui::switch::bare(
                    "sheet-on",
                    t!("routines.enabled", name = r.name).into_owned(),
                    r.enabled,
                    toggle,
                    window,
                    cx,
                ));
            let (run_page, run_id) = (page.clone(), r.id.clone());
            let actions = div()
                .flex()
                .flex_wrap()
                .gap(px(space::X2))
                .child(
                    Button::new("sheet-run", t!("routines.runNow").into_owned())
                        .icon(IconName::Play)
                        .variant(Variant::Primary)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| run_page.update(cx, |this, cx| this.run_now(run_id.clone(), cx))),
                )
                .child(
                    Button::new("sheet-flow", t!("flows.edit").into_owned())
                        .icon(IconName::Workflow)
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(go(Route::RoutineFlow { id: r.id.clone() })),
                )
                .child(
                    Button::new("sheet-chat", t!("routines.openChat").into_owned())
                        .icon(IconName::MessageCircle)
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(go(Route::Chat {
                            id: r.chat_id.clone(),
                            at: None,
                        })),
                )
                .child(
                    Button::new("sheet-agent", t!("routines.openAgent", name = agent).into_owned())
                        .icon(IconName::Orbit)
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(go(Route::Agent { id: r.agent_id.clone() })),
                );
            let open_run = |x: &RoutineRun| -> Option<crate::ui::Action> {
                let route = match x.version {
                    Some(_) => Route::RoutineRun {
                        id: r.id.clone(),
                        run: x.id.clone(),
                    },
                    // A run's chat opens on the run's reply (parity 7.15).
                    None if x.message_id.is_some() => Route::Chat {
                        id: r.chat_id.clone(),
                        at: x.message_id.clone(),
                    },
                    None => return None,
                };
                let page = page.clone();
                Some(Rc::new(move |window: &mut Window, cx: &mut App| {
                    window.close_dialog(cx);
                    page.update(cx, |_, cx| cx.emit(RoutinesEvent::Navigate(route.clone())));
                }))
            };
            let (loaded, more, busy, confirm) = {
                let h = history.borrow();
                (h.runs.clone(), h.more, h.busy, h.confirm)
            };
            let pressed = loaded
                .as_ref()
                .and_then(|l| l.iter().find(|x| Some(&x.id) == run.as_ref()).cloned());
            let history_view: AnyElement = match &loaded {
                None => crate::ui::skeleton::rows("sheet-runs-sk", 3, window, cx),
                Some(l) if l.is_empty() => list(
                    t!("routines.history").into_owned(),
                    vec![note(t!("routines.runs.empty").into_owned(), p)],
                    space::X8,
                    p,
                )
                .into_any_element(),
                Some(l) => history_box(&history, l, &open_run, window),
            };
            let (clear_run, more_run, ask_clear) = (clear.clone(), load_more.clone(), history.clone());
            let history_actions = if confirm {
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(note(t!("routines.runs.clearBody").into_owned(), p))
                    .child(
                        div()
                            .flex()
                            .gap(px(space::X2))
                            .child(
                                Button::new("history-cancel", t!("common.cancel").into_owned())
                                    .variant(Variant::Ghost)
                                    .size(Size::Sm)
                                    .on_click({
                                        let history = history.clone();
                                        move |_, window, _| {
                                            history.borrow_mut().confirm = false;
                                            window.refresh();
                                        }
                                    }),
                            )
                            .child(
                                Button::new("history-clear", t!("routines.runs.clear").into_owned())
                                    .variant(Variant::Destructive)
                                    .size(Size::Sm)
                                    .on_click(move |_, window, cx| clear_run(window, cx)),
                            ),
                    )
                    .into_any_element()
            } else {
                div()
                    .flex()
                    .justify_between()
                    .gap(px(space::X2))
                    .child(
                        Button::new("history-clear-ask", t!("routines.runs.clear").into_owned())
                            .icon(IconName::Trash)
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .disabled(loaded.as_ref().is_none_or(Vec::is_empty) || busy)
                            .on_click(move |_, window, _| {
                                ask_clear.borrow_mut().confirm = true;
                                window.refresh();
                            }),
                    )
                    .when(more && !busy, |d| {
                        d.child(
                            Button::new("history-more", t!("routines.runs.more").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(move |_, window, cx| more_run(window, cx)),
                        )
                    })
                    .into_any_element()
            };
            let body = div()
                .flex()
                .flex_col()
                .gap(px(space::X5))
                .child(who)
                .when_some(pressed, |d, x| {
                    d.child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(space::X2))
                            .child(crate::ui::layout::heading(p, t!("routines.thisRun").into_owned()))
                            .child(list(
                                String::new(),
                                vec![run_row(&x, now, open_run(&x), p)],
                                space::X3,
                                p,
                            )),
                    )
                })
                .child(actions)
                .when_some(error, |d, e| {
                    d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
                })
                .child(history_view)
                .child(history_actions);
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Lg,
                crate::ui::dialog::Sheet {
                    title: r.name.clone(),
                    description: None,
                    body: Some(body.into_any_element()),
                    actions: vec![
                        Button::new("close", t!("common.close").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                    ],
                },
            )
        });
    }
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: the parent glob-imports gpui_kit, whose `test` macro would otherwise shadow it.
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt as _,
    };
    use serde_json::json;

    use super::{History, history_box};
    use crate::{net::types::RoutineRun, screens::home::harness};

    /// The history's box in a window of its own, over the history the test sets.
    struct Runs {
        history: Rc<RefCell<History>>,
    }

    impl Render for Runs {
        fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let runs = self.history.borrow().runs.clone().unwrap_or_default();
            history_box(&self.history, &runs, &|_| None, window)
        }
    }

    /// A run of the routine as the engine lists it.
    fn run(i: usize) -> RoutineRun {
        harness::wire(json!({
            "id": format!("run-{i}"), "routineId": "routine-1", "trigger": "schedule", "label": null, "state": "done",
            "outcome": "nothing", "summary": format!("Run {i} found nothing"), "report": null, "turnId": null,
            "messageId": null, "triageTokens": 0, "cost": null, "held": false, "deliveredAt": null,
            "deliveryNote": null, "readAt": null, "createdAt": 1.0 + i as f64, "startedAt": null, "endedAt": null,
            "version": null, "chatId": "chat-1"
        }))
    }

    #[gpui_kit::test]
    async fn a_long_history_mounts_the_runs_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
        harness::globals(cx);
        let history: Rc<RefCell<History>> = Rc::default();
        history.borrow_mut().runs = Some((0..500).map(run).collect());
        let window = cx.update(|cx| {
            let view = history.clone();
            let (window, _) =
                gpui_kit::open_window(harness::options(), cx, move |_, cx| cx.new(|_| Runs { history: view }))
                    .expect("the window opens");
            window.downcast::<Root>().expect("the window's root")
        });
        // The runs whose rows the frame drew: the ones a person can see, with the overscan.
        let mounted = |cx: &mut TestAppContext| {
            harness::frame(cx, window, |w| {
                (0..500)
                    .filter(|i| w.try_find(format!("sheet-run-run-{i}")).is_some())
                    .collect::<Vec<usize>>()
            })
        };
        let top = mounted(cx);
        assert!(top.contains(&0), "the first run is in view");
        assert!(
            !top.is_empty() && top.len() < 20,
            "{} of 500 runs mounted at the top",
            top.len()
        );
        history.borrow().list.state().scroll_to_end();
        let end = mounted(cx);
        assert!(
            end.contains(&499) && !end.contains(&0),
            "the last run is in view after scrolling"
        );
        assert!(
            !end.is_empty() && end.len() < 20,
            "{} of 500 runs mounted at the end",
            end.len()
        );
    }
}
