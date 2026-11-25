// Settings › Phone (design spec phase 3 §3; owner, 2026-11-25): the person's connected devices with Disconnect, an
// empty state, and one action, "Connect new device". It opens a dialog that first asks the device's name, then shows a
// QR this computer makes (POST /api/devices/:id/pair, signed by its key, as Team's "Connect another computer", or
// without a team server this computer's own phone link (POST /api/phone/pairing, on its network address); both take
// the name, and the claim names the device with it), the code typed by hand as the fallback, and waits for the phone.
// The QR is drawn here (crate qrcode, only its matrix): dark squares on a white tile, so it reads on the dark theme.
// While it shows, the devices are read every 3 s; a new one means the phone got in: the dialog closes and the list
// shows it in the accent. Without an address a phone reaches, the dialog says what's missing.
// Each device shows the Designer's phone or computer by its `kind` (a computer from servers before it).
// ponytail: the safety words (S5) and the WhatsApp invite wait on the Back-end (a shared word list; the invitation's
// QR with `fp`).
use std::{collections::HashSet, time::Duration};

use gpui_kit::{
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use qrcode::{Color, QrCode};
use rust_i18n::t;
use serde_json::Value;

use super::{Section, Settings, confirm_text, group_with, note, search, status};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::{
        http::HttpError,
        link::{DeviceList, DeviceSummary, Pairing},
    },
    runtime,
    state::{remote::Remote, store::Method},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        dialog, space,
    },
};

const POLL: Duration = Duration::from_secs(3);

const QR_SIZE: f32 = crate::theme::tokens::PHONE_QR_SIZE;

/// Why a code could not be made: this computer has no address a phone reaches, or anything else went wrong.
enum PairFailure {
    NoAddress,
    Failed,
}

#[derive(Default)]
pub struct Phone {
    pairing: Option<Remote<Pairing>>,
    /// GET /api/devices (the person's own; an admin's answer holds everyone's, filtered by person here).
    devices: Option<Remote<DeviceList>>,
    /// The device ids when the QR was made: a new one is the phone that read it.
    known: Option<HashSet<String>>,
    /// The phone that just connected (its row shows in the accent).
    connected: Option<DeviceSummary>,
    /// The new device's name, while the dialog is open.
    name: Option<Entity<InputState>>,
    /// The window whose dialog is open: the poll closes it when the phone gets in, and stops once it is closed.
    dialog: Option<AnyWindowHandle>,
    /// The typed code shown instead of only the QR.
    typing: bool,
    polling: bool,
    /// This computer has no address a phone on its network reaches (the desktop's phone link answered 409): the page
    /// says what is missing instead of a QR.
    no_address: bool,
}

impl Phone {
    /// A QR on screen that nobody used yet and that still works: worth asking who's connected.
    fn waiting(&self) -> bool {
        self.connected.is_none()
            && matches!(&self.pairing, Some(Remote::Ready(p)) if p.expires_at <= 0. || p.expires_at > format::now_ms())
    }

    /// The devices read again: a device of this computer's person (`here` is this computer's id) that wasn't there
    /// when the QR was made is the phone that read it. An admin's list holds everyone's: someone else's new device is
    /// theirs, and the QR keeps waiting. Without this computer's row nobody can tell whose a device is, so none counts.
    /// `local`: the phones of this computer's own phone link, which are all this person's, so any new one counts.
    fn seen(&mut self, devices: DeviceList, here: Option<&str>, local: bool) {
        // The accent marks what is connected now: a phone that was removed takes it away with it.
        if let Some(connected) = &self.connected
            && !devices.devices.iter().any(|d| d.id == connected.id)
        {
            self.connected = None;
        }
        if let Some(known) = &self.known
            && self.connected.is_none()
        {
            let new = if local {
                devices.devices.iter().find(|d| !known.contains(&d.id))
            } else {
                devices.owner(here).and_then(|owner| {
                    devices
                        .devices
                        .iter()
                        .find(|d| d.person_id == owner && !known.contains(&d.id))
                })
            };
            if let Some(new) = new {
                self.connected = Some(new.clone());
            }
        }
        self.devices = Some(Remote::Ready(devices));
    }
}

