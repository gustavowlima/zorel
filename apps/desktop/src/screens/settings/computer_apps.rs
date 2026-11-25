// Computer apps (the web app's src/features/computer-apps.tsx; parity 6.35-6.38): the apps on this computer an agent may use,
// each read only or read and use, through agent-desktop, which Zorel installs here (the engine downloads and checks it).
// On macOS the Accessibility permission is needed: until it is granted, a warning with the engine's guide. The chosen
// apps are rows; Add app opens the apps installed here (the open ones first and marked), with a search, and a name
// typed that isn't listed can be added as it is. The apps are the agent's permissions: every change emits
// `AppsEvent::Changed`. Each app draws its own icon (6.38), made by the shell from the path the engine lists
// (shell/app_icons.rs); an app without one draws the plain icon.
use std::{collections::HashMap, path::PathBuf, rc::Rc};

use gpui_kit::{
    AnyElement, Role,
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::json;
use zorel_model::{computer as rules, i18n::tn};

use super::{list, note, row_in, status_tone};
use crate::{
    net::{
        http::{Http, HttpError},
        types::{DesktopApp, DesktopAppLevel, DesktopStatus, InstalledApp},
    },
    runtime,
    shell::app_icons,
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        field,
        icon::{self, icon},
        layout,
        segmented::{OnPick, Segmented},
        space,
        type_scale::{Step, TypeStep},
    },
};

/// The two levels in the order the control shows them.
/// A row's side padding: 16 + the card's 8 = the prototype's 24 inset.
const ROW_SIDE: f32 = space::X4;
const LEVELS: [DesktopAppLevel; 2] = [DesktopAppLevel::Read, DesktopAppLevel::Use];

/// The events the owner of the agent's permissions hears.
pub enum AppsEvent {
    /// The chosen apps changed (the owner saves them with the agent).
    Changed,
}

/// What the screen reads at a load: the status, and (when it is installed) the apps and the open ones.
type Loaded = (DesktopStatus, Vec<InstalledApp>, Vec<String>);

async fn fetch(http: &Http) -> Result<Loaded, HttpError> {
    let status = http.get::<DesktopStatus>("/api/desktop").await?;
    if !(status.supported && status.installed) {
        return Ok((status, vec![], vec![]));
    }
    let installed = http.get::<Vec<InstalledApp>>("/api/desktop/apps").await?;
    let running = http.get::<Vec<String>>("/api/desktop/running").await?;
    Ok((status, installed, running))
}

/// The search field of the picker, with its changes watched so the list follows the typing.
struct Search {
    field: Entity<InputState>,
    _changes: Subscription,
}

pub struct ComputerApps {
    http: Http,
    apps: Vec<DesktopApp>,
    /// agent-desktop on this computer (GET /api/desktop); None until it has answered.
    status: Option<DesktopStatus>,
    /// The status could not be read: the card says so, with a retry.
    failed: bool,
    /// The apps installed here (names), and the ones open now (read when the picker opens).
    installed: Vec<InstalledApp>,
    running: Vec<String>,
    /// The install is running: its button waits.
    busy: bool,
    /// Why the last install failed (the engine's words when it gave them).
    error: Option<String>,
    search: Option<Search>,
    /// Each installed app's PNG icon by its lowercase name (6.38), made in the background once the apps load; an app
    /// without one draws the plain icon.
    icons: HashMap<String, PathBuf>,
}

impl EventEmitter<AppsEvent> for ComputerApps {}

impl ComputerApps {
    /// The chosen apps an agent starts from; the status and the apps installed here are read once.
    pub fn new(http: Http, apps: Vec<DesktopApp>, cx: &mut Context<Self>) -> Self {
        let mut this = Self {
            http,
            apps,
            status: None,
            failed: false,
            installed: vec![],
            running: vec![],
            busy: false,
            error: None,
            search: None,
            icons: HashMap::new(),
        };
        this.load(cx);
        this
    }

    pub fn apps(&self) -> &[DesktopApp] {
        &self.apps
    }

    /// Back to the saved apps (Discard): nothing is announced.
    pub fn reset(&mut self, apps: Vec<DesktopApp>, cx: &mut Context<Self>) {
        self.apps = apps;
        cx.notify();
    }

    fn changed(&mut self, apps: Vec<DesktopApp>, cx: &mut Context<Self>) {
        self.apps = apps;
        cx.emit(AppsEvent::Changed);
        cx.notify();
    }

