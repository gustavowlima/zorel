// Settings › Phone (design spec phase 3 §3): connect the person's phone with a QR this computer makes (POST
// /api/devices/:id/pair, signed by its key, as Team's "Connect another computer"; the server's answer carries the QR's
// text with its key fingerprint), the code typed by hand as the fallback, and the person's devices with Disconnect.
// The QR is drawn here (crate qrcode, only its matrix): dark squares on a white tile, so it reads on the dark theme.
// While it shows, the devices are read every 3 s; a new one means the phone got in. Without a team server (no device
// key, no public address) the page says what's missing.
// Each device shows the Designer's phone or computer by its `kind` (a computer from servers before it); the phone that
// just connected shows in the accent.
// ponytail: the safety words (S5) and the WhatsApp invite wait on the Back-end (a shared word list; the invitation's
// QR with `fp`).
use std::{collections::HashSet, time::Duration};

use gpui_kit::{prelude::FluentBuilder, *};
use qrcode::{Color, QrCode};
use rust_i18n::t;
use serde_json::Value;

use super::{Section, Settings, confirm_text, group, lead_row, note};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::link::{DeviceList, DeviceSummary, Pairing},
    runtime,
    state::{remote::Remote, store::Method},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        layout, space,
    },
};

const POLL: Duration = Duration::from_secs(3);

#[derive(Default)]
pub struct Phone {
    pairing: Option<Remote<Pairing>>,
    /// GET /api/devices (the person's own; an admin's answer holds everyone's, filtered by person here).
    devices: Option<Remote<DeviceList>>,
    /// The device ids when the QR was made: a new one is the phone that read it.
    known: Option<HashSet<String>>,
    /// The phone that just connected.
    connected: Option<DeviceSummary>,
    /// "Done!" takes the focus once when it appears, so screen readers say it: GPUI has no live regions yet (AccessKit
    /// has `live`, GPUI doesn't set it), and a status that takes the focus is read at once.
    announce: bool,
    done_focus: Option<FocusHandle>,
    /// The typed code shown instead of only the QR.
    typing: bool,
    polling: bool,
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
    fn seen(&mut self, devices: DeviceList, here: Option<&str>) {
        if let Some(known) = &self.known
            && self.connected.is_none()
            && let Some(owner) = devices.owner(here)
            && let Some(new) = devices
                .devices
                .iter()
                .find(|d| d.person_id == owner && !known.contains(&d.id))
        {
            self.connected = Some(new.clone());
            self.announce = true;
        }
        self.devices = Some(Remote::Ready(devices));
    }
}

fn ids(devices: &DeviceList) -> HashSet<String> {
    devices.devices.iter().map(|d| d.id.clone()).collect()
}

/// The QR's quiet zone: 4 modules of white on each side, as readers expect (ISO/IEC 18004).
const QUIET: usize = 4;

/// The QR as dark squares on a white tile of QR_SIZE: the module is QR_SIZE / (n + 8) rounded down, so the quiet zone
/// fits around the code; whole-pixel squares, so no seam shows between rows, each row's dark run drawn as one block.
fn qr_tile(text: &str, faded: bool) -> Option<Div> {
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
    let squares = runs
        .into_iter()
        .map(|(x, y, len)| div().absolute().left(at(x)).top(at(y)).w(at(len)).h(at(1)).bg(black()));
    Some(
        div()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .size(px(layout::QR_SIZE))
            .rounded(px(tokens::RADIUS_CONTROL))
            .bg(white())
            .when(faded, |d| d.opacity(0.15))
            .child(div().relative().size(at(n)).children(squares)),
    )
}

