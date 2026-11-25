// The sidebar (spec 019, parity/sidebar.md, prototype parity/prototype/Sidebar.dc.html): the mark and the fold button,
// search, the places, then Projects (each with its chats) and loose Chats, in the web's order: whose turn it is first
// (waiting for you, then working), then chats never placed by hand by latest activity, then the placed ones. Five chats
// per group until "Show more"; the open chat always shows. Folded (⌘B) it is a 56px rail of the places. Its folded
// state, open projects and closed sections are remembered (state/prefs.rs).
// Keyboard (spec 022, parity 1.2): the places and the lists are two trees (ui/nav.rs NavTree), each one Tab stop; the
// arrows, Home and End, Left and Right (fold), type-ahead, Alt+arrows (reorder) and the Menu key work in both.
// Row menus and new project: sidebar_actions.rs; the foot (where you work, usage, pause, settings): sidebar_foot.rs.
// Every place has its screen; a place without a route would show disabled.
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    rc::Rc,
};

use gpui_kit::{assets::IconName, base::spring, prelude::FluentBuilder, *};
use rust_i18n::t;

mod order;
mod reorder;
mod rows;

use order::*;
pub use order::{face_state, lifted, ordered};
use rows::*;

use crate::ui::button::{Button, Size, Variant};
use crate::ui::icon::{self, icon};
use crate::ui::{motion, space};

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    labels::{chat_title, status_label},
    net::types::{Chat, ChatStatus, ChatStatusState},
    route::Route,
    state::{prefs::Prefs, store::Store},
    theme::{self, tokens},
    ui::{
        face::{AgentFace, FaceState, WorkingRing},
        nav::{DragRow, Folder, NavRow, NavTree, Reorder, TreeItem, TreeRow, resolve_stop},
        reorder::{DragMark, Flip, OnDrop, OnOver, Preview},
    },
};

pub(crate) const OPEN_WIDTH: f32 = 268.;
/// A place on the sidebar: its row id, name key, icon and the screen it opens.
struct Place {
    id: &'static str,
    label: &'static str,
    icon: IconName,
    route: Route,
}

/// The sidebar's places, in their default order: the rows, their looks and the open-place mark all read this.
const PLACES: [Place; 7] = [
    Place {
        id: "nav-home",
        label: "nav.homeScreen",
        icon: IconName::House,
        route: Route::Home { project_id: None },
    },
    Place {
        id: "nav-tasks",
        label: "nav.tasks",
        icon: IconName::ListChecks,
        route: Route::Tasks,
    },
    Place {
        id: "nav-agenda",
        label: "nav.agenda",
        icon: IconName::Calendar,
        route: Route::Agenda,
    },
    Place {
        id: "nav-inbox",
        label: "nav.notifications",
        icon: IconName::Bell,
        route: Route::Inbox,
    },
    Place {
        id: "nav-agents",
        label: "nav.agents",
        icon: IconName::Orbit,
        route: Route::Agents,
    },
    Place {
        id: "nav-routines",
        label: "nav.routines",
        icon: IconName::AlarmClock,
        route: Route::Routines,
    },
    Place {
        id: "nav-memory",
        label: "nav.memory",
        icon: IconName::Brain,
        route: Route::Memory {
            owner: None,
            pages: false,
        },
    },
];
const RAIL_WIDTH: f32 = 56.; // RAIL_ITEM + 2 × space::X3
/// Below this window width the sidebar stays folded.
const NARROW: f32 = 900.;

/// Every item on the folded rail is this square (fold, search, places, foot), centred: 12px each side.
const RAIL_ITEM: f32 = tokens::CONTROL_H;
const VISIBLE: usize = 5;
/// The section of chats outside any project (its key, and the chats' group key).
pub(super) const LOOSE: &str = "chats";

pub enum SidebarEvent {
    Navigate(Route),
    /// The search bar: open the palette.
    Palette,
}

impl EventEmitter<SidebarEvent> for Sidebar {}

pub struct Sidebar {
    pub(super) store: Entity<Store>,
    /// Heights of what opens and closes (sections, projects), for their animation.
    collapse: crate::ui::collapse::Measured,
    /// The order a drag shows right now.
    preview: Option<Preview>,
    /// The usage popover is open (it closes when Usage opens from it).
    pub(crate) usage_open: bool,
    /// An order just dropped, shown until the engine's lists catch up (a few seconds at most).
    held: HashMap<String, (Vec<String>, std::time::Instant)>,
    /// Where each row was laid out, so reordered rows slide.
    flip: Flip,
    /// Each group's order as last drawn (where a dragged row is now, for the direction of travel).
    shown: std::cell::RefCell<HashMap<String, Vec<String>>>,
    /// Groups showing every chat ("chats" or a project id); in memory only, as the web.
    show_all: HashSet<String>,
    pub route: Route,
    /// Needs you: open approvals and proposed memories (from Root).
    pub pending: usize,
    /// The chats and projects list: whether more lies past its top or bottom edge (its fades).
    list_scroll: ScrollHandle,
    /// Whether each team server answered when last asked (the place picker's dots).
    answers: HashMap<String, bool>,
    /// When each team server last answered in this session (ms since the epoch): the picker's "last seen".
    seen: HashMap<String, f64>,
    asked_at: Option<std::time::Instant>,
    /// Each tree row's focus state and place, by id: the rows are built again on every frame, theirs is kept here.
    rows: RefCell<HashMap<ElementId, TreeRow>>,
    /// Where focus last moved in the places tree and in the lists tree: that row is the tree's Tab stop.
    places_cursor: Option<ElementId>,
    lists_cursor: Option<ElementId>,
}

