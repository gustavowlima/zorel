// Spec 032: Zorel's own Google Calendar sign-in, shared by the Agenda's "Conecte sua agenda" and Settings ›
// Conectores › Suas contas. The Google OAuth client is the person's own (or the team server admin's): with none, Conectar
// first opens the setup dialog (Client ID, masked secret, the redirect URI to register with Copy, the guide), then signs in.
use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    component::{
        WindowExt as _,
        input::{Input, InputState},
        notification::Notification,
    },
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::{
    net::http::Http,
    runtime, theme,
    ui::{
        button::{Button, Size, Variant},
        dialog, field, space,
        type_scale::{Step, TypeStep},
    },
};

/// The setup guide (pt-BR), on the repository's main branch.
pub const GUIDE_URL: &str = "https://github.com/gustavowlima/zorel/blob/main/docs/guides/google-calendar.md";

/// Called once the account is connected (the agenda reads again, the settings row updates).
pub type OnConnected = Rc<dyn Fn(&mut Window, &mut App)>;

fn fail(text: String, window: &mut Window, cx: &mut App) {
    window.push_notification(Notification::error(text), cx);
}

/// Conectar: the setup dialog when no client is configured, else Google in the browser, then a look every 2 s (up to
/// 5 min) until the account is connected.
pub fn connect(http: Http, window: &mut Window, cx: &mut App, done: OnConnected) {
    window
        .spawn(cx, async move |cx| {
            let h = http.clone();
            let info = runtime::spawn(async move { h.get::<Value>("/api/agenda/google/client").await })
                .await
                .ok()
                .and_then(Result::ok);
            if info.as_ref().is_some_and(|v| v["configured"] != true) {
                let _ = cx.update(|window, cx| setup(http, info.unwrap_or_default(), Some(done), window, cx));
                return;
            }
            let h = http.clone();
            let got =
                runtime::spawn(async move { h.post::<_, Value>("/api/agenda/google/connect", &json!({})).await }).await;
            let url = match got {
                Ok(Ok(v)) => v["authorizeUrl"].as_str().map(str::to_string),
                Ok(Err(e)) => {
                    let text = e.message().unwrap_or_else(|| t!("agenda.failed").into_owned());
                    let _ = cx.update(|window, cx| fail(text, window, cx));
                    return;
                }
                Err(_) => None,
            };
            let Some(url) = url else { return };
            let _ = cx.update(|_, cx| cx.open_url(&url));
            for _ in 0..150 {
                cx.background_executor().timer(std::time::Duration::from_secs(2)).await;
                let h = http.clone();
                let connected = runtime::spawn(async move { h.get::<Value>("/api/agenda/google").await })
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .is_some_and(|v| v["connected"] == true);
                if connected {
                    let _ = cx.update(|window, cx| done(window, cx));
                    return;
                }
            }
        })
        .detach();
}

