// Settings' search (owner, 2026-11-17): the field at the top of the side nav finds a setting by its title or its
// description, in the person's language. The index is `SPOTS`: each setting by the same i18n keys its row draws with
// (so it is always in the language shown), plus every section's name and every provider (a provider opens its page).
// Matching and ranking are zorel-model `search::rank` (case and accents folded, a title above a description, a word's
// start above its middle). The ⌘K palette reads the same `find`.
//
// Staying in step with the page: the rows draw through `setting_row`, and the groups' titles through `titled`; both
// pass their title to `mark`, which washes and scrolls to the one a search opened. Tests: every key resolves
// (`every_key_is_in_the_catalog`), and every `always` spot's anchor is drawn on its section
// (`every_always_anchor_is_drawn_on_its_section`), so a renamed or moved row fails a test instead of drifting.
use std::{
    cell::{Cell, RefCell},
    cmp::Reverse,
    ops::Range,
    rc::Rc,
};

use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::search;

use super::{Section, Settings, providers};
use crate::{
    theme::tokens,
    ui::{
        motion, space,
        type_scale::{Step, TypeStep},
    },
};

/// One setting the page draws: its section, its title's and hint's keys (`""`: none), and the title on the page a
/// search scrolls to (its own, or its group's when the row shows only in some states). `always`: drawn whatever the
/// engine answered, so the UI test finds the anchor on its section.
struct Spot {
    section: Section,
    title: &'static str,
    hint: &'static str,
    anchor: &'static str,
    #[cfg_attr(not(test), allow(dead_code))]
    always: bool,
}

/// A spot scrolled to by its own title.
const fn own(section: Section, title: &'static str, hint: &'static str, always: bool) -> Spot {
    Spot {
        section,
        title,
        hint,
        anchor: title,
        always,
    }
}

/// A spot scrolled to by its group's title (the row itself shows only in some states).
const fn under(section: Section, title: &'static str, hint: &'static str, anchor: &'static str) -> Spot {
    Spot {
        section,
        title,
        hint,
        anchor,
        always: false,
    }
}

use Section::*;

const SPOTS: &[Spot] = &[
    // General
    own(General, "agentsLimit.title", "", true),
    own(
        General,
        "agentsLimit.atOnce",
        "settings.general.agents.atOnceHint",
        true,
    ),
    own(General, "agentsLimit.perChat", "agentsLimit.perChatHint", true),
    own(General, "failover.title", "failover.globalIntro", true),
    own(General, "settings.modelsTitle", "settings.memoryHint", true),
    under(
        General,
        "settings.memoryModel",
        "settings.memoryModelAuto",
        "settings.modelsTitle",
    ),
    own(General, "settings.general.language.group", "", true),
    own(
        General,
        "settings.general.language.title",
        "settings.general.language.hint",
        true,
    ),
    own(General, "notify.group", "", true),
    own(
        General,
        "settings.general.notify.attention",
        "settings.general.notify.attentionHint",
        true,
    ),
    own(
        General,
        "settings.general.notify.sound",
        "settings.general.notify.soundHint",
        true,
    ),
    own(General, "day.title", "day.hint", false),
    own(General, "day.zone", "", false),
    own(General, "day.start", "", false),
    own(General, "day.quiet", "day.quietHint", false),
    own(General, "servers.title", "", true),
    own(General, "servers.install", "servers.installHint", true),
    own(General, "settings.general.startup.group", "", true),
    own(
        General,
        "settings.general.startup.login",
        "appearance.openAtLoginHint",
        true,
    ),
    own(
        General,
        "settings.general.startup.awake",
        "settings.general.startup.awakeHint",
        true,
    ),
    own(General, "settings.general.updates.group", "", true),
    Spot {
        section: General,
        title: "settings.general.updates.check",
        hint: "appearance.versionHint",
        anchor: "settings.general.updates.group",
        always: true,
    },
    // Team (a team server's only)
    own(Team, "people.members", "", false),
    under(Team, "people.invite", "people.inviteHint", "people.invites"),
    own(Team, "people.invites", "", false),
    own(Team, "people.devices", "", false),
    under(Team, "people.another", "people.anotherHint", "people.devices"),
    // Phone
    own(Phone, "phone.connect", "phone.intro", true),
    own(Phone, "phone.devices", "", false),
    // Connectors
    own(Connectors, "settings.customConnectors", "", false),
    // Skills
    own(Skills, "skills.native", "skills.nativeHint", true),
    own(Skills, "settings.zorelSkills", "", false),
    own(Skills, "settings.fileSkills", "", false),
    // Processes
    own(Processes, "workspaces.engines", "workspaces.enginesHint", false),
    // Storage
    own(Storage, "storage.projects", "", false),
    own(Storage, "storage.largestChats", "", false),
    own(Storage, "storage.cleanUp", "", false),
    own(
        Storage,
        "storage.cleanups.backups",
        "storage.cleanups.backupsHint",
        false,
    ),
    own(
        Storage,
        "storage.cleanups.orphans",
        "storage.cleanups.orphansHint",
        false,
    ),
    own(Storage, "storage.move.title", "", false),
    own(Storage, "storage.move.export", "storage.move.exportHint", false),
    own(Storage, "storage.move.import", "storage.move.importHint", false),
];