impl Sidebar {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        // The update card and the rail's download mark redraw with the update (ui/update_card.rs).
        if let Some(updates) = crate::shell::updates::model(cx) {
            cx.observe(&updates, |_, _, cx| cx.notify()).detach();
        }
        Self {
            store,
            collapse: Default::default(),
            preview: None,
            usage_open: false,
            held: HashMap::new(),
            flip: Flip::default(),
            shown: Default::default(),
            show_all: HashSet::new(),
            route: Route::default(),
            pending: 0,
            list_scroll: ScrollHandle::new(),
            answers: HashMap::new(),
            seen: HashMap::new(),
            asked_at: None,
            rows: RefCell::new(HashMap::new()),
            places_cursor: None,
            lists_cursor: None,
        }
    }

    /// Asks each team server whether it answers (GET /api/server): the picker's dots. The open place answers by being
    /// here. Asked when the picker is pressed (`force`), else at most every half minute while the sidebar draws.
    fn ask_servers(&mut self, force: bool, cx: &mut Context<Self>) {
        if !due(self.asked_at.map(|t| t.elapsed()), force) {
            return;
        }
        self.asked_at = Some(std::time::Instant::now());
        let origins: Vec<String> = cx
            .global::<crate::shell::servers::Servers>()
            .servers
            .iter()
            .map(|s| s.origin.clone())
            .collect();
        for origin in origins {
            cx.spawn(async move |this, cx| {
                let key = origin.clone();
                let ok = crate::runtime::spawn(crate::shell::servers::answers(origin))
                    .await
                    .unwrap_or(false);
                let _ = this.update(cx, |this, cx| {
                    if ok {
                        this.seen.insert(key.clone(), format::now_ms());
                    }
                    this.answers.insert(key, ok);
                    cx.notify();
                });
            })
            .detach();
        }
    }

    /// The picker's entries, built when it opens: see `place_picker`.
    pub(crate) fn place_items(&self, p: &theme::tokens::Palette, cx: &Context<Self>) -> crate::ui::menu::Items {
        use crate::shell::servers::{Servers, host_of};
        let servers = cx.global::<Servers>().clone();
        let workspaces = crate::shell::workspaces::Workspaces::get(cx).workspaces.clone();
        let swatch_colors: Vec<Rgba> = workspaces
            .iter()
            .map(|w| crate::screens::workspaces::color(w, p))
            .collect();
        let current = crate::app::current_place(cx);
        let answers = self.answers.clone();
        let seen = self.seen.clone();
        let mac = cfg!(target_os = "macos");
        let key = move |i: usize| format!("{}{}", if mac { "⌘" } else { "Ctrl " }, i + 1);
        let view = cx.entity().downgrade();
        let installable = crate::screens::builder::builder_model(&self.store.read(cx).models).is_some();
        let items: crate::ui::menu::Items = std::rc::Rc::new(move || {
            let mut menu = crate::ui::menu::Menu::default();
            for (i, w) in workspaces.iter().enumerate() {
                let (target, edit) = (w.id.clone(), w.id.clone());
                menu = menu
                    .item(w.name.clone(), move |_, cx| {
                        crate::app::switch_place(target.clone(), cx)
                    })
                    .swatch(swatch_colors[i], w.initial())
                    .hint(t!("workspaces.onThisComputer").into_owned(), false)
                    .checked(w.id == current)
                    .secondary(t!("workspaces.edit").into_owned(), move |window, cx| {
                        let edit = edit.clone();
                        let handle = window.window_handle();
                        cx.defer(move |cx| {
                            let _ = handle.update(cx, |_, window, cx| {
                                crate::screens::workspaces::edit_dialog(edit, window, cx)
                            });
                        });
                    });
                if i < 9 {
                    menu = menu.shortcut(key(i));
                }
            }
            if !servers.servers.is_empty() {
                menu = menu.separator().heading(t!("workspaces.servers").into_owned());
            }
            for (j, s) in servers.servers.iter().enumerate() {
                let i = workspaces.len() + j;
                let origin = s.origin.as_str();
                let here = origin == current;
                let online = here || answers.get(origin).copied().unwrap_or(true);
                let hint = if online {
                    host_of(origin).to_string()
                } else {
                    offline_hint(seen.get(origin).copied())
                };
                let (target, forget, name) = (origin.to_string(), origin.to_string(), s.name.clone());
                menu = menu
                    .item(s.name.clone(), move |_, cx| {
                        crate::app::switch_place(target.clone(), cx)
                    })
                    .icon(IconName::Server)
                    .hint(hint, !online)
                    .checked(here)
                    .online(online)
                    .secondary(t!("servers.forget").into_owned(), move |window, cx| {
                        let (origin, name) = (forget.clone(), name.clone());
                        // The menu has closed; the dialog opens on the next turn, as the workspace edit does.
                        let handle = window.window_handle();
                        cx.defer(move |cx| {
                            let _ = handle.update(cx, |_, window, cx| {
                                crate::screens::settings::confirm_text(
                                    window,
                                    cx,
                                    t!("servers.forgetTitle", name = name).into_owned(),
                                    t!("servers.forgetBody").into_owned(),
                                    t!("servers.forgetConfirm").into_owned(),
                                    move |cx| crate::app::forget_place(origin.clone(), cx),
                                )
                            });
                        });
                    });
                if i < 9 {
                    menu = menu.shortcut(key(i));
                }
            }
            menu = menu.separator().item(t!("workspaces.new").into_owned(), |window, cx| {
                let handle = window.window_handle();
                cx.defer(move |cx| {
                    let _ = handle.update(cx, |_, window, cx| {
                        crate::screens::workspaces::create_dialog(window, cx)
                    });
                });
            });
            menu = menu.icon(IconName::Plus);
            // Adding a server lives on this computer.
            if crate::shell::workspaces::is_local(&current) {
                menu = menu
                    .item(
                        t!("workspaces.connect").into_owned(),
                        crate::screens::settings::places::add_dialog,
                    )
                    .icon(IconName::Server);
                // The Installer needs an AI to talk to you: without one the item isn't offered.
                if installable {
                    let view = view.clone();
                    menu = menu
                        .item(t!("servers.install").into_owned(), move |window, cx| {
                            crate::screens::installer::start(view.clone(), window, cx)
                        })
                        .icon(IconName::Server);
                }
            }
            menu.build()
        });
        items
    }

    /// The foot's switcher (spec 023): the workspaces (swatch, name, "On this computer", ⌘N, the open one checked; a
    /// right-click edits one), then the team servers (whether each answers), then New workspace… and Connect to a
    /// server….
    pub(crate) fn place_picker(&mut self, folded: bool, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        if !cx.global::<crate::shell::servers::Servers>().servers.is_empty() {
            self.ask_servers(false, cx);
        }
        let p = theme::palette(window);
        let items = self.place_items(p, cx);
        // Where you work now: the workspace's swatch and name, or the team server's mark and name; the list opens upward.
        let here = crate::app::current_place(cx);
        let name = crate::app::place_name(&here, cx);
        let open = crate::shell::workspaces::workspace(&here, cx);
        let mark = |size: Pixels| {
            open.as_ref()
                .map(|w| crate::ui::menu::swatch(crate::screens::workspaces::color(w, p), w.initial().into(), size, p))
        };
        let trigger = match (folded, mark(px(crate::ui::face::FACE_S))) {
            (true, Some(m)) => Button::mark("place-picker", m, t!("servers.pick").into_owned()).size(Size::Md),
            (true, None) => {
                Button::icon_only("place-picker", IconName::Server, t!("servers.pick").into_owned()).size(Size::Md)
            }
            (false, m) => {
                let b = Button::new("place-picker", name)
                    .variant(Variant::Ghost)
                    .trailing(IconName::ChevronUp)
                    .name(t!("servers.pick").into_owned());
                match m {
                    Some(m) => b.leading(m),
                    None => b.icon(IconName::Server),
                }
            }
        };
        div()
            .flex()
            .min_w_0()
            .items_center()
            // Opening the picker (a press, or Enter or Space on it) asks the servers at once, as the web's picker does.
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, _: &MouseDownEvent, _, cx| this.ask_servers(true, cx)),
            )
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                if matches!(e.keystroke.key.as_str(), "enter" | "space") {
                    this.ask_servers(true, cx);
                }
            }))
            .child(crate::ui::menu::dropdown("place-picker-menu", trigger, items).anchor(Anchor::BottomLeft))
            .into_any_element()
    }

    /// Whether it is the narrow rail (the window's title strip then clears the traffic lights itself).
    pub fn folded(&self, cx: &App) -> bool {
        Prefs::get(cx).sidebar_folded
    }

    pub fn toggle_folded(&mut self, cx: &mut Context<Self>) {
        Prefs::update(cx, |p| p.sidebar_folded = !p.sidebar_folded);
        cx.notify();
    }

    fn toggle_section(&mut self, section: &str, cx: &mut Context<Self>) {
        Prefs::update(cx, |p| flip(&mut p.collapsed_sections, section));
        cx.notify();
    }

    fn toggle_project(&mut self, id: &str, cx: &mut Context<Self>) {
        Prefs::update(cx, |p| flip(&mut p.expanded_projects, id));
        cx.notify();
    }

    /// Opens or closes a section outright (a tree's Right and Left; its head's click toggles it).
    fn fold_section(&mut self, section: &str, open: bool, cx: &mut Context<Self>) {
        Prefs::update(cx, |p| set_member(&mut p.collapsed_sections, section, !open));
        cx.notify();
    }

    /// Opens or closes a project's chats outright (a tree's Right and Left).
    fn fold_project(&mut self, id: &str, open: bool, cx: &mut Context<Self>) {
        Prefs::update(cx, |p| set_member(&mut p.expanded_projects, id, open));
        cx.notify();
    }

    fn go(&mut self, route: Route, cx: &mut Context<Self>) {
        cx.emit(SidebarEvent::Navigate(route));
    }

    /// A row's state in its tree, kept from frame to frame (made on its first).
    pub(super) fn tree_row(&self, id: impl Into<ElementId>, cx: &App) -> TreeRow {
        self.rows
            .borrow_mut()
            .entry(id.into())
            .or_insert_with(|| TreeRow::new(cx))
            .clone()
    }

    /// The callback a tree calls when focus moves to one of its rows: that row is the tree's cursor from then on (the
    /// Tab stop the next time focus comes into the tree).
    fn cursor_of(cx: &Context<Self>, lists: bool) -> impl Fn(&ElementId, &mut Window, &mut App) + 'static {
        let view = cx.entity().downgrade();
        move |id, _, cx| {
            let _ = view.update(cx, |this, cx| {
                let cursor = if lists {
                    &mut this.lists_cursor
                } else {
                    &mut this.places_cursor
                };
                *cursor = Some(id.clone());
                cx.notify();
            });
        }
    }

    /// Which row is each tree's Tab stop this frame: the rows read it when they draw, after this view is built.
    fn set_stops(&self, places: Option<&ElementId>, lists: Option<&ElementId>) {
        let rows = self.rows.borrow();
        for row in rows.values() {
            row.set_stop(false);
        }
        for id in [places, lists].into_iter().flatten() {
            if let Some(row) = rows.get(id) {
                row.set_stop(true);
            }
        }
    }

    /// A section's row in the lists tree: a folder, open or closed, that Right, Left, Enter and its click fold.
    fn section_item(&self, key: &'static str, label: String, open: bool, cx: &Context<Self>) -> TreeItem {
        let view = cx.entity().downgrade();
        TreeItem {
            id: ElementId::from(format!("section-{key}")),
            label: label.into(),
            row: self.tree_row(format!("section-{key}"), cx),
            parent: None,
            folder: Some(Folder {
                open,
                set: Rc::new(move |open, _, cx| {
                    let _ = view.update(cx, |this, cx| this.fold_section(key, open, cx));
                }),
            }),
            reorder: None,
            scroll: Some(self.list_scroll.clone()),
        }
    }

    /// A project's row in the lists tree: a folder, open when its chats show.
    fn project_item(&self, id: &str, label: String, open: bool, reorder: Reorder, cx: &Context<Self>) -> TreeItem {
        let (view, project) = (cx.entity().downgrade(), id.to_string());
        TreeItem {
            id: ElementId::from(format!("project-{id}")),
            label: label.into(),
            row: self.tree_row(format!("project-{id}"), cx),
            parent: Some(ElementId::from("section-projects")),
            folder: Some(Folder {
                open,
                set: Rc::new(move |open, _, cx| {
                    let _ = view.update(cx, |this, cx| this.fold_project(&project, open, cx));
                }),
            }),
            reorder: Some(reorder),
            scroll: Some(self.list_scroll.clone()),
        }
    }
}

