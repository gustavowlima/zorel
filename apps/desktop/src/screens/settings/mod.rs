// Settings (the web app's src/features/settings.tsx): the sections down the left, one at a time on the right, in a centred
// column. Each section is its own module; General is here.
// General: Appearance (the action colour, accent.rs; the language, live steps open or folded; each applied at once,
// kept in this computer's preferences), Agents (how many work at once, and in one chat), Backup models (the default
// list, backups.rs), Memory (the model that learns from chats), Desktop notifications and the chime (notify.rs), Servers (places, and Zorel installed on another
// computer) and About (the version, and Check for updates). The engine's preferences save as they change.
// Channels, Storage, Audit and Team (a team server's people and devices, only there) are their own modules. Accounts
// (providers.rs, with the agent CLI in cli.rs), Connectors (connectors.rs, servers.rs) and Skills (skills.rs, with
// skill_edit.rs; "Used by" is agents/used_by.rs) are the rest; processes.rs is Processes. An agent's own computer and
// computer apps (computer.rs, computer_apps.rs) are drawn by the agent's Tools tab, not by Settings (parity 6.32-6.38).
mod accent;
mod audit;
mod backups;
mod channels;
mod cli;
pub(crate) mod computer;
pub(crate) mod computer_apps;
pub(crate) mod connectors;
#[cfg(test)]
pub(crate) mod harness;
mod memory;
pub(crate) mod notify;
mod phone;
pub(crate) mod places;
pub(crate) use providers::provider_page;
mod processes;
mod providers;
pub(crate) mod search;
pub(crate) mod servers;
mod skill_edit;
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
    route::SkillLanding,
    runtime,
    shell::updates::Answer,
    state::{prefs::Prefs, store::Store},
    theme,
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        segmented::{OnPick, Segmented},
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
    // The prototype's order. Appearance and Channels are not in it (the app is dark only for now, and the frame has no
    // Channels tab): their code stays, with no way in. Team is a team server's only.
    pub const ALL: [Section; 9] = [
        Section::General,
        Section::Team,
        Section::Phone,
        Section::Providers,
        Section::Connectors,
        Section::Skills,
        Section::Processes,
        Section::Storage,
        Section::Audit,
    ];

    /// Its i18n key under settings.*.
    /// The section's name in the sub-nav and search: General and Phone are catalogue groups, so their name is `.title`.
    fn label(self) -> String {
        match self {
            Section::General => t!("settings.general.title").into_owned(),
            Section::Phone => t!("settings.phone.title").into_owned(),
            other => t!(format!("settings.{}", other.key())).into_owned(),
        }
    }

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
            Section::General => IconName::SlidersHorizontal,
            Section::Team => IconName::Users,
            Section::Providers => IconName::KeyRound,
            Section::Connectors => IconName::Plug,
            Section::Skills => IconName::Puzzle, // not the Memory's brain: the sidebar already has it
            Section::Appearance => IconName::Sun,
            Section::Processes => IconName::Gauge,
            Section::Channels => IconName::Send,
            Section::Storage => IconName::Box,
            Section::Audit => IconName::Shield,
        };
        icon(name, icon::MD)
    }
}

/// Agents at once: no limit (0), then 1 to 12 (the prototype's list).
const MAX_RUNNING: [u32; 13] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const PER_CHAT: [u32; 7] = [0, 1, 2, 3, 4, 6, 8];

/// About's update check: not asked yet, asking, or what the feed answered (shell/updates.rs `Answer`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum About {
    #[default]
    Idle,
    Checking,
    Answered(Answer),
}

/// What About says under the version: the state of the last check (the web's appearance.* lines).
fn about_hint(about: About) -> String {
    match about {
        About::Idle => t!("appearance.versionHint").into_owned(),
        About::Checking => t!("appearance.checking").into_owned(),
        About::Answered(Answer::Latest) => t!("settings.general.updates.latest").into_owned(),
        About::Answered(Answer::Found) => t!("appearance.updateFound").into_owned(),
        About::Answered(Answer::Failed) => t!("appearance.checkFailed").into_owned(),
        About::Answered(Answer::Unsupported) => t!("appearance.checkUnsupported").into_owned(),
    }
}

