// Settings (apps/web/src/features/settings.tsx): the sections down the left, one at a time on the right, in a centred
// column. Each section is its own module; General is here.
// General: Appearance (the theme held on light or dark or following the system, the language, live steps open or
// folded; each applied at once, kept in this computer's preferences), Memory (what a new fact becomes), Agents (how
// many work at once, and in one chat) and About (the version). The engine's preferences save as they change.
// Channels, Storage, Audit and Team (a team server's people and devices, only there) are their own modules.
mod audit;
mod channels;
pub(crate) mod connectors;
mod phone;
pub(crate) mod places;
mod processes;
mod providers;
mod servers;
mod skills;
mod storage;
mod team;

use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    net::types::Preferences,
    runtime,
    state::{prefs::Prefs, store::Store},
    theme,
    ui::{
        icon::{self, icon},
        segmented::Segmented,
        select::{self, Select, SelectOption},
        space,
        switch::bare,
    },
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Section {
    General,
    Team,
    Phone,
    Providers,
    Connectors,
    Skills,
    Appearance,
    Channels,
    Processes,
    Storage,
    Audit,
}

impl Section {
    pub const ALL: [Section; 11] = [
        Section::General,
        Section::Team,
        Section::Phone,
        Section::Providers,
        Section::Connectors,
        Section::Skills,
        Section::Appearance,
        Section::Channels,
        Section::Processes,
        Section::Storage,
        Section::Audit,
    ];

    /// Its i18n key under settings.*.
    fn key(self) -> &'static str {
        match self {
            Section::General => "general",
            Section::Team => "team",
            Section::Phone => "phone",
            Section::Providers => "providers",
            Section::Connectors => "mcp",
            Section::Skills => "skills",
            Section::Appearance => "appearance",
            Section::Processes => "processes",
            Section::Channels => "channels",
            Section::Storage => "storage",
            Section::Audit => "audit",
        }
    }

    fn icon(self) -> gpui_kit::component::Icon {
        let name = match self {
            Section::Phone => return icon::device(crate::net::link::DeviceKind::Phone, icon::MD),
            Section::General => IconName::Settings,
            Section::Team => IconName::Users,
            Section::Providers => IconName::KeyRound,
            Section::Connectors => IconName::Plug,
            Section::Skills => IconName::Layers, // not the Memory's brain: the sidebar already has it
            Section::Appearance => IconName::Sun,
            Section::Processes => IconName::Gauge,
            Section::Channels => IconName::Send,
            Section::Storage => IconName::Box,
            Section::Audit => IconName::Shield,
        };
        icon(name, icon::MD)
    }
}

const MAX_RUNNING: [u32; 8] = [0, 1, 2, 3, 4, 6, 8, 12];
const PER_CHAT: [u32; 7] = [0, 1, 2, 3, 4, 6, 8];

pub struct Settings {
    store: Entity<Store>,
    section: Section,
    prefs: Option<Preferences>,
    /// The section's scroll (back to the top when the page in it changes).
    scroll: ScrollHandle,
    providers: providers::Providers,
    connectors: servers::Connectors,
    processes: processes::Processes,
    skills: skills::Skills,
    channels: channels::Channels,
    storage: storage::Storage,
    audit: audit::Audit,
    team: team::Team,
    phone: phone::Phone,
    /// Whether Zorel opens at login, read from the system once.
    open_at_login: Option<bool>,
}

/// What Settings asks of the window: going to a chat (a large one in Storage).
pub enum SettingsEvent {
    Navigate(crate::route::Route),
}

impl EventEmitter<SettingsEvent> for Settings {}

/// Asks before a change that can't be taken back.
pub(super) fn confirm_text(
    window: &mut Window,
    cx: &mut App,
    title: String,
    body: String,
    action: String,
    then: impl Fn(&mut App) + 'static,
) {
    use gpui_kit::component::WindowExt as _;
    let then = Rc::new(then);
    window.open_dialog(cx, move |dialog, window, _| {
        let then = then.clone();
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Sm,
            crate::ui::dialog::Sheet {
                title: title.clone(),
                description: Some(body.clone()),
                body: None,
                actions: vec![
                    crate::ui::button::Button::new("cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    crate::ui::button::Button::new("confirm", action.clone())
                        .variant(crate::ui::button::Variant::Destructive)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            then(cx);
                        })
                        .into_any_element(),
                ],
            },
        )
    });
}

