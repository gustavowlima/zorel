// Settings › MCP servers (the web app's src/features/mcp.tsx, the prototype's "MCP servers"): the servers you added yourself
// (not from the Connectors catalog), each with its kind and command or URL, its mode, a test that connects and lists
// its tools, Sign in for OAuth ones, on/off and Remove; Add a custom connector opens a dialog (local or remote, name, the
// command or URL, secrets as NAME=value kept in the system keychain); under it, what each mode means.
use super::*;

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    net::types::{McpServer, McpServerMode, ToolInfo, ToolInfoCls},
    ui::button::{Button, Size, Variant},
};
use gpui_kit::{
    base::input::{Textarea, TextareaState},
    component::WindowExt as _,
    component::input::{Input, InputState},
};

/// What a test of a custom server said: that it is checking, why it couldn't connect, or the tools it offers.
#[derive(Clone)]
pub(crate) enum Tested {
    Checking,
    Failed(String),
    Tools(Vec<ToolInfo>),
}

#[derive(Default)]
pub(crate) struct Connectors {
    pub(crate) list: Option<Vec<McpServer>>,
    /// The list couldn't be read (Try again reads it again).
    pub(crate) failed: bool,
    pub(crate) tested: std::collections::HashMap<String, Tested>,
    pub(crate) error: Option<String>,
    /// The catalog's state (screens/settings/connectors.rs): OAuth servers holding a token, ones refused, the
    /// sign-in open in the browser, the row being managed, the connector asking for a token.
    pub(super) signed_in: Vec<String>,
    pub(super) refused: Vec<String>,
    /// Server id → the signed-in account's e-mail, when the service says (spec 030).
    pub(super) accounts: std::collections::HashMap<String, String>,
    pub(super) waiting: Option<String>,
    pub(super) asked_signed_in: bool,
    /// Zorel's own Google Calendar sign-in (spec 032): the account's e-mail ("" when Google sent none); none: not
    /// connected.
    pub(crate) google: Option<String>,
}

pub(crate) const MODES: [(McpServerMode, &str); 3] = [
    (McpServerMode::Read, "read"),
    (McpServerMode::Approve, "approve"),
    (McpServerMode::Auto, "auto"),
];

/// A connector's address in its row: its URL, or its command with its arguments.
pub(crate) fn address(s: &McpServer) -> String {
    if s.url.is_empty() {
        format!("{} {}", s.command, s.args.join(" "))
    } else {
        s.url.clone()
    }
}

/// How a custom connector is reached: a command on this computer, or an address that asks for nothing, a key sent as a
/// header, or a sign-in through the browser.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum Kind {
    #[default]
    Local,
    Open,
    Key,
    OAuth,
}

impl Kind {
    pub(crate) fn remote(self) -> bool {
        self != Self::Local
    }
}

/// What the custom connector dialog collects.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct NewConnector {
    pub kind: Kind,
    pub name: String,
    /// The command with its arguments (local) or the address (remote).
    pub target: String,
    /// NAME=value lines: the environment (local) or the headers (a remote with a key).
    pub env: String,
}

/// The body that creates a custom connector: a command (its first word, then its arguments) or an address, the
/// environment or headers as NAME=value lines (a sign-in carries none), approve mode. `project` makes it one project's
/// (None: every chat's).
pub(crate) fn connector_body(c: &NewConnector, project: Option<String>) -> Value {
    let env: serde_json::Map<String, Value> = match c.kind {
        Kind::Local | Kind::Key => c
            .env
            .lines()
            .filter_map(|l| l.split_once('='))
            .map(|(k, v)| (k.trim().to_string(), Value::String(v.trim().to_string())))
            .filter(|(k, _)| !k.is_empty())
            .collect(),
        Kind::Open | Kind::OAuth => Default::default(),
    };
    let auth = if c.kind == Kind::OAuth { "oauth" } else { "none" };
    if c.kind.remote() {
        json!({ "projectId": project, "name": c.name, "command": "", "args": [], "url": c.target.trim(), "env": env, "mode": "approve", "auth": auth })
    } else {
        let mut parts = c.target.split_whitespace().map(str::to_string);
        let command = parts.next().unwrap_or_default();
        json!({ "projectId": project, "name": c.name, "command": command, "args": parts.collect::<Vec<_>>(), "url": "", "env": env, "mode": "approve", "auth": auth })
    }
}