/// A setting `find` found: where it is (its section, the title to scroll to, a provider's page) and where the typed
/// text sits in its title and hint.
#[derive(Clone, Debug)]
pub struct Found {
    pub section: Section,
    pub title: String,
    pub hint: String,
    pub in_title: Option<Range<usize>>,
    pub in_hint: Option<Range<usize>>,
    pub rank: u8,
    /// The title drawn on the page to scroll to (None: the section's top).
    pub anchor: Option<String>,
    /// A provider's page to open.
    pub provider: Option<&'static str>,
}

/// A section's name, as the nav shows it.
pub(crate) fn section_name(section: Section) -> String {
    section.label()
}

/// What `query` finds (nothing when nothing is typed): grouped by section, the section with the best match first, the
/// best first in each. `team`: the Team section is there (a team server's only).
pub fn find(query: &str, team: bool) -> Vec<Found> {
    let mut found = Vec::new();
    let mut add = |section: Section, title: String, hint: String, anchor: Option<String>, provider| {
        if section == Section::Team && !team {
            return;
        }
        if let Some(m) = search::rank(&title, &hint, query) {
            found.push(Found {
                section,
                title,
                hint,
                in_title: m.in_title,
                in_hint: m.in_hint,
                rank: m.rank,
                anchor,
                provider,
            });
        }
    };
    for section in Section::ALL {
        add(section, section_name(section), String::new(), None, None);
    }
    for s in SPOTS {
        let hint = if s.hint.is_empty() {
            String::new()
        } else {
            t!(s.hint).into_owned()
        };
        add(
            s.section,
            t!(s.title).into_owned(),
            hint,
            Some(t!(s.anchor).into_owned()),
            None,
        );
    }
    for id in providers::provider_ids() {
        let name = t!(format!("providers.names.{id}")).into_owned();
        add(Section::Providers, name, String::new(), None, Some(id));
    }
    let order = |s: Section| Section::ALL.iter().position(|x| *x == s).unwrap_or(0);
    let mut best = [0u8; Section::ALL.len()];
    for f in &found {
        best[order(f.section)] = best[order(f.section)].max(f.rank);
    }
    // Stable: equal ranks keep the page's order.
    found.sort_by_key(|f| (Reverse(best[order(f.section)]), order(f.section), Reverse(f.rank)));
    found
}

/// How many results each section has (the nav's count while searching).
pub fn count(found: &[Found], section: Section) -> usize {
    found.iter().filter(|f| f.section == section).count()
}

/// The row a search opened: washed for `motion::FLASH_MS` and scrolled to once.
struct Target {
    anchor: String,
    wash: Rgba,
    still: bool,
    key: usize,
    scroll: ScrollHandle,
    pending: Rc<Cell<bool>>,
}

thread_local! {
    static TARGET: RefCell<Option<Target>> = const { RefCell::new(None) };
    static KEY: Cell<usize> = const { Cell::new(0) };
}

/// Marks the row titled `anchor` (on the next draw: scrolled into `scroll`, washed in `wash`, still under reduced motion).
pub(super) fn show(anchor: String, scroll: ScrollHandle, wash: Rgba, still: bool) {
    let key = KEY.with(|k| {
        k.set(k.get() + 1);
        k.get()
    });
    TARGET.with(|t| {
        *t.borrow_mut() = Some(Target {
            anchor,
            wash,
            still,
            key,
            scroll,
            pending: Rc::new(Cell::new(true)),
        })
    });
}

/// The wash's time is up.
pub(super) fn clear() {
    TARGET.with(|t| *t.borrow_mut() = None);
}