    /// Adds the app (read only) or takes it out; a name that isn't a valid app name changes nothing. Pub(crate) so the
    /// agent page's tests drive it as the picker does.
    pub(crate) fn toggle(&mut self, name: &str, cx: &mut Context<Self>) {
        if let Some(apps) = rules::toggle_app(&self.apps, name) {
            self.changed(apps, cx);
        }
    }

    fn set_level(&mut self, name: &str, level: DesktopAppLevel, cx: &mut Context<Self>) {
        let apps = rules::set_level(&self.apps, name, level);
        self.changed(apps, cx);
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { fetch(&http).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok((status, installed, running))) => {
                        this.status = Some(status);
                        this.installed = installed;
                        this.running = running;
                        this.failed = false;
                        this.load_icons(cx);
                    }
                    _ => this.failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The installed apps' PNG icons (6.38), made in the background: one helper process per kind of icon, and the cache
    /// keeps them, so a later load finds them without a process.
    fn load_icons(&mut self, cx: &mut Context<Self>) {
        let (names, paths): (Vec<String>, Vec<PathBuf>) = self
            .installed
            .iter()
            .filter_map(|a| Some((a.name.to_lowercase(), PathBuf::from(a.path.clone()?))))
            .unzip();
        cx.spawn(async move |this, cx| {
            let pngs = cx
                .background_executor()
                .spawn(async move { app_icons::pngs_for(&paths) })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.icons = names
                    .into_iter()
                    .zip(pngs)
                    .filter_map(|(name, png)| Some((name, png?)))
                    .collect();
                cx.notify();
            });
        })
        .detach();
    }

    /// The app's own icon at the row's size (6.38), or the plain icon when it has none, or until its PNG is made.
    fn app_icon(&self, name: &str, window: &Window) -> AnyElement {
        let p = theme::palette(window);
        let plain = move || {
            icon(IconName::AppWindow, icon::MD)
                .text_color(p.text_muted)
                .into_any_element()
        };
        match self.icons.get(&name.to_lowercase()) {
            Some(png) => div()
                .id(SharedString::from(format!("computer-icon-{name}")))
                .test_support()
                .flex_shrink_0()
                .child(
                    img(png.clone())
                        .size(px(space::X5))
                        .object_fit(ObjectFit::Contain)
                        .with_fallback(plain),
                )
                .into_any_element(),
            None => plain(),
        }
    }

    /// The apps open now, read when the picker opens (the list is not polled).
    fn reload_running(&mut self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<String>>("/api/desktop/running").await }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(running)) = got {
                    this.running = running;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    /// Installs agent-desktop here (the engine downloads and checks it). Its answer is the status; the reason it gives
    /// when it refuses is shown as it is.
    fn install(&mut self, cx: &mut Context<Self>) {
        self.busy = true;
        self.error = None;
        cx.notify();
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got =
                runtime::spawn(async move { http.post::<_, DesktopStatus>("/api/desktop/install", &json!({})).await })
                    .await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match got {
                    Ok(Ok(status)) => {
                        this.status = Some(status);
                        this.load(cx);
                    }
                    Ok(Err(e)) => {
                        this.error = Some(
                            e.body_json()
                                .and_then(|v| v["message"].as_str().map(str::to_string))
                                .filter(|m| !m.is_empty())
                                .unwrap_or_else(|| t!("computer.installFailed").into_owned()),
                        );
                    }
                    Err(_) => this.error = Some(t!("computer.installFailed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Opens the macOS guide for the Accessibility permission (the engine opens it; the answer has nothing to show).
    fn guide(&mut self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |_, _| {
            let _ = runtime::spawn(async move {
                http.post::<_, serde_json::Value>("/api/desktop/guide", &json!({}))
                    .await
            })
            .await;
        })
        .detach();
    }

    /// The search field, made the first time the picker draws; typing redraws the list.
    fn search_field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<InputState> {
        if let Some(search) = &self.search {
            return search.field.clone();
        }
        let field = cx.new(|cx| InputState::new(window, cx).placeholder(t!("computer.search").into_owned()));
        let changes = cx.subscribe(&field, |_, _, _: &InputEvent, cx| cx.notify());
        self.search = Some(Search {
            field: field.clone(),
            _changes: changes,
        });
        field
    }

    fn status_row(&self, status: &DesktopStatus, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let view = cx.entity();
        let lead = |window: &Window| {
            let p = theme::palette(window);
            icon(IconName::AppWindow, icon::MD)
                .text_color(p.text_muted)
                .into_any_element()
        };
        if !status.supported {
            return vec![row_in(
                Some(lead(window)),
                t!("computer.unsupported").into_owned(),
                String::new(),
                div().into_any_element(),
                ROW_SIDE,
                p.text_muted,
            )];
        }
        if !status.installed {
            let install = Button::new("computer-install", t!("computer.install").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Xs)
                .disabled(self.busy)
                .on_click(move |_, _, cx| {
                    view.update(cx, |this, cx| this.install(cx));
                });
            // Not installed: its status (warning icon and word) and Install, at the row's right.
            let control = div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(status_tone(
                    IconName::TriangleAlert,
                    t!("settings.computer.notInstalled").into_owned(),
                    p.warning,
                    crate::ui::motion::fade(p.warning, 0.14),
                ))
                .child(install)
                .into_any_element();
            return vec![
                div()
                    .id("computer-needs")
                    .test_support()
                    .child(row_in(
                        Some(lead(window)),
                        t!("computer.needs").into_owned(),
                        t!("computer.needsHint", version = status.version.clone()).into_owned(),
                        control,
                        ROW_SIDE,
                        p.text_muted,
                    ))
                    .into_any_element(),
            ];
        }
        let mut rows = Vec::new();
        // Anything short of granted (denied, not asked yet) means the clicks won't go through: say so, with the guide.
        if matches!(status.accessibility.as_deref(), Some(state) if state != "granted") {
            let guide = view.clone();
            let open_guide = Button::new("computer-guide", t!("computer.guide").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(move |_, _, cx| {
                    guide.update(cx, |this, cx| this.guide(cx));
                });
            rows.push(
                div()
                    .id("computer-permission")
                    .test_support()
                    .child(row_in(
                        Some(lead(window)),
                        t!("computer.noPermission").into_owned(),
                        status.suggestion.clone().unwrap_or_default(),
                        open_guide.into_any_element(),
                        ROW_SIDE,
                        p.warning,
                    ))
                    .into_any_element(),
            );
        }
        for app in self.apps.clone() {
            rows.push(self.app_row(&app, window, cx));
        }
        rows
    }

    /// One chosen app: its name, read only or read and use, and a way to take it out.
    fn app_row(&self, app: &DesktopApp, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let name = app.name.to_string();
        let at = LEVELS.iter().position(|l| *l == app.level).unwrap_or(0);
        let view = cx.entity().downgrade();
        let pick: OnPick = {
            let (view, name) = (view.clone(), name.clone());
            Rc::new(move |i, _, cx| {
                let (view, name) = (view.clone(), name.clone());
                let _ = view.update(cx, |this, cx| this.set_level(&name, LEVELS[i], cx));
            })
        };
        let level = Segmented::new(
            SharedString::from(format!("computer-level-{name}")),
            name.clone(),
            vec![
                t!("computer.read").into_owned().into(),
                t!("computer.use").into_owned().into(),
            ],
            at,
            pick,
        );
        let remove = {
            let (view, name) = (view.clone(), name.clone());
            Button::icon_only(
                SharedString::from(format!("computer-remove-{name}")),
                IconName::X,
                t!("computer.remove", name = name.clone()).into_owned(),
            )
            .size(Size::Xs)
            .on_click(move |_, _, cx| {
                let (view, name) = (view.clone(), name.clone());
                let _ = view.update(cx, |this, cx| this.toggle(&name, cx));
            })
        };
        let control = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(level)
            .child(remove)
            .into_any_element();
        let icon_mark = self.app_icon(&name, window);
        div()
            .id(SharedString::from(format!("computer-app-{name}")))
            .test_support()
            .child(row_in(
                Some(icon_mark),
                name.clone(),
                String::new(),
                control,
                ROW_SIDE,
                p.text_muted,
            ))
            .into_any_element()
    }

    /// The footer: how many apps are chosen, and Add app (the picker).
    fn footer(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let count = if self.apps.is_empty() {
            t!("computer.none").into_owned()
        } else {
            tn("computer.chosen", self.apps.len() as i64)
        };
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .py(px(space::X2))
            .child(
                div()
                    .flex_1()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(count),
            )
            .child(self.picker(window, cx))
            .into_any_element()
    }

    /// Add app: the apps installed here, the open ones first and marked, searchable; a name that isn't listed can be
    /// added as it is. Picking one toggles it and the list stays open.
    fn picker(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let search = self.search_field(window, cx);
        let view = cx.entity().downgrade();
        let trigger = Button::new("computer-add", t!("computer.add").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click({
                let view = view.clone();
                move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.reload_running(cx));
                }
            });
        gpui_kit::component::popover::Popover::new("computer-apps-picker")
            .anchor(Anchor::BottomRight)
            .offset(px(space::X1_5))
            .appearance(false)
            .trigger(trigger)
            .content(move |_, window, cx| {
                let p = theme::palette(window);
                let Some(me) = view.upgrade() else {
                    return div().into_any_element();
                };
                let query = search.read(cx).value().to_string();
                let state = me.read(cx);
                let picked = rules::picker(&state.running, &state.installed_names(), &state.apps, &query);
                let mut rows: Vec<AnyElement> = picked
                    .rows
                    .iter()
                    .map(|row| {
                        let (me, name) = (me.clone(), row.name.clone());
                        div()
                            .id(SharedString::from(format!("computer-pick-{}", row.name)))
                            .role(Role::Button)
                            .aria_label(row.name.clone())
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .px(px(space::X2))
                            .py(px(space::X1_5))
                            .rounded(px(tokens::RADIUS_CONTROL_SM))
                            .hover(|d| d.bg(p.bg_control))
                            .child(state.app_icon(&row.name, window))
                            .child(div().flex_1().min_w_0().truncate().child(row.name.clone()))
                            .when(row.open, |d| {
                                d.child(
                                    div()
                                        .type_size(Step::Label)
                                        .text_color(p.text_secondary)
                                        .child(t!("computer.open").into_owned()),
                                )
                            })
                            .child(
                                icon(if row.chosen { IconName::Check } else { IconName::Plus }, icon::SM)
                                    .text_color(if row.chosen { p.accent_text } else { p.text_dim }),
                            )
                            .on_click(move |_, _, cx| {
                                let (me, name) = (me.clone(), name.clone());
                                me.update(cx, |this, cx| this.toggle(&name, cx));
                            })
                            .into_any_element()
                    })
                    .collect();
                if let Some(typed) = picked.typed {
                    let (me, name) = (me.clone(), typed.clone());
                    rows.push(
                        div()
                            .id("computer-pick-typed")
                            .role(Role::Button)
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .px(px(space::X2))
                            .py(px(space::X1_5))
                            .rounded(px(tokens::RADIUS_CONTROL_SM))
                            .hover(|d| d.bg(p.bg_control))
                            .child(icon(IconName::Plus, icon::MD).text_color(p.text_muted))
                            .child(
                                div()
                                    .flex_1()
                                    .min_w_0()
                                    .truncate()
                                    .child(t!("computer.addTyped", name = typed).into_owned()),
                            )
                            .on_click(move |_, _, cx| {
                                let (me, name) = (me.clone(), name.clone());
                                me.update(cx, |this, cx| this.toggle(&name, cx));
                            })
                            .into_any_element(),
                    );
                }
                if rows.is_empty() {
                    rows.push(note(t!("computer.noApps").into_owned(), p));
                }
                layout::panel("computer-apps-panel", p)
                    .w(px(layout::LIST_W))
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(field::search(Input::new(&search).appearance(false), p))
                    .child(
                        div()
                            .id("computer-picker-list")
                            .flex()
                            .flex_col()
                            .gap(px(space::X0_5))
                            .max_h(px(space::X14 * 5.)) // about six rows, then it scrolls
                            .overflow_y_scroll()
                            .children(rows),
                    )
                    .into_any_element()
            })
            .into_any_element()
    }
}

impl ComputerApps {
    /// The installed apps' names, for the picker's rules.
    fn installed_names(&self) -> Vec<String> {
        self.installed.iter().map(|a| a.name.clone()).collect()
    }
}

impl Render for ComputerApps {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl ComputerApps {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let mut rows: Vec<AnyElement> = vec![note(t!("computer.intro").into_owned(), p)];
        if self.failed && self.status.is_none() {
            let view = cx.entity();
            rows.push(
                layout::retry_row(
                    p,
                    "computer-apps-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        view.update(cx, |this, cx| this.load(cx));
                    },
                )
                .into_any_element(),
            );
        }
        if let Some(status) = self.status.clone() {
            let chosen_rows = self.status_row(&status, window, cx);
            rows.extend(chosen_rows);
            if status.supported && status.installed {
                rows.push(self.footer(window, cx));
            }
        }
        if let Some(error) = self.error.clone() {
            rows.push(
                div()
                    .type_size(Step::Body)
                    .text_color(p.danger)
                    .child(error)
                    .into_any_element(),
            );
        }
        list(t!("computer.title").into_owned(), rows, ROW_SIDE, p)
    }
}

#[cfg(test)]
mod ui_tests {
    // Named imports, not `super::*`: the parent globs gpui_kit, whose `test` module the test attribute would clash with.
    use gpui_kit::TestAppContext;

    use super::ComputerApps;
    use crate::{
        net::{
            http::{Credential, Http},
            types::{DesktopApp, DesktopAppLevel, DesktopStatus},
        },
        screens::settings::harness,
    };

    fn status(installed: bool, accessibility: Option<&str>) -> DesktopStatus {
        DesktopStatus {
            supported: true,
            installed,
            version: "0.4.0".to_string(),
            accessibility: accessibility.map(str::to_string),
            suggestion: Some("Allow Zorel in System Settings".to_string()),
        }
    }

    fn app(name: &str, level: DesktopAppLevel) -> DesktopApp {
        DesktopApp {
            level,
            name: name.to_string().try_into().expect("a name"),
        }
    }

    fn http() -> Http {
        Http::new("http://127.0.0.1:9", Credential::secret("test".to_string()))
    }

    #[gpui_kit::test]
    async fn an_app_not_installed_offers_the_install_and_says_so(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| ComputerApps::new(http(), vec![], cx));
        view.edit(cx, |this, _| this.status = Some(status(false, None)));
        assert!(
            view.shows(cx, "computer-needs"),
            "the helper is missing: the install row shows"
        );
        view.edit(cx, |this, _| this.status = Some(status(true, None)));
        assert!(!view.shows(cx, "computer-needs"), "installed: no install row");
    }

    #[gpui_kit::test]
    async fn a_permission_not_granted_is_warned_with_the_guide(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| ComputerApps::new(http(), vec![], cx));
        view.edit(cx, |this, _| this.status = Some(status(true, Some("denied"))));
        assert!(
            view.shows(cx, "computer-permission"),
            "denied: the warning and the guide"
        );
        view.edit(cx, |this, _| this.status = Some(status(true, Some("granted"))));
        assert!(
            !view.shows(cx, "computer-permission"),
            "granted: clicks go through, no warning"
        );
        view.edit(cx, |this, _| this.status = Some(status(true, None)));
        assert!(
            !view.shows(cx, "computer-permission"),
            "not known (not macOS): no warning either"
        );
    }

    #[gpui_kit::test]
    async fn chosen_apps_are_rows_at_a_level_and_come_out_again(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            ComputerApps::new(http(), vec![app("Notes", DesktopAppLevel::Read)], cx)
        });
        view.edit(cx, |this, _| this.status = Some(status(true, Some("granted"))));
        assert!(view.shows(cx, "computer-app-Notes"), "a chosen app is a row");
        view.edit(cx, |this, cx| this.set_level("notes", DesktopAppLevel::Use, cx));
        assert_eq!(cx.update(|cx| view.view.read(cx).apps()[0].level), DesktopAppLevel::Use);
        view.edit(cx, |this, cx| this.toggle("Notes", cx));
        assert!(!view.shows(cx, "computer-app-Notes"), "taken out, whatever the case");
    }

    #[gpui_kit::test]
    async fn a_name_that_is_not_an_app_name_changes_nothing(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| ComputerApps::new(http(), vec![], cx));
        view.edit(cx, |this, cx| this.toggle(&"x".repeat(101), cx));
        assert!(
            cx.update(|cx| view.view.read(cx).apps().is_empty()),
            "over the contract's length: refused"
        );
    }

    #[gpui_kit::test]
    async fn a_chosen_app_draws_its_own_icon_and_one_without_the_plain_one(cx: &mut TestAppContext) {
        let view = harness::open_view(cx, |_, cx| {
            ComputerApps::new(
                http(),
                vec![app("Notes", DesktopAppLevel::Read), app("Maps", DesktopAppLevel::Use)],
                cx,
            )
        });
        let png = std::env::temp_dir().join(format!("zorel-computer-app-{}.png", std::process::id()));
        std::fs::write(&png, b"\x89PNG\r\n\x1a\n").expect("an icon file for the test");
        view.edit(cx, |this, _| {
            this.status = Some(status(true, Some("granted")));
            this.icons.insert("notes".to_string(), png.clone());
        });
        assert!(view.shows(cx, "computer-icon-Notes"), "Notes has its own icon");
        assert!(!view.shows(cx, "computer-icon-Maps"), "Maps has none: the plain icon");
    }
}