/// What a copied MCP config says: the first server of `{ "mcpServers": { name: { ... } } }` (or of the bare
/// `{ name: { ... } }`), a command with its args and env, or a URL with its headers. None when it isn't such JSON.
pub(crate) fn parse_pasted(text: &str) -> Option<NewConnector> {
    let root: Value = serde_json::from_str(text.trim()).ok()?;
    let servers = root.get("mcpServers").unwrap_or(&root).as_object()?;
    let (name, server) = servers.iter().next()?;
    let lines = |v: Option<&Value>| {
        v.and_then(Value::as_object)
            .map(|m| {
                m.iter()
                    .map(|(k, v)| format!("{k}={}", v.as_str().unwrap_or_default()))
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_default()
    };
    if let Some(url) = server.get("url").and_then(Value::as_str) {
        let headers = lines(server.get("headers"));
        let kind = if headers.is_empty() { Kind::Open } else { Kind::Key };
        return Some(NewConnector {
            kind,
            name: name.clone(),
            target: url.to_string(),
            env: headers,
        });
    }
    let command = server.get("command").and_then(Value::as_str)?;
    let args = server
        .get("args")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    Some(NewConnector {
        kind: Kind::Local,
        name: name.clone(),
        target: format!("{command} {args}").trim().to_string(),
        env: lines(server.get("env")),
    })
}

impl Connectors {
    fn name(&self, id: &str) -> String {
        self.list
            .iter()
            .flatten()
            .find(|s| s.id == id)
            .map(|s| s.name.clone())
            .unwrap_or_default()
    }

    pub(crate) fn load<V: 'static>(http: crate::net::http::Http, slot: fn(&mut V) -> &mut Self, cx: &mut Context<V>) {
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<McpServer>>("/api/mcp").await }).await;
            let _ = this.update(cx, |this, cx| {
                let c = slot(this);
                match got {
                    Ok(Ok(l)) => {
                        c.list = Some(l);
                        c.failed = false;
                    }
                    _ => c.failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(crate) fn add<V: 'static>(
        http: crate::net::http::Http,
        body: Value,
        slot: fn(&mut V) -> &mut Self,
        cx: &mut Context<V>,
    ) {
        let reload = http.clone();
        cx.spawn(async move |this, cx| {
            let made = runtime::spawn(async move { http.post::<_, Value>("/api/mcp", &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                slot(this).error = match made {
                    Ok(Ok(_)) => None,
                    _ => Some(t!("mcp.addFailed").into_owned()),
                };
                Self::load(reload, slot, cx);
                cx.notify();
            });
        })
        .detach();
    }

    pub(crate) fn patch<V: 'static>(
        &mut self,
        http: crate::net::http::Http,
        id: String,
        body: Value,
        slot: fn(&mut V) -> &mut Self,
        cx: &mut Context<V>,
    ) {
        let name = self.name(&id);
        let reload = http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/mcp/{id}");
            let sent = runtime::spawn(async move { http.patch::<_, Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                slot(this).error = match sent {
                    Ok(Ok(_)) => None,
                    _ => Some(t!("mcp.updateFailed", name = name).into_owned()),
                };
                Self::load(reload, slot, cx);
                cx.notify();
            });
        })
        .detach();
    }

    pub(crate) fn remove<V: 'static>(
        &mut self,
        http: crate::net::http::Http,
        id: String,
        slot: fn(&mut V) -> &mut Self,
        cx: &mut Context<V>,
    ) {
        let name = self.name(&id);
        if let Some(l) = &mut self.list {
            l.retain(|s| s.id != id);
        }
        cx.notify();
        let reload = http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/mcp/{id}");
            let gone = runtime::spawn(async move { http.delete(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                slot(this).error = match gone {
                    Ok(Ok(_)) => None,
                    _ => Some(t!("mcp.removeFailed", name = name).into_owned()),
                };
                Self::load(reload, slot, cx);
                cx.notify();
            });
        })
        .detach();
    }

    pub(crate) fn test<V: 'static>(
        &mut self,
        http: crate::net::http::Http,
        id: String,
        slot: fn(&mut V) -> &mut Self,
        cx: &mut Context<V>,
    ) {
        self.tested.insert(id.clone(), Tested::Checking);
        cx.notify();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/mcp/{id}/tools");
            let result = match runtime::spawn(async move { http.get::<Value>(&path).await }).await {
                Ok(Ok(v)) => match v["error"].as_str() {
                    Some(e) => Tested::Failed(e.to_string()),
                    None => Tested::Tools(serde_json::from_value(v["tools"].clone()).unwrap_or_default()),
                },
                Ok(Err(e)) => Tested::Failed(e.to_string()),
                Err(e) => Tested::Failed(e.to_string()),
            };
            let _ = this.update(cx, |this, cx| {
                slot(this).tested.insert(id, result);
                cx.notify();
            });
        })
        .detach();
    }

    /// One connector row: its leading mark, name, address and switch; then its mode, optional OAuth sign-in, Test and
    /// Remove (confirmed), what the mode means, and what the test said.
    pub(crate) fn row<V: 'static>(
        &self,
        s: &McpServer,
        (prefix, mark, sign_in): (&str, AnyElement, Option<AnyElement>),
        (http, slot): (&crate::net::http::Http, fn(&mut V) -> &mut Self),
        window: &mut Window,
        cx: &mut Context<V>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let (on_id, mode_id, test_id, rm_id) = (s.id.clone(), s.id.clone(), s.id.clone(), s.id.clone());
        let (http_on, http_mode, http_test, http_rm) = (http.clone(), http.clone(), http.clone(), http.clone());
        let rm_name = s.name.clone();
        let read_only = matches!(s.mode, McpServerMode::Read);
        let at = MODES.iter().position(|(m, _)| *m == s.mode).unwrap_or(1);
        let view = cx.entity().downgrade();
        let tested = self.tested.get(&s.id).cloned();
        div()
            .id(SharedString::from(format!("{prefix}-{}", s.id)))
            .test_support()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .p(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(mark)
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(div().font_weight(FontWeight::MEDIUM).child(s.name.clone()))
                            .child(
                                div()
                                    .truncate()
                                    .font_family(crate::ui::code::MONO)
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(address(s)),
                            ),
                    )
                    .child(bare(
                        SharedString::from(format!("{prefix}-on-{}", s.id)),
                        s.name.clone(),
                        s.enabled,
                        Rc::new(move |on, _, cx| {
                            let (id, http) = (on_id.clone(), http_on.clone());
                            let _ = view.update(cx, |this, cx| {
                                slot(this).patch(http, id, json!({ "enabled": on }), slot, cx)
                            });
                        }),
                        window,
                        cx,
                    )),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(Segmented::new(
                        SharedString::from(format!("{prefix}-mode-{}", s.id)),
                        t!("mcp.mode").into_owned(),
                        MODES
                            .iter()
                            .map(|(_, k)| SharedString::from(t!(format!("mcp.modes.{k}")).into_owned()))
                            .collect(),
                        at,
                        Rc::new({
                            let view = cx.entity().downgrade();
                            move |i, _, cx| {
                                let (id, http) = (mode_id.clone(), http_mode.clone());
                                let _ = view.update(cx, |this, cx| {
                                    slot(this).patch(http, id, json!({ "mode": MODES[i].1 }), slot, cx)
                                });
                            }
                        }),
                    ))
                    .child(div().flex_1())
                    .children(sign_in)
                    .child(
                        Button::new(
                            SharedString::from(format!("{prefix}-test-{}", s.id)),
                            t!("mcp.test").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            slot(this).test(http_test.clone(), test_id.clone(), slot, cx)
                        })),
                    )
                    .child(
                        Button::new(
                            SharedString::from(format!("{prefix}-rm-{}", s.id)),
                            t!("common.remove").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |_, _, window, cx| {
                            let (view, id, http) = (cx.entity().downgrade(), rm_id.clone(), http_rm.clone());
                            confirm_text(
                                window,
                                cx,
                                t!("mcp.removeTitle", name = rm_name.clone()).into_owned(),
                                t!("mcp.removeBody").into_owned(),
                                t!("common.remove").into_owned(),
                                move |cx| {
                                    let (id, http) = (id.clone(), http.clone());
                                    let _ = view.update(cx, |this, cx| slot(this).remove(http, id, slot, cx));
                                },
                            );
                        })),
                    ),
            )
            .child(
                div()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(t!(format!("mcp.modeHints.{}", MODES[at].1)).into_owned()),
            )
            .when_some(tested, |d, result| d.child(tested_view(result, read_only, p)))
            .into_any_element()
    }
}

