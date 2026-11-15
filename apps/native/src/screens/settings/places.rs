// Settings › General › Servers: this computer and the team servers this app opens (shell/servers.rs). Each row opens
// its place in the window (or says it is open now); a server can be forgotten, which signs this computer out of it.
// "Add a server…" takes the address and a one-time code (net/link.rs): an invite's code also asks the person's name.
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
use std::{cell::RefCell, rc::Rc};

use super::{Settings, confirm_text, group, row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::link::{self, LinkError},
    shell::servers::{LOCAL, Servers, host_of, server_from},
    theme,
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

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
                    .type_size(Step::Body)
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

        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(group(t!("servers.title").into_owned(), rows, p))
            .child(
                div().child(
                    Button::new("place-add", t!("servers.add").into_owned())
                        .icon(IconName::Plus)
                        .variant(Variant::Secondary)
                        .on_click(|_, window, cx| add_dialog(window, cx)),
                ),
            )
            .into_any_element()
    }
}

/// "Add a server…" (the place picker's, Settings'): an empty dialog.
pub fn add_dialog(window: &mut Window, cx: &mut App) {
    add_dialog_at(None, window, cx);
}

/// What the add dialog knows between renders.
#[derive(Default, Clone)]
struct Adding {
    /// What went wrong last (shown under the fields).
    problem: Option<String>,
    busy: bool,
    /// The code is an invite: the person's name is asked too.
    name_needed: bool,
}

/// The address (filled in when known: a server this computer was signed out of), the one-time code, and the person's
/// name when the code is an invite. The computer pairs right here: its own key in the keychain, no browser.
pub fn add_dialog_at(address: Option<String>, window: &mut Window, cx: &mut App) {
    let input = cx.new(|cx| {
        let i = InputState::new(window, cx).placeholder(t!("servers.placeholder").into_owned());
        match &address {
            Some(a) => i.default_value(a.clone()),
            None => i,
        }
    });
    let code = cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.codePlaceholder").into_owned()));
    let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.namePlaceholder").into_owned()));
    let state: Rc<RefCell<Adding>> = Default::default();
    let focus = std::cell::Cell::new(true);
    let submit = {
        let (input, code, name, state) = (input.clone(), code.clone(), name.clone(), state.clone());
        Rc::new(move |window: &mut Window, cx: &mut App| {
            if state.borrow().busy {
                return;
            }
            let typed = code.read(cx).value().trim().to_string();
            let person = name.read(cx).value().trim().to_string();
            let problem = match server_from(&input.read(cx).value()) {
                None => Some("servers.invalid"),
                Some(_) if typed.is_empty() => Some("servers.codeNeeded"),
                Some(_) if state.borrow().name_needed && person.is_empty() => Some("servers.nameNeeded"),
                Some(_) => None,
            };
            if let Some(key) = problem {
                state.borrow_mut().problem = Some(t!(key).into_owned());
                return window.refresh();
            }
            let origin = server_from(&input.read(cx).value()).unwrap_or_default();
            {
                let mut s = state.borrow_mut();
                s.problem = None;
                s.busy = true;
            }
            window.refresh();
            let (state, handle, name) = (state.clone(), window.window_handle(), name.clone());
            let person = (!person.is_empty()).then_some(person);
            cx.spawn(async move |cx| {
                let paired = crate::runtime::spawn(link::pair(origin.clone(), typed, person)).await;
                let _ = handle.update(cx, |_, window, cx| {
                    let mut s = state.borrow_mut();
                    s.busy = false;
                    s.problem = match paired {
                        Ok(Ok(_)) => None,
                        Ok(Err(LinkError::NameNeeded)) => {
                            s.name_needed = true;
                            name.focus_handle(cx).focus(window, cx);
                            None
                        }
                        Ok(Err(LinkError::Refused(_))) => Some(t!("servers.codeInvalid").into_owned()),
                        _ => Some(t!("servers.noAnswer").into_owned()),
                    };
                    if matches!(paired, Ok(Ok(_))) {
                        Servers::update(cx, |s| s.add(&origin));
                        crate::app::refresh_menus(cx);
                        crate::app::reconnect_place(&origin, cx);
                        crate::app::switch_place(origin.clone(), cx);
                        window.close_dialog(cx);
                    }
                    window.refresh();
                });
            })
            .detach();
        })
    };
    for field in [&input, &code, &name] {
        let submit = submit.clone();
        window
            .subscribe(field, cx, move |_, e: &InputEvent, window, cx| {
                if matches!(e, InputEvent::PressEnter { .. }) {
                    submit(window, cx);
                }
            })
            .detach();
    }
    let known = address.is_some();
    window.open_dialog(cx, move |dialog, window, cx| {
        if focus.replace(false) {
            (if known { &code } else { &input }).focus_handle(cx).focus(window, cx);
        }
        let p = theme::palette(window);
        let s = state.borrow().clone();
        let label = |text: String| {
            div()
                .type_size(Step::Body)
                .font_weight(FontWeight::MEDIUM)
                .text_color(p.text_secondary)
                .child(text)
        };
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(label(t!("servers.addressLabel").into_owned()))
            .child(crate::ui::dialog::field(window, Input::new(&input).appearance(false)))
            .child(div().h(px(space::X1)))
            .child(label(t!("servers.codeLabel").into_owned()))
            .child(crate::ui::dialog::field(window, Input::new(&code).appearance(false)))
            .when(s.name_needed, |b| {
                b.child(div().h(px(space::X1)))
                    .child(label(t!("servers.nameLabel").into_owned()))
                    .child(crate::ui::dialog::field(window, Input::new(&name).appearance(false)))
            })
            .child(
                div().type_size(Step::Body).text_color(p.text_muted).child(
                    if s.name_needed {
                        t!("servers.nameHint")
                    } else {
                        t!("servers.codeHint")
                    }
                    .into_owned(),
                ),
            )
            .when_some(s.problem, |b, e| {
                b.child(div().type_size(Step::Body).text_color(p.danger).child(e))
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
                    Button::new(
                        "add-server-connect",
                        if s.busy {
                            t!("servers.pairing")
                        } else {
                            t!("servers.connect")
                        }
                        .into_owned(),
                    )
                    .variant(Variant::Primary)
                    .disabled(s.busy)
                    .on_click(move |_, window, cx| submit(window, cx))
                    .into_any_element(),
                ],
            },
        )
    });
}