/// The interface language: the system's, or one chosen (each in its own words, so it can be found whatever the
/// current one is). Applied at once, kept in this computer's preferences.
fn language_select(current: &str) -> Select {
    let option = |id: &str, label: String| SelectOption {
        id: id.into(),
        label: label.into(),
        mark: select::Mark::None,
        ..Default::default()
    };
    Select::new(
        "settings-language",
        t!("appearance.language").into_owned(),
        vec![
            option("system", t!("appearance.languageSystem").into_owned()),
            option("en", "English".into()),
            option("pt-BR", "Português (Brasil)".into()),
        ],
        if current.is_empty() {
            "system".to_string()
        } else {
            current.to_string()
        },
        Rc::new(|v, _, cx| {
            Prefs::update(cx, |p| p.language = v.to_string());
            crate::i18n::set(v);
            cx.refresh_windows();
        }),
    )
    .filled()
}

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
    memory: memory::Memory,
    installer: places::Installer,
    /// Desktop notices are on (notify.rs; read once, saved as the switch changes).
    notify_on: bool,
    /// The chime is on (notify.rs; saved with the notices' setting).
    notify_sound: bool,
    /// About's update check: asked, asking, or what the feed answered.
    about: About,
    /// Whether Zorel opens at login, read from the system once.
    open_at_login: Option<bool>,
    /// The action colour's row (accent.rs): its field and the last refusal.
    accent: accent::AccentRow,
    /// Your day (home's view, parity 2.3): made on the General section's first draw.
    your_day: Option<Entity<crate::screens::home::your_day::YourDay>>,
    /// The default backup models' editor (backups.rs): made once the preferences arrive.
    backups: Option<Entity<crate::screens::failover::FailoverEditor>>,
    /// The nav's search (search.rs): made on the first draw.
    find: Option<Entity<gpui_kit::component::input::InputState>>,
    /// The result the arrows have lit while searching.
    found_at: usize,
    /// Ends the wash of the setting a search opened.
    flash: Option<Task<()>>,
}

/// What Settings asks of the window: going to a chat (a large one in Storage).
pub enum SettingsEvent {
    Navigate(crate::route::Route),
}

impl EventEmitter<SettingsEvent> for Settings {}

/// Asks before a change that can't be taken back.
pub(crate) fn confirm_text(
    window: &mut Window,
    cx: &mut App,
    title: String,
    body: String,
    action: String,
    then: impl Fn(&mut App) + 'static,
) {
    confirm_window(window, cx, title, body, action, move |_, cx| then(cx));
}

pub(crate) fn confirm_window(
    window: &mut Window,
    cx: &mut App,
    title: String,
    body: String,
    action: String,
    then: impl Fn(&mut Window, &mut App) + 'static,
) {
    use gpui_kit::component::WindowExt as _;
    let then = Rc::new(then);
    // The confirm action takes the focus when the dialog opens: Enter confirms, Escape cancels.
    let focus = cx.focus_handle();
    let confirm_focus = focus.clone();
    window.open_dialog(cx, move |dialog, window, _| {
        let then = then.clone();
        let focus = confirm_focus.clone();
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
                        .focus_handle(&focus)
                        .variant(crate::ui::button::Variant::Destructive)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            then(window, cx);
                        })
                        .into_any_element(),
                ],
            },
        )
    });
    focus.focus(window, cx);
}

impl Settings {
    /// The section shown (the window's strip adds its action: "New skill" on Skills).
    pub fn section(&self) -> Section {
        self.section
    }

