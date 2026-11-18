// Settings › Channels (the web app's src/features/channels.tsx): talk to Zorel from Telegram through your own bot. The
// token goes to the system keychain; pairing is a one-time code sent to the bot as /pair CODE; only paired accounts
// get through; a global agent answers there (unset: the one used last).
use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{Settings, list, row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    i18n::tn,
    runtime,
    state::remote::Remote,
    theme,
    ui::{
        button::{Button, Size, Variant},
        select::{self, Select, SelectOption},
        space,
    },
};

#[derive(Default)]
pub struct Channels {
    status: Option<Remote<Value>>,
    token: Option<Entity<InputState>>,
    failed: bool,
}

impl Settings {
    fn load_telegram(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Value>("/api/channels/telegram").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.channels.status = Some(match got {
                    Ok(Ok(v)) => Remote::Ready(v),
                    _ => Remote::Failed,
                });
                cx.notify();
            });
        })
        .detach();
    }

    /// A Telegram change; the engine answers with the status now.
    fn telegram(&mut self, method: crate::state::store::Method, path: &str, body: Value, cx: &mut Context<Self>) {
        let sent = self
            .store
            .update(cx, |s, cx| s.write(method, path.to_string(), body, cx));
        cx.spawn(async move |this, cx| {
            let got = sent.await;
            let _ = this.update(cx, |this, cx| {
                this.channels.failed = got.is_none();
                this.load_telegram(cx);
            });
        })
        .detach();
    }

    pub(super) fn channels_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.channels.status.is_none() {
            self.channels.status = Some(Remote::Loading);
            self.load_telegram(cx);
        }
        let token = self
            .channels
            .token
            .get_or_insert_with(|| {
                let input = cx.new(|cx| {
                    InputState::new(window, cx)
                        .placeholder(t!("channels.paste").into_owned())
                        .masked(true)
                });
                cx.subscribe(&input, |_, _, _: &InputEvent, cx| cx.notify()).detach();
                input
            })
            .clone();
        let status = match self.channels.status.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => {
                let view = cx.entity().downgrade();
                return crate::ui::layout::retry_row(
                    p,
                    "channels-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| {
                            this.channels.status = Some(Remote::Loading);
                            this.load_telegram(cx);
                        });
                    },
                )
                .into_any_element();
            }
            _ => return crate::ui::skeleton::rows("channels-sk", 3, window, cx),
        };
        let set = status["tokenSet"].as_bool().unwrap_or(false);
        let mut rows: Vec<AnyElement> = Vec::new();
        if status["fromEnv"].as_bool() == Some(true) {
            rows.push(row(
                t!("channels.tokenFromEnv").into_owned(),
                "TELEGRAM_BOT_TOKEN".into(),
                div().into_any_element(),
                p,
            ));
        } else if set {
            rows.push(row(
                t!("channels.tokenSaved").into_owned(),
                t!("channels.tokenSavedHint").into_owned(),
                Button::new("telegram-remove", t!("channels.remove").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(|_, _, window, cx| {
                        let view = cx.entity().downgrade();
                        confirm(
                            window,
                            cx,
                            "channels.removeTitle",
                            "channels.removeBody",
                            "channels.remove",
                            move |cx| {
                                let _ = view.update(cx, |this, cx| {
                                    this.telegram(
                                        crate::state::store::Method::Put,
                                        "/api/keys/TELEGRAM_BOT_TOKEN",
                                        json!({ "value": "" }),
                                        cx,
                                    )
                                });
                            },
                        );
                    }))
                    .into_any_element(),
                p,
            ));
        } else {
            let ready = !token.read(cx).value().trim().is_empty();
            let field = token.clone();
            rows.push(row(
                t!("channels.token").into_owned(),
                format!("{} @BotFather", t!("channels.tokenHint")),
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .w(px(220.))
                            .child(crate::ui::field::frame(Input::new(&token).appearance(false), p)),
                    )
                    .child(
                        Button::new("telegram-save", t!("common.save").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(!ready)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                let value = field.read(cx).value().trim().to_string();
                                field.update(cx, |i, cx| i.set_value("", window, cx));
                                this.telegram(
                                    crate::state::store::Method::Put,
                                    "/api/keys/TELEGRAM_BOT_TOKEN",
                                    json!({ "value": value }),
                                    cx,
                                );
                            })),
                    )
                    .into_any_element(),
                p,
            ));
        }
        if set {
            let users = status["users"].as_i64().unwrap_or(0);
            let code = status["pairing"]["code"].as_str().map(str::to_string);
            let hint = code.as_ref().map_or_else(
                || t!("channels.pairHint").into_owned(),
                |c| t!("channels.pairWith", code = c).into_owned(),
            );
            let control = div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(match &code {
                    Some(c) => div()
                        .px(px(space::X2))
                        .py(px(space::X1))
                        .rounded(px(crate::theme::tokens::RADIUS_TAG))
                        .bg(p.bg_control)
                        .font_family(crate::ui::code::MONO)
                        .child(format!("/pair {c}"))
                        .into_any_element(),
                    None => Button::new("telegram-pair", t!("channels.pair").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.telegram(
                                crate::state::store::Method::Post,
                                "/api/channels/telegram/pair",
                                json!({}),
                                cx,
                            )
                        }))
                        .into_any_element(),
                })
                .when(users > 0, |d| {
                    d.child(
                        Button::new("telegram-unpair", t!("channels.unpair").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|_, _, window, cx| {
                                let view = cx.entity().downgrade();
                                confirm(
                                    window,
                                    cx,
                                    "channels.unpairTitle",
                                    "channels.unpairBody",
                                    "channels.unpair",
                                    move |cx| {
                                        let _ = view.update(cx, |this, cx| {
                                            this.telegram(
                                                crate::state::store::Method::Delete,
                                                "/api/channels/telegram/users",
                                                Value::Null,
                                                cx,
                                            )
                                        });
                                    },
                                );
                            })),
                    )
                });
            rows.push(row(tn("channels.paired", users), hint, control.into_any_element(), p));
            if let Some(agent) = status["agentId"].as_str() {
                let store = self.store.read(cx);
                let options: Vec<SelectOption> = store
                    .agents
                    .iter()
                    .filter(|a| a.builtin.is_none() && a.archived_at.is_none() && a.project_id.is_none())
                    .map(|a| SelectOption {
                        id: a.id.clone(),
                        label: a.name.clone().into(),
                        mark: select::Mark::Face(store.tone(Some(&a.id))),
                        keys: crate::labels::model_keys(&a.model, &store.models),
                        ..Default::default()
                    })
                    .collect();
                let view = cx.entity().downgrade();
                let pick: select::OnPick = std::rc::Rc::new(move |v, _, cx| {
                    let body = json!({ "agentId": v });
                    let _ = view.update(cx, |this, cx| {
                        this.telegram(
                            crate::state::store::Method::Put,
                            "/api/channels/telegram/agent",
                            body,
                            cx,
                        )
                    });
                });
                let chosen = status["chosen"].as_bool() == Some(true);
                rows.push(row(
                    t!("channels.agent").into_owned(),
                    if chosen {
                        t!("channels.agentHint")
                    } else {
                        t!("channels.agentDefault")
                    }
                    .into_owned(),
                    Select::new(
                        "telegram-agent",
                        t!("channels.agent").into_owned(),
                        options,
                        agent.to_string(),
                        pick,
                    )
                    .filled()
                    .into_any_element(),
                    p,
                ));
            }
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(list(t!("channels.telegram").into_owned(), rows, space::X3, p))
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_dim)
                    .max_w(px(560.))
                    .child(t!("channels.telegramIntro").into_owned()),
            )
            .when(self.channels.failed, |d| {
                d.child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(t!("channels.saveFailed").into_owned()),
                )
            })
            .into_any_element()
    }
}

/// Asks before a change that can't be taken back (texts by key).
pub(super) fn confirm(
    window: &mut Window,
    cx: &mut App,
    title: &'static str,
    body: &'static str,
    action: &'static str,
    then: impl Fn(&mut App) + 'static,
) {
    super::confirm_text(
        window,
        cx,
        t!(title).into_owned(),
        t!(body).into_owned(),
        t!(action).into_owned(),
        then,
    );
}