impl Settings {
    pub(super) fn load_connectors(&mut self, cx: &mut Context<Self>) {
        Connectors::load(self.store.read(cx).http.clone(), |t| &mut t.connectors, cx);
    }

    pub(super) fn patch_connector(&mut self, id: String, body: Value, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.connectors.patch(http, id, body, |t| &mut t.connectors, cx);
    }

    pub(super) fn remove_connector(&mut self, id: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.connectors.remove(http, id, |t| &mut t.connectors, cx);
    }

    pub(super) fn test_connector(&mut self, id: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        self.connectors.test(http, id, |t| &mut t.connectors, cx);
    }

    pub(super) fn sign_in_connector(&mut self, id: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |_, cx| {
            let path = format!("/api/mcp/{id}/sign-in");
            if let Ok(Ok(v)) = runtime::spawn(async move { http.post::<_, Value>(&path, &json!({})).await }).await
                && let Some(url) = v["authorizeUrl"].as_str()
            {
                let url = url.to_string();
                cx.update(|cx| cx.open_url(&url));
            }
        })
        .detach();
    }

    fn add_connector(&mut self, new: NewConnector, cx: &mut Context<Self>) {
        let body = connector_body(&new, None);
        Connectors::add(self.store.read(cx).http.clone(), body, |t| &mut t.connectors, cx);
    }

    /// Connectors you added yourself (any MCP server, local or remote), at the end of Settings › Connectors: their
    /// list, the form while adding one, and "Add a custom connector".
    pub(super) fn custom_connectors(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let http = self.store.read(cx).http.clone();
        // Global connectors only: a project's own are on its page (its Tools tab).
        let list: Vec<McpServer> = self
            .connectors
            .list
            .clone()
            .unwrap_or_default()
            .into_iter()
            .filter(|s| s.project_id.is_none() && super::connectors::catalog_of(s).is_none())
            .collect();
        let rows: Vec<AnyElement> = list
            .iter()
            .map(|s| {
                let sign_in = matches!(s.auth, crate::net::types::McpServerAuth::Oauth).then(|| {
                    let sign_id = s.id.clone();
                    Button::new(
                        SharedString::from(format!("mcp-sign-{}", s.id)),
                        t!("providers.signInAction").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| this.sign_in_connector(sign_id.clone(), cx)))
                    .into_any_element()
                });
                let mark = icon(IconName::Plug, icon::MD)
                    .text_color(p.text_muted)
                    .into_any_element();
                self.connectors.row(
                    s,
                    ("mcp", mark, sign_in),
                    (&http, |t: &mut Self| &mut t.connectors),
                    window,
                    cx,
                )
            })
            .collect();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .when(!rows.is_empty(), |d| {
                d.child(super::list(
                    t!("settings.customConnectors").into_owned(),
                    rows,
                    space::X3,
                    p,
                ))
            })
            .into_any_element()
    }

    /// "Custom connector", the page's one way to add a server of your own: up in the intro's row, where it is seen.
    pub(super) fn add_custom_button(&mut self, cx: &mut Context<Self>) -> AnyElement {
        Button::new("mcp-add-custom", t!("settings.addCustom").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Primary)
            .size(Size::Sm)
            .on_click(cx.listener(|_, _, window, cx| {
                let settings = cx.entity();
                Settings::custom_connector_dialog(
                    move |new, cx| settings.update(cx, |this, cx| this.add_connector(new, cx)),
                    window,
                    cx,
                )
            }))
            .into_any_element()
    }
}

