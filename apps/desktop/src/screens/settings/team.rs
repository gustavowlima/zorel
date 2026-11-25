// Settings › Team (a team server only, spec 014): the people and their roles, invites, and the devices that sign in.
// Nobody has a password: a person is their devices, each with its own key (crates/zorel-wire/src/link.rs). People join by an invite
// code typed in the app with the server's address (they type their name there); someone who lost their computers
// gets a new code from an admin; "Connect another computer" makes one for me, signed by this computer's key. Admins
// manage people; the server checks every rule again (team-routes.ts, devices.ts).
use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{Settings, confirm_text, group, lead_row, note, row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    runtime,
    state::{remote::Remote, store::Method},
    theme,
    ui::{
        button::{Button, Size, Variant},
        select::{self, Select, SelectOption},
        space,
    },
};

const ROLES: [&str; 3] = ["member", "admin", "owner"];

#[derive(Default)]
pub struct Team {
    /// GET /api/team and GET /api/devices.
    data: Option<Remote<(Value, crate::net::link::DeviceList)>>,
    /// The role the next invite gives.
    invite_role: Option<String>,
    failed: bool,
}

/// A role in words.
fn role_name(role: &str) -> String {
    t!(format!("people.roles.{role}")).into_owned()
}

/// Shows a code once, with the server's address: "Copy invite" copies the invite link (`zorel://pair?…`, the one thing
/// the other computer pastes), and the code stays on screen to be read aloud or typed by hand. `link` is None from a
/// server older than the link.
fn show_code(origin: String, code: String, link: Option<String>, hint: String, window: &mut Window, cx: &mut App) {
    window.open_dialog(cx, move |dialog, window, _| {
        let p = theme::palette(window);
        let line = |label: String, value: String, big: bool| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1))
                .child(div().type_size(Step::Body).text_color(p.text_muted).child(label))
                .child(
                    div()
                        .font_family(crate::ui::code::MONO)
                        .when(big, |d| d.type_step(Step::Title))
                        .child(value),
                )
        };
        let copied = code.clone();
        let invite = link.clone().map(|link| {
            Button::new("code-copy-invite", t!("people.copyInvite").into_owned())
                .icon(IconName::Copy)
                .variant(Variant::Secondary)
                .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(link.clone())))
                .into_any_element()
        });
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Sm,
            crate::ui::dialog::Sheet {
                title: t!("people.codeTitle").into_owned(),
                description: Some(hint.clone()),
                body: Some(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X4))
                        .child(line(t!("servers.addressLabel").into_owned(), origin.clone(), false))
                        .child(line(t!("servers.codeLabel").into_owned(), code.clone(), true))
                        .into_any_element(),
                ),
                actions: [
                    Some(
                        Button::new("code-copy", t!("people.copyCode").into_owned())
                            .variant(Variant::Ghost)
                            .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(copied.clone())))
                            .into_any_element(),
                    ),
                    invite,
                    Some(
                        Button::new("code-done", t!("common.close").into_owned())
                            .variant(Variant::Primary)
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                    ),
                ]
                .into_iter()
                .flatten()
                .collect(),
            },
        )
    });
}