/// The phones of a team server's person, or of this computer's own phone link (desktop mode, no team server).
fn devices_path(local: bool) -> &'static str {
    if local { "/api/phone/devices" } else { "/api/devices" }
}

/// The address a phone reaches this computer at, from the QR's text (`{v, url, code, fp}`), when the pairing has one.
/// The whole address, path included: the path names this computer (`/s/<fingerprint>`), and a phone can't reach it
/// without it, so the origin alone fails on the phone with "not a Zorel at this address".
fn phone_address(pairing: &Pairing) -> Option<String> {
    let qr: Value = serde_json::from_str(pairing.qr.as_deref()?).ok()?;
    qr["url"].as_str().map(str::to_string)
}

fn ids(devices: &DeviceList) -> HashSet<String> {
    devices.devices.iter().map(|d| d.id.clone()).collect()
}

/// The QR's quiet zone: 4 modules of white on each side, as readers expect (ISO/IEC 18004).
/// The white margin around the code, in modules per side: the prototype's tile is about two, so the code fills it.
const QUIET: usize = 2;

/// The QR as dark squares on a white tile of QR_SIZE: the module is QR_SIZE / (n + 2 * QUIET), so the quiet zone fits
/// around the code. Each row's dark run is one block, a pixel taller than its module, so no seam shows between rows.
fn qr_tile(text: &str, faded: bool, p: &theme::tokens::Palette) -> Option<Div> {
    let code = QrCode::new(text.as_bytes()).ok()?;
    let n = code.width();
    let colors = code.to_colors();
    let module = qr_module(n);
    let at = |v: usize| px(v as f32 * module);
    let mut runs = Vec::new();
    for y in 0..n {
        let mut x = 0;
        while x < n {
            if colors[y * n + x] == Color::Dark {
                let start = x;
                while x < n && colors[y * n + x] == Color::Dark {
                    x += 1;
                }
                runs.push((start, y, x - start));
            } else {
                x += 1;
            }
        }
    }
    let squares = runs.into_iter().map(|(x, y, len)| {
        div()
            .absolute()
            .left(at(x))
            .top(at(y))
            .w(at(len))
            .h(at(1) + px(crate::theme::tokens::HAIRLINE))
            .bg(p.bg_frame)
    });
    Some(
        div()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .size(px(crate::theme::tokens::PHONE_QR_SIZE))
            .rounded(px(space::X3))
            .bg(p.on_accent)
            .when(faded, |d| d.opacity(0.15))
            .child(div().relative().size(at(n)).children(squares)),
    )
}

/// A module's side for a code `n` modules wide: the tile split into the code and its margin, not rounded, so the code
/// fills the tile as the prototype's does.
fn qr_module(n: usize) -> f32 {
    QR_SIZE / (n + 2 * QUIET) as f32
}

impl Settings {
    /// This computer's device id on the team server.
    fn phone_here(&self, cx: &App) -> Option<String> {
        self.store
            .read(cx)
            .http
            .credential
            .device
            .as_ref()
            .map(|d| d.id.clone())
    }

