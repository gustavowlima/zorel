// Routines › a routine's runs (its history) and deleting it.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{component::WindowExt as _, *};
use rust_i18n::t;
use serde_json::Value;

use crate::{
    format,
    net::types::{Routine, RoutineRun, RoutineRunOutcome, RoutineRunState},
    runtime,
    screens::settings::{list, note},
    state::store::{Method, Store},
    theme,
    ui::{
        button::{Button, Variant},
        space,
    },
};

/// A routine's runs, newest first: how each ended, its summary, when and what started it.
pub(super) fn history_dialog(store: &Entity<Store>, r: &Routine, window: &mut Window, cx: &mut App) {
    let runs: Rc<RefCell<Option<Vec<RoutineRun>>>> = Rc::default();
    let http = store.read(cx).http.clone();
    let path = format!("/api/routines/{}/runs", r.id);
    let filled = runs.clone();
    window
        .spawn(cx, async move |cx| {
            let got = runtime::spawn(async move { http.get::<Vec<RoutineRun>>(&path).await }).await;
            *filled.borrow_mut() = Some(got.ok().and_then(Result::ok).unwrap_or_default());
            let _ = cx.update(|window, _| window.refresh());
        })
        .detach();
    let (title, store) = (t!("routines.historyFor", name = r.name).into_owned(), store.clone());
    window.open_dialog(cx, move |dialog, window, cx| {
        let p = theme::palette(window);
        let now = format::now_ms();
        let body: AnyElement = match runs.borrow().as_ref() {
            None => crate::ui::skeleton::rows("routine-runs-sk", 3, window, cx),
            Some(runs) => {
                let rows: Vec<AnyElement> = if runs.is_empty() {
                    vec![note(t!("routines.runs.empty").into_owned(), p)]
                } else {
                    runs.iter().map(|run| run_row(run, now, &store, p)).collect()
                };
                list(String::new(), rows, space::X3 + 8. + space::X3, p).into_any_element()
            }
        };
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Lg,
            crate::ui::dialog::Sheet {
                title: title.clone(),
                description: None,
                body: Some(body),
                actions: vec![
                    Button::new("close", t!("common.close").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

/// One run: the outcome's dot, its summary, and when and how it started.
pub(super) fn run_row(run: &RoutineRun, now: f64, _store: &Entity<Store>, p: &theme::tokens::Palette) -> AnyElement {
    let outcome = run.outcome.as_ref().map(|o| match o {
        RoutineRunOutcome::Nothing => "nothing",
        RoutineRunOutcome::Something => "something",
        RoutineRunOutcome::Needs => "needs",
    });
    let state = match run.state {
        RoutineRunState::Queued => Some(t!("routines.runs.queued").into_owned()),
        RoutineRunState::Running => Some(t!("routines.runs.running").into_owned()),
        _ => None,
    };
    let title = if !run.summary.is_empty() {
        run.summary.clone()
    } else {
        outcome
            .map(|o| t!(format!("routines.runs.outcome.{o}")).into_owned())
            .or(state.clone())
            .unwrap_or_default()
    };
    let trigger = serde_json::to_value(run.trigger)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default();
    let meta = [
        Some(format::time(run.created_at, now, format::lang())),
        Some(t!(format!("routines.runs.trigger.{trigger}")).into_owned()),
        state.filter(|s| *s != title),
    ]
    .into_iter()
    .flatten()
    .collect::<Vec<_>>()
    .join(" · ");
    let dot = div().flex_none().size(px(8.)).rounded_full();
    let dot = match outcome {
        Some("needs") => dot.bg(p.warning),
        Some("something") => dot.bg(p.text),
        _ => dot.border_1().border_color(p.text_dim),
    };
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .child(dot)
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().truncate().child(title))
                .child(div().truncate().text_sm().text_color(p.text_muted).child(meta)),
        )
        .into_any_element()
}

pub(super) fn delete_dialog(store: &Entity<Store>, r: &Routine, window: &mut Window, cx: &mut App) {
    let (store, id, name) = (store.clone(), r.id.clone(), r.name.clone());
    window.open_dialog(cx, move |dialog, window, _| {
        let (store, id) = (store.clone(), id.clone());
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Sm,
            crate::ui::dialog::Sheet {
                title: t!("routines.deleteTitle", name = name).into_owned(),
                description: Some(t!("routines.deleteBody").into_owned()),
                body: None,
                actions: vec![
                    Button::new("cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("delete", t!("common.delete").into_owned())
                        .variant(Variant::Destructive)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            store.update(cx, |s, cx| {
                                s.routines.retain(|r| r.id != id);
                                cx.notify();
                            });
                            let path = format!("/api/routines/{id}");
                            store.update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx).detach());
                        })
                        .into_any_element(),
                ],
            },
        )
    });
}
