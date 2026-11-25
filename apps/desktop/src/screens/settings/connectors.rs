// Settings › Connectors (the web app's src/features/mcp.tsx › Connectors, the prototype's "Connectors"): apps the agents
// can reach. Connected ones first (what it is, its mode, Manage: test, reconnect, disconnect); then the catalog not
// connected yet as cards with Connect: OAuth ones sign in in the browser (Zorel looks again every few seconds until
// the sign-in lands), GitHub takes a personal token (with where to make one), the rest need nothing and are tested at
// once. Writes always wait for approval (mode "approve" on connect). Custom servers live in Settings › MCP servers.
use super::*;

use crate::assets::GRAPHITE;

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    net::types::{McpServer, McpServerAuth, McpServerMode},
    ui::button::{Button, Size, Variant},
};
use gpui_kit::component::input::{Input, InputState};

#[derive(Clone, Copy, PartialEq)]
enum Auth {
    Oauth,
    Token,
    None,
}

pub struct Connector {
    pub id: &'static str,
    pub name: &'static str,
    /// Its address (a hosted or a local server); empty for one that runs as a command.
    url: &'static str,
    /// The command it runs (with its arguments), when it runs as one (Playwright); empty otherwise.
    command: &'static str,
    auth: Auth,
    token_url: Option<&'static str>,
}

/// A hosted server that signs in with OAuth.
const fn hosted(id: &'static str, name: &'static str, url: &'static str) -> Connector {
    Connector {
        id,
        name,
        url,
        command: "",
        auth: Auth::Oauth,
        token_url: None,
    }
}

/// A server that needs no sign-in.
const fn open(id: &'static str, name: &'static str, url: &'static str) -> Connector {
    Connector {
        id,
        name,
        url,
        command: "",
        auth: Auth::None,
        token_url: None,
    }
}

/// A server that runs as a command on this computer and needs no sign-in.
const fn local(id: &'static str, name: &'static str, command: &'static str) -> Connector {
    Connector {
        id,
        name,
        url: "",
        command,
        auth: Auth::None,
        token_url: None,
    }
}

/// The catalog (the web's CONNECTORS): hosted servers that sign in with OAuth, GitHub with a token, a few that need
/// nothing.
const CATALOG: [Connector; 23] = [
    Connector {
        id: "github",
        name: "GitHub",
        url: "https://api.githubcopilot.com/mcp/",
        command: "",
        auth: Auth::Token,
        token_url: Some("https://github.com/settings/personal-access-tokens/new"),
    },
    hosted("notion", "Notion", "https://mcp.notion.com/mcp"),
    hosted("linear", "Linear", "https://mcp.linear.app/mcp"),
    hosted("atlassian", "Jira & Confluence", "https://mcp.atlassian.com/v1/mcp"),
    hosted("sentry", "Sentry", "https://mcp.sentry.dev/mcp"),
    hosted("vercel", "Vercel", "https://mcp.vercel.com"),
    hosted("supabase", "Supabase", "https://mcp.supabase.com/mcp"),
    hosted("stripe", "Stripe", "https://mcp.stripe.com"),
    hosted("todoist", "Todoist", "https://ai.todoist.net/mcp"),
    hosted("clickup", "ClickUp", "https://mcp.clickup.com/mcp"),
    hosted("monday", "monday.com", "https://mcp.monday.com/mcp"),
    hosted("airtable", "Airtable", "https://mcp.airtable.com/mcp"),
    hosted("intercom", "Intercom", "https://mcp.intercom.com/mcp"),
    hosted("canva", "Canva", "https://mcp.canva.com/mcp"),
    hosted("gamma", "Gamma", "https://mcp.gamma.app/mcp"),
    hosted("webflow", "Webflow", "https://mcp.webflow.com/mcp"),
    hosted("wix", "Wix", "https://mcp.wix.com/mcp"),
    hosted("paypal", "PayPal", "https://mcp.paypal.com/mcp"),
    hosted("square", "Square", "https://mcp.squareup.com/mcp"),
    open("huggingface", "Hugging Face", "https://huggingface.co/mcp"),
    open("context7", "Context7", "https://mcp.context7.com/mcp"),
    open("figma", "Figma", "http://127.0.0.1:3845/mcp"),
    local("playwright", "Playwright", "npx -y @playwright/mcp@latest"),
];