/// The places' route for the open-place mark and the keyboard's place: Agents stays current while building an agent
/// (the web's agents/agent/new-agent/builder).
fn place_of(route: &Route) -> Option<&'static str> {
    let route = match route {
        Route::Builder { .. } | Route::Agent { .. } | Route::AgentTab { .. } | Route::NewAgent { .. } => &Route::Agents,
        Route::Home { project_id: Some(_) } => return None,
        r => r,
    };
    let kind = std::mem::discriminant(route);
    PLACES
        .iter()
        .find(|p| std::mem::discriminant(&p.route) == kind)
        .map(|p| p.id)
}

/// A place's name and icon (its ghost while dragged).
fn place_look(id: &str) -> (String, IconName) {
    PLACES
        .iter()
        .find(|p| p.id == id)
        .map_or((id.to_string(), IconName::House), |p| {
            (t!(p.label).into_owned(), p.icon)
        })
}

/// Whether the team servers are asked again: at once when the picker is pressed (`force`), else when the last ask is
/// half a minute old (or there was none). The sidebar redraws often; only the picker shows the answers.
fn due(since_asked: Option<std::time::Duration>, force: bool) -> bool {
    force || since_asked.is_none_or(|d| d >= std::time::Duration::from_secs(30))
}

/// The line under an unreachable server's name: when it last answered in this session, else that it isn't answering.
fn offline_hint(seen: Option<f64>) -> String {
    match seen {
        Some(at) => t!(
            "servers.lastSeen",
            time = format::time(at, format::now_ms(), format::lang())
        )
        .into_owned(),
        None => t!("servers.offline").into_owned(),
    }
}

/// What every row reads: the store and each chat's (lifted) status.
struct Lists<'a> {
    store: &'a Store,
    statuses: &'a HashMap<String, ChatStatus>,
}