/// The Google client: Client ID, Client secret (masked), the redirect URI with Copy, the guide; Salvar (then sign in,
/// when `then` is given) and Remover when one is stored.
pub fn setup(http: Http, info: Value, then: Option<OnConnected>, window: &mut Window, cx: &mut App) {
    // A team server's member can't set the team's client: they are told to ask an admin.
    if info["canEdit"] == false {
        window.open_dialog(cx, |dialog, window, _| {
            dialog::sheet(
                dialog,
                window,
                dialog::Width::Sm,
                dialog::Sheet {
                    title: t!("google.setupTitle").into_owned(),
                    description: Some(t!("google.askAdmin").into_owned()),
                    body: None,
                    actions: vec![
                        Button::new("google-ask-ok", t!("common.close").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                    ],
                },
            )
        });
        return;
    }
    let lede = if info["team"] == true {
        "google.setupLedeTeam"
    } else {
        "google.setupLede"
    };
    let id_input = cx.new(|cx| {
        let s = InputState::new(window, cx).placeholder(t!("google.clientId").into_owned());
        match info["clientId"].as_str() {
            Some(id) if info["fromEnv"] != true => s.default_value(id),
            _ => s,
        }
    });
    let secret_input = cx.new(|cx| {
        InputState::new(window, cx)
            .masked(true)
            .placeholder(t!("google.clientSecret").into_owned())
    });
    let redirect = info["redirectUri"].as_str().unwrap_or_default().to_string();
    let stored = info["configured"] == true && info["fromEnv"] != true;
    window.open_dialog(cx, move |dialog, window, _| {
        let p = theme::palette(window);
        let copied = redirect.clone();
        let label = |text: String| div().type_size(Step::Small).text_color(p.text_muted).child(text);
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(label(t!("google.clientId").into_owned()))
            .child(field::frame(Input::new(&id_input).appearance(false), p))
            .child(label(t!("google.clientSecret").into_owned()))
            .child(field::frame(Input::new(&secret_input).appearance(false), p))
            .child(label(t!("google.redirect").into_owned()))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .type_size(Step::Small)
                            .child(redirect.clone()),
                    )
                    .child(
                        Button::new("google-copy-redirect", t!("common.copy").into_owned())
                            .icon(IconName::Copy)
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(copied.clone()))),
                    ),
            )
            .child(
                div().child(
                    Button::new("google-guide", t!("google.guide").into_owned())
                        .icon(IconName::ExternalLink)
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(|_, _, cx| cx.open_url(GUIDE_URL)),
                ),
            );
        let mut actions = Vec::new();
        if stored {
            let http = http.clone();
            actions.push(
                Button::new("google-client-remove", t!("common.remove").into_owned())
                    .variant(Variant::Ghost)
                    .on_click(move |_, window, cx| {
                        window.close_dialog(cx);
                        let http = http.clone();
                        drop(runtime::spawn(
                            async move { http.delete("/api/agenda/google/client").await },
                        )); // runs on detached
                    })
                    .into_any_element(),
            );
        }
        let (http, ids, secrets, then) = (http.clone(), id_input.clone(), secret_input.clone(), then.clone());
        actions.push(
            Button::new("google-client-save", t!("common.save").into_owned())
                .variant(Variant::Primary)
                .on_click(move |_, window, cx| {
                    let id = ids.read(cx).value().trim().to_string();
                    let secret = secrets.read(cx).value().trim().to_string();
                    if id.is_empty() {
                        return;
                    }
                    window.close_dialog(cx);
                    let (http, then) = (http.clone(), then.clone());
                    window
                        .spawn(cx, async move |cx| {
                            let h = http.clone();
                            let body = if secret.is_empty() {
                                json!({ "clientId": id })
                            } else {
                                json!({ "clientId": id, "clientSecret": secret })
                            };
                            let saved =
                                runtime::spawn(
                                    async move { h.put::<_, Value>("/api/agenda/google/client", &body).await },
                                )
                                .await
                                .ok()
                                .and_then(Result::ok)
                                .is_some();
                            let _ = cx.update(|window, cx| match (saved, then) {
                                (false, _) => fail(t!("google.saveFailed").into_owned(), window, cx),
                                (true, Some(then)) => connect(http, window, cx, then),
                                (true, None) => {}
                            });
                        })
                        .detach();
                })
                .into_any_element(),
        );
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!("google.setupTitle").into_owned(),
                description: Some(t!(lede).into_owned()),
                body: Some(body.into_any_element()),
                actions,
            },
        )
    });
}

/// Opens the setup dialog with what the engine has now (Settings' "Cliente Google").
pub fn edit_client(http: Http, window: &mut Window, cx: &mut App) {
    window
        .spawn(cx, async move |cx| {
            let h = http.clone();
            let info = runtime::spawn(async move { h.get::<Value>("/api/agenda/google/client").await })
                .await
                .ok()
                .and_then(Result::ok)
                .unwrap_or_default();
            let _ = cx.update(|window, cx| setup(http, info, None, window, cx));
        })
        .detach();
}