    pub fn new(store: Entity<Store>, section: Section, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |this, _, cx| {
            this.watch_logins(cx);
            cx.notify();
        })
        .detach();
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
            memory: Default::default(),
            installer: Default::default(),
            notify_on: notify::enabled(),
            notify_sound: notify::sound(),
            about: About::default(),
            open_at_login: None,
            accent: Default::default(),
            your_day: None,
            backups: None,
            find: None,
            found_at: 0,
            flash: None,
        };
        this.load_connectors(cx);
        this.load_prefs(cx);
        this.watch_logins(cx);
        this
    }

    /// Shows a section, and the page the route names inside it: a provider's page (its id as the catalog has it, a
    /// link from another screen) and one skill.
    pub fn open(
        &mut self,
        section: Section,
        provider: Option<String>,
        skill: Option<SkillLanding>,
        cx: &mut Context<Self>,
    ) {
        self.section = section;
        if let Some(id) = provider.as_deref().and_then(providers::provider_page) {
            self.open_provider(Some(id), cx);
        }
        if let Some(skill) = skill {
            let page = match skill {
                SkillLanding::Zorel(id) => skills::Page::Zorel(id),
                SkillLanding::File(path) => skills::Page::File(path),
            };
            self.open_skill(page, cx);
        }
        cx.notify();
    }

    fn load_prefs(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(p)) = runtime::spawn(async move { http.get::<Preferences>("/api/preferences").await }).await {
                let _ = this.update(cx, |this, cx| {
                    if let Some(day) = &this.your_day {
                        day.update(cx, |d, cx| {
                            d.set_profile(p.time_profile.clone());
                            cx.notify();
                        });
                    }
                    this.prefs = Some(p);
                    this.sync_memory_picker(cx);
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
                        this.sync_memory_picker(cx);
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
        let language = language_select(&local.language);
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
        // Simple or Advanced (parity owner decision 3): what Advanced shows is `Prefs::advanced`.
        let pick: OnPick = Rc::new(|i, window, cx| {
            Prefs::update(cx, |p| p.advanced = i == 1);
            window.refresh();
            cx.refresh_windows();
        });
        let mode = Segmented::new(
            "settings-mode",
            t!("appearance.mode").into_owned(),
            vec![
                t!("appearance.simple").into_owned().into(),
                t!("appearance.advanced").into_owned().into(),
            ],
            usize::from(local.advanced),
            pick,
        );
        let accent = self.accent_row(window, cx);
        group(
            t!("appearance.title").into_owned(),
            vec![
                accent,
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
                    t!("appearance.mode").into_owned(),
                    t!("appearance.modeHint").into_owned(),
                    mode.into_any_element(),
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
            t!("settings.general.startup.login").into_owned(),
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
            t!("settings.general.startup.awake").into_owned(),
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
                t!("settings.general.startup.login").into_owned(),
                t!("appearance.openAtLoginHint").into_owned(),
                login_switch,
                p,
            ),
            row(
                t!("settings.general.startup.awake").into_owned(),
                t!("settings.general.startup.awakeHint").into_owned(),
                awake,
                p,
            ),
        ]
    }

    /// Updates: the version, what the last check said (the status when it is the latest: icon and word), and Check now
    /// (the app's update model, shell/updates.rs).
    fn about_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let checking = self.about == About::Checking;
        let view = cx.entity().downgrade();
        let check = Button::new(
            "settings-check-updates",
            t!("settings.general.updates.check").into_owned(),
        )
        .variant(Variant::Secondary)
        .size(Size::Sm)
        .disabled(checking)
        .on_click(move |_, _, cx| {
            let _ = view.update(cx, |this, cx| this.check_updates(cx));
        })
        .into_any_element();
        let latest = self.about == About::Answered(Answer::Latest);
        let control = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .when(latest, |d| {
                d.child(status(IconName::Check, t!("appearance.upToDate").into_owned(), p))
            })
            .child(check)
            .into_any_element();
        group(
            t!("settings.general.updates.group").into_owned(),
            vec![row(
                t!("settings.general.updates.version", version = env!("CARGO_PKG_VERSION")).into_owned(),
                about_hint(self.about),
                control,
                p,
            )],
            p,
        )
        .into_any_element()
    }

    /// Asks the update model now and shows the answer when it comes. A check already running is not started again.
    fn check_updates(&mut self, cx: &mut Context<Self>) {
        if self.about == About::Checking {
            return;
        }
        self.about = About::Checking;
        cx.notify();
        let check = match crate::shell::updates::model(cx) {
            Some(model) => model.update(cx, |updates, cx| updates.check(cx)),
            // No update model (the app's updates were not installed): there is nothing to ask.
            None => Task::ready(Answer::Unsupported),
        };
        cx.spawn(async move |this, cx| {
            let answer = check.await;
            let _ = this.update(cx, |this, cx| {
                this.about = About::Answered(answer);
                cx.notify();
            });
        })
        .detach();
    }

    /// Your day (parity 2.3): the zone, the day start and the quiet hours the engine keeps. The view draws its own
    /// group (title, hint and card), so it is mounted as is once the preferences arrive.
    /// The time-zone select for the language group, from the Your day entity this page shows (made once, from the profile).
    fn zone_select(&mut self, cx: &mut Context<Self>) -> Option<Select> {
        let prefs = self.prefs.as_ref()?;
        let profile = &prefs.time_profile;
        let store = self.store.clone();
        let day = self
            .your_day
            .get_or_insert_with(|| cx.new(|_| crate::screens::home::your_day::YourDay::new(store, Some(profile))))
            .clone();
        day.update(cx, |day, cx| day.zone_select(cx))
    }

    fn your_day_group(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let Some(prefs) = self.prefs.as_ref() else {
            return div().into_any_element();
        };
        let profile = &prefs.time_profile;
        let store = self.store.clone();
        self.your_day
            .get_or_insert_with(|| cx.new(|_| crate::screens::home::your_day::YourDay::new(store, Some(profile))))
            .clone()
            .into_any_element()
    }

    fn general(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let prefs = self.prefs.clone();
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
                            ..Default::default()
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
        let local = Prefs::get(cx).clone();
        let mut language_rows = vec![row(
            t!("settings.general.language.title").into_owned(),
            t!("settings.general.language.hint").into_owned(),
            language_select(&local.language).into_any_element(),
            p,
        )];
        // The time zone sits under the language: the same control as the Your day card (one entity, one save path).
        if let Some(zone) = self.zone_select(cx) {
            language_rows.push(row(
                t!("day.zone").into_owned(),
                String::new(),
                zone.into_any_element(),
                p,
            ));
        }
        let language = group(t!("settings.general.language.group").into_owned(), language_rows, p);
        // The prototype's groups first, in its order; what the code has beyond them (backup models, memory, your
        // day, servers) sits between Agents and Updates.
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(
                div()
                    .type_step(Step::Title)
                    .child(t!("settings.general.title").into_owned()),
            )
            .child(language)
            .child(group(
                t!("settings.general.startup.group").into_owned(),
                self.startup_rows(window, cx),
                p,
            ))
            .child(self.notify_group(window, cx))
            .child(group(
                t!("agentsLimit.title").into_owned(),
                vec![
                    row(
                        t!("agentsLimit.atOnce").into_owned(),
                        t!("settings.general.agents.atOnceHint").into_owned(),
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
            .child(self.backups_group(window, cx))
            .child(self.memory_group(window, cx))
            .child(self.your_day_group(cx))
            .child(self.places_group(window, cx))
            .child(self.about_group(window, cx))
            // The last card ends well above the panel's bottom edge.
            .pb(px(space::X5))
            .into_any_element()
    }
}

/// A status: a pill with its tone's soft wash, always icon and word (never colour alone).
pub(crate) fn status_tone(mark: IconName, label: String, fg: Rgba, wash: Rgba) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .h(px(space::X6))
        .px(px(space::X2_5))
        .rounded_full()
        .bg(wash)
        .text_color(fg)
        .type_step(Step::Label)
        .child(icon(mark, icon::XS))
        .child(label)
}

/// A success status (connected, up to date).
pub(crate) fn status(mark: IconName, label: String, p: &theme::tokens::Palette) -> Div {
    status_tone(mark, label, p.success, p.success_soft)
}

/// The hairline between setting rows: quieter than a border (it groups a control with its row, nothing more).
pub(crate) fn divider(p: &theme::tokens::Palette) -> Rgba {
    crate::ui::motion::fade(p.border, 0.55)
}

/// A section's head (DESIGN.md › Pages): the title in muted, an action centred on the title's line (it adds no
/// height), and the section's hint in dim under it. None without a title.
fn head(title: String, hint: Option<String>, action: Option<AnyElement>, p: &theme::tokens::Palette) -> Option<Div> {
    (!title.is_empty()).then(|| {
        div()
            .flex()
            .flex_col()
            .gap(px(space::X0_5))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(space::X3))
                    .h(px(crate::theme::tokens::LEADING_SMALL))
                    .child(crate::ui::layout::heading(p, title))
                    .children(action.map(|a| div().flex_none().child(a))),
            )
            .children(hint.map(|hint| crate::ui::field::hint(hint, p)))
    })
}

/// A titled section: its head, then the body 12 px under it.
fn titled(
    title: String,
    hint: Option<String>,
    action: Option<AnyElement>,
    body: impl IntoElement,
    p: &theme::tokens::Palette,
) -> Div {
    let anchor = title.clone();
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .children(head(title, hint, action, p).map(|h| search::mark(&anchor, h.into_any_element())))
        .child(body)
}

/// The card of a group: the rows on the surface, a hairline between them that starts `inset` px in.
pub(crate) fn card(rows: Vec<AnyElement>, inset: f32, p: &theme::tokens::Palette) -> Div {
    let last = rows.len().saturating_sub(1);
    div()
        .flex()
        .flex_col()
        .p(px(theme::tokens::INSET_CARD))
        .rounded(px(theme::tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .shadow(vec![crate::ui::layout::lit_top(p)])
        .children(rows.into_iter().enumerate().map(|(i, r)| {
            div().child(r).when(i < last, |d| {
                d.child(div().h(px(1.)).ml(px(inset)).mr(px(space::X2)).bg(divider(p)))
            })
        }))
}

/// A list of things to open (providers): one card holding the rows, a hairline between them that starts after the
/// rows' icons (`inset` px), so each row and its button read together without a table's look.
pub(crate) fn list(title: String, rows: Vec<AnyElement>, inset: f32, p: &theme::tokens::Palette) -> Div {
    titled(title, None, None, card(rows, inset, p), p)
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

/// Setting rows (a control on the right of each): the same card as `list`, a hairline between rows.
pub(crate) fn group(title: String, rows: Vec<AnyElement>, p: &theme::tokens::Palette) -> Div {
    list(title, rows, space::X3, p)
}

/// A group with what it is for in a line under its title (instead of a card of its own) and, optionally, the
/// section's one action on the title's line ("Add a server").
pub(crate) fn group_with(
    title: String,
    hint: Option<String>,
    action: Option<AnyElement>,
    rows: Vec<AnyElement>,
    p: &theme::tokens::Palette,
) -> Div {
    titled(title, hint, action, card(rows, space::X3, p), p)
}

/// One setting: its title and hint on the left, its control on the right.
pub(crate) fn row(title: String, hint: String, control: AnyElement, p: &theme::tokens::Palette) -> AnyElement {
    row_in(None, title, hint, control, space::X3, p.text_muted)
}

/// A setting whose secondary actions (Send a test, Listen) sit on a quiet line under its hint, so the control on the
/// right stays one control and the text keeps the row's width. Pass no actions to leave the line out.
pub(crate) fn row_actions(
    title: String,
    hint: String,
    control: AnyElement,
    actions: Vec<AnyElement>,
    p: &theme::tokens::Palette,
) -> AnyElement {
    setting_row(None, title, hint, p.text_muted, control, actions, space::X3)
}

/// A setting row whose hint asks for attention (an update, a limit): the hint in the warning tone.
pub(crate) fn row_warn(
    title: String,
    hint: String,
    warn: bool,
    control: AnyElement,
    p: &theme::tokens::Palette,
) -> AnyElement {
    let tone = if warn { p.warning } else { p.text_muted };
    row_in(None, title, hint, control, space::X3, tone)
}

/// Whether a link may open here: web addresses only (the same rule as the markdown links, ui/markdown.rs).
pub(crate) fn web_link(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

/// A setting row with a mark before its title (a device's icon).
pub(crate) fn lead_row(
    lead: AnyElement,
    title: String,
    hint: String,
    control: AnyElement,
    p: &theme::tokens::Palette,
) -> AnyElement {
    row_in(Some(lead), title, hint, control, space::X3, p.text_muted)
}

/// A setting row with no side padding, for `flat`: inside a card, on that card's text edge.
pub(crate) fn flat_row(title: String, hint: String, control: AnyElement, p: &theme::tokens::Palette) -> AnyElement {
    row_in(None, title, hint, control, 0., p.text_muted)
}

/// The row with an optional lead (an icon) and a tone for its hint: what the computer rows and the rest draw with.
pub(crate) fn row_in(
    lead: Option<AnyElement>,
    title: String,
    hint: String,
    control: AnyElement,
    side: f32,
    hint_tone: Rgba,
) -> AnyElement {
    setting_row(lead, title, hint, hint_tone, control, Vec::new(), side)
}

/// The SettingRow (DESIGN.md › Pages). Every row has the same padding (X3 above and below) and the control is centred
/// against the whole text block (title, hint, actions), so a switch, a small button and a select share the text's
/// centre whether it has one line or three, and never touch the hairline above or below. On a column too narrow for the text
/// (`layout::LIST_W`) and the control side by side, the control wraps under the text.
fn setting_row(
    lead: Option<AnyElement>,
    title: String,
    hint: String,
    hint_tone: Rgba,
    control: AnyElement,
    actions: Vec<AnyElement>,
    side: f32,
) -> AnyElement {
    let anchor = title.clone();
    let row = div()
        .flex()
        .flex_wrap()
        .items_center()
        .gap_x(px(space::X6))
        .gap_y(px(space::X2))
        .min_h(px(theme::tokens::ROW_H))
        .py(px(space::X3))
        .px(px(side))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .flex_basis(px(crate::ui::layout::LIST_W))
                .flex_grow(1.)
                .flex_shrink(1.)
                .min_w_0()
                .when_some(lead, |d, lead| d.child(div().flex_none().child(lead)))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X0_5))
                        .child(div().type_size(Step::Body).font_weight(FontWeight::MEDIUM).child(title))
                        .when(!hint.is_empty(), |d| {
                            // The explanation one step under the title (DESIGN: small 12.5/18), so the title leads.
                            d.child(div().type_size(Step::Small).text_color(hint_tone).child(hint))
                        })
                        .when(!actions.is_empty(), |d| {
                            d.child(
                                div()
                                    .flex()
                                    .flex_wrap()
                                    .items_center()
                                    .gap_x(px(space::X4))
                                    .gap_y(px(space::X1))
                                    .pt(px(space::X1_5))
                                    .children(actions),
                            )
                        }),
                ),
        )
        .child(div().flex_none().flex().items_center().child(control))
        .into_any_element();
    search::mark(&anchor, row)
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
        // While searching (search.rs) the content is the results, and each section counts its matches.
        let query = self.query(cx);
        let found = self.found(cx);
        let counts: Vec<(Section, usize)> = if query.is_empty() {
            self.counts(cx)
        } else {
            Section::ALL.iter().map(|&s| (s, search::count(&found, s))).collect()
        };
        let find = self.find_box(found.len(), window, cx);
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
                    .aria_label(s.label())
                    .aria_selected(active)
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .h(px(crate::theme::tokens::NAV_H))
                    .px(px(space::X2_5))
                    .rounded(px(crate::theme::tokens::RADIUS_ROW))
                    // The selected item: the active wash and a 1px line; the others keep a clear line of the same width.
                    .border_1()
                    .border_color(if active {
                        p.border_strong
                    } else {
                        crate::ui::motion::fade(p.border_strong, 0.)
                    })
                    .when(active, |d| d.bg(p.control_active))
                    .text_color(if active { p.text } else { p.text_secondary })
                    .when(active, |d| d.font_weight(FontWeight::MEDIUM))
                    .when(!active, |d| d.hover(|d| d.bg(p.bg_control)))
                    .child(s.icon().text_color(if active { p.text } else { p.text_muted }))
                    .child(div().flex_1().child(s.label()))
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
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.clear_find(window, cx);
                        this.open(s, None, None, cx)
                    }))
                    .into_any_element()
            })
            .collect();
        let body = match current {
            _ if !query.is_empty() => self.results(&found, &query, window, cx),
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
                    // 24 + the 220 column + 12: the divider sits 256 in, the search field 16 from the top.
                    .w(px(crate::theme::tokens::SETTINGS_NAV_W) + px(space::X6) + px(space::X3))
                    .gap(px(space::X0_5))
                    .pt(px(space::X4))
                    .pl(px(space::X6))
                    .pr(px(space::X3))
                    .border_r_1()
                    .border_color(p.border)
                    .child(find)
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
                            .max_w(px(crate::theme::tokens::SETTINGS_CONTENT_W) + px(space::X6) * 2.)
                            .mx_auto()
                            .px(px(space::X6))
                            .pt(px(space::X10))
                            .pb(px(space::X6))
                            .flex()
                            .flex_col()
                            .gap(px(space::X6))
                            // A section arrives like a page: it fades in and rises, keyed by the section.
                            .child(crate::ui::motion::enter(
                                div().flex().flex_col().child(body),
                                SharedString::from(if query.is_empty() {
                                    format!("settings-section-{}", current.key())
                                } else {
                                    "settings-found".to_string()
                                }),
                                crate::ui::motion::PAGE_MS,
                                6.,
                            )),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::TestAppContext;
    use rust_i18n::t;

    use super::{About, Section, harness};
    use crate::shell::updates::Answer;
    use crate::state::prefs::Prefs;

    /// Whether Advanced is on in the preferences the app reads.
    fn advanced(cx: &mut TestAppContext) -> bool {
        cx.update(|cx| Prefs::get(cx).advanced)
    }

    #[test]
    fn about_says_what_the_last_check_answered() {
        assert_eq!(
            super::about_hint(About::Answered(Answer::Found)),
            t!("appearance.updateFound").into_owned()
        );
        assert_eq!(
            super::about_hint(About::Answered(Answer::Unsupported)),
            t!("appearance.checkUnsupported").into_owned(),
            "a dev build has no feed to ask"
        );
        assert_eq!(
            super::about_hint(About::Idle),
            t!("appearance.versionHint").into_owned()
        );
    }

    #[gpui_kit::test]
    async fn check_for_updates_shows_the_models_answer(cx: &mut TestAppContext) {
        // A test has no update model (the app installs it at start), so the check answers at once: not supported here.
        let open = harness::open_part(cx, |s, window, cx| s.about_group(window, cx));
        assert_eq!(open.settings.update(cx, |s, _| s.about), About::Idle);
        open.click(cx, "settings-check-updates");
        open.draw(cx);
        assert_eq!(
            open.settings.update(cx, |s, _| s.about),
            About::Answered(Answer::Unsupported)
        );
    }

    #[gpui_kit::test]
    async fn the_check_button_waits_while_a_check_runs(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, |s, window, cx| s.about_group(window, cx));
        open.edit(cx, |s, _| s.about = About::Checking);
        assert_eq!(open.disabled(cx, "settings-check-updates"), Some(true));
        open.edit(cx, |s, _| s.about = About::Answered(Answer::Latest));
        // A control that is not disabled exposes no flag (`disabled` is None): it is not Some(true).
        assert_ne!(open.disabled(cx, "settings-check-updates"), Some(true));
    }

    #[gpui_kit::test]
    async fn the_mode_control_switches_between_simple_and_advanced(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        assert!(open.shows(cx, "settings-mode"), "Mode is on Appearance");
        assert!(!advanced(cx), "Simple is the default");
        // Advanced is the control's right segment and Simple its left one.
        open.press_end(cx, "settings-mode", true);
        assert!(advanced(cx), "Advanced turns the preference on");
        open.press_end(cx, "settings-mode", false);
        assert!(!advanced(cx), "Simple turns it off again");
    }
}