impl Render for Sidebar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Sidebar {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        // A narrow window keeps the rail (the web folds below 900px), whatever was chosen.
        let folded = Prefs::get(cx).sidebar_folded || window.viewport_size().width < px(NARROW);
        let place_switch = self.place_picker(folded, window, cx);
        let width = spring(
            "sidebar-width",
            px(if folded { RAIL_WIDTH } else { OPEN_WIDTH }),
            motion::settle(motion::SETTLE_MS),
            window,
            cx,
        );
        // Each section's chevron turns on a spring (down = open).
        let mut turn = |key: &'static str| {
            let closed = Prefs::get(cx).collapsed_sections.contains(key);
            spring(
                SharedString::from(format!("section-turn-{key}")),
                px(if closed { -90. } else { 0. }),
                motion::settle(motion::SETTLE_MS),
                window,
                cx,
            )
        };
        let (projects_turn, loose_turn) = (turn("projects"), turn(LOOSE));
        // A drag let go outside any row: everything goes back.
        if self.preview.is_some() && !cx.has_active_drag() {
            self.preview = None;
        }
        // What opens and closes springs its height; a project's chevron turns.
        let mut heights: HashMap<String, Option<(Pixels, f32)>> = HashMap::new();
        let mut project_turns: HashMap<String, Pixels> = HashMap::new();
        for key in ["projects", LOOSE] {
            let open = !Prefs::get(cx).collapsed_sections.contains(key);
            heights.insert(key.to_string(), self.collapse.height(key, open, window, cx));
        }
        {
            let route = self.route.clone();
            let store = self.store.read(cx);
            let projects: Vec<(String, bool)> = store
                .projects
                .iter()
                .map(|pr| {
                    let here = matches!(&route, Route::Chat { id, .. } if store.chat(id).and_then(|c| c.project_id.as_deref()) == Some(pr.id.as_str()))
                        || route == (Route::Home { project_id: Some(pr.id.clone()) });
                    (pr.id.clone(), here || Prefs::get(cx).expanded_projects.contains(&pr.id))
                })
                .collect();
            for (id, open) in projects {
                let key = format!("project:{id}");
                heights.insert(key.clone(), self.collapse.height(&key, open, window, cx));
                project_turns.insert(
                    id.clone(),
                    spring(
                        SharedString::from(format!("project-turn-{id}")),
                        px(if open { 0. } else { -90. }),
                        motion::settle(motion::SETTLE_MS),
                        window,
                        cx,
                    ),
                );
            }
        }
        // Rows slide only while reordering: a drag on, or an order just dropped.
        let reordering = self.preview.is_some()
            || self
                .held
                .values()
                .any(|(_, at)| at.elapsed() < std::time::Duration::from_millis(motion::REORDER_MS + 200));
        let cx: &Context<Self> = cx; // from here on only listeners and reads
        let store_entity = self.store.clone();
        let store = store_entity.read(cx);
        let statuses = lifted(&store.chats.chats, &store.chats.statuses);
        let pending = self.pending;
        let mut by_id: HashMap<&'static str, NavRow> = HashMap::new();
        for place in &PLACES {
            let route = place.route.clone();
            let row = NavRow::new(place.id, t!(place.label).into_owned())
                .icon(place.icon)
                .rail(folded)
                .active(place_of(&self.route) == Some(place.id))
                .tree(&self.tree_row(place.id, cx), 1)
                .on_click(cx.listener(move |this, _, _, cx| this.go(route.clone(), cx)));
            // Only Notificações carries a count (what waits on the person is counted once): the web's Count, an accent
            // pill with the number (the folded rail puts it on the item's corner).
            let row = row.when(place.id == "nav-inbox" && pending > 0, |r| {
                r.trailing(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .h(px(18.))
                        .min_w(px(18.))
                        .px(px(space::X1_5))
                        .rounded_full()
                        .bg(p.accent)
                        .type_size(Step::Label)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.on_accent)
                        .child(pending.to_string()),
                )
            });
            by_id.insert(place.id, row);
        }
        // The places tree's items, in visual order: the folded rail's search square leads them.
        let mut place_items: Vec<TreeItem> = Vec::new();
        // Folded, the search is one more rail square (same shape, wash and hover as the places).
        let rail_search = folded.then(|| {
            let row = self.tree_row("search-rail", cx);
            let search = NavRow::new("search-rail", t!("nav.searchOrGo").into_owned())
                .icon(IconName::Search)
                .rail(true)
                .tree(&row, 1)
                .on_click(cx.listener(|_, _, _, cx| cx.emit(SidebarEvent::Palette)));
            place_items.push(TreeItem {
                id: ElementId::from("search-rail"),
                label: t!("nav.searchOrGo").into_owned().into(),
                row,
                parent: None,
                folder: None,
                reorder: None,
                scroll: None,
            });
            let name = SharedString::from(t!("nav.searchOrGo").into_owned());
            tip("search-rail-tip", Some(name), search.into_any_element())
        });
        // In the person's order, each draggable (live), sliding when the order changes.
        let dragging = self.preview.as_ref().map(|p| p.dragged.clone());
        let mut places: Vec<(String, AnyElement)> = Vec::new();
        for id in self.display("places", self.place_order(cx)) {
            let Some(row) = by_id.remove(id.as_str()) else {
                continue;
            };
            let (label, mark) = place_look(&id);
            // The folded rail shows only the mark: the place's name is its tooltip.
            let name = folded.then(|| SharedString::from(label.clone()));
            let reorder = self.reorder_of("places", &id, label.clone(), DragMark::Icon(mark), cx);
            place_items.push(TreeItem {
                id: ElementId::from(id.clone()),
                label: label.into(),
                row: self.tree_row(id.clone(), cx),
                parent: None,
                folder: None,
                reorder: Some(reorder.clone()),
                scroll: None,
            });
            let row = row
                .reorder(reorder)
                .lifted(dragging.as_deref() == Some(id.as_str()))
                .into_any_element();
            places.push((id.clone(), tip(format!("{id}-tip"), name, row)));
        }
        let places_open = place_of(&self.route).map(ElementId::from);

        let mut list: Vec<AnyElement> = Vec::new();
        let mut list_items: Vec<TreeItem> = Vec::new();
        if !folded {
            // Projects, each with its chats.
            let projects_open = !Prefs::get(cx).collapsed_sections.contains("projects");
            let projects_waiting: usize = store
                .projects
                .iter()
                .map(|pr| {
                    store
                        .chats
                        .chats
                        .iter()
                        .filter(|c| {
                            c.project_id.as_deref() == Some(&pr.id)
                                && c.parent_id.is_none()
                                && statuses.get(&c.id).is_some_and(|s| s.state == ChatStatusState::Waiting)
                        })
                        .count()
                })
                .sum();
            let view = cx.entity();
            let add_project = Button::icon_only("new-project", IconName::Plus, t!("nav.newProject").into_owned())
                .size(Size::Xs)
                .tab_stop(false)
                .on_click(move |_, window, cx| Self::new_project(&view, window, cx))
                .into_any_element();
            list.push(self.section(
                "projects",
                (t!("nav.projects").into_owned(), projects_waiting),
                Some(add_project),
                projects_turn,
                cx,
            ));
            list_items.push(self.section_item("projects", t!("nav.projects").into_owned(), projects_open, cx));
            let mut section_rows: Vec<AnyElement> = Vec::new();
            {
                let list = &mut section_rows;
                if store.projects.is_empty() {
                    list.push(
                        div()
                            .px(px(space::X2_5))
                            .py(px(space::X1_5))
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("nav.emptyProjects").into_owned())
                            .into_any_element(),
                    );
                }
                // Projects in the order shown (dropped or being dragged first); each block (its row and its chats)
                // slides when the order changes.
                let shown = self.display("projects", store.projects.iter().map(|p| p.id.clone()).collect());
                let mut projects: Vec<_> = store.projects.iter().collect();
                projects.sort_by_key(|pr| shown.iter().position(|id| *id == pr.id).unwrap_or(usize::MAX));
                let dragging = self.preview.as_ref().map(|p| p.dragged.clone());
                let mut blocks: Vec<(String, AnyElement)> = Vec::new();
                for project in projects {
                    let mut block: Vec<AnyElement> = Vec::new();
                    let chats: Vec<&Chat> = store
                        .chats
                        .chats
                        .iter()
                        .filter(|c| c.project_id.as_deref() == Some(&project.id) && c.parent_id.is_none())
                        .collect();
                    let waiting = chats
                        .iter()
                        .filter(|c| statuses.get(&c.id).is_some_and(|s| s.state == ChatStatusState::Waiting))
                        .count();
                    let running = chats
                        .iter()
                        .filter(|c| statuses.get(&c.id).is_some_and(|s| s.state == ChatStatusState::Running))
                        .count();
                    let open_here = matches!(&self.route, Route::Chat { id, .. } if chats.iter().any(|c| &c.id == id))
                        || self.route
                            == (Route::Home {
                                project_id: Some(project.id.clone()),
                            });
                    let expanded = open_here || Prefs::get(cx).expanded_projects.contains(&project.id);
                    let trailing: AnyElement = match (waiting, running) {
                        (w, _) if w > 0 => div()
                            .type_size(Step::Small)
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(p.warning)
                            .child(w.to_string())
                            .into_any_element(),
                        (_, r) if r > 0 => WorkingRing::new(SharedString::from(format!("project-ring-{}", project.id)))
                            .size(icon::XS)
                            .into_any_element(),
                        _ => div()
                            .type_size(Step::Small)
                            .text_color(p.text_dim)
                            .child(chats.len().to_string())
                            .into_any_element(),
                    };
                    let (toggle, new_in) = (project.id.clone(), project.id.clone());
                    let menu = Self::project_menu(&cx.entity(), project.id.clone(), project.name.clone());
                    let more = more_button(
                        format!("project-more-{}", project.id),
                        project.name.clone(),
                        menu.clone(),
                    );
                    let turn = project_turns.get(&project.id).copied().unwrap_or(px(0.));
                    let project_id = format!("project-{}", project.id);
                    let project_row = self.tree_row(project_id.clone(), cx);
                    let reorder = self.reorder_of(
                        "projects",
                        &project.id,
                        project.name.clone(),
                        DragMark::Icon(IconName::Folder),
                        cx,
                    );
                    if projects_open {
                        list_items.push(self.project_item(
                            &project.id,
                            project.name.clone(),
                            expanded,
                            reorder.clone(),
                            cx,
                        ));
                    }
                    block.push(
                        NavRow::new(SharedString::from(project_id.clone()), project.name.clone())
                            .leading(
                                icon(IconName::ChevronDown, icon::MD)
                                    .text_color(p.text_muted)
                                    .rotate(radians(f32::from(turn).to_radians())),
                            )
                            .expanded(expanded)
                            .active(
                                self.route
                                    == (Route::Home {
                                        project_id: Some(project.id.clone()),
                                    }),
                            )
                            .trailing(trailing)
                            .menu(menu)
                            .tree(&project_row, 2)
                            .reorder(reorder)
                            .lifted(dragging.as_deref() == Some(project.id.as_str()))
                            .on_hover_trailing(
                                div()
                                    .flex()
                                    .items_center()
                                    .child(
                                        Button::icon_only(
                                            SharedString::from(format!("new-in-{}", project.id)),
                                            IconName::Plus,
                                            t!("nav.newChatIn", name = project.name).into_owned(),
                                        )
                                        .size(Size::Xs)
                                        .tab_stop(false)
                                        .on_click(cx.listener(
                                            move |this, _, _, cx| {
                                                this.go(
                                                    Route::Home {
                                                        project_id: Some(new_in.clone()),
                                                    },
                                                    cx,
                                                )
                                            },
                                        )),
                                    )
                                    .child(more),
                            )
                            .on_click(cx.listener(move |this, _, _, cx| this.toggle_project(&toggle, cx)))
                            .into_any_element(),
                    );
                    {
                        // An empty project shows nothing under it (its + starts a chat).
                        let under = Under {
                            parent: ElementId::from(project_id),
                            level: 3,
                            listed: projects_open && expanded,
                        };
                        let (rows, items) = self.group_rows(
                            &project.id,
                            ordered(chats, &statuses),
                            &Lists {
                                store,
                                statuses: &statuses,
                            },
                            under,
                            window,
                            cx,
                        );
                        list_items.extend(items);
                        let key = format!("project:{}", project.id);
                        let view = cx.entity().downgrade();
                        let height = heights.get(&key).copied().flatten();
                        let chats_list = self.flip.list(&project.id, rows, space::X0_5, reordering, {
                            let view = view.clone();
                            move |cx| {
                                let _ = view.update(cx, |_, cx| cx.notify());
                            }
                        });
                        block.push(
                            self.collapse
                                .wrap(&key, height, vec![chats_list.into_any_element()], move |cx| {
                                    let _ = view.update(cx, |_, cx| cx.notify());
                                }),
                        );
                    }
                    blocks.push((
                        project.id.clone(),
                        div()
                            .flex()
                            .flex_col()
                            .gap(px(space::X0_5))
                            .children(block)
                            .into_any_element(),
                    ));
                }
                let view = cx.entity().downgrade();
                list.push(
                    self.flip
                        .list("projects", blocks, space::X0_5, reordering, move |cx| {
                            let _ = view.update(cx, |_, cx| cx.notify());
                        })
                        .into_any_element(),
                );
            }
            {
                let view = cx.entity().downgrade();
                let height = heights.get("projects").copied().flatten();
                list.push(self.collapse.wrap("projects", height, section_rows, move |cx| {
                    let _ = view.update(cx, |_, cx| cx.notify());
                }));
            }
            // Chats outside any project.
            let loose: Vec<&Chat> = store
                .chats
                .chats
                .iter()
                .filter(|c| c.project_id.is_none() && c.parent_id.is_none())
                .collect();
            let loose_waiting = loose
                .iter()
                .filter(|c| statuses.get(&c.id).is_some_and(|s| s.state == ChatStatusState::Waiting))
                .count();
            let loose_open = !Prefs::get(cx).collapsed_sections.contains(LOOSE);
            let add = Button::icon_only("new-chat", IconName::Plus, t!("channel.new").into_owned())
                .size(Size::Xs)
                .tab_stop(false)
                .on_click(cx.listener(|this, _, window, cx| {
                    // Novo canal: the dialog asks for a name, a project and who takes part, then opens the channel.
                    let (store, view) = (this.store.clone(), cx.entity().downgrade());
                    let opened: super::channel_new::Opened = std::rc::Rc::new(move |id, _, cx| {
                        let _ = view.update(cx, |this, cx| this.go(Route::Chat { id, at: None }, cx));
                    });
                    super::channel_new::open(store, None, opened, window, cx);
                }))
                .into_any_element();
            list.push(self.section(
                LOOSE,
                (t!("nav.channels").into_owned(), loose_waiting),
                Some(add),
                loose_turn,
                cx,
            ));
            list_items.push(self.section_item(LOOSE, t!("nav.channels").into_owned(), loose_open, cx));
            let mut loose_rows: Vec<AnyElement> = Vec::new();
            {
                let list = &mut loose_rows;
                if loose.is_empty() {
                    list.push(
                        div()
                            .px(px(space::X2_5))
                            .py(px(space::X1_5))
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("nav.noChannels").into_owned())
                            .into_any_element(),
                    );
                }
                let under = Under {
                    parent: ElementId::from(format!("section-{LOOSE}")),
                    level: 2,
                    listed: loose_open,
                };
                let (rows, items) = self.group_rows(
                    LOOSE,
                    ordered(loose, &statuses),
                    &Lists {
                        store,
                        statuses: &statuses,
                    },
                    under,
                    window,
                    cx,
                );
                list_items.extend(items);
                let view = cx.entity().downgrade();
                list.push(
                    self.flip
                        .list(LOOSE, rows, space::X0_5, reordering, move |cx| {
                            let _ = view.update(cx, |_, cx| cx.notify());
                        })
                        .into_any_element(),
                );
            }
            let view = cx.entity().downgrade();
            let height = heights.get(LOOSE).copied().flatten();
            list.push(self.collapse.wrap(LOOSE, height, loose_rows, move |cx| {
                let _ = view.update(cx, |_, cx| cx.notify());
            }));
        }
        // The lists tree's cursor when no row has had focus: the open chat or project, else its first row.
        let lists_open = match &self.route {
            Route::Chat { id, .. } => Some(ElementId::from(format!("chat-{id}"))),
            Route::Home { project_id: Some(id) } => Some(ElementId::from(format!("project-{id}"))),
            _ => None,
        };
        let ids = |items: &[TreeItem]| items.iter().map(|item| item.id.clone()).collect::<Vec<ElementId>>();
        let stop_places = resolve_stop(&ids(&place_items), self.places_cursor.as_ref(), places_open.as_ref());
        let stop_lists = resolve_stop(&ids(&list_items), self.lists_cursor.as_ref(), lists_open.as_ref());
        self.set_stops(stop_places.as_ref(), stop_lists.as_ref());

        let fold = Button::icon_only(
            "fold",
            if folded {
                IconName::PanelLeftOpen
            } else {
                IconName::PanelLeftClose
            },
            if folded {
                t!("nav.showSidebar").into_owned()
            } else {
                t!("nav.hideSidebar").into_owned()
            },
        )
        .size(if folded { Size::Md } else { Size::Sm })
        .on_click(cx.listener(|this, _, _, cx| this.toggle_folded(cx)));
        // Open, the search is one icon beside the fold (the palette says the rest; ⌘K in its name).
        let search = Button::icon_only(
            "search",
            IconName::Search,
            format!(
                "{} ({})",
                t!("nav.searchOrGo"),
                if cfg!(target_os = "macos") { "⌘K" } else { "Ctrl K" }
            ),
        )
        .size(Size::Sm)
        .on_click(cx.listener(|_, _, _, cx| cx.emit(SidebarEvent::Palette)));
        let pause = crate::screens::sidebar_foot::pause_button(&self.store, Size::Sm, cx);

        // The places are one tree (the folded rail's search square leads it); the lists are the other. Each keeps one
        // Tab stop, and its rows take focus from the arrows.
        let places_list = {
            let view = cx.entity().downgrade();
            self.flip.list("places", places, space::X0_5, reordering, move |cx| {
                let _ = view.update(cx, |_, cx| cx.notify());
            })
        };
        let places_tree = NavTree::new(
            "sidebar-places",
            t!("nav.label").into_owned(),
            place_items,
            stop_places,
            Self::cursor_of(cx, false),
        )
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .children(rail_search)
        .child(places_list);
        let lists_tree = (!folded).then(|| {
            // More of the list past an edge fades out over that edge (24px), as the web's fade-top/bottom.
            let (offset, max) = (self.list_scroll.offset().y, self.list_scroll.max_offset().y);
            let (above, below) = (offset < px(-0.5), max + offset > px(0.5));
            let fade = |top: bool| {
                div()
                    .absolute()
                    .left_0()
                    .right_0()
                    .h(px(space::X6))
                    .map(|d| if top { d.top_0() } else { d.bottom_0() })
                    .bg(linear_gradient(
                        if top { 180. } else { 0. },
                        linear_color_stop(theme::frame(p), 0.),
                        linear_color_stop(motion::fade(theme::frame(p), 0.), 1.),
                    ))
            };
            NavTree::new(
                "sidebar-lists",
                t!("nav.listsLabel").into_owned(),
                list_items,
                stop_lists,
                Self::cursor_of(cx, true),
            )
            .relative()
            .flex_1()
            .min_h_0()
            .flex()
            .flex_col()
            .child(
                div()
                    .id("sidebar-list")
                    // The same side room as ui/collapse, so the rows' drag grips aren't clipped by the scroll.
                    .mx(px(-crate::ui::collapse::GUTTER))
                    .px(px(crate::ui::collapse::GUTTER))
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .track_scroll(&self.list_scroll)
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .children(list),
            )
            .when(above, |c| c.child(fade(true)))
            .when(below, |c| c.child(fade(false)))
        });

        div()
            .w(width)
            .flex_none()
            .h_full()
            .flex()
            .flex_col()
            .gap(px(if folded { space::X2 } else { space::X4 }))
            .py(px(space::X2))
            .px(px(if folded {
                (RAIL_WIDTH - RAIL_ITEM) / 2.
            } else {
                space::X3
            }))
            .pt(px(crate::ui::header::TOP + space::X3)) // clears the traffic lights with room to breathe (owner, 2026-11-25)
            .bg(theme::frame(p))
            .text_color(p.text_secondary)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2_5))
                    .h(px(crate::ui::header::ROW)) // the head row, level with the screen's title
                    .when(folded, |h| h.justify_center())
                    .when(!folded, |h| h.pl(px(space::X2_5))) // the logo on the icons' column (row padding)
                    .when(!folded, |h| {
                        h.child(
                            svg()
                                .path(crate::assets::LOGO)
                                .size(px(crate::ui::header::LOGO))
                                .text_color(p.text),
                        )
                        .child(
                            div()
                                .flex_1()
                                .type_step(Step::Lead)
                                .text_color(p.text)
                                .child(t!("app.name").into_owned()),
                        )
                        .child(search)
                        .child(pause)
                    })
                    .child(fold),
            )
            .child(places_tree)
            .when_some(lists_tree, |c, tree| c.child(tree))
            // The update, under the chats (ui/update_card.rs): nothing while there is none, and none folded (the rail's mark).
            .when_some(
                (!folded).then(|| crate::ui::update_card::card(window, cx)).flatten(),
                |c, card| c.child(card),
            )
            .when(folded, |c| c.items_center().child(div().flex_1())) // folded: one centred column, the foot at the bottom
            .child(self.foot(folded, place_switch, window, cx))
    }
}