/// The catalog entry a server was added from, if any.
pub fn catalog_of(s: &McpServer) -> Option<&'static Connector> {
    let command = std::iter::once(s.command.as_str())
        .chain(s.args.iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ");
    CATALOG.iter().find(|c| {
        if c.url.is_empty() {
            command == c.command
        } else {
            s.url == c.url
        }
    })
}

/// Each connector's brand colour (Simple Icons' hex; a black or near-white brand on a tone that shows on the dark
/// canvas behind a white logo).
const TINTS: [(&str, u32); 23] = [
    ("github", GRAPHITE),
    ("notion", GRAPHITE),
    ("linear", 0x5E6AD2),
    ("atlassian", 0x0052CC),
    ("sentry", 0x362D59),
    ("vercel", GRAPHITE),
    ("supabase", 0x3FCF8E),
    ("stripe", 0x635BFF),
    ("todoist", 0xE44332),
    ("clickup", 0x7B68EE),
    ("monday", 0xFF3D57),
    ("airtable", 0x18BFFF),
    ("intercom", 0x1F8DED),
    ("canva", 0x00C4CC),
    ("gamma", 0x6C47FF),
    ("webflow", 0x146EF5),
    ("wix", 0x0C6EFC),
    ("paypal", 0x003087),
    ("square", 0x3E4348),
    ("huggingface", 0xFF9D00),
    ("context7", GRAPHITE),
    ("figma", 0xF24E1E),
    ("playwright", GRAPHITE),
];

/// What a connector may do, as an icon (read only, write with your approval, write freely), in MODES' order.
/// A connector's tile: the light app tile with its logo (or initial) in the brand's colour, so it reads the same in
/// every theme.
fn mark_sized(c: &Connector, size: f32) -> AnyElement {
    let tint = TINTS.iter().find(|(id, _)| *id == c.id).map_or(GRAPHITE, |(_, t)| *t);
    crate::ui::brand::tile_on(crate::assets::connector_mark(c.id), c.name, 0xFFFFFF, tint, size)
}

/// The tile of a service named in words ("Gmail", "Linear"): the catalog's when the name matches one, else its initial
/// on graphite (a suggestion's source, where the engine only gives a name).
pub(crate) fn mark_named(name: &str, size: f32) -> AnyElement {
    let lower = name.to_lowercase();
    match CATALOG.iter().find(|c| c.id == lower || c.name.to_lowercase() == lower) {
        Some(c) => mark_sized(c, size),
        None => crate::ui::brand::tile(None, name, GRAPHITE, size),
    }
}

/// A connected server's tile: its brand's when it comes from the catalog, its initial on graphite otherwise.
pub(crate) fn server_mark(s: &McpServer, size: f32) -> AnyElement {
    match catalog_of(s) {
        Some(c) => mark_sized(c, size),
        None => crate::ui::brand::tile(None, &s.name, GRAPHITE, size),
    }
}

/// A catalog card of the grid: a wide card, the tile at the start, the name over what it reaches, Connect at the end.
fn conn_card(p: &theme::tokens::Palette) -> Div {
    crate::ui::layout::card(p)
        .rounded(px(crate::theme::tokens::RADIUS_ROW))
        .px(px(space::X4))
        .py(px(space::X3_5))
        .flex()
        .items_center()
        .gap(px(space::X3_5))
        .min_h(px(crate::theme::tokens::CONN_ROW_H))
}

/// A connected row: its tile, the name over what it reaches, then its state and its one action.
fn conn_row(c: &Connector, status: Div, action: AnyElement, p: &theme::tokens::Palette) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .min_h(px(crate::theme::tokens::CONN_ROW_H))
        .px(px(space::X3))
        .py(px(space::X2))
        .child(mark_sized(c, crate::theme::tokens::CONN_TILE))
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(c.name),
                )
                .child(
                    div()
                        .truncate()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(t!(format!("connectors.about.{}", c.id)).into_owned()),
                ),
        )
        .child(status)
        .child(action)
}

/// A status: its icon, then its word (never colour alone).
fn conn_status(mark: IconName, tone: Rgba, text: String) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .text_color(tone)
        .child(icon(mark, icon::XS))
        .child(text)
}

impl Settings {
    /// Connects one from the catalog: create it, then sign in (OAuth) or test it (token, none).
    /// Connect: a connector that takes a key asks for it in a dialog; the others sign in or are tested at once.
    fn start_connecting(&mut self, c: &'static Connector, window: &mut Window, cx: &mut Context<Self>) {
        if c.auth == Auth::Token {
            self.token_dialog(c, window, cx);
        } else {
            self.connect(c, None, cx);
        }
    }