/// A row (or a group's head) titled `title`: as it is, or, when a search opened it, washed and brought into view.
pub(super) fn mark(title: &str, row: AnyElement) -> AnyElement {
    #[cfg(test)]
    SEEN.with(|s| s.borrow_mut().push(title.to_string()));
    TARGET.with(|t| {
        let t = t.borrow();
        let Some(t) = t.as_ref().filter(|t| t.anchor == title) else {
            return row;
        };
        let (pending, scroll) = (t.pending.clone(), t.scroll.clone());
        let wash = div().absolute().inset_0().rounded(px(tokens::RADIUS_ROW)).bg(t.wash);
        // Where the row was drawn: the next frame scrolls it under the top of the page (once).
        let at = canvas(
            move |bounds, window, cx| {
                if pending.replace(false) {
                    // After this draw (the scroll is the page's own state, not touched while it lays out).
                    let handle = window.window_handle();
                    cx.defer(move |cx| {
                        bring(&scroll, bounds);
                        let _ = handle.update(cx, |_, window, _| window.refresh());
                    });
                }
            },
            |_, _, _, _| {},
        )
        .absolute()
        .size_full();
        div()
            .id("settings-found-row")
            .test_support()
            .relative()
            .child(motion::fade_out(
                wash,
                ("settings-found-wash", t.key),
                motion::FLASH_MS,
                t.still,
            ))
            .child(at)
            .child(row)
            .into_any_element()
    })
}

/// Scrolls `scroll` so `row` sits a step under its top (as far as the page goes).
fn bring(scroll: &ScrollHandle, row: Bounds<Pixels>) {
    let offset = scroll.offset();
    let mut y = offset.y - (row.top() - scroll.bounds().top()) + px(space::X6);
    let floor = -scroll.max_offset().y;
    if y < floor {
        y = floor;
    }
    if y > Pixels::ZERO {
        y = Pixels::ZERO;
    }
    scroll.set_offset(point(offset.x, y));
}

impl Settings {
    /// What is typed in the nav's search.
    pub(super) fn query(&self, cx: &App) -> String {
        self.find
            .as_ref()
            .map(|f| f.read(cx).value().trim().to_string())
            .unwrap_or_default()
    }

    /// What the nav's search finds (the Team section only on a team server).
    pub(super) fn found(&self, cx: &App) -> Vec<Found> {
        let team = self.store.read(cx).http.credential.device.is_some();
        find(&self.query(cx), team)
    }