impl Settings {
    /// The section shown (the window's strip adds its action: "New skill" on Skills).
    pub fn section(&self) -> Section {
        self.section
    }

    pub fn new(store: Entity<Store>, section: Section, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            section,
            prefs: None,
            scroll: ScrollHandle::new(),
            providers: Default::default(),
            connectors: Default::default(),
            processes: Default::default(),
            skills: Default::default(),
            channels: Default::default(),
            storage: Default::default(),
            audit: Default::default(),
            team: Default::default(),
            phone: Default::default(),
            open_at_login: None,
        };
        this.load_connectors(cx);
        this.load_prefs(cx);
        this
    }

    pub fn open(&mut self, section: Section, cx: &mut Context<Self>) {
        self.section = section;
        cx.notify();
    }

    fn load_prefs(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(p)) = runtime::spawn(async move { http.get::<Preferences>("/api/preferences").await }).await {
                let _ = this.update(cx, |this, cx| {
                    this.prefs = Some(p);
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// Saves one engine preference (PUT /api/preferences/<path>); the answer is the preferences now.
    fn put_pref(&mut self, path: &'static str, body: Value, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let url = format!("/api/preferences/{path}");
            match runtime::spawn(async move { http.put::<_, Preferences>(&url, &body).await }).await {
                Ok(Ok(p)) => {
                    let _ = this.update(cx, |this, cx| {
                        this.prefs = Some(p);
                        cx.notify();
                    });
                }
                Ok(Err(e)) => eprintln!("preferences: {e}"),
                Err(_) => {}
            }
        })
        .detach();
    }

    fn appearance(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let local = Prefs::get(cx).clone();
        let language = Select::new(
            "settings-language",
            t!("appearance.language").into_owned(),
            vec![
                SelectOption {
                    id: "system".into(),
                    label: t!("appearance.languageSystem").into_owned().into(),
                    mark: select::Mark::None,
                },
                // Each language in its own words, so it can be found whatever the current one is.
                SelectOption {
                    id: "en".into(),
                    label: "English".into(),
                    mark: select::Mark::None,
                },
                SelectOption {
                    id: "pt-BR".into(),
                    label: "Português (Brasil)".into(),
                    mark: select::Mark::None,
                },
            ],
            if local.language.is_empty() {
                "system".to_string()
            } else {
                local.language.clone()
            },
            Rc::new(|v, _, cx| {
                Prefs::update(cx, |p| p.language = v.to_string());
                crate::i18n::set(v);
                cx.refresh_windows();
            }),
        )
        .filled();
        let steps = bare(
            "settings-live-steps",
            t!("appearance.liveSteps").into_owned(),
            !local.live_steps_folded,
            Rc::new(|on, window, cx| {
                Prefs::update(cx, |p| p.live_steps_folded = !on);
                window.refresh();
                cx.refresh_windows();
            }),
            window,
            cx,
        );
        let dev = bare(
            "settings-dev-tools",
            t!("appearance.devTools").into_owned(),
            local.dev_tools,
            Rc::new(|on, window, cx| {
                Prefs::update(cx, |p| p.dev_tools = on);
                window.refresh();
                cx.refresh_windows();
            }),
            window,
            cx,
        );
        group(
            t!("appearance.title").into_owned(),
            vec![
                row(
                    t!("appearance.language").into_owned(),
                    t!("appearance.languageHint").into_owned(),
                    language.into_any_element(),
                    p,
                ),
                row(
                    t!("appearance.liveSteps").into_owned(),
                    t!("appearance.liveStepsHint").into_owned(),
                    steps,
                    p,
                ),
                row(
                    t!("appearance.devTools").into_owned(),
                    t!("appearance.devToolsHint").into_owned(),
                    dev,
                    p,
                ),
            ],
            p,
        )
        .into_any_element()
    }

    /// Zorel itself: what a new memory becomes, how many agents work at once, the version.
    /// Startup: opening at login (the system's login item) and keeping the computer awake while plugged in.
    fn startup_rows(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let login = self
            .open_at_login
            .get_or_insert_with(crate::shell::system::opens_at_login)
            .to_owned();
        let view = cx.entity().downgrade();
        let login_switch = bare(
            "settings-open-at-login",
            t!("appearance.openAtLogin").into_owned(),
            login,
            Rc::new(move |on, _, cx| {
                let done = crate::shell::system::set_open_at_login(on);
                let _ = view.update(cx, |this, cx| {
                    this.open_at_login = Some(if done { on } else { !on });
                    cx.notify();
                });
            }),
            window,
            cx,
        );
        let awake = bare(
            "settings-keep-awake",
            t!("appearance.keepAwake").into_owned(),
            Prefs::get(cx).keep_awake,
            Rc::new(|on, _, cx| {
                Prefs::update(cx, |p| p.keep_awake = on);
                crate::shell::system::sync_awake(cx);
            }),
            window,
            cx,
        );
        vec![
            row(
                t!("appearance.openAtLogin").into_owned(),
                t!("appearance.openAtLoginHint").into_owned(),
                login_switch,
                p,
            ),
            row(
                t!("appearance.keepAwake").into_owned(),
                t!("appearance.keepAwakeHint").into_owned(),
                awake,
                p,
            ),
        ]
    }

    fn general(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let prefs = self.prefs.clone();
        let approval_now = prefs
            .as_ref()
            .map_or("review".to_string(), |p| p.memory_approval.to_string());
        let view = cx.entity().downgrade();
        let approval = Select::new(
            "settings-memory-approval",
            t!("memory.approval").into_owned(),
            ["review", "undo"]
                .iter()
                .map(|k| SelectOption {
                    id: k.to_string(),
                    label: t!(if *k == "review" {
                        "memory.approvalReview"
                    } else {
                        "memory.approvalUndo"
                    })
                    .into_owned()
                    .into(),
                    mark: select::Mark::None,
                })
                .collect(),
            approval_now,
            Rc::new(move |v, _, cx| {
                let v = v.to_string();
                let _ = view.update(cx, |this, cx| {
                    this.put_pref("memory-approval", json!({ "approval": v }), cx)
                });
            }),
        )
        .filled();
        let count_select =
            |id: &'static str, path: &'static str, name: String, choices: &[u32], now: u32, cx: &mut Context<Self>| {
                let view = cx.entity().downgrade();
                Select::new(
                    id,
                    name,
                    choices
                        .iter()
                        .map(|n| SelectOption {
                            id: n.to_string(),
                            label: if *n == 0 {
                                t!("agentsLimit.noLimit").into_owned().into()
                            } else {
                                n.to_string().into()
                            },
                            mark: select::Mark::None,
                        })
                        .collect(),
                    now.to_string(),
                    Rc::new(move |v, _, cx| {
                        let n: u32 = v.parse().unwrap_or(0);
                        let _ = view.update(cx, |this, cx| this.put_pref(path, json!({ "value": n }), cx));
                    }),
                )
                .filled()
            };
        let at_once = count_select(
            "settings-max-running",
            "max-running",
            t!("agentsLimit.atOnce").into_owned(),
            &MAX_RUNNING,
            prefs.as_ref().map_or(4, |p| p.max_running as u32),
            cx,
        );
        let per_chat = count_select(
            "settings-max-per-chat",
            "max-per-chat",
            t!("agentsLimit.perChat").into_owned(),
            &PER_CHAT,
            prefs.as_ref().map_or(0, |p| p.max_per_chat as u32),
            cx,
        );
        div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .child(group(
                t!("settings.modelsTitle").into_owned(),
                vec![row(
                    t!("memory.approval").into_owned(),
                    t!("memory.approvalHint").into_owned(),
                    approval.into_any_element(),
                    p,
                )],
                p,
            ))
            .child(group(
                t!("agentsLimit.title").into_owned(),
                vec![
                    row(
                        t!("agentsLimit.atOnce").into_owned(),
                        t!("agentsLimit.atOnceHint").into_owned(),
                        at_once.into_any_element(),
                        p,
                    ),
                    row(
                        t!("agentsLimit.perChat").into_owned(),
                        t!("agentsLimit.perChatHint").into_owned(),
                        per_chat.into_any_element(),
                        p,
                    ),
                ],
                p,
            ))
            .child(self.places_group(window, cx))
            .child(group(
                t!("appearance.startup").into_owned(),
                self.startup_rows(window, cx),
                p,
            ))
            .child(group(
                t!("appearance.about").into_owned(),
                vec![row(
                    t!("appearance.version", version = env!("CARGO_PKG_VERSION")).into_owned(),
                    t!("appearance.versionHint").into_owned(),
                    div().into_any_element(),
                    p,
                )],
                p,
            ))
            .into_any_element()
    }
}