/// How a group's rows hang in the lists tree: under which folder, at what level, and whether the group is open (a
/// closed group's rows are drawn, so they keep their place, but aren't reachable).
#[derive(Clone)]
pub(super) struct Under {
    pub parent: ElementId,
    pub level: usize,
    pub listed: bool,
}

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc, time::Duration};

    use gpui_kit::{
        AppContext as _, Bounds, ElementId, Entity, TestAppContext, Window, WindowBounds, WindowHandle, WindowOptions,
        base::Root, point, px, size, test::TestWindowExt,
    };
    use serde_json::json;

    use super::{Sidebar, SidebarEvent, due, offline_hint};
    use crate::{
        net::{http::Credential, http::Http, rpc::Rpc},
        route::Route,
        shell::servers::Servers,
        state::{prefs::Prefs, store::Store},
        ui::layout,
    };

    /// Nothing listens on the discard port: the store's reads fail at once.
    const NO_ENGINE: &str = "http://127.0.0.1:9";

    /// The places, in their default order.
    fn place_ids() -> [&'static str; 7] {
        super::PLACES.map(|p| p.id)
    }

    /// The globals the sidebar reads, as the app has them (with this computer as the place).
    fn globals(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        cx.update(|cx| {
            gpui_kit::init(cx);
            cx.set_global(Prefs::default());
            cx.set_global(Servers::default());
            crate::theme::install(cx);
            crate::app::install_test_shell(cx);
        });
    }

    /// A project as the engine lists it.
    fn project(id: &str, name: &str) -> serde_json::Value {
        json!({
            "id": id, "name": name, "brief": "", "path": null, "agentIds": [], "teamIds": [],
            "sharedBrowser": false, "createdAt": 1
        })
    }

    /// A chat as the engine lists it: in a project, or loose.
    fn chat(id: &str, title: &str, project: Option<&str>) -> serde_json::Value {
        json!({
            "id": id, "title": title, "createdAt": 1, "position": null, "lastAt": null, "parentId": null,
            "projectId": project, "agentIds": [], "model": "claude-cli/sonnet", "accountId": null, "effort": null,
            "access": null, "agentWorktrees": {}, "learnedUntil": 0, "preview": null,
            "resumeAt": null, "summary": "", "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "worktree": null
        })
    }

    struct Open {
        window: WindowHandle<Root>,
        sidebar: Entity<Sidebar>,
    }

    /// A window with the sidebar over a store that holds these projects and chats (no engine behind it).
    fn open(cx: &mut TestAppContext, projects: Vec<serde_json::Value>, chats: Vec<serde_json::Value>) -> Open {
        globals(cx);
        let (window, sidebar) = cx.update(|cx| {
            let credential = Credential::secret("test".to_string());
            let http = Http::new(NO_ENGINE, credential.clone());
            let rpc = Rpc::connect(NO_ENGINE, credential);
            let store = cx.new(|cx| Store::new(http, rpc, cx));
            store.update(cx, |s, cx| {
                s.projects = serde_json::from_value(serde_json::Value::Array(projects)).expect("the projects");
                s.chats.chats = serde_json::from_value(serde_json::Value::Array(chats)).expect("the chats");
                cx.notify();
            });
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Default::default(),
                    // Wider than the narrow window the sidebar folds at (900px), so the open sidebar draws.
                    size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
                })),
                ..Default::default()
            };
            let (window, sidebar) =
                gpui_kit::open_window(options, cx, move |_, cx| cx.new(|cx| Sidebar::new(store.clone(), cx)))
                    .expect("the sidebar's window opens");
            (window, sidebar)
        });
        Open {
            window: window.downcast::<Root>().expect("the window's root"),
            sidebar,
        }
    }

    /// Draws a frame, once the motion has settled, and reads the window.
    fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
        cx.executor().advance_clock(Duration::from_secs(1));
        cx.run_until_parked();
        cx.update_window(window.into(), move |_, window, cx| {
            window.render_frame(cx);
            read(window)
        })
        .expect("the test window is open")
    }

    /// Presses a key (or a key chord) in the window.
    fn press(cx: &mut TestAppContext, window: WindowHandle<Root>, key: &str) {
        let key = key.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.press(&key, cx))
            .expect("the test window is open");
    }

    /// Types text: one key per character, each with its text.
    fn type_text(cx: &mut TestAppContext, window: WindowHandle<Root>, text: &str) {
        let text = text.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.input(&text, cx))
            .expect("the test window is open");
    }

    /// A click on a row: it takes focus (as a press does) and then does what the row does.
    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the test window is open");
    }

    /// The row of `ids` that holds keyboard focus, if one does.
    fn focused_row(cx: &mut TestAppContext, window: WindowHandle<Root>, ids: &[&str]) -> Option<String> {
        let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
        frame(cx, window, move |window| {
            let mut focused = None;
            for id in &ids {
                if window.try_find(id.clone()).and_then(|row| row.focused()) == Some(true) {
                    focused = Some(id.clone());
                }
            }
            focused
        })
    }

    /// The routes the sidebar asks to open, in order.
    fn routes(cx: &mut TestAppContext, sidebar: &Entity<Sidebar>) -> Rc<RefCell<Vec<Route>>> {
        let routes = Rc::new(RefCell::new(Vec::new()));
        let seen = routes.clone();
        cx.update(|cx| {
            cx.subscribe(sidebar, move |_, event: &SidebarEvent, _| {
                if let SidebarEvent::Navigate(route) = event {
                    seen.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        routes
    }

    /// The lists tree's rows, in order, with Atlas open: its section, its project, its chat, the loose section and chat.
    const LISTS: [&str; 5] = ["section-projects", "project-p1", "chat-c2", "section-chats", "chat-c1"];

    /// A window with Atlas (open, holding Beta) and a loose chat, Alpha.
    fn atlas(cx: &mut TestAppContext) -> Open {
        let open = open(
            cx,
            vec![project("p1", "Atlas")],
            vec![chat("c1", "Alpha", None), chat("c2", "Beta", Some("p1"))],
        );
        cx.update(|cx| {
            Prefs::update(cx, |p| {
                p.expanded_projects.insert("p1".into());
            })
        });
        open
    }

    #[gpui_kit::test]
    async fn the_picker_offers_forget_for_a_server_and_install_on_this_computer(cx: &mut TestAppContext) {
        let open = open(cx, vec![], vec![]);
        let model: crate::net::types::ModelInfo = serde_json::from_value(json!({
            "id": "claude-cli/sonnet", "provider": "claude-cli", "kind": "subscription", "available": true,
            "hint": "", "name": null, "note": null
        }))
        .expect("a model");
        let sidebar = open.sidebar.clone();
        let labels = cx.update(|cx| {
            Servers::update(cx, |s| s.add("https://team.example.com"));
            sidebar.update(cx, |s, cx| {
                s.store.update(cx, |st, _| st.models = vec![model.clone()]);
            });
            let items = sidebar.update(cx, |s, cx| s.place_items(crate::theme::current(), cx));
            crate::ui::menu::labels(&items())
        });
        let forget = rust_i18n::t!("servers.forget").into_owned();
        assert!(
            labels
                .iter()
                .any(|(l, s)| l.contains("team.example.com") && s.as_deref() == Some(forget.as_str())),
            "a server row carries Forget: {labels:?}"
        );
        assert!(
            labels.iter().any(|(l, _)| *l == rust_i18n::t!("servers.install")),
            "this computer is offered the Installer: {labels:?}"
        );
    }

    #[gpui_kit::test]
    async fn the_arrows_move_focus_along_the_places_and_the_lists_and_home_and_end_jump_to_the_ends(
        cx: &mut TestAppContext,
    ) {
        let open = atlas(cx);
        let window = open.window;
        // The places: Down and Up move one place at a time; Up stops at the top, End and Home jump to the ends.
        click(cx, window, "nav-home");
        press(cx, window, "down");
        assert_eq!(focused_row(cx, window, &place_ids()), Some("nav-tasks".to_string()));
        press(cx, window, "end");
        assert_eq!(focused_row(cx, window, &place_ids()), Some("nav-memory".to_string()));
        press(cx, window, "home");
        assert_eq!(focused_row(cx, window, &place_ids()), Some("nav-home".to_string()));
        press(cx, window, "up");
        assert_eq!(
            focused_row(cx, window, &place_ids()),
            Some("nav-home".to_string()),
            "Up stops at the top"
        );
        let places = open.sidebar.read_with(cx, |s, _| s.places_cursor.clone());
        assert_eq!(
            places,
            Some(ElementId::from("nav-home")),
            "the places' cursor follows focus"
        );

        // The lists: from a loose chat, Up walks back through its section, the open project's chat and the project.
        let ids = LISTS;
        click(cx, window, "chat-c1");
        press(cx, window, "up");
        assert_eq!(focused_row(cx, window, &ids), Some("section-chats".to_string()));
        press(cx, window, "up");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("chat-c2".to_string()),
            "a chat of the open project"
        );
        press(cx, window, "home");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("section-projects".to_string()),
            "Home is the first row"
        );
        press(cx, window, "down");
        assert_eq!(focused_row(cx, window, &ids), Some("project-p1".to_string()));
        press(cx, window, "end");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("chat-c1".to_string()),
            "End is the last row"
        );
        let lists_cursor = open.sidebar.read_with(cx, |s, _| s.lists_cursor.clone());
        assert_eq!(
            lists_cursor,
            Some(ElementId::from("chat-c1")),
            "the lists' cursor follows focus"
        );
    }

    #[gpui_kit::test]
    async fn right_and_left_fold_a_folder_and_its_hidden_rows_are_out_of_reach(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        let ids = LISTS;
        click(cx, window, "chat-c1");
        press(cx, window, "up");
        press(cx, window, "up");
        press(cx, window, "up");
        press(cx, window, "up");
        assert_eq!(focused_row(cx, window, &ids), Some("section-projects".to_string()));
        // Left closes the open project; its chat leaves the tree, so Down goes straight to the loose section.
        press(cx, window, "right");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("project-p1".to_string()),
            "Right on an open folder goes to its child"
        );
        press(cx, window, "left");
        let open_now = cx.update(|cx| Prefs::get(cx).expanded_projects.contains("p1"));
        assert!(!open_now, "Left closes the open project");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("project-p1".to_string()),
            "focus stays on the folder"
        );
        press(cx, window, "down");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("section-chats".to_string()),
            "a hidden chat is skipped"
        );
        press(cx, window, "up");
        press(cx, window, "right");
        let open_now = cx.update(|cx| Prefs::get(cx).expanded_projects.contains("p1"));
        assert!(open_now, "Right opens the closed project");
        // The loose section folds the same way: Left closes it, and its chat is then out of reach.
        click(cx, window, "chat-c1");
        press(cx, window, "up");
        press(cx, window, "left");
        let chats_closed = cx.update(|cx| Prefs::get(cx).collapsed_sections.contains("chats"));
        assert!(chats_closed, "Left closes the Chats section");
        assert_eq!(focused_row(cx, window, &ids), Some("section-chats".to_string()));
        press(cx, window, "right");
        let chats_closed = cx.update(|cx| Prefs::get(cx).collapsed_sections.contains("chats"));
        assert!(!chats_closed, "Right opens the Chats section");
    }

    #[gpui_kit::test]
    async fn enter_opens_the_focused_row(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        let routes = routes(cx, &open.sidebar);
        click(cx, window, "nav-home");
        press(cx, window, "down");
        press(cx, window, "down");
        press(cx, window, "down");
        press(cx, window, "down");
        assert_eq!(focused_row(cx, window, &place_ids()), Some("nav-agents".to_string()));
        let before = routes.borrow().len();
        press(cx, window, "enter");
        assert_eq!(routes.borrow().len(), before + 1, "Enter opens the row once");
        assert_eq!(routes.borrow().last(), Some(&Route::Agents));
    }

    #[gpui_kit::test]
    async fn typing_jumps_to_the_label_that_starts_with_it(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        click(cx, window, "nav-home");
        type_text(cx, window, "m");
        assert_eq!(
            focused_row(cx, window, &place_ids()),
            Some("nav-memory".to_string()),
            "M jumps to Memory"
        );
        // In the lists, a letter skips the rows before the first label that starts with it.
        let ids = LISTS;
        click(cx, window, "chat-c1");
        press(cx, window, "home");
        assert_eq!(focused_row(cx, window, &ids), Some("section-projects".to_string()));
        type_text(cx, window, "b");
        assert_eq!(
            focused_row(cx, window, &ids),
            Some("chat-c2".to_string()),
            "B jumps to Beta"
        );
    }

    /// The folded rail names each place and the search square by a tooltip (its name): the open sidebar shows the names
    /// in its rows, so it wraps nothing in a tooltip.
    #[gpui_kit::test]
    async fn the_folded_rail_names_each_place_and_the_search_square_in_a_tooltip(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        let tips = |cx: &mut TestAppContext| {
            frame(cx, window, |w| {
                (
                    w.try_find("nav-home-tip".to_string()).is_some(),
                    w.try_find("search-rail-tip".to_string()).is_some(),
                )
            })
        };
        assert_eq!(tips(cx), (false, false), "the open sidebar has no rail tooltips");
        cx.update(|cx| Prefs::update(cx, |p| p.sidebar_folded = true));
        assert_eq!(
            tips(cx),
            (true, true),
            "the folded rail names Home and the search square"
        );
    }

    #[gpui_kit::test]
    async fn the_menu_key_and_shift_f10_open_the_row_menu(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        click(cx, window, "chat-c1");
        press(cx, window, "menu");
        assert!(
            frame(cx, window, |w| w.try_find("chat-c1-surface").is_some()),
            "the Menu key opens the row's menu"
        );
        // The menu holds focus (its row reports it, as the menu hangs from the row), so the tree's arrows don't move it:
        // Up would go to the chat above, and does not.
        press(cx, window, "up");
        assert_eq!(
            focused_row(cx, window, &["chat-c2"]),
            None,
            "the menu keeps the keys it is given: Up doesn't leave it"
        );
        press(cx, window, "escape");
        assert!(
            !frame(cx, window, |w| w.try_find("chat-c1-surface").is_some()),
            "Escape closes it"
        );
        let back = frame(cx, window, |w| w.try_find("chat-c1").and_then(|row| row.focused()));
        assert_eq!(
            back,
            Some(true),
            "Escape gives focus back to the row the menu opened from"
        );
        press(cx, window, "shift-f10");
        assert!(
            frame(cx, window, |w| w.try_find("chat-c1-surface").is_some()),
            "Shift+F10 opens the same menu"
        );
    }

    /// The places after the Pending row moves below Agents: what a drag over Agents' lower half and a drop make, and
    /// what Alt+Down on Pending makes too.
    const MOVED: [&str; 7] = [
        "nav-home",
        "nav-tasks",
        "nav-agenda",
        "nav-agents",
        "nav-inbox",
        "nav-routines",
        "nav-memory",
    ];

    #[gpui_kit::test]
    async fn alt_down_reorders_a_row_as_a_drag_over_the_row_below_and_a_drop_does(cx: &mut TestAppContext) {
        let open = open(cx, vec![], vec![]);
        click(cx, open.window, "nav-inbox");
        press(cx, open.window, "alt-down");
        let order = cx.update(|cx| Prefs::get(cx).places.clone());
        assert_eq!(
            order, MOVED,
            "the keyboard moves the row below its neighbour, as a drop does"
        );
        // The focus stays on the row that moved.
        assert_eq!(
            focused_row(cx, open.window, &place_ids()),
            Some("nav-inbox".to_string())
        );
    }

    #[gpui_kit::test]
    async fn a_drag_over_the_lower_half_of_a_row_reorders_it_the_same_way(cx: &mut TestAppContext) {
        let open = open(cx, vec![], vec![]);
        let window = open.window;
        let (from, to) = frame(cx, window, |w| {
            let inbox = w.find("nav-inbox").bounds();
            let agents = w.find("nav-agents").bounds();
            (
                inbox.center(),
                point(agents.center().x, agents.center().y + agents.size.height / 4.),
            )
        });
        cx.update_window(window.into(), move |_, window, cx| window.drag(from, to, cx))
            .expect("the test window is open");
        let order = cx.update(|cx| Prefs::get(cx).places.clone());
        assert_eq!(
            order, MOVED,
            "a drag over the lower half of Agents moves Pending below it"
        );
    }

    #[gpui_kit::test]
    async fn tab_leaves_the_places_for_the_lists_stop_and_shift_tab_returns_to_the_cursor(cx: &mut TestAppContext) {
        let open = atlas(cx);
        let window = open.window;
        // Each tree is one Tab stop, its cursor row. From the places' cursor, Tab enters the lists at their stop (the
        // first row, as no row there is open), and Shift+Tab comes back to the places' cursor.
        click(cx, window, "nav-agents");
        press(cx, window, "down");
        assert_eq!(focused_row(cx, window, &place_ids()), Some("nav-routines".to_string()));
        press(cx, window, "tab");
        assert_eq!(
            focused_row(cx, window, &LISTS),
            Some("section-projects".to_string()),
            "Tab enters the lists' stop"
        );
        press(cx, window, "shift-tab");
        assert_eq!(
            focused_row(cx, window, &place_ids()),
            Some("nav-routines".to_string()),
            "Shift+Tab returns to the places' cursor"
        );
    }

    #[test]
    fn every_place_is_marked_open_on_its_own_screen() {
        for place in super::PLACES {
            assert_eq!(super::place_of(&place.route), Some(place.id));
            assert_eq!(super::place_look(place.id).1, place.icon);
        }
        assert_eq!(
            super::place_of(&Route::Builder { project_id: None }),
            Some("nav-agents"),
            "building stays on Agents"
        );
    }

    #[test]
    fn the_servers_are_asked_when_the_picker_is_pressed_or_half_a_minute_has_passed() {
        assert!(due(None, false), "never asked");
        assert!(!due(Some(Duration::from_secs(1)), false), "asked a second ago");
        assert!(due(Some(Duration::from_secs(1)), true), "pressed: asked again at once");
        assert!(due(Some(Duration::from_secs(31)), false), "asked half a minute ago");
    }

    #[test]
    fn an_unreachable_server_says_when_it_was_last_seen() {
        assert_eq!(offline_hint(None), rust_i18n::t!("servers.offline").into_owned());
        assert_ne!(
            offline_hint(Some(0.)),
            offline_hint(None),
            "a last-seen time replaces the plain line"
        );
    }
}