    /// ⌘F while Settings is open: the caret in the search.
    pub fn focus_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let field = self.find_field(window, cx);
        field.update(cx, |f, cx| f.focus(window, cx));
    }

    /// Opens what a search found: its section (a provider's page), and its row scrolled into view and washed.
    pub fn reveal(
        &mut self,
        section: Section,
        provider: Option<&'static str>,
        anchor: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.open(section, provider.map(str::to_string), None, cx);
        let Some(anchor) = anchor else {
            clear();
            self.flash = None;
            return;
        };
        show(
            anchor,
            self.scroll.clone(),
            crate::theme::palette(window).accent_faint,
            cx.reduce_motion(),
        );
        // A row drawn by a view of its own (Your day) reads the mark on its next draw too.
        window.refresh();
        self.flash = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(motion::ms(motion::FLASH_MS)).await;
            clear();
            let _ = this.update(cx, |_, cx| cx.notify());
            cx.update(|cx| cx.refresh_windows());
        }));
    }

    /// The field, made on the first draw: Enter opens the lit result.
    fn find_field(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<InputState> {
        if let Some(field) = self.find.clone() {
            return field;
        }
        let field = cx.new(|cx| InputState::new(window, cx).placeholder(t!("settings.find.placeholder").into_owned()));
        cx.subscribe_in(&field, window, |this, _, e: &InputEvent, window, cx| match e {
            InputEvent::Change => {
                this.found_at = 0;
                cx.notify();
            }
            InputEvent::PressEnter { .. } => this.open_found(this.found_at, window, cx),
            _ => {}
        })
        .detach();
        self.find = Some(field.clone());
        field
    }

    /// Opens the result at `ix` and leaves the search.
    fn open_found(&mut self, ix: usize, window: &mut Window, cx: &mut Context<Self>) {
        let Some(f) = self.found(cx).into_iter().nth(ix) else {
            return;
        };
        self.clear_find(window, cx);
        self.reveal(f.section, f.provider, f.anchor, window, cx);
    }

    pub(super) fn clear_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(field) = &self.find {
            field.update(cx, |f, cx| f.set_value("", window, cx));
        }
        self.found_at = 0;
        cx.notify();
    }

    /// A key in the search: ↑/↓ light a result of `count`, Esc clears it; whether the key was the search's.
    pub(super) fn on_find_key(&mut self, key: &str, count: usize, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let down = match key {
            "down" => true,
            "up" => false,
            "escape" => {
                self.clear_find(window, cx);
                return true;
            }
            _ => return false,
        };
        if let Some(at) = search::step(Some(self.found_at), count, down) {
            self.found_at = at;
            cx.notify();
        }
        true
    }

    /// The search of the top bar: ↑/↓ light a result, Esc clears.
    pub fn top_search(settings: &Entity<Self>, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = crate::theme::palette(window);
        let (field, count) = settings.update(cx, |s, cx| (s.find_field(window, cx), s.found(cx).len()));
        let view = settings.downgrade();
        div()
            .id("settings-find")
            .w(px(crate::theme::tokens::TOP_SEARCH_W))
            .h(px(crate::theme::tokens::TOP_SEARCH_H))
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X2_5))
            .px(px(space::X3_5))
            .rounded_full()
            .bg(p.bg_control)
            .capture_key_down(move |e: &KeyDownEvent, window, cx| {
                let handled = view
                    .update(cx, |this, cx| {
                        this.on_find_key(e.keystroke.key.as_str(), count, window, cx)
                    })
                    .unwrap_or(false);
                if handled {
                    cx.stop_propagation();
                }
            })
            .child(
                crate::ui::icon::icon(gpui_kit::assets::IconName::Search, crate::ui::icon::MD).text_color(p.text_muted),
            )
            .child(div().flex_1().min_w_0().child(Input::new(&field).appearance(false)))
            .child(
                div()
                    .px(px(space::X1_5))
                    .rounded(px(crate::theme::tokens::RADIUS_TAG))
                    .bg(p.bg_hover)
                    .type_size(crate::ui::type_scale::Step::Label)
                    .text_color(p.text_muted)
                    .child("\u{2318}F"),
            )
            .into_any_element()
    }

    /// The results in place of the section: by section (its name, then its matches), each title and one line of its
    /// description with the match marked; a click or Enter opens it.
    pub(super) fn results(
        &mut self,
        found: &[Found],
        query: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = crate::theme::palette(window);
        if found.is_empty() {
            return super::note(t!("settings.find.empty", query = query).into_owned(), p);
        }
        let marked = |text: &str, range: Option<Range<usize>>| {
            let highlights = range
                .map(|r| vec![(r, crate::ui::select::match_style(p))])
                .unwrap_or_default();
            StyledText::new(text.to_string()).with_highlights(highlights)
        };
        let mut groups: Vec<AnyElement> = Vec::new();
        let mut at = 0;
        while at < found.len() {
            let section = found[at].section;
            let mut rows = Vec::new();
            while at < found.len() && found[at].section == section {
                let f = &found[at];
                let (hint, in_hint) = match f.in_hint.clone() {
                    Some(r) => {
                        let (line, r) = search::snippet(&f.hint, r, HINT_LEAD);
                        (line, Some(r))
                    }
                    None => (f.hint.clone(), None),
                };
                let (ix, lit) = (at, at == self.found_at);
                rows.push(
                    div()
                        .id(("settings-found", ix))
                        .role(Role::ListBoxOption)
                        .aria_selected(lit)
                        .flex()
                        .flex_col()
                        .gap(px(space::X0_5))
                        .min_h(px(tokens::ROW_H))
                        .justify_center()
                        .px(px(space::X3))
                        .py(px(space::X2_5))
                        .rounded(px(tokens::RADIUS_ITEM))
                        .cursor_pointer()
                        .when(lit, |d| d.bg(p.bg_control))
                        .child(
                            div()
                                .truncate()
                                .type_size(Step::Body)
                                .font_weight(FontWeight::MEDIUM)
                                .child(marked(&f.title, f.in_title.clone())),
                        )
                        .when(!hint.is_empty(), |d| {
                            d.child(
                                div()
                                    .truncate()
                                    .type_size(Step::Small)
                                    .text_color(p.text_muted)
                                    .child(marked(&hint, in_hint)),
                            )
                        })
                        .on_mouse_move(cx.listener(move |this, _, _, cx| {
                            if this.found_at != ix {
                                this.found_at = ix;
                                cx.notify();
                            }
                        }))
                        .on_click(cx.listener(move |this, _, window, cx| this.open_found(ix, window, cx)))
                        .into_any_element(),
                );
                at += 1;
            }
            groups.push(super::list(section_name(section), rows, space::X3, p).into_any_element());
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .children(groups)
            .into_any_element()
    }
}

/// How far into a description its match may sit before the line starts nearer to it (bytes).
const HINT_LEAD: usize = 48;