/// A tool is hidden from the agents when its server is read-only and the tool writes or is sensitive.
fn hidden_in_read_mode(read_only: bool, cls: &ToolInfoCls) -> bool {
    read_only && !matches!(cls, ToolInfoCls::Read)
}

/// What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, when the
/// server is read-only, is dimmed and says so: the agents never see it.
pub(crate) fn tested_view(result: Tested, read_only: bool, p: &theme::tokens::Palette) -> AnyElement {
    match result {
        Tested::Checking => div()
            .type_size(TypeScale::Body)
            .text_color(p.text_muted)
            .child(t!("common.checking").into_owned())
            .into_any_element(),
        Tested::Failed(error) => div()
            .type_size(TypeScale::Body)
            .text_color(p.danger)
            .child(t!("mcp.failed", error = error).into_owned())
            .into_any_element(),
        Tested::Tools(tools) => div()
            .flex()
            .flex_col()
            .children(tools.iter().map(|tool| {
                let hidden = hidden_in_read_mode(read_only, &tool.cls);
                tool_row(tool, hidden, p)
            }))
            .into_any_element(),
    }
}

/// One tool: its class (read, write or sensitive), its name and what it does.
fn tool_row(tool: &ToolInfo, hidden: bool, p: &theme::tokens::Palette) -> AnyElement {
    let (class, tone) = match tool.cls {
        ToolInfoCls::Read => ("read", p.text_muted),
        ToolInfoCls::Write => ("write", p.warning),
        ToolInfoCls::Sensitive => ("sensitive", p.danger),
    };
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .py(px(space::X0_5))
        .child(
            div()
                .flex_none()
                .px(px(space::X1_5))
                .rounded_full()
                .bg(p.bg_control)
                .type_size(TypeScale::Label)
                .text_color(tone)
                .child(t!(format!("mcp.cls.{class}")).into_owned()),
        )
        .child(
            div()
                .flex_none()
                .font_family(crate::ui::code::MONO)
                .type_size(TypeScale::Small)
                .text_color(if hidden { p.text_dim } else { p.text_secondary })
                .child(tool.name.clone()),
        )
        .child(
            div()
                .flex_1()
                .min_w_0()
                .truncate()
                .type_size(TypeScale::Small)
                .text_color(p.text_muted)
                .child(tool.description.clone()),
        )
        .when(hidden, |d| {
            d.child(
                div()
                    .flex_none()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_dim)
                    .child(t!("mcp.hiddenInReadMode").into_owned()),
            )
        })
        .into_any_element()
}

