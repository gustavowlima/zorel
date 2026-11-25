// The update card under the chats, and the folded rail's download mark (row 1.12; the web's UpdateCard and UpdateItem).
// Nothing while there is no update to show. Then the release's version and what it does: a download's progress, Restart
// once it's ready (or the wait for the running turns), the install under way, or the failure with Retry. The model is
// shell/updates.rs; a press calls its `restart`.
use gpui_kit::{FontWeight, assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::{
    shell::updates::{self, Phase, Updates},
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        button::{Button, Size, Variant},
        icon,
        loader::Loader,
        space,
        type_scale::{Step, TypeStep},
    },
};

/// The card under the chats, or nothing while there is no update to show.
pub fn card(window: &Window, cx: &App) -> Option<AnyElement> {
    let model = updates::model(cx)?;
    let phase = model.read(cx).phase().clone();
    let p = theme::palette(window);
    let (version, body) = match phase {
        Phase::Idle => return None,
        Phase::Downloading { version, percent } => (version, meter(percent, p)),
        Phase::Ready { version } => (version, ready_row(&model, p)),
        Phase::Waiting { version } => (version, status_row(t!("update.waiting").into_owned(), p)),
        Phase::Installing { version } => (version, status_row(t!("update.installing").into_owned(), p)),
        Phase::Failed { version, reason } => (version, failed_row(&model, &reason, p)),
    };
    let ready = matches!(model.read(cx).phase(), Phase::Ready { .. } | Phase::Failed { .. });
    Some(
        div()
            .mx(px(space::X2_5))
            .mt(px(space::X2))
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .p(px(space::X3))
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(icon::icon(IconName::Download, icon::SM).text_color(if ready {
                        p.accent_text
                    } else {
                        p.text_muted
                    }))
                    .child(
                        div()
                            .min_w_0()
                            .flex_1()
                            .truncate()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(t!("update.title", version = version).into_owned()),
                    ),
            )
            .child(body)
            .into_any_element(),
    )
}

/// The folded rail's download mark: a download icon while an update is downloading, ready or waiting to restart. Once
/// ready it carries an accent dot, and a press restarts (a failed install's Retry too).
pub fn rail_mark(window: &Window, cx: &App) -> Option<AnyElement> {
    let model = updates::model(cx)?;
    let phase = model.read(cx).phase().clone();
    let p = theme::palette(window);
    let (label, pressable, ready) = match phase {
        Phase::Idle => return None,
        Phase::Downloading { version, .. } => (t!("update.downloading", version = version).into_owned(), false, false),
        Phase::Ready { version } => (t!("update.ready", version = version).into_owned(), true, true),
        Phase::Waiting { .. } | Phase::Installing { .. } => (t!("update.installing").into_owned(), false, false),
        Phase::Failed { reason, .. } => (t!("update.failed", reason = reason).into_owned(), true, false),
    };
    Some(
        div()
            .relative()
            .child(
                Button::icon_only("update-rail", IconName::Download, label)
                    .size(Size::Md)
                    .disabled(!pressable)
                    .on_click(restart(&model)),
            )
            .when(ready, |mark| {
                mark.child(
                    div()
                        .absolute()
                        .top(px(space::X1))
                        .right(px(space::X1))
                        .size(px(space::X2))
                        .rounded_full()
                        .bg(p.accent),
                )
            })
            .into_any_element(),
    )
}

/// The press: asks the model to restart (applied now, or once the running turns end).
fn restart(model: &Entity<Updates>) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static {
    let model = model.clone();
    move |_, _, cx| model.update(cx, |updates, cx| updates.restart(cx))
}

/// The progress bar and its figure (the web's Meter).
fn meter(percent: i16, p: &Palette) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X1))
        .child(crate::ui::meter::Meter::share(
            "update-meter",
            f64::from(percent.clamp(0, 100)) / 100.,
        ))
        .child(
            div()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!("update.progress", percent = percent.to_string()).into_owned()),
        )
        .into_any_element()
}

/// Ready: a line of what to do, and Restart.
fn ready_row(model: &Entity<Updates>, p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .child(
            div()
                .min_w_0()
                .flex_1()
                .truncate()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!("update.readyShort").into_owned()),
        )
        .child(
            Button::new("update-restart", t!("update.restart").into_owned())
                .variant(Variant::Primary)
                .size(Size::Sm)
                .on_click(restart(model)),
        )
        .into_any_element()
}

/// Waiting or installing: a loader and a line.
fn status_row(text: String, p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .type_size(Step::Small)
        .text_color(p.text_muted)
        .child(Loader::new("update-status").size(icon::SM))
        .child(text)
        .into_any_element()
}

/// The install failed: why, and Retry.
fn failed_row(model: &Entity<Updates>, reason: &str, p: &Palette) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(
            div()
                .type_size(Step::Small)
                .text_color(p.warning)
                .child(t!("update.failed", reason = reason).into_owned()),
        )
        .child(
            div().flex().justify_end().child(
                Button::new("update-retry", t!("update.retry").into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .on_click(restart(model)),
            ),
        )
        .into_any_element()
}