    /// The dialog that configures a key connection (GitHub): the key in a masked field, where to make one, Connect.
    fn token_dialog(&mut self, c: &'static Connector, window: &mut Window, cx: &mut Context<Self>) {
        use gpui_kit::component::WindowExt as _;
        let input = cx.new(|cx| {
            InputState::new(window, cx)
                .masked(true)
                .placeholder(t!("connectors.tokenPaste").into_owned())
        });
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, _| {
            let p = theme::palette(window);
            let (view, send, field) = (view.clone(), input.clone(), input.clone());
            let make = c.token_url.map(|url| {
                Button::new(
                    SharedString::from(format!("token-make-{}", c.id)),
                    t!("connectors.createToken").into_owned(),
                )
                .icon(IconName::ExternalLink)
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, _, cx| cx.open_url(url))
                .into_any_element()
            });
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Sm,
                crate::ui::dialog::Sheet {
                    title: t!("connectors.connectTitle", name = c.name).into_owned(),
                    description: Some(t!("connectors.tokenWhy", name = c.name).into_owned()),
                    // The field, then where to make a key, under it (the actions stay two: Cancel and Connect).
                    body: Some(
                        div()
                            .flex()
                            .flex_col()
                            .items_start()
                            .gap(px(space::X2))
                            .child(
                                div()
                                    .w_full()
                                    .child(crate::ui::field::frame(Input::new(&field).appearance(false), p)),
                            )
                            .children(make)
                            .into_any_element(),
                    ),
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new(
                            SharedString::from(format!("token-go-{}", c.id)),
                            t!("connectors.connect").into_owned(),
                        )
                        .variant(Variant::Primary)
                        .on_click(move |_, window, cx| {
                            let token = send.read(cx).value().trim().to_string();
                            if token.is_empty() {
                                return;
                            }
                            window.close_dialog(cx);
                            let _ = view.update(cx, |this, cx| this.connect(c, Some(token), cx));
                        })
                        .into_any_element(),
                    ],
                },
            )
        });
    }

    fn connect(&mut self, c: &'static Connector, token: Option<String>, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let existing = self
            .connectors
            .list
            .as_deref()
            .unwrap_or_default()
            .iter()
            .find(|s| catalog_of(s).is_some_and(|x| x.id == c.id))
            .map(|s| s.id.clone());
        let env = token
            .map(|t| json!({ "Authorization": format!("Bearer {}", t.trim()) }))
            .unwrap_or(json!({}));
        // A server that runs as a command takes its program and arguments; an address takes the URL.
        let mut parts = c.command.split_whitespace().map(str::to_string);
        let body = json!({
            "projectId": null, "name": c.name, "command": parts.next().unwrap_or_default(),
            "args": parts.collect::<Vec<_>>(), "url": c.url, "env": env, "mode": "approve",
            "auth": if c.auth == Auth::Oauth { "oauth" } else { "none" },
        });
        let auth = c.auth;
        cx.spawn(async move |this, cx| {
            let made = runtime::spawn(async move {
                let id = match existing {
                    Some(id) => {
                        if auth == Auth::Token {
                            http.patch::<_, Value>(&format!("/api/mcp/{id}"), &json!({ "env": env }))
                                .await
                                .map_err(|e| e.to_string())?;
                        }
                        id
                    }
                    None => {
                        http.post::<_, McpServer>("/api/mcp", &body)
                            .await
                            .map_err(|e| e.to_string())?
                            .id
                    }
                };
                let url = if auth == Auth::Oauth {
                    http.post::<_, Value>(&format!("/api/mcp/{id}/sign-in"), &json!({}))
                        .await
                        .ok()
                        .and_then(|v| v["authorizeUrl"].as_str().map(str::to_string))
                } else {
                    None
                };
                Ok::<_, String>((id, url))
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                match made {
                    Ok(Ok((id, url))) => {
                        if let Some(url) = url {
                            cx.open_url(&url);
                            this.connectors.waiting = Some(id);
                            this.watch_sign_in(cx);
                        } else {
                            this.test_connector(id, cx);
                        }
                    }
                    _ => this.connectors.error = Some(t!("connectors.failed").into_owned()),
                }
                this.load_connectors(cx);
                this.load_signed_in(cx);
            });
        })
        .detach();
    }

    pub(super) fn load_signed_in(&mut self, cx: &mut Context<Self>) {
        self.load_google(cx);
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(v)) = runtime::spawn(async move { http.get::<Value>("/api/mcp/signed-in").await }).await {
                let list = |k: &str| {
                    v[k].as_array()
                        .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                        .unwrap_or_default()
                };
                let _ = this.update(cx, |this, cx| {
                    this.connectors.signed_in = list("signedIn");
                    this.connectors.refused = list("refused");
                    this.connectors.accounts = v["accounts"]
                        .as_object()
                        .map(|o| {
                            o.iter()
                                .filter_map(|(k, x)| Some((k.clone(), x.as_str()?.to_string())))
                                .collect()
                        })
                        .unwrap_or_default();
                    if this
                        .connectors
                        .waiting
                        .as_ref()
                        .is_some_and(|w| this.connectors.signed_in.contains(w))
                    {
                        this.connectors.waiting = None;
                    }
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// Zorel's own Google Calendar sign-in (spec 032), shown under Suas contas.
    fn load_google(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(v)) = runtime::spawn(async move { http.get::<Value>("/api/agenda/google").await }).await {
                let _ = this.update(cx, |this, cx| {
                    this.connectors.google =
                        (v["connected"] == true).then(|| v["email"].as_str().unwrap_or_default().to_string());
                    cx.notify();
                });
            }
        })
        .detach();
    }

    fn disconnect_google(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let gone = runtime::spawn(async move { http.delete("/api/agenda/google").await }).await;
            let _ = this.update(cx, |this, cx| {
                match gone {
                    Ok(Ok(_)) => this.connectors.google = None,
                    _ => this.connectors.error = Some(t!("connectors.failed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Suas contas: the person's own accounts that are not connectors (Google Agenda): Conectar or Desconectar, and
    /// Cliente Google (the OAuth client to set, change or remove).
    fn your_accounts(&self, p: &theme::tokens::Palette, cx: &mut Context<Self>) -> AnyElement {
        let email = self.connectors.google.clone();
        let name = t!("agenda.google").into_owned();
        let label = match email.as_deref() {
            Some("") | None => name,
            Some(e) => format!("{name} · {e}"),
        };
        let http = self.store.read(cx).http.clone();
        let client_http = http.clone();
        let view = cx.entity().downgrade();
        let main = if email.is_some() {
            Button::new("google-disconnect", t!("connectors.disconnect").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.disconnect_google(cx)))
        } else {
            Button::new("google-connect", t!("connectors.connect").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(move |_, window, cx| {
                    let view = view.clone();
                    crate::screens::agenda::google::connect(
                        http.clone(),
                        window,
                        cx,
                        std::rc::Rc::new(move |_, cx| {
                            let _ = view.update(cx, |this, cx| this.load_google(cx));
                        }),
                    )
                })
        };
        let row = div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .min_h(px(crate::theme::tokens::CONN_ROW_H))
            .px(px(space::X3))
            .py(px(space::X2))
            .child(icon(IconName::Calendar, icon::MD).text_color(p.text_muted))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .type_size(TypeScale::Body)
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(label),
            )
            .child(
                Button::new("google-client", t!("google.client").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, window, cx| {
                        crate::screens::agenda::google::edit_client(client_http.clone(), window, cx)
                    }),
            )
            .child(main)
            .into_any_element();
        super::list(t!("connectors.yourAccounts").into_owned(), vec![row], space::X5, p).into_any_element()
    }

    /// While a sign-in is open in the browser: look again every 2 s, for up to 5 minutes.
    fn watch_sign_in(&mut self, cx: &mut Context<Self>) {
        cx.spawn(async move |this, cx| {
            for _ in 0..150 {
                cx.background_executor().timer(std::time::Duration::from_secs(2)).await;
                let Ok(still) = this.update(cx, |this, cx| {
                    this.load_signed_in(cx);
                    this.connectors.waiting.is_some()
                }) else {
                    return;
                };
                if !still {
                    return;
                }
            }
            let _ = this.update(cx, |this, cx| {
                this.connectors.waiting = None;
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn connectors_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if !self.connectors.asked_signed_in {
            self.connectors.asked_signed_in = true;
            self.load_signed_in(cx);
        }
        // Until the list answers, nothing reads as "not connected": a skeleton, or Try again when it couldn't be read.
        if self.connectors.list.is_none() {
            if self.connectors.failed {
                let view = cx.entity().downgrade();
                return crate::ui::layout::retry_row(
                    p,
                    "connectors-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| this.load_connectors(cx));
                    },
                )
                .into_any_element();
            }
            return crate::ui::skeleton::rows("connectors-sk", 3, window, cx);
        }
        let servers = self.connectors.list.clone().unwrap_or_default();
        let connected: Vec<(&'static Connector, McpServer)> = servers
            .iter()
            .filter_map(|s| catalog_of(s).map(|c| (c, s.clone())))
            .collect();
        // A connected one: a taller card in the same grid, its state below (connected, finish setup, waiting) with
        // what it may do, and a gear whose menu holds the permission, a test, reconnect and disconnect.
        let connected_rows: Vec<AnyElement> = connected
            .iter()
            .map(|(c, s)| {
                let c: &'static Connector = c;
                // Refused (expired or denied): sign in again; an OAuth one never signed in: finish setting it up.
                let refused = self.connectors.refused.contains(&s.id);
                let unsigned = matches!(s.auth, McpServerAuth::Oauth) && !self.connectors.signed_in.contains(&s.id);
                let attention = refused || unsigned;
                let waiting = self.connectors.waiting.as_deref() == Some(s.id.as_str());
                let mode_at = servers::MODES.iter().position(|(m, _)| *m == s.mode).unwrap_or(1);
                let mode_key = servers::MODES[mode_at].1;
                let (mark_icon, tone, state) = if waiting {
                    (IconName::Clock, p.text_muted, t!("connectors.waiting").into_owned())
                } else if refused {
                    (
                        IconName::TriangleAlert,
                        p.warning,
                        t!("connectors.attention").into_owned(),
                    )
                } else if unsigned {
                    (
                        IconName::TriangleAlert,
                        p.warning,
                        t!("connectors.notSignedIn").into_owned(),
                    )
                } else {
                    // The account's e-mail when the service gave one, else just "connected".
                    let text = self
                        .connectors
                        .accounts
                        .get(&s.id)
                        .cloned()
                        .unwrap_or_else(|| t!("connectors.connected").into_owned());
                    (IconName::Check, p.success, text)
                };
                let tested = self.connectors.tested.get(&s.id).cloned();
                let read_only = matches!(s.mode, McpServerMode::Read);
                let view = cx.entity().downgrade();
                let id = s.id.clone();
                let items: crate::ui::menu::Items = Rc::new(move || {
                    let mut m = crate::ui::menu::Menu::default();
                    for (i, (_, k)) in servers::MODES.iter().enumerate() {
                        let (view, id) = (view.clone(), id.clone());
                        m = m.item(t!(format!("mcp.modes.{k}")).into_owned(), move |_, cx| {
                            let _ = view.update(cx, |this, cx| {
                                this.patch_connector(id.clone(), json!({ "mode": servers::MODES[i].1 }), cx)
                            });
                        });
                        if i == mode_at {
                            m = m.icon(IconName::Check);
                        }
                    }
                    let (v1, i1) = (view.clone(), id.clone());
                    m = m.separator().act("connectors.test", move |_, cx| {
                        let _ = v1.update(cx, |this, cx| this.test_connector(i1.clone(), cx));
                    });
                    if c.auth != Auth::None {
                        let v2 = view.clone();
                        m = m.act("connectors.reconnect", move |window, cx| {
                            let _ = v2.update(cx, |this, cx| this.start_connecting(c, window, cx));
                        });
                    }
                    let (v3, i3) = (view.clone(), id.clone());
                    m.separator()
                        .act_danger("connectors.disconnect", move |_, cx| {
                            let _ = v3.update(cx, |this, cx| this.remove_connector(i3.clone(), cx));
                        })
                        .build()
                });
                // The state (icon and word) over what it may do, then Manage (its menu), or the one move a refused one needs.
                let finish_id = s.id.clone();
                // A setup that isn't finished (or is waiting for its sign-in) can be called off: Cancel drops the waiting,
                // or removes the half-set-up connector.
                let cancel_id = s.id.clone();
                let cancel = (attention || waiting).then(|| {
                    Button::new(
                        SharedString::from(format!("conn-cancel-{}", s.id)),
                        t!("common.cancel").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if waiting {
                            this.connectors.waiting = None;
                            cx.notify();
                        } else {
                            this.remove_connector(cancel_id.clone(), cx);
                        }
                    }))
                    .into_any_element()
                });
                let main: AnyElement = if attention && !waiting {
                    Button::new(
                        SharedString::from(format!("conn-finish-{}", s.id)),
                        t!("connectors.attention").into_owned(),
                    )
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        // The provider's page opens; the row waits until the sign-in lands.
                        this.sign_in_connector(finish_id.clone(), cx);
                        this.connectors.waiting = Some(finish_id.clone());
                        this.watch_sign_in(cx);
                        cx.notify();
                    }))
                    .into_any_element()
                } else if waiting {
                    div().into_any_element()
                } else {
                    crate::ui::menu::dropdown(
                        SharedString::from(format!("conn-gear-{}", s.id)),
                        Button::new(
                            SharedString::from(format!("conn-gear-btn-{}", s.id)),
                            t!("connectors.manage").into_owned(),
                        )
                        .variant(Variant::Secondary)
                        .size(Size::Sm),
                        items,
                    )
                    .into_any_element()
                };
                let action = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .children(cancel)
                    .child(main)
                    .into_any_element();
                let status = div()
                    .flex()
                    .flex_col()
                    .items_end()
                    .type_size(TypeScale::Small)
                    .child(conn_status(mark_icon, tone, state))
                    .child(
                        div()
                            .text_color(p.text_muted)
                            .child(t!(format!("mcp.modes.{mode_key}")).into_owned()),
                    );
                div()
                    .child(conn_row(c, status, action, p))
                    .when_some(tested, |d, result| d.child(servers::tested_view(result, read_only, p)))
                    .into_any_element()
            })
            .collect();
        // The catalog not connected yet, as cards.
        let cards: Vec<AnyElement> = CATALOG
            .iter()
            .filter(|c| !connected.iter().any(|(x, _)| x.id == c.id))
            .map(|c| {
                let connect = {
                    Button::new(
                        SharedString::from(format!("conn-add-{}", c.id)),
                        t!("connectors.connect").into_owned(),
                    )
                    .variant(Variant::Secondary)
                    .size(Size::Xs)
                    .on_click(cx.listener(move |this, _, window, cx| this.start_connecting(c, window, cx)))
                    .into_any_element()
                };
                conn_card(p)
                    .child(mark_sized(c, crate::theme::tokens::CONN_TILE))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .type_size(TypeScale::Body)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(c.name),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(t!(format!("connectors.about.{}", c.id)).into_owned()),
                            ),
                    )
                    .child(connect)
                    .into_any_element()
            })
            .collect();
        let add_custom = self.add_custom_button(cx);
        // The prototype's page: the intro, then Connected (rows in one card), Available (a three-column grid), Custom.
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div()
                    .flex()
                    .items_start()
                    .justify_between()
                    .gap(px(space::X4))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_muted)
                            .child(t!("connectors.intro").into_owned()),
                    )
                    .child(div().flex_none().child(add_custom)),
            )
            .when_some(self.connectors.error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .child(self.your_accounts(p, cx))
            .when(!connected_rows.is_empty(), |d| {
                d.child(super::list(
                    format!("{} · {}", t!("connectors.groupConnected"), connected_rows.len()),
                    connected_rows,
                    space::X5,
                    p,
                ))
            })
            .child(super::titled(
                t!("connectors.groupAvailable").into_owned(),
                None,
                None,
                div().grid().grid_cols(2).gap(px(space::X3)).children(cards),
                p,
            ))
            .child(self.custom_connectors(window, cx))
            .into_any_element()
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;

    use crate::screens::settings::{Section, harness};

    #[gpui_kit::test]
    async fn the_catalog_has_playwright_and_a_list_that_failed_offers_try_again(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Connectors);
        open.edit(cx, |s, _| s.connectors.failed = true);
        assert!(
            open.shows(cx, "connectors-retry"),
            "a list that couldn't be read says so, with Try again"
        );
        assert!(
            !open.shows(cx, "conn-add-playwright"),
            "nothing reads as not connected before the answer"
        );
        open.edit(cx, |s, _| {
            s.connectors.list = Some(Vec::new());
            s.connectors.failed = false;
        });
        assert!(
            open.shows(cx, "conn-add-playwright"),
            "Playwright is a catalog connector, run as a command"
        );
    }
}