impl Settings {
    /// "Add a custom connector": a dialog for any MCP server, local (a command) or remote (a URL), its name, the
    /// environment it needs (secrets go to the system keychain), and what each permission means. `on_add` gets the
    /// form when it is sent: remote, name, command or URL, and the environment as NAME=value lines.
    pub(crate) fn custom_connector_dialog(
        on_add: impl Fn(NewConnector, &mut App) + 'static,
        window: &mut Window,
        cx: &mut App,
    ) {
        use std::cell::{Cell, RefCell};
        let on_add = Rc::new(on_add);
        let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("mcp.namePlaceholder").into_owned()));
        let target = cx.new(|cx| InputState::new(window, cx).placeholder(t!("mcp.commandHint").into_owned()));
        let env = cx.new(|cx| {
            let mut t = TextareaState::new(window, cx).placeholder(t!("mcp.envHint").into_owned());
            t.set_auto_grow(2, 6, cx);
            t
        });
        let kind = Rc::new(Cell::new(Kind::Local));
        // Why the last paste was refused, and what it filled (a note under the type).
        let note: Rc<RefCell<Option<(bool, String)>>> = Rc::default();
        let focus = Cell::new(true);
        window.open_dialog(cx, move |dialog, window, cx| {
            if focus.replace(false) {
                name.focus_handle(cx).focus(window, cx);
            }
            let p = theme::palette(window);
            let current = kind.get();
            // The type follows the kind; the address's example follows it too (a command, or a URL).
            let (pick, target_hint) = (kind.clone(), target.clone());
            let type_pick = Segmented::new(
                "mcp-new-type",
                t!("mcp.type").into_owned(),
                vec![
                    SharedString::from(t!("mcp.local").into_owned()),
                    SharedString::from(t!("mcp.remote").into_owned()),
                ],
                usize::from(current.remote()),
                Rc::new(move |i, window, cx| {
                    let next = match (i, pick.get()) {
                        (0, _) => Kind::Local,
                        (_, Kind::Local) => Kind::Open,
                        (_, k) => k,
                    };
                    pick.set(next);
                    let hint = if next.remote() {
                        t!("mcp.urlExample")
                    } else {
                        t!("mcp.commandHint")
                    }
                    .into_owned();
                    target_hint.update(cx, |t, cx| t.set_placeholder(hint, window, cx));
                    window.refresh();
                }),
            );
            let auth_pick = Rc::clone(&kind);
            let auth = current.remote().then(|| {
                crate::ui::drawer::field(
                    t!("mcp.auth").into_owned(),
                    None,
                    Segmented::new(
                        "mcp-new-auth",
                        t!("mcp.auth").into_owned(),
                        vec![
                            SharedString::from(t!("mcp.authNone").into_owned()),
                            SharedString::from(t!("mcp.authKey").into_owned()),
                            SharedString::from(t!("mcp.authOauth").into_owned()),
                        ],
                        match current {
                            Kind::Key => 1,
                            Kind::OAuth => 2,
                            _ => 0,
                        },
                        Rc::new(move |i, window, _| {
                            auth_pick.set([Kind::Open, Kind::Key, Kind::OAuth][i]);
                            window.refresh();
                        }),
                    )
                    .into_any_element(),
                    window,
                )
            });
            // Paste JSON: fills the form from a copied MCP config, or says why it couldn't.
            let (paste_kind, paste_note, fields) =
                (kind.clone(), note.clone(), (name.clone(), target.clone(), env.clone()));
            let paste = Button::new("mcp-paste-json", t!("mcp.pasteJson").into_owned())
                .icon(IconName::Clipboard)
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, window, cx| {
                    let text = cx.read_from_clipboard().and_then(|c| c.text()).unwrap_or_default();
                    match parse_pasted(&text) {
                        Some(found) => {
                            let (n, t, e) = (&fields.0, &fields.1, &fields.2);
                            n.update(cx, |i, cx| i.set_value(found.name.clone(), window, cx));
                            t.update(cx, |i, cx| i.set_value(found.target.clone(), window, cx));
                            e.update(cx, |i, cx| i.set_value(found.env.clone(), window, cx));
                            paste_kind.set(found.kind);
                            *paste_note.borrow_mut() = Some((true, t!("mcp.pasteFilled").into_owned()));
                        }
                        None => *paste_note.borrow_mut() = Some((false, t!("mcp.pasteBad").into_owned())),
                    }
                    window.refresh();
                });
            let note_line = note.borrow().clone().map(|(ok, text)| {
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X2))
                    .type_size(TypeScale::Small)
                    .text_color(if ok { p.text_muted } else { p.danger })
                    .child(if ok {
                        div().into_any_element()
                    } else {
                        crate::ui::icon::icon(IconName::CircleAlert, crate::ui::icon::XS).into_any_element()
                    })
                    .child(div().flex_1().min_w_0().child(text))
            });
            let secrets = match current {
                Kind::Local => Some((t!("mcp.env").into_owned(), None)),
                Kind::Key => Some((t!("mcp.headers").into_owned(), None)),
                Kind::Open | Kind::OAuth => None,
            };
            let body = div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .justify_between()
                        .child(type_pick)
                        .child(paste),
                )
                .children(note_line)
                .child(crate::ui::drawer::field(
                    t!("mcp.name").into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&name).appearance(false), p).into_any_element(),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    if current.remote() {
                        t!("mcp.url")
                    } else {
                        t!("mcp.command")
                    }
                    .into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&target).appearance(false), p).into_any_element(),
                    window,
                ))
                .children(auth)
                .when(current == Kind::OAuth, |d| {
                    d.child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .child(t!("mcp.oauthHint").into_owned()),
                    )
                })
                .children(secrets.map(|(label, hint)| {
                    crate::ui::drawer::field(
                        label,
                        hint,
                        crate::ui::field::area(Textarea::new(&env), p).into_any_element(),
                        window,
                    )
                }));
            let ready = !name.read(cx).value().trim().is_empty() && !target.read(cx).value().trim().is_empty();
            let (n2, t2, e2, k2, a2) = (name.clone(), target.clone(), env.clone(), kind.clone(), on_add.clone());
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Lg,
                crate::ui::dialog::Sheet {
                    title: t!("settings.addCustom").into_owned(),
                    description: None,
                    body: Some(body.into_any_element()),
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("create", t!("mcp.add").into_owned())
                            .variant(Variant::Primary)
                            .disabled(!ready)
                            .on_click(move |_, window, cx| {
                                let new = NewConnector {
                                    kind: k2.get(),
                                    name: n2.read(cx).value().trim().to_string(),
                                    target: t2.read(cx).value().trim().to_string(),
                                    env: e2.read(cx).value().to_string(),
                                };
                                if new.name.is_empty() || new.target.is_empty() {
                                    return;
                                }
                                window.close_dialog(cx);
                                a2(new, cx);
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{Kind, NewConnector, ToolInfoCls, connector_body, hidden_in_read_mode, parse_pasted};

    #[test]
    fn a_connector_is_created_with_its_project_or_for_every_chat() {
        let body = connector_body(
            &NewConnector {
                kind: Kind::Local,
                name: "docs".into(),
                target: "npx -y docs".into(),
                env: "TOKEN=abc".into(),
            },
            Some("p1".into()),
        );
        assert_eq!(body["projectId"], "p1");
        assert_eq!(body["command"], "npx");
        assert_eq!(body["args"], json!(["-y", "docs"]));
        assert_eq!(body["env"]["TOKEN"], "abc");
        let remote = |kind| NewConnector {
            kind,
            name: "web".into(),
            target: "https://a.test/mcp".into(),
            env: "Authorization=Bearer x".into(),
        };
        let global = connector_body(&remote(Kind::Open), None);
        assert!(global["projectId"].is_null(), "no project: every chat's");
        assert_eq!(global["url"], "https://a.test/mcp");
        assert_eq!(global["auth"], "none");
        assert!(
            global["env"].as_object().unwrap().is_empty(),
            "no key asked: no headers"
        );
        let keyed = connector_body(&remote(Kind::Key), None);
        assert_eq!(keyed["env"]["Authorization"], "Bearer x");
        let signed = connector_body(&remote(Kind::OAuth), None);
        assert_eq!(signed["auth"], "oauth");
        assert!(
            signed["env"].as_object().unwrap().is_empty(),
            "a sign-in carries no key"
        );
    }

    #[test]
    fn a_copied_mcp_config_fills_the_form_and_anything_else_is_refused() {
        let local = r#"{"mcpServers":{"fs":{"command":"npx","args":["-y","fs-mcp"],"env":{"ROOT":"~/dev"}}}}"#;
        let found = parse_pasted(local).expect("a local server");
        assert_eq!(
            (
                found.kind,
                found.name.as_str(),
                found.target.as_str(),
                found.env.as_str()
            ),
            (Kind::Local, "fs", "npx -y fs-mcp", "ROOT=~/dev")
        );
        let keyed = r#"{"doop":{"url":"https://mcp.test/mcp","headers":{"Authorization":"Bearer k"}}}"#;
        let found = parse_pasted(keyed).expect("a remote server with a key");
        assert_eq!((found.kind, found.env.as_str()), (Kind::Key, "Authorization=Bearer k"));
        let open = r#"{"mcpServers":{"web":{"url":"https://a.test/sse"}}}"#;
        assert_eq!(parse_pasted(open).map(|c| c.kind), Some(Kind::Open));
        assert_eq!(parse_pasted("not json"), None);
        assert_eq!(parse_pasted(r#"{"mcpServers":{}}"#), None);
    }

    #[test]
    fn a_read_only_server_hides_the_tools_that_would_write() {
        assert!(!hidden_in_read_mode(true, &ToolInfoCls::Read));
        assert!(hidden_in_read_mode(true, &ToolInfoCls::Write));
        assert!(hidden_in_read_mode(true, &ToolInfoCls::Sensitive));
        assert!(
            !hidden_in_read_mode(false, &ToolInfoCls::Write),
            "other modes show every tool"
        );
    }
}
