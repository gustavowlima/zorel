// What an agent may reach (the web app's src/features/permissions.tsx): its files and commands level, the web, its own browser,
// each connector in reach (the global ones and its project's), and what was allowed for good (a list, each removable).
// One entity holds the state: the page's Tools tab and the Builder's proposal editor both draw it, and every change emits
// `Changed`, so the owner keeps its draft. The grants and flags are the contract's AgentPermissions, as JSON. The agent's
// own computer (`computer`, `lent`) and its computer apps (`apps`) are entities of their own (settings/computer.rs,
// settings/computer_apps.rs): their changes are written back into the same JSON.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use super::rows_card;
use crate::net::{
    http::Http,
    types::{AgentAccess, AgentPermissionsComputer as Own, DesktopApp, McpServer, McpServerMode},
};
use crate::runtime;
use crate::screens::settings;
use crate::screens::settings::{
    computer::{OwnComputer, OwnEvent},
    computer_apps::{AppsEvent, ComputerApps},
};
use crate::theme;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::icon::{self, icon};
use crate::ui::layout::{self, power_row};
use crate::ui::segmented::{OnPick, Segmented};
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};

/// What the connectors' link runs: it opens Settings › Connectors.
type OpenSettings = Rc<dyn Fn(&mut Window, &mut App)>;

/// The three levels of files and commands, in the order the control shows them.
pub const ACCESS: [(AgentAccess, &str); 3] = [
    (AgentAccess::Ask, "read"),
    (AgentAccess::Workspace, "write"),
    (AgentAccess::Full, "full"),
];

pub enum PowersEvent {
    Changed,
}