/// A module's side for a code `n` modules wide (the Designer's rule: QR_SIZE / (n + 8), rounded down, at least 1).
fn qr_module(n: usize) -> f32 {
    (layout::QR_SIZE / (n + 2 * QUIET) as f32).floor().max(1.)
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

    /// A new QR (and the devices as they are now, to tell the phone that reads it).
    fn phone_pair(&mut self, cx: &mut Context<Self>) {
        let Some((device, bearer)) = self.phone_bearer(cx) else {
            return;
        };
        self.phone.pairing = Some(Remote::Loading);
        self.phone.connected = None;
        self.phone.announce = false;
        self.phone.known = None;
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                let devices = http.get::<DeviceList>("/api/devices").await.ok();
                (device.pairing(bearer).await, devices)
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
                    _ => this.phone.pairing = Some(Remote::Failed),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn phone_devices(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<DeviceList>("/api/devices").await }).await;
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
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(POLL).await;
                let keep = this
                    .update(cx, |this, cx| {
                        cx.notify(); // the "valid until" may have passed
                        this.section == Section::Phone && this.phone.waiting()
                    })
                    .unwrap_or(false);
                if !keep {
                    break;
                }
                let http = http.clone();
                let got = runtime::spawn(async move { http.get::<DeviceList>("/api/devices").await }).await;
                let done = this
                    .update(cx, |this, cx| {
                        if let Ok(Ok(list)) = got {
                            let here = this.phone_here(cx);
                            this.phone.seen(list, here.as_deref());
                        }
                        cx.notify();
                        !this.phone.waiting()
                    })
                    .unwrap_or(true);
                if done {
                    break;
                }
            }
            let _ = this.update(cx, |this, _| this.phone.polling = false);
        })
        .detach();
    }

    pub(super) fn phone_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        // No team server: no device key here, so no address a phone can reach.
        if self.phone_bearer(cx).is_none() {
            return div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(group(
                    t!("phone.connect").into_owned(),
                    vec![note(t!("phone.noAddress").into_owned(), p)],
                    p,
                ))
                .into_any_element();
        }
        if self.phone.pairing.is_none() {
            self.phone_pair(cx);
        }
        if self.phone.devices.is_none() {
            self.phone.devices = Some(Remote::Loading);
            self.phone_devices(cx);
        }
        if self.phone.waiting() {
            self.phone_poll(cx);
        }
        let card = self.phone_card(window, cx);
        let devices = self.phone_list(window, cx);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(card)
            .child(devices)
            .into_any_element()
    }

    /// Connect your phone: the QR and its three steps, when it ends, the typed code; or "Done!" once it's in.
    fn phone_card(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let origin = self.store.read(cx).http.base().to_string();
        let title = || div().type_step(Step::Lead).child(t!("phone.connect").into_owned());
        let card = |body: AnyElement| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .p(px(space::X5))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .child(title())
                .child(body)
                .into_any_element()
        };
        if let Some(name) = self.phone.connected.as_ref().map(|d| d.name.clone()) {
            let done = t!("phone.connected", name = name).into_owned();
            let focus = self.phone.done_focus.get_or_insert_with(|| cx.focus_handle()).clone();
            if std::mem::take(&mut self.phone.announce) {
                focus.focus(window, cx);
            }
            return card(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .id("phone-done")
                            .track_focus(&focus)
                            .role(Role::Status)
                            .aria_label(done.clone())
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(
                                crate::ui::icon::icon(gpui_kit::assets::IconName::CircleCheck, crate::ui::icon::MD)
                                    .text_color(p.success),
                            )
                            .child(div().type_size(Step::Body).child(done)),
                    )
                    .child(
                        Button::new("phone-another", t!("phone.another").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| this.phone_pair(cx))),
                    )
                    .into_any_element(),
            );
        }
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
                        .size(px(layout::QR_SIZE))
                        .rounded(px(tokens::RADIUS_CONTROL))
                        .bg(p.bg_control)
                        .into_any_element(),
                );
            }
        };
        let expired = pairing.expires_at > 0. && pairing.expires_at <= format::now_ms();
        let tile = pairing.qr.as_deref().and_then(|q| qr_tile(q, expired)).map(|t| {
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
                .gap(px(space::X2_5))
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(crate::ui::face::FACE_S))
                        .rounded_full()
                        .bg(p.bg_control)
                        .type_step(Step::Label)
                        .child(n.to_string()),
                )
                .child(div().type_size(Step::Body).child(text))
        };
        let valid = (pairing.expires_at > 0.).then(|| {
            t!(
                "phone.validUntil",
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
                .child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(format!("{} · {origin}", t!("phone.address"))),
                )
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
        card(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(
                    div().flex().items_center().gap(px(space::X5)).children(tile).child(
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(space::X3))
                            .child(step(1, t!("phone.step1").into_owned()))
                            .child(step(2, t!("phone.step2").into_owned()))
                            .child(step(3, t!("phone.step3").into_owned()))
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(space::X3))
                                    .children(
                                        valid
                                            .filter(|_| !expired)
                                            .map(|v| div().type_size(Step::Small).text_color(p.text_muted).child(v)),
                                    )
                                    .child(
                                        Button::new("phone-new-qr", t!("phone.newQr").into_owned())
                                            .variant(if expired { Variant::Primary } else { Variant::Ghost })
                                            .size(Size::Sm)
                                            .on_click(cx.listener(|this, _, _, cx| this.phone_pair(cx))),
                                    ),
                            ),
                    ),
                )
                .when(!self.phone.typing, |d| {
                    d.child(
                        div().child(
                            Button::new("phone-type", t!("phone.typeInstead").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.phone.typing = true;
                                    cx.notify();
                                })),
                        ),
                    )
                })
                .children(typed)
                .into_any_element(),
        )
    }

    /// Your devices: name, when it was last used (or connected), "this computer" or Disconnect.
    fn phone_list(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let devices = match self.phone.devices.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => {
                return group(
                    t!("phone.devices").into_owned(),
                    vec![note(t!("common.loadFailed").into_owned(), p)],
                    p,
                )
                .into_any_element();
            }
            _ => return crate::ui::skeleton::rows("phone-devices-sk", 2, window, cx),
        };
        let here = self.phone_here(cx);
        // Only this person's (an admin's answer lists everyone's): the ones of this computer's person.
        let mine = devices.mine(here.as_deref());
        let now = format::now_ms();
        let mut rows: Vec<AnyElement> = mine
            .iter()
            .map(|d| {
                let (id, name) = (d.id.clone(), d.name.clone());
                let new = self.phone.connected.as_ref().is_some_and(|c| c.id == id);
                let mark = crate::ui::icon::device(d.kind, crate::ui::icon::MD).text_color(if new {
                    p.accent
                } else {
                    p.text_muted
                });
                let hint = match (d.used_at, d.created_at) {
                    (Some(used), _) => t!("phone.used", when = format::time(used, now, format::lang())).into_owned(),
                    (None, Some(made)) => {
                        t!("phone.since", date = format::day_month(made, format::lang())).into_owned()
                    }
                    _ => String::new(),
                };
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
                    Button::new(format!("phone-disconnect-{id}"), t!("phone.disconnect").into_owned())
                        .name(t!("phone.disconnectName", name = name).into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |_, _, window, cx| {
                            let (view, path) = (cx.entity().downgrade(), format!("/api/devices/{id}"));
                            confirm_text(
                                window,
                                cx,
                                t!("phone.disconnectTitle", name = label).into_owned(),
                                t!("phone.disconnectBody").into_owned(),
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
                        }))
                        .into_any_element()
                };
                lead_row(mark.into_any_element(), name, hint, control, p)
            })
            .collect();
        if mine.iter().all(|d| Some(d.id.as_str()) == here.as_deref()) {
            rows.push(note(t!("phone.none").into_owned(), p));
        }
        group(t!("phone.devices").into_owned(), rows, p).into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Phone, ids, qr_module, qr_tile};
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
    fn a_device_that_was_not_there_is_the_phone_that_read_the_qr() {
        let before = list(json!({ "devices": [{ "id": "mac", "personId": "bia", "name": "MacBook" }] }));
        let mut phone = waiting_since(&before);
        assert!(phone.waiting());
        phone.seen(before, Some("mac"));
        assert_eq!(phone.connected, None);
        phone.seen(
            list(json!({ "devices": [
                { "id": "mac", "personId": "bia", "name": "MacBook" },
                { "id": "ip", "personId": "bia", "name": "iPhone de Bia", "kind": "phone" }
            ] })),
            Some("mac"),
        );
        assert_eq!(phone.connected.as_ref().map(|d| d.name.as_str()), Some("iPhone de Bia"));
        assert!(phone.announce, "\"Done!\" takes the focus once, for screen readers");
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
        );
        assert_eq!(phone.connected, None);
        assert!(!phone.announce);
        assert!(phone.waiting(), "Bia's QR still works and nobody used it");
        // Without this computer's row, nobody can tell whose a new device is.
        phone.seen(
            list(json!({ "devices": [{ "id": "ip-bia", "personId": "bia", "name": "iPhone de Bia" }] })),
            Some("mac"),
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
        // Version 4 (33 modules), the size of the server's QR text: 200 / 41 → 4 px, 132 px of code, 34 px of white each side.
        assert_eq!(qr_module(33), 4.);
        assert_eq!(qr_module(21), 6.);
        for n in [21, 25, 33, 41, 57] {
            let white = crate::ui::layout::QR_SIZE - qr_module(n) * n as f32;
            assert!(white >= qr_module(n) * 8., "{n} modules: {white} px of white");
        }
    }

    #[test]
    fn the_servers_qr_text_draws() {
        let text = r#"{"v":1,"url":"https://zorel.example.com","code":"K7Q4-M2XB-9TRD","fp":"q0X3m2S9a8b7c6d5e4f3g2h1i0j9k8l7m6n5o4p3q2r"}"#;
        assert!(qr_tile(text, false).is_some());
        assert!(qr_tile(text, true).is_some());
    }
}
