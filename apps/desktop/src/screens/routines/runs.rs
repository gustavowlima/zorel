// Routines › one run as a row (its outcome, summary, when and how it started) and deleting a routine.

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::Value;

use zorel_model::routines::week::{Told, told_of};

use crate::ui::Action;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::{Routine, RoutineRun, RoutineRunOutcome, RoutineRunState},
    state::store::{Method, Store},
    theme,
    ui::space,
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
    // What became of the telling, and what the check and the reply cost (the web's run row, in the same order).
    let told = match told_of(run) {
        Told::Refused => Some(t!("routines.runs.refused").into_owned()),
        Told::Note(note) => Some(note),
        Told::Held => Some(t!("routines.runs.held").into_owned()),
        Told::Told => Some(t!("routines.runs.told").into_owned()),
        Told::Nothing => None,
    };
    let meta = [
        Some(format::time(run.created_at, now, format::lang())),
        Some(t!(format!("routines.runs.trigger.{trigger}")).into_owned()),
        state.filter(|s| *s != title),
        told,
        (run.triage_tokens > 0.).then(|| t!("routines.runs.tokens", count = run.triage_tokens as i64).into_owned()),
        run.cost.filter(|c| *c > 0.).map(format::cost),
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
        .rounded(px(theme::tokens::RADIUS_ITEM))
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
    let (store, id) = (store.clone(), r.id.clone());
    crate::screens::settings::confirm_text(
        window,
        cx,
        t!("routines.deleteTitle", name = r.name).into_owned(),
        t!("routines.deleteBody").into_owned(),
        t!("common.delete").into_owned(),
        move |cx| {
            store.update(cx, |s, cx| {
                s.routines.retain(|r| r.id != id);
                cx.notify();
            });
            let path = format!("/api/routines/{id}");
            store.update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx).detach());
        },
    );
}