/// A titled group of setting rows, hairlines between them.
/// The hairline between setting rows: quieter than a border (it groups a control with its row, nothing more).
pub(crate) fn divider(p: &theme::tokens::Palette) -> Rgba {
    crate::ui::motion::fade(p.border, 0.55)
}

/// A list of things to open (providers): one card holding the rows, a hairline between them that starts after the
/// rows' icons (`inset` px), so each row and its button read together without a table's look.
pub(crate) fn list(title: String, rows: Vec<AnyElement>, inset: f32, p: &theme::tokens::Palette) -> Div {
    let last = rows.len().saturating_sub(1);
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .when(!title.is_empty(), |d| d.child(crate::ui::layout::heading(p, title)))
        .child(
            div()
                .flex()
                .flex_col()
                .p(px(theme::tokens::INSET_CARD))
                .rounded(px(theme::tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .children(rows.into_iter().enumerate().map(|(i, r)| {
                    div().child(r).when(i < last, |d| {
                        d.child(div().h(px(1.)).ml(px(inset)).mr(px(space::X2)).bg(divider(p)))
                    })
                })),
        )
}

/// The same rows with no box of their own, for inside a card that already frames them (a card in a card is clutter):
/// only the hairlines between them, which start `inset` px in. Use `flat_row` for the rows, so they sit on the
/// card's own text edge.
pub(crate) fn flat(title: String, rows: Vec<AnyElement>, inset: f32, p: &theme::tokens::Palette) -> Div {
    let last = rows.len().saturating_sub(1);
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .when(!title.is_empty(), |d| d.child(crate::ui::layout::heading(p, title)))
        .child(
            div()
                .flex()
                .flex_col()
                .children(rows.into_iter().enumerate().map(|(i, r)| {
                    div()
                        .child(r)
                        .when(i < last, |d| d.child(div().h(px(1.)).ml(px(inset)).bg(divider(p))))
                })),
        )
}

/// A list's empty line (nothing yet), inside the same card as its rows would be.
pub(crate) fn note(text: String, p: &theme::tokens::Palette) -> AnyElement {
    div()
        .px(px(space::X3))
        .py(px(space::X3))
        .type_size(Step::Body)
        .text_color(p.text_muted)
        .child(text)
        .into_any_element()
}

/// A titled block that isn't a list (a form's fields): the heading, then the body.
pub(crate) fn block(title: String, body: impl IntoElement, p: &theme::tokens::Palette) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(crate::ui::layout::heading(p, title))
        .child(body)
}

/// Setting rows (a control on the right of each): the same card as `list`, a hairline between rows.
pub(crate) fn group(title: String, rows: Vec<AnyElement>, p: &theme::tokens::Palette) -> Div {
    list(title, rows, space::X3, p)
}

/// One setting: its title and hint on the left, its control on the right.
pub(crate) fn row(title: String, hint: String, control: AnyElement, p: &theme::tokens::Palette) -> AnyElement {
    row_in(None, title, hint, control, space::X3, p)
}

/// A setting row with a mark before its title (a device's icon).
pub(crate) fn lead_row(
    lead: AnyElement,
    title: String,
    hint: String,
    control: AnyElement,
    p: &theme::tokens::Palette,
) -> AnyElement {
    row_in(Some(lead), title, hint, control, space::X3, p)
}

/// A setting row with no side padding, for `flat`: inside a card, on that card's text edge.
pub(crate) fn flat_row(title: String, hint: String, control: AnyElement, p: &theme::tokens::Palette) -> AnyElement {
    row_in(None, title, hint, control, 0., p)
}

fn row_in(
    lead: Option<AnyElement>,
    title: String,
    hint: String,
    control: AnyElement,
    side: f32,
    p: &theme::tokens::Palette,
) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X6))
        .min_h(px(theme::tokens::ROW_H))
        .py(px(space::X2_5))
        .px(px(side))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .flex_1()
                .min_w_0()
                .when_some(lead, |d, lead| d.child(div().flex_none().child(lead)))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X0_5))
                        .child(div().font_weight(FontWeight::MEDIUM).child(title))
                        .when(!hint.is_empty(), |d| {
                            d.child(
                                div()
                                    .type_size(Step::Body)
                                    .text_color(p.text_muted)
                                    .max_w(px(520.))
                                    .child(hint),
                            )
                        }),
                ),
        )
        .child(div().flex_none().child(control))
        .into_any_element()
}