    fn phone_bearer(&self, cx: &App) -> Option<(std::sync::Arc<crate::net::link::Device>, (&'static str, String))> {
        let http = &self.store.read(cx).http;
        let device = http.credential.device.clone()?;
        let (name, value) = http.credential.header();
        Some((device, (name, value.to_str().unwrap_or_default().to_string())))
    }

    /// "Connect new device": the dialog, on its name step.
    fn phone_open(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("phone.namePlaceholder").into_owned()));
        let view = cx.entity().downgrade();
        window
            .subscribe(&input, cx, move |_, e: &InputEvent, _, cx| {
                if let InputEvent::PressEnter { .. } = e {
                    let _ = view.update(cx, |this, cx| this.phone_pair(cx));
                }
            })
            .detach();
        input.focus_handle(cx).focus(window, cx);
        self.phone = Phone {
            devices: self.phone.devices.take(),
            name: Some(input),
            dialog: Some(window.window_handle()),
            ..Default::default()
        };
        dialog::open_live(
            &cx.entity(),
            |this, window, cx| this.phone_dialog(window, cx),
            window,
            cx,
        );
    }

    /// The name typed in the dialog, when there is one.
    fn phone_name(&self, cx: &App) -> Option<String> {
        let typed = self.phone.name.as_ref()?.read(cx).value().trim().to_string();
        (!typed.is_empty()).then_some(typed)
    }

    /// A new QR (and the devices as they are now, to tell the phone that reads it).
    fn phone_pair(&mut self, cx: &mut Context<Self>) {
        // A team server's device makes the code (signed by it); without one, this computer's own phone link does, on
        // its network address (POST /api/phone/pairing).
        let team = self.phone_bearer(cx);
        let local = team.is_none();
        self.phone.pairing = Some(Remote::Loading);
        self.phone.connected = None;
        self.phone.known = None;
        self.phone.no_address = false;
        let http = self.store.read(cx).http.clone();
        let name = self.phone_name(cx);
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                let devices = http.get::<DeviceList>(devices_path(local)).await.ok();
                let pairing = match team {
                    Some((device, bearer)) => device
                        .pairing(bearer, name.as_deref())
                        .await
                        .map_err(|_| PairFailure::Failed),
                    None => match http
                        .post::<Value, Value>("/api/phone/pairing", &serde_json::json!({ "name": name }))
                        .await
                    {
                        Ok(answer) => Pairing::from_answer(&answer).ok_or(PairFailure::Failed),
                        Err(HttpError::Status(status, _)) if status.as_u16() == 409 => Err(PairFailure::NoAddress),
                        Err(_) => Err(PairFailure::Failed),
                    },
                };
                (pairing, devices)
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok((Ok(pairing), devices)) => {
                        if let Some(d) = devices {
                            this.phone.known = Some(ids(&d));
                            this.phone.devices = Some(Remote::Ready(d));
                        }
                        this.phone.pairing = Some(Remote::Ready(pairing));
                        this.phone_poll(cx);
                    }
                    Ok((Err(PairFailure::NoAddress), _)) => {
                        this.phone.no_address = true;
                        this.phone.pairing = Some(Remote::Failed);
                    }
                    _ => this.phone.pairing = Some(Remote::Failed),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn phone_devices(&mut self, cx: &mut Context<Self>) {
        let local = self.phone_bearer(cx).is_none();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<DeviceList>(devices_path(local)).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.phone.devices = Some(match got {
                    Ok(Ok(v)) => Remote::Ready(v),
                    _ => Remote::Failed,
                });
                cx.notify();
            });
        })
        .detach();
    }

    /// Every 3 s while the QR waits on this page: who's connected now.
    fn phone_poll(&mut self, cx: &mut Context<Self>) {
        if self.phone.polling {
            return;
        }
        self.phone.polling = true;
        let local = self.phone_bearer(cx).is_none();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(POLL).await;
                // The dialog closed (Esc, Cancel): nothing waits any more.
                let open = match this.update(cx, |this, _| this.phone.dialog).ok().flatten() {
                    Some(handle) => handle
                        .update(cx, |_, window, cx| window.has_active_dialog(cx))
                        .unwrap_or(false),
                    None => false,
                };
                let keep = this
                    .update(cx, |this, cx| {
                        if !open {
                            this.phone.dialog = None;
                            this.phone.pairing = None;
                        }
                        cx.notify(); // the "valid until" may have passed
                        open && this.section == Section::Phone && this.phone.waiting()
                    })
                    .unwrap_or(false);
                if !keep {
                    break;
                }
                let http = http.clone();
                let got = runtime::spawn(async move { http.get::<DeviceList>(devices_path(local)).await }).await;
                let done = this
                    .update(cx, |this, cx| {
                        if let Ok(Ok(list)) = got {
                            let here = this.phone_here(cx);
                            this.phone.seen(list, here.as_deref(), local);
                        }
                        cx.notify();
                        !this.phone.waiting()
                    })
                    .unwrap_or(true);
                if done {
                    break;
                }
            }
            // The phone got in: the dialog closes, and the list (read just now) shows it in the accent.
            let joined = this
                .update(cx, |this, _| {
                    this.phone.polling = false;
                    this.phone
                        .connected
                        .is_some()
                        .then(|| this.phone.dialog.take())
                        .flatten()
                })
                .ok()
                .flatten();
            if let Some(handle) = joined {
                let _ = handle.update(cx, |_, window, cx| window.close_dialog(cx));
            }
        })
        .detach();
    }

    pub(super) fn phone_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if self.phone.devices.is_none() {
            self.phone.devices = Some(Remote::Loading);
            self.phone_devices(cx);
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .pb(px(space::X5))
            .child(self.phone_list(window, cx))
            .into_any_element()
    }

    /// The dialog's body: the name first, then the QR and the code while it waits for the phone.
    fn phone_dialog(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let title = div().type_step(Step::Lead).child(t!("phone.newDevice").into_owned());
        let cancel = Button::new("phone-dialog-cancel", t!("common.cancel").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(|_, window, cx| window.close_dialog(cx));
        let actions = |extra: Option<Button>| {
            div()
                .flex()
                .items_center()
                .justify_end()
                .gap(px(space::X2))
                .child(cancel)
                .children(extra)
        };
        let body = if self.phone.no_address {
            note(t!("phone.noAddress").into_owned(), p)
        } else if self.phone.pairing.is_none() {
            let Some(input) = self.phone.name.clone() else {
                return div().into_any_element();
            };
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(crate::ui::field::label(t!("phone.nameLabel").into_owned(), p))
                .child(dialog::field(window, Input::new(&input).appearance(false)))
                .child(crate::ui::field::hint(t!("phone.nameHint").into_owned(), p))
                .into_any_element()
        } else {
            self.phone_card(window, cx)
        };
        let next = self.phone.pairing.is_none().then(|| {
            Button::new("phone-dialog-next", t!("phone.next").into_owned())
                .variant(Variant::Primary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.phone_pair(cx)))
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .text_color(p.text)
            .child(title)
            .child(body)
            .child(actions(next.filter(|_| !self.phone.no_address)))
            .into_any_element()
    }

    /// The QR and its three steps, when it ends, the typed code.
    fn phone_card(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let origin = self.store.read(cx).http.base().to_string();
        let card = |body: AnyElement| body;
        let pairing = match self.phone.pairing.clone() {
            Some(Remote::Ready(pairing)) => pairing,
            Some(Remote::Failed) => {
                return card(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .gap(px(space::X3))
                        .child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(t!("phone.failed").into_owned()),
                        )
                        .child(
                            Button::new("phone-retry", t!("common.retry").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| this.phone_pair(cx))),
                        )
                        .into_any_element(),
                );
            }
            _ => {
                return card(
                    div()
                        .id("phone-qr-loading")
                        .role(Role::Status)
                        .aria_label(t!("phone.loading").into_owned())
                        .size(px(crate::theme::tokens::PHONE_QR_SIZE))
                        .rounded(px(space::X3))
                        .bg(p.bg_control)
                        .into_any_element(),
                );
            }
        };
        let expired = pairing.expires_at > 0. && pairing.expires_at <= format::now_ms();
        let tile = pairing.qr.as_deref().and_then(|q| qr_tile(q, expired, p)).map(|t| {
            div()
                .id("phone-qr")
                .relative()
                .role(Role::Image)
                .aria_label(t!("phone.qrAlt").into_owned())
                .child(t)
                .when(expired, |d| {
                    d.child(
                        div()
                            .absolute()
                            .inset_0()
                            .flex()
                            .items_center()
                            .justify_center()
                            .type_step(Step::Lead)
                            .child(t!("phone.expired").into_owned()),
                    )
                })
        });
        let step = |n: usize, text: String| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(crate::theme::tokens::PHONE_CHIP))
                        .rounded_full()
                        .bg(p.bg_control)
                        .type_step(Step::Small)
                        .font_weight(FontWeight::SEMIBOLD)
                        .tabular_nums()
                        .child(n.to_string()),
                )
                .child(div().type_size(Step::Body).text_color(p.text_secondary).child(text))
        };
        let valid = (pairing.expires_at > 0. && !expired).then(|| {
            t!(
                "settings.phone.valid",
                time = format::clock(pairing.expires_at, format::lang())
            )
            .into_owned()
        });
        let code = pairing.code.clone();
        let typed = self.phone.typing.then(|| {
            let copied = code.clone();
            // The phone also takes the invite link (pasted, or opened from a message).
            let invite = pairing.link.clone().map(|link| {
                Button::new("phone-copy-invite", t!("people.copyInvite").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(link.clone())))
            });
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .pt(px(space::X3))
                .border_t_1()
                .border_color(p.border)
                .child(div().type_size(Step::Small).text_color(p.text_muted).child(format!(
                    "{} · {}",
                    t!("phone.address"),
                    phone_address(&pairing).unwrap_or_else(|| origin.clone())
                )))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(
                            div()
                                .font_family(crate::ui::code::MONO)
                                .type_step(Step::Title)
                                .child(code.clone()),
                        )
                        .child(
                            Button::new("phone-copy", t!("people.copyCode").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(move |_, _, cx| {
                                    cx.write_to_clipboard(ClipboardItem::new_string(copied.clone()))
                                }),
                        )
                        .children(invite),
                )
        });
        // The link to the typed code: blue text outside the card, 6 px of wash around it (its text lines up with the
        // title above).
        let link = (!self.phone.typing).then(|| {
            div()
                .id("phone-type")
                .role(Role::Button)
                .aria_label(t!("phone.typeInstead").into_owned())
                .tab_stop(true)
                .cursor_pointer()
                .flex()
                .items_center()
                .self_start()
                .h(px(tokens::CONTROL_H_XS))
                .px(px(space::X1_5))
                .ml(px(-space::X1_5))
                .rounded(px(tokens::RADIUS_SEG))
                .type_step(Step::Small)
                .font_weight(FontWeight::MEDIUM)
                .text_color(p.accent_text)
                .hover(|d| d.bg(p.accent_faint))
                .child(t!("phone.typeInstead").into_owned())
                .on_click(cx.listener(|this, _, _, cx| {
                    this.phone.typing = true;
                    cx.notify();
                }))
        });
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(
                div().flex().items_center().gap(px(space::X6)).children(tile).child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X5))
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .gap(px(space::X3))
                                .child(step(1, t!("phone.step1").into_owned()))
                                .child(step(2, t!("settings.phone.step2").into_owned()))
                                .child(step(3, t!("phone.step3").into_owned())),
                        )
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .justify_between()
                                .gap(px(space::X3))
                                .child(div().type_size(Step::Small).text_color(p.text_muted).children(valid))
                                .child(
                                    Button::new("phone-new-qr", t!("phone.newQr").into_owned())
                                        .variant(if expired { Variant::Primary } else { Variant::Ghost })
                                        .size(Size::Sm)
                                        .on_click(cx.listener(|this, _, _, cx| this.phone_pair(cx))),
                                ),
                        ),
                ),
            )
            .children(typed)
            .into_any_element();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(card(body))
            .children(link)
            .into_any_element()
    }

    /// Your devices: icon tile, name, when it connected and was last used, its status and Disconnect ("this computer"
    /// for this computer's own row). Disconnect asks first, in the dialog.
    /// The section's one action, "Connect new device", stays on the title's line whatever the list's state.
    fn phone_list(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let rows = self.phone_rows(window, cx);
        // The section's one action, on its title's line, quiet like every group action in Settings.
        let add = Button::new("phone-new-device", t!("phone.newDevice").into_owned())
            .icon(gpui_kit::assets::IconName::Plus)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(cx.listener(|this, _, window, cx| this.phone_open(window, cx)));
        group_with(
            t!("phone.devices").into_owned(),
            None,
            Some(add.into_any_element()),
            rows,
            p,
        )
        .into_any_element()
    }

    fn phone_rows(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let devices = match self.phone.devices.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => return vec![note(t!("common.loadFailed").into_owned(), p)],
            _ => return vec![crate::ui::skeleton::rows("phone-devices-sk", 2, window, cx)],
        };
        let here = self.phone_here(cx);
        let local = self.phone_bearer(cx).is_none();
        // Only this person's (an admin's answer lists everyone's): the ones of this computer's person.
        let mine = devices.mine(here.as_deref());
        let now = format::now_ms();
        let mut rows: Vec<AnyElement> = mine
            .iter()
            .map(|d| {
                let (id, name) = (d.id.clone(), d.name.clone());
                let new = self.phone.connected.as_ref().is_some_and(|c| c.id == id);
                let tile = div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .size(px(crate::theme::tokens::PHONE_TILE))
                    .rounded(px(tokens::RADIUS_ROW))
                    .bg(p.bg_control)
                    .child(crate::ui::icon::device(d.kind, crate::ui::icon::MD).text_color(if new {
                        p.accent
                    } else {
                        p.text_secondary
                    }));
                let when = match (d.created_at, d.used_at) {
                    (Some(made), Some(used)) => t!(
                        "settings.phone.meta",
                        date = format::day_month(made, format::lang()),
                        when = format::age(used, now, format::lang())
                    )
                    .into_owned(),
                    (Some(made), None) => {
                        t!("settings.phone.since", date = format::day_month(made, format::lang())).into_owned()
                    }
                    (None, Some(used)) => t!("phone.used", when = format::time(used, now, format::lang())).into_owned(),
                    _ => String::new(),
                };
                // The model and system first, then when it was made and last used: what the person needs to tell phones apart.
                let hint = [d.model.clone(), d.os.clone(), Some(when)]
                    .into_iter()
                    .flatten()
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · ");
                let control = if here.as_deref() == Some(id.as_str()) {
                    div()
                        .px(px(space::X2))
                        .rounded_full()
                        .bg(p.bg_control)
                        .type_step(Step::Label)
                        .text_color(p.text_secondary)
                        .child(t!("phone.thisComputer").into_owned())
                        .into_any_element()
                } else {
                    let label = name.clone();
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(status(
                            gpui_kit::assets::IconName::Check,
                            t!("settings.phone.status").into_owned(),
                            p,
                        ))
                        .child(
                            Button::new(format!("phone-disconnect-{id}"), t!("phone.disconnect").into_owned())
                                .name(t!("phone.disconnectName", name = name).into_owned())
                                .variant(Variant::DangerGhost)
                                .size(Size::Sm)
                                .on_click(cx.listener(move |_, _, window, cx| {
                                    let (view, path) = (
                                        cx.entity().downgrade(),
                                        if local {
                                            format!("/api/phone/devices/{id}")
                                        } else {
                                            format!("/api/devices/{id}")
                                        },
                                    );
                                    confirm_text(
                                        window,
                                        cx,
                                        t!("settings.phone.disconnectTitle", name = label).into_owned(),
                                        t!("settings.phone.disconnectBody").into_owned(),
                                        t!("phone.disconnect").into_owned(),
                                        move |cx| {
                                            let path = path.clone();
                                            let _ = view.update(cx, |this, cx| {
                                                let sent = this
                                                    .store
                                                    .update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx));
                                                cx.spawn(async move |this, cx| {
                                                    sent.await;
                                                    let _ = this.update(cx, |this, cx| this.phone_devices(cx));
                                                })
                                                .detach();
                                            });
                                        },
                                    );
                                })),
                        )
                        .into_any_element()
                };
                device_row(tile, name, hint, control, p)
            })
            .collect();
        if mine.iter().all(|d| Some(d.id.as_str()) == here.as_deref()) {
            rows.push(note(t!("phone.none").into_owned(), p));
        }
        rows
    }
}