impl Settings {
    fn load_team(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                let team = http.get::<Value>("/api/team").await?;
                let devices = http.get::<crate::net::link::DeviceList>("/api/devices").await?;
                Ok::<_, crate::net::http::HttpError>((team, devices))
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.team.data = Some(match got {
                    Ok(Ok(v)) => Remote::Ready(v),
                    _ => Remote::Failed,
                });
                cx.notify();
            });
        })
        .detach();
    }

    /// A change to the team; then the list again. `then` gets the answer (a code to show).
    fn team_write(
        &mut self,
        method: Method,
        path: String,
        body: Value,
        then: impl FnOnce(Value, &mut Window, &mut App) + 'static,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let sent = self.store.update(cx, |s, cx| s.write(method, path, body, cx));
        let handle = window.window_handle();
        cx.spawn(async move |this, cx| {
            let got = sent.await;
            let _ = this.update(cx, |this, cx| {
                this.team.failed = got.is_none();
                this.load_team(cx);
            });
            if let Some(answer) = got {
                let _ = handle.update(cx, |_, window, cx| then(answer, window, cx));
            }
        })
        .detach();
    }

    /// A code for another computer of mine, signed by this computer's key.
    fn code_for_me(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let Some(device) = http.credential.device.clone() else {
            return;
        };
        let origin = http.base().to_string();
        let (name, value) = http.credential.header();
        let bearer = (name, value.to_str().unwrap_or_default().to_string());
        let handle = window.window_handle();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { device.pairing(bearer, None).await }).await;
            match got {
                Ok(Ok(made)) => {
                    let _ = handle.update(cx, |_, window, cx| {
                        show_code(
                            origin,
                            made.code,
                            made.link,
                            t!("people.codeForMe").into_owned(),
                            window,
                            cx,
                        )
                    });
                }
                _ => {
                    let _ = this.update(cx, |this, cx| {
                        this.team.failed = true;
                        cx.notify();
                    });
                }
            }
        })
        .detach();
    }

    pub(super) fn team_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.team.data.is_none() {
            self.team.data = Some(Remote::Loading);
            self.load_team(cx);
        }
        let (team, devices) = match self.team.data.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => {
                return group(
                    t!("people.members").into_owned(),
                    vec![note(t!("common.loadFailed").into_owned(), p)],
                    p,
                )
                .into_any_element();
            }
            _ => return crate::ui::skeleton::rows("team-sk", 4, window, cx),
        };
        let me = team["me"]["id"].as_str().unwrap_or_default().to_string();
        let my_role = team["me"]["role"].as_str().unwrap_or("member").to_string();
        let admin = my_role != "member";
        let origin = self.store.read(cx).http.base().to_string();
        let this_device = self
            .store
            .read(cx)
            .http
            .credential
            .device
            .as_ref()
            .map(|d| d.id.clone());
        let empty = Vec::new();
        let members = team["members"].as_array().unwrap_or(&empty);
        let name_of = |id: &str| {
            members
                .iter()
                .find(|m| m["userId"] == id)
                .and_then(|m| m["name"].as_str())
                .unwrap_or_default()
                .to_string()
        };

        // People: their role (admins change it), a code for a new computer, removing them.
        let people: Vec<AnyElement> = members
            .iter()
            .map(|m| {
                let id = m["userId"].as_str().unwrap_or_default().to_string();
                let name = m["name"].as_str().unwrap_or_default().to_string();
                let role = m["role"]
                    .as_str()
                    .unwrap_or("member")
                    .split(',')
                    .next()
                    .unwrap_or("member")
                    .to_string();
                let mine = id == me;
                let title = if mine {
                    t!("people.you", name = name).into_owned()
                } else {
                    name.clone()
                };
                let may = admin && !mine && (role != "owner" || my_role == "owner");
                if !may {
                    return row(title, role_name(&role), div().into_any_element(), p);
                }
                let view = cx.entity().downgrade();
                let target = id.clone();
                let pick: select::OnPick = std::rc::Rc::new(move |v, window, cx| {
                    let (path, body) = (format!("/api/team/members/{target}"), json!({ "role": v }));
                    let _ = view.update(cx, |this, cx| {
                        this.team_write(Method::Patch, path, body, |_, _, _| {}, window, cx)
                    });
                });
                let options = ROLES
                    .iter()
                    .filter(|r| **r != "owner" || my_role == "owner")
                    .map(|r| SelectOption {
                        id: (*r).into(),
                        label: role_name(r).into(),
                        mark: select::Mark::None,
                        ..Default::default()
                    })
                    .collect();
                let (code_id, remove_id, who) = (id.clone(), id.clone(), name.clone());
                let control = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1))
                    .child(Select::new(
                        format!("role-{id}"),
                        t!("people.role").into_owned(),
                        options,
                        role,
                        pick,
                    ))
                    .child(
                        Button::new(format!("code-{id}"), t!("people.newCode").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                let (origin, who) = (origin_of(this, cx), who.clone());
                                this.team_write(
                                    Method::Post,
                                    format!("/api/team/members/{code_id}/code"),
                                    json!({}),
                                    move |v, window, cx| {
                                        let code = v["code"].as_str().unwrap_or_default().to_string();
                                        show_code(
                                            origin,
                                            code,
                                            v["link"].as_str().map(String::from),
                                            t!("people.codeFor", name = who).into_owned(),
                                            window,
                                            cx,
                                        )
                                    },
                                    window,
                                    cx,
                                )
                            })),
                    )
                    .child(
                        Button::icon_only(
                            format!("remove-{id}"),
                            IconName::Trash,
                            t!("people.remove").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |_, _, window, cx| {
                            let (view, path) = (cx.entity().downgrade(), format!("/api/team/members/{remove_id}"));
                            confirm_text(
                                window,
                                cx,
                                t!("people.removeTitle", name = name).into_owned(),
                                t!("people.removeBody").into_owned(),
                                t!("people.remove").into_owned(),
                                move |cx| {
                                    let path = path.clone();
                                    let _ = view.update(cx, |this, cx| {
                                        this.team.failed = false;
                                        let sent = this
                                            .store
                                            .update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx));
                                        cx.spawn(async move |this, cx| {
                                            let ok = sent.await.is_some();
                                            let _ = this.update(cx, |this, cx| {
                                                this.team.failed = !ok;
                                                this.load_team(cx);
                                            });
                                        })
                                        .detach();
                                    });
                                },
                            );
                        })),
                    )
                    .into_any_element();
                row(title, String::new(), control, p)
            })
            .collect();

        // Invites (admins): the role, then the code to send; open ones listed until used or a day passes.
        let invites = admin.then(|| {
            let role = self.team.invite_role.clone().unwrap_or_else(|| "member".into());
            let view = cx.entity().downgrade();
            let pick: select::OnPick = std::rc::Rc::new(move |v, _, cx| {
                let v = v.to_string();
                let _ = view.update(cx, |this, cx| {
                    this.team.invite_role = Some(v);
                    cx.notify();
                });
            });
            let options = ROLES
                .iter()
                .filter(|r| **r != "owner" || my_role == "owner")
                .map(|r| SelectOption {
                    id: (*r).into(),
                    label: role_name(r).into(),
                    mark: select::Mark::None,
                    ..Default::default()
                })
                .collect();
            let invite_origin = origin.clone();
            let mut rows = vec![row(
                t!("people.invite").into_owned(),
                t!("people.inviteHint").into_owned(),
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        Select::new(
                            "invite-role",
                            t!("people.role").into_owned(),
                            options,
                            role.clone(),
                            pick,
                        )
                        .pill(),
                    )
                    .child(
                        Button::new("invite-make", t!("people.createInvite").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                let origin = invite_origin.clone();
                                this.team_write(
                                    Method::Post,
                                    "/api/team/invitations".into(),
                                    json!({ "role": role }),
                                    move |v, window, cx| {
                                        let code = v["code"].as_str().unwrap_or_default().to_string();
                                        let link = v["link"].as_str().map(String::from);
                                        show_code(origin, code, link, t!("people.inviteShow").into_owned(), window, cx)
                                    },
                                    window,
                                    cx,
                                )
                            })),
                    )
                    .into_any_element(),
                p,
            )];
            for i in team["invitations"].as_array().unwrap_or(&empty) {
                let id = i["id"].as_str().unwrap_or_default().to_string();
                let role = i["role"].as_str().unwrap_or("member");
                rows.push(row(
                    t!("people.pending", role = role_name(role)).into_owned(),
                    String::new(),
                    Button::new(format!("invite-cancel-{id}"), t!("people.cancelInvite").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.team_write(
                                Method::Delete,
                                format!("/api/team/invitations/{id}"),
                                Value::Null,
                                |_, _, _| {},
                                window,
                                cx,
                            )
                        }))
                        .into_any_element(),
                    p,
                ));
            }
            group(t!("people.invites").into_owned(), rows, p)
        });

        // Devices: mine (an admin sees everyone's); each signs in with its own key. This one is left by forgetting
        // the server (Settings › General), not here.
        let mut device_rows: Vec<AnyElement> = devices
            .devices
            .iter()
            .map(|d| {
                let (id, device) = (d.id.clone(), d.name.clone());
                let owner = d.person_id.as_str();
                let here = this_device.as_deref() == Some(id.as_str());
                let hint = [
                    (owner != me).then(|| name_of(owner)),
                    here.then(|| t!("people.thisComputer").into_owned()),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" · ");
                let control = if here {
                    div().into_any_element()
                } else {
                    let name = device.clone();
                    Button::new(format!("device-revoke-{id}"), t!("people.revoke").into_owned())
                        .name(t!("people.revokeName", name = name).into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |_, _, window, cx| {
                            let (view, path) = (cx.entity().downgrade(), format!("/api/devices/{id}"));
                            confirm_text(
                                window,
                                cx,
                                t!("people.revokeTitle", name = name).into_owned(),
                                t!("people.revokeBody").into_owned(),
                                t!("people.revoke").into_owned(),
                                move |cx| {
                                    let path = path.clone();
                                    let _ = view.update(cx, |this, cx| {
                                        let sent = this
                                            .store
                                            .update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx));
                                        cx.spawn(async move |this, cx| {
                                            sent.await;
                                            let _ = this.update(cx, |this, cx| this.load_team(cx));
                                        })
                                        .detach();
                                    });
                                },
                            );
                        }))
                        .into_any_element()
                };
                let mark = crate::ui::icon::device(d.kind, crate::ui::icon::MD).text_color(p.text_muted);
                lead_row(mark.into_any_element(), device, hint, control, p)
            })
            .collect();
        device_rows.push(row(
            t!("people.another").into_owned(),
            t!("people.anotherHint").into_owned(),
            Button::new("device-another", t!("people.anotherMake").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, window, cx| this.code_for_me(window, cx)))
                .into_any_element(),
            p,
        ));

        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(group(t!("people.members").into_owned(), people, p))
            .children(invites)
            .child(group(t!("people.devices").into_owned(), device_rows, p))
            .when(self.team.failed, |d| {
                d.child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(t!("people.error.failed").into_owned()),
                )
            })
            .into_any_element()
    }
}

/// The server's address, as people type it.
fn origin_of(this: &Settings, cx: &App) -> String {
    this.store.read(cx).http.base().to_string()
}
