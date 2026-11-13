// Settings › General › Servers (apps/web/src/features/desktop-servers.tsx): this computer and the team servers this
// app opens (shell/servers.rs). Each row opens its place in the window (or says it is open now); a server can be
// forgotten, which signs this computer out of it. Under them, paste a server's address or an invite link to connect:
// an invite or a first owner's setup link opens its page in the browser (to join or to create the owner), then the
// server's sign-in follows in the window.
use gpui_kit::{
    assets::IconName,
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use super::{Settings, confirm_text, group, row};
use crate::{
    shell::servers::{LOCAL, Servers, host_of, server_from},
    theme,
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

#[derive(Default)]
pub struct Places {
    link: Option<Entity<InputState>>,
    /// The pasted text wasn't a server's address.
    invalid: bool,
}

impl Settings {
    pub(super) fn places_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let current = crate::app::current_place(cx);
        let servers = cx.global::<Servers>().clone();
        let mut rows: Vec<AnyElement> = Vec::new();
        for place in servers.places() {
            let (title, hint) = match place {
                LOCAL => (
                    t!("servers.thisComputer").into_owned(),
                    t!("servers.thisComputerHint").into_owned(),
                ),
                origin => (
                    servers.name_of(origin).unwrap_or(host_of(origin)).to_string(),
                    origin.to_string(),
                ),
            };
            let target = place.to_string();
            let open: AnyElement = if place == current {
                div()
                    .text_sm()
                    .text_color(p.text_muted)
                    .child(t!("servers.here").into_owned())
                    .into_any_element()
            } else {
                Button::new(format!("place-open-{place}"), t!("servers.open").into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| crate::app::switch_place(target.clone(), cx))
                    .into_any_element()
            };
            let forget = (place != LOCAL).then(|| {
                let (origin, name) = (place.to_string(), title.clone());
                Button::icon_only(
                    format!("place-forget-{place}"),
                    IconName::Trash,
                    t!("servers.forget").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, window, cx| {
                    let origin = origin.clone();
                    confirm_text(
                        window,
                        cx,
                        t!("servers.forgetTitle", name = name).into_owned(),
                        t!("servers.forgetBody").into_owned(),
                        t!("servers.forgetConfirm").into_owned(),
                        move |cx| crate::app::forget_place(origin.clone(), cx),
                    );
                })
            });
            let control = div()
                .flex()
                .items_center()
                .gap(px(space::X1))
                .child(open)
                .children(forget)
                .into_any_element();
            rows.push(row(title, hint, control, p));
        }

        let link = self
            .places
            .link
            .get_or_insert_with(|| {
                let input =
                    cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.placeholder").into_owned()));
                cx.subscribe_in(&input, window, |this: &mut Self, _, e: &InputEvent, window, cx| {
                    if matches!(e, InputEvent::PressEnter { .. }) {
                        this.connect_place(window, cx);
                    }
                    this.places.invalid = false;
                    cx.notify();
                })
                .detach();
                input
            })
            .clone();
        let ready = !link.read(cx).value().trim().is_empty();
        let connect = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .child(crate::ui::field::frame(Input::new(&link).appearance(false), p)),
                    )
                    .child(
                        Button::new("place-connect", t!("servers.connect").into_owned())
                            .variant(Variant::Primary)
                            .disabled(!ready)
                            .on_click(cx.listener(|this, _, window, cx| this.connect_place(window, cx))),
                    ),
            )
            .when(self.places.invalid, |c| {
                c.child(
                    div()
                        .text_sm()
                        .text_color(p.danger)
                        .child(t!("servers.invalid").into_owned()),
                )
            });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(group(t!("servers.title").into_owned(), rows, p))
            .child(connect)
            .into_any_element()
    }

    /// Adds the pasted server and opens it; an invite or a setup link also opens its page in the browser first.
    fn connect_place(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(link) = self.places.link.clone() else { return };
        let text = link.read(cx).value().to_string();
        if connect(&text, cx) {
            link.update(cx, |i, cx| i.set_value("", window, cx));
        } else {
            self.places.invalid = true;
            cx.notify();
        }
    }
}

/// Adds the server a pasted address or invite link points at and opens it (an invite or a setup link also opens its
/// page in the browser first). False when the text isn't a server's address.
fn connect(text: &str, cx: &mut App) -> bool {
    let Some(found) = server_from(text) else { return false };
    let origin = found.origin.clone();
    Servers::update(cx, |s| {
        s.add(&found);
    });
    if found.open != format!("{origin}/") {
        cx.open_url(&found.open);
    }
    crate::app::refresh_menus(cx);
    crate::app::switch_place(origin, cx);
    true
}

/// "Add a server…" (the place picker's): a dialog with the address or invite link and Connect.
pub fn add_dialog(window: &mut Window, cx: &mut App) {
    let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.placeholder").into_owned()));
    let invalid = std::rc::Rc::new(std::cell::Cell::new(false));
    let focus = std::cell::Cell::new(true);
    let submit = {
        let (input, invalid) = (input.clone(), invalid.clone());
        std::rc::Rc::new(move |window: &mut Window, cx: &mut App| {
            let text = input.read(cx).value().to_string();
            if connect(&text, cx) {
                window.close_dialog(cx);
            } else {
                invalid.set(true);
                window.refresh();
            }
        })
    };
    {
        let submit = submit.clone();
        window
            .subscribe(&input, cx, move |_, e: &InputEvent, window, cx| {
                if matches!(e, InputEvent::PressEnter { .. }) {
                    submit(window, cx);
                }
            })
            .detach();
    }
    window.open_dialog(cx, move |dialog, window, cx| {
        if focus.replace(false) {
            input.focus_handle(cx).focus(window, cx);
        }
        let p = theme::palette(window);
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(crate::ui::dialog::field(window, Input::new(&input).appearance(false)))
            .when(invalid.get(), |b| {
                b.child(
                    div()
                        .text_sm()
                        .text_color(p.danger)
                        .child(t!("servers.invalid").into_owned()),
                )
            });
        let submit = submit.clone();
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Lg,
            crate::ui::dialog::Sheet {
                title: t!("servers.addTitle").into_owned(),
                description: Some(t!("servers.addBody").into_owned()),
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("add-server-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("add-server-connect", t!("servers.connect").into_owned())
                        .variant(Variant::Primary)
                        .on_click(move |_, window, cx| submit(window, cx))
                        .into_any_element(),
                ],
            },
        )
    });
}