#[cfg(test)]
thread_local! {
    /// The titles `mark` saw since the last `take_seen` (what the page drew).
    static SEEN: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

#[cfg(test)]
pub(super) fn take_seen() -> Vec<String> {
    SEEN.with(|s| std::mem::take(&mut *s.borrow_mut()))
}

#[cfg(test)]
mod tests {
    use gpui_kit::{AppContext as _, TestAppContext};
    use rust_i18n::t;

    use super::{SPOTS, Section, find, take_seen};
    use crate::screens::settings::harness;

    #[test]
    fn every_key_is_in_the_catalog() {
        for s in SPOTS {
            for key in [s.title, s.hint, s.anchor].into_iter().filter(|k| !k.is_empty()) {
                assert_ne!(t!(key), key, "{key} is in the catalog");
            }
        }
    }

    #[test]
    fn a_description_finds_its_setting_below_the_titles_that_match() {
        // "Sleep" is only in the description ("…does not go to sleep"); pt-BR's "repouso" is the same line.
        let found = find("sleep", false);
        let awake = found.first().expect("one setting says it");
        assert_eq!(awake.title, t!("settings.general.startup.awake"));
        assert_eq!(awake.section, Section::General);
        assert!(
            awake.in_title.is_none() && awake.in_hint.is_some(),
            "found in its description"
        );

        let found = find("notif", false);
        assert!(found[0].in_title.is_some(), "a title match comes first");
        assert!(
            found.iter().all(|f| f.section != Section::Team),
            "Team is a team server's only"
        );
        assert!(find("", false).is_empty());
    }

    /// Every `always` spot's anchor is drawn on its section (the rows and group titles pass through `mark`).
    #[gpui_kit::test]
    async fn every_always_anchor_is_drawn_on_its_section(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        for section in Section::ALL {
            open.edit(cx, |s, _| s.section = section);
            take_seen();
            open.draw(cx);
            let seen = take_seen();
            for s in SPOTS.iter().filter(|s| s.always && s.section == section) {
                let anchor = t!(s.anchor).into_owned();
                assert!(
                    seen.contains(&anchor),
                    "{:?} draws \"{anchor}\" ({})",
                    section,
                    s.anchor
                );
            }
        }
    }

    /// Typing lists what matches (a description too) and counts it per section; Enter opens the first: its section,
    /// the search cleared, its row marked; the wash ends after its time.
    #[gpui_kit::test]
    async fn enter_opens_the_found_setting_in_its_section_and_marks_its_row(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Appearance);
        open.draw(cx);
        let (window, settings) = (open.window, open.settings.clone());
        let typed = |text: &'static str, cx: &mut TestAppContext| {
            cx.update_window(window.into(), |_, window, cx| {
                settings.update(cx, |s, cx| {
                    let field = s.find_field(window, cx);
                    field.update(cx, |f, cx| f.set_value(text, window, cx));
                })
            })
            .expect("the window is open");
        };
        typed("awake", cx);
        open.draw(cx);
        let found = open.settings.read_with(cx, |s, cx| s.found(cx));
        assert_eq!(found[0].title, t!("settings.general.startup.awake"));
        assert_eq!(super::count(&found, Section::General), found.len());
        cx.update_window(window.into(), |_, window, cx| {
            settings.update(cx, |s, cx| s.open_found(0, window, cx))
        })
        .expect("the window is open");
        assert!(open.shows(cx, "settings-found-row"), "the row is marked");
        open.draw(cx);
        let scrolled = open.settings.read_with(cx, |s, _| s.scroll.offset().y);
        assert!(
            scrolled < gpui_kit::Pixels::ZERO,
            "the page scrolled down to the row ({scrolled:?})"
        );
        open.settings.read_with(cx, |s, cx| {
            assert_eq!(s.section, Section::General);
            assert!(s.query(cx).is_empty(), "the search is left");
        });
        cx.executor().advance_clock(std::time::Duration::from_secs(3));
        assert!(!open.shows(cx, "settings-found-row"), "the wash ends");

        // ⌘F puts the caret in the field; Esc there clears it.
        typed("zzzz", cx);
        assert!(open.settings.read_with(cx, |s, cx| s.found(cx).is_empty()));
        cx.update_window(window.into(), |_, window, cx| {
            settings.update(cx, |s, cx| s.focus_find(window, cx))
        })
        .expect("the window is open");
        open.draw(cx);
        cx.update_window(window.into(), |_, window, cx| {
            settings.update(cx, |s, cx| s.on_find_key("escape", 0, window, cx))
        })
        .expect("the window is open");
        assert!(
            open.settings.read_with(cx, |s, cx| s.query(cx).is_empty()),
            "Esc clears the search"
        );
    }
}
