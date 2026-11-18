// Settings › General › Servers: this computer and the team servers this app opens (shell/servers.rs). Each row opens
// its place in the window (or says it is open now); a server can be forgotten, which signs this computer out of it.
// "Add a server…" takes the invite link (crates/zorel-wire/src/invite.rs), or by hand the address and a one-time code
// (crates/zorel-wire/src/link.rs): an invite's code also asks the person's name.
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

use serde_json::json;

use super::{Settings, SettingsEvent, confirm_text, group_with, row, row_in};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::{
        invite::{Invite, parse_invite},
        link::{self, LinkError, Verdict},
        types::Chat,
    },
    route::Route,
    runtime,
    shell::servers::{Servers, host_of, server_from},
    theme,
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

/// Zorel on another computer (Settings › Servers): the Installer chat's start, busy while it starts, failed if it didn't.
#[derive(Default)]
pub struct Installer {
    busy: bool,
    failed: bool,
}

impl Settings {
    /// Starts the Installer chat (POST /api/installer, with the model that builds agents) and opens it.
    fn start_installer(&mut self, cx: &mut Context<Self>) {
        let Some(model) = crate::screens::builder::builder_model(&self.store.read(cx).models) else {
            return;
        };
        if self.installer.busy {
            return;
        }
        self.installer.busy = true;
        self.installer.failed = false;
        cx.notify();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got =
                runtime::spawn(async move { http.post::<_, Chat>("/api/installer", &json!({ "model": model })).await })
                    .await;
            let _ = this.update(cx, |this, cx| {
                this.installer.busy = false;
                match got {
                    Ok(Ok(chat)) => cx.emit(SettingsEvent::Navigate(Route::Chat { id: chat.id, at: None })),
                    _ => this.installer.failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Zorel on another computer (spec 017): the Installer works over SSH, one approved command at a time, and ends with
    /// the setup link to paste above. Start is disabled, with the reason, while no AI is connected.
    fn install_row(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let ready = crate::screens::builder::builder_model(&self.store.read(cx).models).is_some();
        let busy = self.installer.busy;
        let control = Button::new("server-install", t!("servers.installStart").into_owned())
            .icon(IconName::Server)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .disabled(!ready || busy)
            .on_click(cx.listener(|this, _, _, cx| this.start_installer(cx)))
            .into_any_element();
        // A failed start says so in the row's own line, in the danger tone.
        let (hint, tone) = if self.installer.failed {
            (t!("servers.installFailed"), p.danger)
        } else if ready {
            (t!("servers.installHint"), p.text_muted)
        } else {
            (t!("servers.installNoModel"), p.text_muted)
        };
        row_in(
            None,
            t!("servers.install").into_owned(),
            hint.into_owned(),
            control,
            space::X3,
            tone,
        )
    }
}

impl Settings {
    pub(super) fn places_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let current = crate::app::current_place(cx);
        let servers = cx.global::<Servers>().clone();
        let mut rows: Vec<AnyElement> = Vec::new();
        for place in crate::shell::workspaces::places(cx) {
            let place = place.as_str();
            let local = crate::shell::workspaces::is_local(place);
            let (title, hint) = if local {
                (
                    crate::app::place_name(place, cx),
                    t!("workspaces.onThisComputer").into_owned(),
                )
            } else {
                (
                    servers.name_of(place).unwrap_or(host_of(place)).to_string(),
                    place.to_string(),
                )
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
            let forget = (!local).then(|| {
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

        // Zorel on another computer is one more place: its row ends the card. Add is the section's action, on its title.
        rows.push(self.install_row(window, cx));
        let add = Button::new("place-add", t!("servers.add").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(|_, window, cx| add_dialog(window, cx))
            .into_any_element();
        group_with(t!("servers.title").into_owned(), None, Some(add), rows, p).into_any_element()
    }
}

/// "Add a server…" (the place picker's, Settings'): an empty dialog.
pub fn add_dialog(window: &mut Window, cx: &mut App) {
    open_dialog(None, None, window, cx);
}

/// The dialog for a server this computer was signed out of: its address filled in, the code typed by hand (an invite
/// can still be pasted).
pub fn add_dialog_at(address: Option<String>, window: &mut Window, cx: &mut App) {
    open_dialog(address, None, window, cx);
}

/// The dialog with an invite filled in: a `zorel://pair?…` link the system handed this app (shell/url_scheme.rs).
pub fn open_invite(link: String, window: &mut Window, cx: &mut App) {
    open_dialog(None, Some(link), window, cx);
}

/// What the add dialog knows between renders.
#[derive(Default, Clone)]
struct Adding {
    /// What went wrong last (shown under the fields).
    problem: Option<String>,
    busy: bool,
    /// The code is an invite: the person's name is asked too.
    name_needed: bool,
    /// "I only have the code": the address and the code typed by hand instead of the invite.
    by_hand: bool,
    /// The invite last checked against its server, and what the server said (None while it's asked).
    checked: Option<(Invite, Option<Verdict>)>,
}

/// Why connecting stopped: the invite's server failed its check (nothing was sent), or the claim failed.
enum Failed {
    Check(Verdict),
    Claim(LinkError),
}

/// The line under a parsed invite: the host, and whether its server's key is the one the invite named.
fn verdict_line(invite: &Invite, verdict: Option<Verdict>) -> (String, bool) {
    let host = host_of(&invite.url).to_string();
    match verdict {
        None => (t!("servers.checking", host = host).into_owned(), false),
        Some(Verdict::Verified) => (t!("servers.verified", host = host).into_owned(), false),
        Some(Verdict::Unverified) => (t!("servers.unverified", host = host).into_owned(), false),
        Some(Verdict::WrongServer) => (t!("servers.wrongServer").into_owned(), true),
        Some(Verdict::NotAServer) => (t!("servers.notAServer", host = host).into_owned(), true),
        Some(Verdict::Unreachable) => (t!("servers.noAnswer").into_owned(), true),
    }
}

/// The invite (one field: the link carries the address, the code and the server key's fingerprint) or, by hand, the
/// address and the one-time code; and the person's name when the code is an invite. Before a code is sent, an invite's
/// server must show the key the invite named (`link::check_server`), and the claim's answer must be signed by it
/// (`link::pair`). The computer pairs right here: its own key in the keychain, no browser.
fn open_dialog(address: Option<String>, invite: Option<String>, window: &mut Window, cx: &mut App) {
    let link_input = cx.new(|cx| {
        let i = InputState::new(window, cx).placeholder(t!("servers.invitePlaceholder").into_owned());
        match &invite {
            Some(l) => i.default_value(l.clone()),
            None => i,
        }
    });
    let input = cx.new(|cx| {
        let i = InputState::new(window, cx).placeholder(t!("servers.placeholder").into_owned());
        match &address {
            Some(a) => i.default_value(a.clone()),
            None => i,
        }
    });
    let code = cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.codePlaceholder").into_owned()));
    let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("servers.namePlaceholder").into_owned()));
    let state: Rc<RefCell<Adding>> = Rc::new(RefCell::new(Adding {
        by_hand: address.is_some(),
        ..Default::default()
    }));
    // Checks a pasted invite's server as soon as it parses (not again for the same invite).
    let check = {
        let (link_input, state) = (link_input.clone(), state.clone());
        Rc::new(move |window: &mut Window, cx: &mut App| {
            let parsed = parse_invite(&link_input.read(cx).value());
            let same = state.borrow().checked.as_ref().map(|(i, _)| i) == parsed.as_ref();
            if same {
                return;
            }
            state.borrow_mut().checked = parsed.clone().map(|i| (i, None));
            window.refresh();
            let Some(asked) = parsed else { return };
            let (state, handle) = (state.clone(), window.window_handle());
            cx.spawn(async move |cx| {
                let (origin, fp) = (asked.url.clone(), asked.fp.clone());
                let verdict = crate::runtime::spawn(async move { link::check_server(&origin, fp.as_deref()).await })
                    .await
                    .unwrap_or(Verdict::Unreachable);
                let _ = handle.update(cx, |_, window, _| {
                    let mut s = state.borrow_mut();
                    // Only if it's still the invite in the field.
                    if let Some((current, said)) = s.checked.as_mut()
                        && *current == asked
                    {
                        *said = Some(verdict);
                    }
                    window.refresh();
                });
            })
            .detach();
        })
    };
    let submit = {
        let (link_input, input, code, name, state) = (
            link_input.clone(),
            input.clone(),
            code.clone(),
            name.clone(),
            state.clone(),
        );
        Rc::new(move |window: &mut Window, cx: &mut App| {
            if state.borrow().busy {
                return;
            }
            let person = name.read(cx).value().trim().to_string();
            let by_hand = state.borrow().by_hand;
            let pasted = link_input.read(cx).value().trim().to_string();
            // What to claim: (origin, code, fp), or the reason it can't be.
            let target = if by_hand {
                let typed = code.read(cx).value().trim().to_string();
                match server_from(&input.read(cx).value()) {
                    None => Err("servers.invalid"),
                    Some(_) if typed.is_empty() => Err("servers.codeNeeded"),
                    Some(origin) => Ok((origin, typed, None)),
                }
            } else {
                match parse_invite(&pasted) {
                    _ if pasted.is_empty() => Err("servers.inviteNeeded"),
                    None => Err("servers.inviteInvalid"),
                    Some(i) => Ok((i.url, i.code, i.fp)),
                }
            };
            let target = match target {
                Ok(_) if state.borrow().name_needed && person.is_empty() => Err("servers.nameNeeded"),
                t => t,
            };
            let (origin, typed, fp) = match target {
                Ok(t) => t,
                Err(key) => {
                    state.borrow_mut().problem = Some(t!(key).into_owned());
                    return window.refresh();
                }
            };
            {
                let mut s = state.borrow_mut();
                s.problem = None;
                s.busy = true;
            }
            window.refresh();
            let (state, handle, name) = (state.clone(), window.window_handle(), name.clone());
            let person = (!person.is_empty()).then_some(person);
            let host = host_of(&origin).to_string();
            cx.spawn(async move |cx| {
                let claim_origin = origin.clone();
                let paired = crate::runtime::spawn(async move {
                    // An invite's server shows the key the invite named before its code is sent.
                    if fp.is_some() {
                        let verdict = link::check_server(&claim_origin, fp.as_deref()).await;
                        if !verdict.may_pair() {
                            return Err(Failed::Check(verdict));
                        }
                    }
                    link::pair(claim_origin, typed, person, fp).await.map_err(Failed::Claim)
                })
                .await
                .unwrap_or(Err(Failed::Check(Verdict::Unreachable)));
                let _ = handle.update(cx, |_, window, cx| {
                    let mut s = state.borrow_mut();
                    s.busy = false;
                    s.problem = match paired {
                        Ok(_) => None,
                        Err(Failed::Claim(LinkError::NameNeeded)) => {
                            s.name_needed = true;
                            name.focus_handle(cx).focus(window, cx);
                            None
                        }
                        Err(Failed::Claim(LinkError::WrongServer) | Failed::Check(Verdict::WrongServer)) => {
                            Some(t!("servers.wrongServer").into_owned())
                        }
                        Err(Failed::Claim(LinkError::Refused(_))) => Some(t!("servers.codeInvalid").into_owned()),
                        Err(Failed::Check(Verdict::NotAServer)) => {
                            Some(t!("servers.notAServer", host = host).into_owned())
                        }
                        Err(_) => Some(t!("servers.noAnswer").into_owned()),
                    };
                    if paired.is_ok() {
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
    for field in [&link_input, &input, &code, &name] {
        let (submit, check, is_link) = (submit.clone(), check.clone(), field == &link_input);
        window
            .subscribe(field, cx, move |_, e: &InputEvent, window, cx| match e {
                InputEvent::PressEnter { .. } => submit(window, cx),
                InputEvent::Change if is_link => check(window, cx),
                _ => {}
            })
            .detach();
    }
    if invite.is_some() {
        check(window, cx);
    }
    let focus = std::cell::Cell::new(true);
    let known = address.is_some();
    window.open_dialog(cx, move |dialog, window, cx| {
        let s = state.borrow().clone();
        if focus.replace(false) {
            (if known { &code } else { &link_input })
                .focus_handle(cx)
                .focus(window, cx);
        }
        let p = theme::palette(window);
        let label = |text: String| crate::ui::field::label(text, p);
        let note = |text: String, color| div().type_size(Step::Body).text_color(color).child(text);
        let fields = if s.by_hand {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(label(t!("servers.addressLabel").into_owned()))
                .child(crate::ui::dialog::field(window, Input::new(&input).appearance(false)))
                .child(div().h(px(space::X1)))
                .child(label(t!("servers.codeLabel").into_owned()))
                .child(crate::ui::dialog::field(window, Input::new(&code).appearance(false)))
        } else {
            let parsed = s.checked.as_ref().map(|(i, said)| verdict_line(i, *said));
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(label(t!("servers.inviteLabel").into_owned()))
                .child(crate::ui::dialog::field(
                    window,
                    Input::new(&link_input).appearance(false),
                ))
                .when_some(parsed, |b, (line, bad)| {
                    let verified = s.checked.as_ref().is_some_and(|(_, v)| *v == Some(Verdict::Verified));
                    b.child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1))
                            .when(verified, |d| {
                                d.child(
                                    crate::ui::icon::icon(IconName::CircleCheck, crate::ui::icon::MD)
                                        .text_color(p.success),
                                )
                            })
                            .child(note(
                                line,
                                if bad {
                                    p.danger
                                } else if verified {
                                    p.success
                                } else {
                                    p.text_muted
                                },
                            )),
                    )
                })
        };
        let hint = if s.name_needed {
            t!("servers.nameHint")
        } else if s.by_hand {
            t!("servers.codeHint")
        } else {
            t!("servers.inviteHint")
        };
        let toggle = {
            let state = state.clone();
            let (text, id) = if s.by_hand {
                (t!("servers.useInvite"), "add-server-use-invite")
            } else {
                (t!("servers.byHand"), "add-server-by-hand")
            };
            Button::new(id, text.into_owned())
                .variant(Variant::Link)
                .size(Size::Sm)
                .on_click(move |_, window, _| {
                    let mut s = state.borrow_mut();
                    s.by_hand = !s.by_hand;
                    s.problem = None;
                    window.refresh();
                })
        };
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(fields)
            .when(s.name_needed, |b| {
                b.child(div().h(px(space::X1)))
                    .child(label(t!("servers.nameLabel").into_owned()))
                    .child(crate::ui::dialog::field(window, Input::new(&name).appearance(false)))
            })
            .child(note(hint.into_owned(), p.text_muted))
            .when_some(s.problem, |b, e| b.child(note(e, p.danger)));
        let submit = submit.clone();
        let refused = !s.by_hand
            && s.checked
                .as_ref()
                .is_some_and(|(_, v)| v.is_some_and(|v| !v.may_pair()));
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Lg,
            crate::ui::dialog::Sheet {
                title: t!("servers.addTitle").into_owned(),
                description: Some(t!("servers.addBody").into_owned()),
                body: Some(body.into_any_element()),
                // The other way in sits at the footer's start, apart from Cancel and Connect.
                actions: vec![
                    toggle.into_any_element(),
                    div().flex_1().into_any_element(),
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
                    .disabled(s.busy || refused)
                    .on_click(move |_, window, cx| submit(window, cx))
                    .into_any_element(),
                ],
            },
        )
    });
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;

    use crate::screens::settings::harness;

    fn draw(
        s: &mut crate::screens::settings::Settings,
        window: &mut gpui_kit::Window,
        cx: &mut gpui_kit::Context<crate::screens::settings::Settings>,
    ) -> gpui_kit::AnyElement {
        s.install_row(window, cx)
    }

    #[gpui_kit::test]
    async fn the_installer_waits_for_an_ai_to_be_connected(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        assert_eq!(
            open.disabled(cx, "server-install"),
            Some(true),
            "no AI connected: the Installer can't start, and says why"
        );
    }
}
