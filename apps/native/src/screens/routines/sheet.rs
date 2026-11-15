// Routines › a routine at a glance (the web's RoutineSheet), opened from the week: whose it is and when it runs (and
// on/off), the run that was pressed, what you can do with it (run now, its chat, its history), and its last runs.
// Nothing opens on its own: the chat only when asked.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;

use super::{Routines, RoutinesEvent, runs::run_row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{Routine, RoutineRun},
    route::Route,
    runtime,
    screens::settings::{list, note},
    theme,
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        space,
    },
};

/// When a routine runs, in a few words: off, when the day starts, on what's new, its next time, or on demand.
pub(super) fn when_of(r: &Routine, now: f64) -> String {
    match () {
        _ if !r.enabled => t!("routines.off").into_owned(),
        _ if r.on_day_start => t!("routines.dayStart").into_owned(),
        _ if r.watch.is_some() => t!("flows.trigger.watch").into_owned(),
        _ => match r.next_run_at {
            Some(at) => t!("routines.next", when = format::time(at, now, format::lang())).into_owned(),
            None => t!("routines.onDemand").into_owned(),
        },
    }
}

impl Routines {
    /// The routine's sheet; `run` is the run pressed on the week (none for a coming one).
    pub(super) fn sheet_dialog(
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
        let runs: Rc<RefCell<Option<Vec<RoutineRun>>>> = Rc::default();
        let (http, path, filled) = (
            store.read(cx).http.clone(),
            format!("/api/routines/{}/runs", r.id),
            runs.clone(),
        );
        window
            .spawn(cx, async move |cx| {
                let got = runtime::spawn(async move { http.get::<Vec<RoutineRun>>(&path).await }).await;
                *filled.borrow_mut() = Some(got.ok().and_then(Result::ok).unwrap_or_default());
                let _ = cx.update(|window, _| window.refresh());
            })
            .detach();
        let page = page.clone();
        window.open_dialog(cx, move |dialog, window, cx| {
            let p = theme::palette(window);
            let now = format::now_ms();
            // Read live: the switch and Run now change it while the sheet is open.
            let (r, agent, tone) = {
                let s = store.read(cx);
                let r = s
                    .routines
                    .iter()
                    .find(|x| x.id == routine)
                    .cloned()
                    .unwrap_or_else(|| r.clone());
                let (agent, tone) = (s.agent_name(Some(&r.agent_id)), s.tone(Some(&r.agent_id)));
                (r, agent, tone)
            };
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
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(when_of(&r, now)),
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
                        .on_click(go(Route::Chat { id: r.chat_id.clone() })),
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
                    None if x.message_id.is_some() => Route::Chat { id: r.chat_id.clone() },
                    None => return None,
                };
                let page = page.clone();
                Some(Rc::new(move |window: &mut Window, cx: &mut App| {
                    window.close_dialog(cx);
                    page.update(cx, |_, cx| cx.emit(RoutinesEvent::Navigate(route.clone())));
                }))
            };
            let loaded = runs.borrow().clone();
            let pressed = loaded
                .as_ref()
                .and_then(|l| l.iter().find(|x| Some(&x.id) == run.as_ref()).cloned());
            let history: AnyElement = match loaded {
                None => crate::ui::skeleton::rows("sheet-runs-sk", 3, window, cx),
                Some(l) => {
                    let rows: Vec<AnyElement> = if l.is_empty() {
                        vec![note(t!("routines.runs.empty").into_owned(), p)]
                    } else {
                        l.iter().take(20).map(|x| run_row(x, now, open_run(x), p)).collect()
                    };
                    list(t!("routines.history").into_owned(), rows, space::X3 + 8. + space::X3, p).into_any_element()
                }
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
                .child(history);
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