/// The agent's computer and its lent folders, from the permissions JSON (absent: none, no folders).
fn computer_of(permissions: &Value) -> (Own, Vec<String>) {
    let own = serde_json::from_value(permissions["computer"].clone()).unwrap_or(Own::None);
    let lent = permissions["lent"]
        .as_array()
        .map(|v| v.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    (own, lent)
}

/// The computer apps from the permissions JSON (absent: none).
fn apps_of(permissions: &Value) -> Vec<DesktopApp> {
    serde_json::from_value(permissions["apps"].clone()).unwrap_or_default()
}

pub struct Powers {
    /// The project whose connectors are in reach (None: only the global ones).
    project: Option<String>,
    access: AgentAccess,
    permissions: Value,
    /// Every connector the engine has; the view shows the ones in reach.
    servers: Vec<McpServer>,
    /// The list of what was allowed for good (the agent's page shows it; the proposal editor doesn't).
    show_always: bool,
    /// The agent's own computer (its row after the browser) and its computer apps (the block after the connectors).
    pub(super) computer: Entity<OwnComputer>,
    pub(super) apps: Entity<ComputerApps>,
    /// The agent's tone (its hue, for the access meter); None where there is no agent page (the Builder's proposal).
    pub(super) tone: Option<usize>,
    /// Opens Settings âº Connectors (the connectors' link); None where the owner can't navigate.
    pub(super) open_settings: Option<OpenSettings>,
    _subs: Vec<Subscription>,
}

impl EventEmitter<PowersEvent> for Powers {}

impl Powers {
    /// The state an agent starts from; the connectors are read once from the engine. `agent` is the saved agent the
    /// computer belongs to (None: a new one has none yet).
    pub fn new(
        http: Http,
        agent: Option<String>,
        project: Option<String>,
        access: AgentAccess,
        permissions: Value,
        show_always: bool,
        cx: &mut Context<Self>,
    ) -> Self {
        cx.spawn({
            let http = http.clone();
            async move |this, cx| {
                if let Ok(Ok(servers)) =
                    runtime::spawn(async move { http.get::<Vec<McpServer>>("/api/mcp").await }).await
                {
                    let _ = this.update(cx, |this, cx| {
                        this.servers = servers;
                        cx.notify();
                    });
                }
            }
        })
        .detach();
        let (own, lent) = computer_of(&permissions);
        let computer = cx.new(|cx| OwnComputer::new(http.clone(), agent, own, lent, cx));
        let apps = cx.new(|cx| ComputerApps::new(http, apps_of(&permissions), cx));
        let subs = vec![
            cx.subscribe(&computer, |this, _, _: &OwnEvent, cx| this.computer_changed(cx)),
            cx.subscribe(&apps, |this, _, _: &AppsEvent, cx| this.apps_changed(cx)),
        ];
        Self {
            project,
            access,
            permissions,
            servers: Vec::new(),
            show_always,
            computer,
            apps,
            tone: None,
            open_settings: None,
            _subs: subs,
        }
    }

    pub fn access(&self) -> AgentAccess {
        self.access
    }

    pub fn permissions(&self) -> &Value {
        &self.permissions
    }

    /// The connectors in reach: the global ones and this project's.
    fn in_reach(&self) -> Vec<McpServer> {
        self.servers
            .iter()
            .filter(|s| s.project_id.is_none() || s.project_id == self.project)
            .cloned()
            .collect()
    }

    /// Back to a saved state (Discard): no change is announced, the owner reads the page's values again.
    pub fn reset(&mut self, access: AgentAccess, permissions: Value, cx: &mut Context<Self>) {
        self.access = access;
        let (own, lent) = computer_of(&permissions);
        self.computer.update(cx, |c, cx| c.reset(own, lent, cx));
        self.apps.update(cx, |a, cx| a.reset(apps_of(&permissions), cx));
        self.permissions = permissions;
        cx.notify();
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        cx.emit(PowersEvent::Changed);
        cx.notify();
    }

    /// The computer's choice and lent folders are the draft's `computer` and `lent`.
    fn computer_changed(&mut self, cx: &mut Context<Self>) {
        let computer = self.computer.read(cx);
        self.permissions["computer"] = json!(computer.own());
        self.permissions["lent"] = json!(computer.lent());
        self.changed(cx);
    }

    /// The computer apps are the draft's `apps`.
    fn apps_changed(&mut self, cx: &mut Context<Self>) {
        self.permissions["apps"] = json!(self.apps.read(cx).apps());
        self.changed(cx);
    }

    fn set_access(&mut self, access: AgentAccess, cx: &mut Context<Self>) {
        if self.access != access {
            self.access = access;
            self.changed(cx);
        }
    }

    fn set_flag(&mut self, key: &str, on: bool, cx: &mut Context<Self>) {
        self.permissions[key] = Value::Bool(on);
        self.changed(cx);
    }

    fn set_grant(&mut self, server: String, grant: String, cx: &mut Context<Self>) {
        if !self.permissions["grants"].is_object() {
            self.permissions["grants"] = json!({});
        }
        self.permissions["grants"][server] = Value::String(grant);
        self.changed(cx);
    }

    fn remove_always(&mut self, key: &str, cx: &mut Context<Self>) {
        if let Some(list) = self.permissions["always"].as_array_mut() {
            list.retain(|x| x.as_str() != Some(key));
        }
        self.changed(cx);
    }
}

/// The leading column: a 16px icon or a connector's tile, one width so the titles line up.
const LEAD: f32 = crate::ui::face::FACE_S;

/// The permissions editor: the levels, the flags, the connectors in reach, what was allowed for good, and the guard line.
pub fn view(powers: &Entity<Powers>, window: &mut Window, cx: &mut App) -> AnyElement {
    let p = theme::palette(window);
    let state = powers.read(cx);
    let (access, show_always) = (state.access, state.show_always);
    let permissions = state.permissions.clone();
    let servers = state.in_reach();
    let (computer, apps) = (state.computer.clone(), state.apps.clone());
    let (tone, open_settings) = (state.tone, state.open_settings.clone());
    let weak = powers.downgrade();
    let level = |key: &str| SharedString::from(t!(format!("agent.perm.level.{key}")).into_owned());
    let at = ACCESS.iter().position(|(x, _)| *x == access).unwrap_or(1);
    let files_pick: OnPick = Rc::new({
        let weak = weak.clone();
        move |i, _, cx| {
            let _ = weak.update(cx, |this, cx| this.set_access(ACCESS[i].0, cx));
        }
    });
    let files = Segmented::new(
        "perm-files",
        t!("agent.perm.files").into_owned(),
        ACCESS.iter().map(|(_, k)| level(k)).collect(),
        at,
        files_pick,
    );
    let flag = |key: &'static str, on_label: &str| {
        let on = permissions[key].as_bool().unwrap_or(true);
        let weak = weak.clone();
        Segmented::new(
            SharedString::from(format!("perm-{key}")),
            key,
            vec![level("none"), level(on_label)],
            usize::from(on),
            Rc::new(move |i, _, cx| {
                let _ = weak.update(cx, |this, cx| this.set_flag(key, i == 1, cx));
            }),
        )
        .into_any_element()
    };
    let mut access_rows = vec![
        power_row(
            icon(IconName::SquareTerminal, icon::MD)
                .text_color(if access == AgentAccess::Full {
                    p.warning
                } else {
                    p.text_muted
                })
                .into_any_element(),
            t!("agent.perm.files").into_owned(),
            t!(format!("agent.perm.filesHint.{}", ACCESS[at].1)).into_owned(),
            files.into_any_element(),
            access == AgentAccess::Full,
            p,
        ),
        power_row(
            icon(IconName::Globe, icon::MD)
                .text_color(p.text_muted)
                .into_any_element(),
            t!("agent.perm.web").into_owned(),
            t!("agent.perm.webHint").into_owned(),
            flag("web", "read"),
            false,
            p,
        ),
        power_row(
            icon(IconName::Compass, icon::MD)
                .text_color(p.text_muted)
                .into_any_element(),
            t!("agent.perm.browser").into_owned(),
            t!("agent.perm.browserHint").into_owned(),
            flag("browser", "use"),
            false,
            p,
        ),
    ];
    // power_row carries its own 20px side padding; the computer view is not a power_row, so it takes the inset.
    access_rows.push(inset_row(computer.into_any_element()));
    let connectors: Vec<AnyElement> = servers
        .iter()
        .map(|s| {
            let read_only = matches!(s.mode, McpServerMode::Read);
            let levels: Vec<&str> = if read_only {
                vec!["none", "read"]
            } else {
                vec!["none", "read", "write"]
            };
            let given = permissions["grants"][&s.id].as_str().unwrap_or("read").to_string();
            let given = if read_only && given == "write" {
                "read".to_string()
            } else {
                given
            };
            let at = levels.iter().position(|l| *l == given).unwrap_or(1);
            let (weak, id, opts) = (
                weak.clone(),
                s.id.clone(),
                levels.iter().map(|l| l.to_string()).collect::<Vec<_>>(),
            );
            let pick: OnPick = Rc::new(move |i, _, cx| {
                let (id, value) = (id.clone(), opts[i].clone());
                let _ = weak.update(cx, |this, cx| this.set_grant(id, value, cx));
            });
            power_row(
                settings::connectors::server_mark(s, LEAD),
                s.name.clone(),
                if s.enabled {
                    t!("agent.perm.connectorHint")
                } else {
                    t!("agent.perm.off")
                }
                .into_owned(),
                Segmented::new(
                    SharedString::from(format!("perm-mcp-{}", s.id)),
                    s.name.clone(),
                    levels.iter().map(|l| level(l)).collect(),
                    at,
                    pick,
                )
                .into_any_element(),
                false,
                p,
            )
        })
        .collect();
    // What was allowed for good from an approval card, each removable.
    let always: Vec<String> = permissions["always"]
        .as_array()
        .map(|v| v.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
        .unwrap_or_default();
    let always_rows: Vec<AnyElement> = always
        .iter()
        .map(|key| {
            let label = if key == "browser" {
                t!("agent.perm.alwaysBrowser").into_owned()
            } else {
                match key.split_once(':') {
                    Some((sid, tool)) => {
                        let name = servers
                            .iter()
                            .find(|s| s.id == sid)
                            .map_or(sid.to_string(), |s| s.name.clone());
                        format!("{name} Â· {tool}")
                    }
                    None => key.clone(),
                }
            };
            let (weak, k) = (weak.clone(), key.clone());
            // A chip: the grant's name, with a Ã to take it back (the button's hit area is the 44px target).
            div()
                .flex()
                .items_center()
                .gap(px(space::X1))
                .h(px(space::X7))
                .pl(px(space::X3))
                .pr(px(space::X0_5))
                .rounded(px(crate::theme::tokens::RADIUS_SEG))
                .bg(p.bg_control)
                .text_color(p.text_secondary)
                .type_size(Step::Small)
                .font_weight(FontWeight::MEDIUM)
                .child(div().min_w_0().truncate().child(label.clone()))
                .child(
                    Button::icon_only(
                        SharedString::from(format!("always-{key}")),
                        IconName::X,
                        t!("agent.perm.removeAlways", name = label).into_owned(),
                    )
                    .size(Size::Xs)
                    .on_click(move |_, _, cx| {
                        let k = k.clone();
                        let _ = weak.update(cx, |this, cx| this.remove_always(&k, cx));
                    }),
                )
                .into_any_element()
        })
        .collect();
    // Access: how many of the four powers are on (files and commands always has a level; the others can be off).
    let granted = 1
        + usize::from(permissions["web"].as_bool().unwrap_or(true))
        + usize::from(permissions["browser"].as_bool().unwrap_or(true))
        + usize::from(!matches!(computer_of(&permissions).0, Own::None));
    let access_head = access_meter(
        granted,
        POWERS,
        tone.map(|t| crate::ui::face::hue(p, t)).unwrap_or(p.accent),
        p,
    );
    let rule = || {
        div()
            .flex_none()
            .type_size(Step::Small)
            .text_color(p.text_muted)
            .child(t!("agent.perm.guardCard").into_owned())
    };
    let always = div()
        .flex()
        .flex_wrap()
        .items_center()
        .justify_between()
        .gap(px(space::X3))
        .px(px(space::X5))
        .py(px(space::X3))
        .child(
            div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap(px(space::X2))
                .children(always_rows),
        )
        .child(rule())
        .into_any_element();
    let connectors_link = open_settings.map(|open| {
        Button::new("perm-open-settings", t!("agent.perm.openSettings").into_owned())
            .variant(Variant::Link)
            .size(Size::Xs)
            .on_click(move |_, window, cx| open(window, cx))
            .into_any_element()
    });
    let connectors = if connectors.is_empty() {
        vec![
            div()
                .px(px(space::X5))
                .py(px(space::X3))
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(t!("agent.perm.noConnectorsHint").into_owned())
                .into_any_element(),
        ]
    } else {
        connectors
    };
    div()
        .flex()
        .flex_col()
        .gap(px(space::X6))
        .child(layout::section(
            p,
            t!("agent.perm.accessTitle").into_owned(),
            Some(access_head),
            rows_card(access_rows, p),
        ))
        .when(show_always, |d| {
            d.child(layout::section(
                p,
                t!("agent.perm.always").into_owned(),
                None,
                rows_card(vec![always], p),
            ))
        })
        .child(layout::section(
            p,
            t!("agent.perm.connectorsTitle").into_owned(),
            connectors_link,
            rows_card(connectors, p),
        ))
        .child(apps)
        .into_any_element()
}

/// How many powers the access meter counts: files and commands, the web, its browser, its own computer.
const POWERS: usize = 4;

/// A row of the access card, its content 20px in from the card's padding.
fn inset_row(row: AnyElement) -> AnyElement {
    div().px(px(space::X2)).child(row).into_any_element()
}

/// The meter beside "Access": one short bar per power, the granted ones in the agent's hue, then "3 of 4 granted".
fn access_meter(granted: usize, total: usize, hue: Rgba, p: &theme::tokens::Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X0_5))
                .children((0..total).map(|i| {
                    div()
                        .w(px(space::X7 / 2.))
                        .h(px(space::X1))
                        .rounded(px(space::X0_5))
                        .bg(if i < granted { hue } else { p.control_active })
                })),
        )
        .child(
            div()
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(t!("agent.perm.granted", n = granted, total = total).into_owned()),
        )
        .into_any_element()
}