/// A device's row: the icon tile, its name (500) and a muted line, its status and action at the right.
fn device_row(tile: Div, name: String, hint: String, control: AnyElement, p: &theme::tokens::Palette) -> AnyElement {
    let anchor = name.clone();
    let row = div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .min_h(px(tokens::ROW_H))
        .py(px(space::X2))
        .px(px(space::X3))
        .child(tile)
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(div().type_size(Step::Body).font_weight(FontWeight::MEDIUM).child(name))
                .when(!hint.is_empty(), |d| {
                    d.child(div().type_size(Step::Small).text_color(p.text_muted).child(hint))
                }),
        )
        .child(div().flex_none().child(control))
        .into_any_element();
    search::mark(&anchor, row)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Phone, ids, phone_address, qr_module, qr_tile};
    use crate::{
        format,
        net::link::{DeviceKind, DeviceList, Pairing},
        state::remote::Remote,
    };

    fn pairing(expires_at: f64) -> Pairing {
        Pairing {
            code: "K7Q4-M2XB-9TRD".into(),
            expires_at,
            qr: None,
            link: None,
        }
    }

    fn list(value: serde_json::Value) -> DeviceList {
        serde_json::from_value(value).unwrap()
    }

    fn waiting_since(before: &DeviceList) -> Phone {
        Phone {
            known: Some(ids(before)),
            pairing: Some(Remote::Ready(pairing(0.))),
            ..Default::default()
        }
    }

    #[test]
    fn this_computers_own_phone_link_counts_a_new_phone_without_a_row_for_the_computer() {
        // Desktop mode: every phone on this link is this person's, and there is no computer row to tell whose they are.
        let before = list(json!({ "devices": [] }));
        let mut phone = waiting_since(&before);
        phone.seen(before, None, true);
        assert_eq!(phone.connected, None);
        phone.seen(
            list(json!({ "devices": [{ "id": "ip", "personId": "bia", "name": "iPhone", "kind": "phone" }] })),
            None,
            true,
        );
        assert_eq!(phone.connected.as_ref().map(|d| d.name.as_str()), Some("iPhone"));
    }

    #[test]
    fn the_address_shown_keeps_the_path_that_names_this_computer() {
        let qr = json!({ "v": 1, "url": "http://192.168.0.3:4318/s/abc", "code": "8Y8C-HEAS-X5NN", "fp": "abc" });
        let pairing = Pairing {
            qr: Some(qr.to_string()),
            ..pairing(0.)
        };
        assert_eq!(
            phone_address(&pairing).as_deref(),
            Some("http://192.168.0.3:4318/s/abc")
        );
    }

    #[test]
    fn a_device_that_was_not_there_is_the_phone_that_read_the_qr() {
        let before = list(json!({ "devices": [{ "id": "mac", "personId": "bia", "name": "MacBook" }] }));
        let mut phone = waiting_since(&before);
        assert!(phone.waiting());
        phone.seen(before, Some("mac"), false);
        assert_eq!(phone.connected, None);
        phone.seen(
            list(json!({ "devices": [
                { "id": "mac", "personId": "bia", "name": "MacBook" },
                { "id": "ip", "personId": "bia", "name": "iPhone de Bia", "kind": "phone" }
            ] })),
            Some("mac"),
            false,
        );
        assert_eq!(phone.connected.as_ref().map(|d| d.name.as_str()), Some("iPhone de Bia"));
        assert!(!phone.waiting());
    }

    #[test]
    fn someone_elses_new_device_is_not_this_persons_phone() {
        // An admin's list holds everyone's: Ana connecting her phone while Bia's QR shows isn't Bia's phone.
        let before = list(json!({ "devices": [
            { "id": "mac", "personId": "bia", "name": "MacBook" },
            { "id": "pc", "personId": "ana", "name": "PC de Ana" }
        ] }));
        let mut phone = waiting_since(&before);
        phone.seen(
            list(json!({ "devices": [
                { "id": "mac", "personId": "bia", "name": "MacBook" },
                { "id": "pc", "personId": "ana", "name": "PC de Ana" },
                { "id": "ip-ana", "personId": "ana", "name": "iPhone de Ana", "kind": "phone" }
            ] })),
            Some("mac"),
            false,
        );
        assert_eq!(phone.connected, None);
        assert!(phone.waiting(), "Bia's QR still works and nobody used it");
        // Without this computer's row, nobody can tell whose a new device is.
        phone.seen(
            list(json!({ "devices": [{ "id": "ip-bia", "personId": "bia", "name": "iPhone de Bia" }] })),
            Some("mac"),
            false,
        );
        assert_eq!(phone.connected, None);
    }

    #[test]
    fn a_device_row_says_its_kind_and_older_servers_mean_a_computer() {
        let got = list(json!({ "devices": [
            { "id": "a", "personId": "p", "name": "iPhone", "kind": "phone", "createdAt": 1.0, "usedAt": null },
            { "id": "b", "personId": "p", "name": "MacBook", "createdAt": 2.0 },
            { "id": "c", "personId": "p", "name": "Tablet", "kind": "tablet", "createdAt": 3.0, "usedAt": 4.0 }
        ] }));
        let kinds: Vec<DeviceKind> = got.devices.iter().map(|d| d.kind).collect();
        assert_eq!(kinds, [DeviceKind::Phone, DeviceKind::Computer, DeviceKind::Computer]);
        assert_eq!(got.devices[2].used_at, Some(4.));
        assert_eq!(got.mine(Some("a")).len(), 3);
        let everyone = list(json!({ "devices": [
            { "id": "a", "personId": "p", "name": "MacBook" },
            { "id": "b", "personId": "q", "name": "PC" }
        ] }));
        assert_eq!(everyone.mine(Some("a")).len(), 1);
        assert_eq!(
            everyone.mine(None).len(),
            2,
            "a list that doesn't say whose this computer is shows all"
        );
    }

    #[test]
    fn an_expired_qr_waits_for_nobody() {
        let now = format::now_ms();
        let live = Phone {
            pairing: Some(Remote::Ready(pairing(now + 60_000.))),
            ..Default::default()
        };
        let gone = Phone {
            pairing: Some(Remote::Ready(pairing(now - 1.))),
            ..Default::default()
        };
        assert!(live.waiting());
        assert!(!gone.waiting());
        assert!(!Phone::default().waiting());
    }

    #[test]
    fn the_qr_keeps_its_quiet_zone_inside_the_tile() {
        // Version 4 (33 modules), the size of the server's QR text: 176 / 37 → about 4.76 px, 157 px of code, 9.6 px of
        // white each side (two modules, as the prototype).
        assert!((qr_module(33) - 176. / 37.).abs() < 1e-4);
        for n in [21, 25, 33, 41, 57] {
            let code = qr_module(n) * n as f32;
            let white = super::QR_SIZE - code;
            assert!(white >= qr_module(n) * 4. - 1e-3, "{n} modules: {white} px of white");
            assert!(
                code >= super::QR_SIZE * 0.8,
                "{n} modules: the code is only {code} px of {}",
                super::QR_SIZE
            );
        }
    }

    #[test]
    fn the_servers_qr_text_draws() {
        let text = r#"{"v":1,"url":"https://zorel.example.com","code":"K7Q4-M2XB-9TRD","fp":"q0X3m2S9a8b7c6d5e4f3g2h1i0j9k8l7m6n5o4p3q2r"}"#;
        let p = crate::theme::tokens::DARK;
        assert!(qr_tile(text, false, &p).is_some());
        assert!(qr_tile(text, true, &p).is_some());
    }
}
