// Routines › one run as a row (its outcome, summary, when and how it started) and deleting a routine.

use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::Value;

use crate::ui::Action;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{Routine, RoutineRun, RoutineRunOutcome, RoutineRunState},
    state::store::{Method, Store},
    theme,
    ui::{
        button::{Button, Variant},
        space,
    },
};

/// One run: the outcome's dot, its summary, and when and how it started.
/// `open`: what pressing it does (its steps, or the reply in its chat); none for a row that only tells.
pub(super) fn run_row(run: &RoutineRun, now: f64, open: Option<Action>, p: &theme::tokens::Palette) -> AnyElement {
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
    let clickable = open.is_some();
    let dot = div().flex_none().size(px(8.)).rounded_full();
    let dot = match outcome {
        Some("needs") => dot.bg(p.warning),
        Some("something") => dot.bg(p.text),
        _ => dot.border_1().border_color(p.text_dim),
    };
    div()
        .id(SharedString::from(format!("run-{}", run.id)))
        .role(Role::Button)
        .aria_label(format!("{title} · {meta}"))
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .rounded(px(theme::tokens::RADIUS_ROW))
        .when(open.is_some(), |d| d.cursor_pointer().hover(|d| d.bg(p.bg_control)))
        .when_some(open, |d, open| d.on_click(move |_, window, cx| open(window, cx)))
        .child(dot)
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().truncate().child(title))
                .child(
                    div()
                        .truncate()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(meta),
                ),
        )
        .when(clickable, |d| {
            d.child(crate::ui::icon::icon(IconName::ChevronRight, 14.).text_color(p.text_dim))
        })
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