impl Settings {
    /// What each section holds, for the menu: accounts, connectors on, servers added, skills in use.
    fn counts(&self, cx: &App) -> Vec<(Section, usize)> {
        let store = self.store.read(cx);
        let servers = self.connectors.list.as_deref().unwrap_or_default();
        vec![
            (Section::Providers, store.accounts.len()),
            (Section::Connectors, servers.len()),
            (
                Section::Skills,
                store
                    .memories
                    .iter()
                    .filter(|m| {
                        matches!(m.kind, crate::net::types::MemoryKind::Skill)
                            && !matches!(m.state, crate::net::types::MemoryState::Forgotten)
                    })
                    .count(),
            ),
        ]
    }
}

impl Render for Settings {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Settings {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let current = self.section;
        let counts = self.counts(cx);
        // Team is a team server's only.
        let server = self.store.read(cx).http.credential.device.is_some();
        let nav: Vec<AnyElement> = Section::ALL
            .iter()
            .filter(|s| **s != Section::Team || server)
            .map(|&s| {
                let active = s == current;
                div()
                    .id(SharedString::from(format!("settings-nav-{}", s.key())))
                    .role(Role::Tab)
                    .aria_label(t!(format!("settings.{}", s.key())).into_owned())
                    .aria_selected(active)
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .h(px(crate::theme::tokens::NAV_H))
                    .px(px(space::X2_5))
                    .rounded(px(crate::theme::tokens::RADIUS_ROW))
                    .map(|d| crate::ui::layout::chosen(d, active, p))
                    .text_color(if active { p.text } else { p.text_secondary })
                    .when(active, |d| d.font_weight(FontWeight::MEDIUM))
                    .when(!active, |d| d.hover(|d| d.bg(p.bg_control)))
                    .child(s.icon().text_color(if active { p.text } else { p.text_muted }))
                    .child(div().flex_1().child(t!(format!("settings.{}", s.key())).into_owned()))
                    .children(
                        counts
                            .iter()
                            .find(|(x, _)| *x == s)
                            .filter(|(_, n)| *n > 0)
                            .map(|(_, n)| {
                                div()
                                    .type_size(Step::Body)
                                    .text_color(p.text_muted)
                                    .child(n.to_string())
                            }),
                    )
                    .on_click(cx.listener(move |this, _, _, cx| this.open(s, cx)))
                    .into_any_element()
            })
            .collect();
        let body = match current {
            Section::General => self.general(window, cx),
            Section::Team => self.team_view(window, cx),
            Section::Phone => self.phone_view(window, cx),
            Section::Providers => self.providers_view(window, cx),
            Section::Connectors => self.connectors_view(window, cx),
            Section::Skills => self.skills_view(window, cx),
            Section::Appearance => self.appearance(window, cx),
            Section::Processes => self.processes_view(window, cx),
            Section::Channels => self.channels_view(window, cx),
            Section::Storage => self.storage_view(window, cx),
            Section::Audit => self.audit_view(window, cx),
        };
        div()
            .flex()
            .size_full()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_none()
                    .w(px(224.))
                    .gap(px(space::X0_5))
                    .p(px(space::X3))
                    .border_r_1()
                    .border_color(p.border)
                    .children(nav),
            )
            .child(
                div()
                    .id("settings-body")
                    .flex_1()
                    .min_w_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .child(
                        div()
                            .w_full()
                            .max_w(px(crate::ui::layout::PAGE_W))
                            .mx_auto()
                            .px(px(space::X8))
                            .py(px(space::X6))
                            .flex()
                            .flex_col()
                            .gap(px(space::X6))
                            // A section arrives like a page: it fades in and rises, keyed by the section.
                            .child(crate::ui::motion::enter(
                                div().flex().flex_col().child(body),
                                SharedString::from(format!("settings-section-{}", current.key())),
                                crate::ui::motion::PAGE_MS,
                                6.,
                            )),
                    ),
            )
    }
}
