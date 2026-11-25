// The chat's side panel (the web app's src/features/workspace.tsx › SidePanel), beside the conversation: its tabs (only
// those opened; + opens more, × closes one, closing the last closes the panel), a left edge that drags (or takes the
// arrow keys) to change its width, 360 to 70% of the window, kept in the preferences, and the open tab's body. Right-
// click a tab to pin it to the chat's title row (side/workspace.rs). Changes lists the turns that changed files, newest
// first: a turn opens to its files (status, path, +/−) and their diffs (ui/diff), fetched once per turn; a file narrows
// the diffs to it. "View" on a reply's changes opens the panel on that turn. Files: screens/chat/files.rs; Pull request:
// screens/chat/git.rs; Browser: browser_card.rs and screens/browser.rs; Terminal: side/terminals.rs.
use super::*;

use gpui_kit::component::input::{Textarea, TextareaState};

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    net::types::{ChatsDiffSuccess, FileChangeStatus},
    state::prefs::Prefs,
    ui::{diff, menu::Items},
};

pub mod channel;
mod terminals;
pub mod workspace;

const MIN_WIDTH: f32 = 360.;
/// What the conversation keeps beside the panel: room for a reply and the message box.
const CHAT_MIN: f32 = 420.;
const DEFAULT_WIDTH: f32 = 560.;
/// One step of the width by the arrow keys (the web's 32 px).
const KEY_STEP: f32 = 32.;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Tab {
    Changes,
    Git,
    Files,
    Browser,
    Terminal,
    Worktrees,
    Members,
}

/// What a tab's offer depends on: a folder, git found there, files an agent edited, a team server.
#[derive(Clone, Copy, Default)]
struct TabContext {
    folder: bool,
    repo: bool,
    edited: bool,
    team: bool,
}

impl Tab {
    const ALL: [Tab; 7] = [
        Tab::Changes,
        Tab::Git,
        Tab::Files,
        Tab::Browser,
        Tab::Terminal,
        Tab::Worktrees,
        Tab::Members,
    ];

    fn label(self) -> String {
        match self {
            Tab::Changes => t!("workspace.changes").into_owned(),
            Tab::Git => t!("git.pullRequest").into_owned(),
            Tab::Files => t!("workspace.files").into_owned(),
            Tab::Browser => t!("browser.agents").into_owned(),
            Tab::Terminal => t!("workspace.terminal").into_owned(),
            Tab::Worktrees => t!("worktrees.tab").into_owned(),
            Tab::Members => t!("channel.panel.title").into_owned(),
        }
    }

    fn icon(self) -> IconName {
        match self {
            Tab::Changes => IconName::PanelRight,
            Tab::Git => IconName::GitPullRequest,
            Tab::Files => IconName::Folder,
            Tab::Browser => IconName::Globe,
            Tab::Terminal => IconName::SquareTerminal,
            Tab::Worktrees => IconName::GitBranch,
            Tab::Members => IconName::Users,
        }
    }

    /// Needs the project's folder.
    fn folder_only(self) -> bool {
        matches!(self, Tab::Files | Tab::Git | Tab::Terminal)
    }

    /// Whether the tab is offered: the folder-only ones with a folder; a pull request when git was found there; Changes
    /// (a diff) when git was found or when an agent has already edited files in this chat.
    /// Worktrees need git in the folder; Members only a team server has (`team`).
    fn offered(self, at: TabContext) -> bool {
        (at.folder || !self.folder_only())
            && match self {
                Tab::Changes => at.repo || at.edited,
                Tab::Git | Tab::Worktrees => at.repo,
                Tab::Members => at.team,
                _ => true,
            }
    }

    /// The tab's name in the saved pins (the memory keeps these ids; Git stays "git" for the pins saved before).
    pub(super) fn id(self) -> &'static str {
        match self {
            Tab::Changes => "changes",
            Tab::Git => "git",
            Tab::Files => "files",
            Tab::Browser => "browser",
            Tab::Terminal => "terminal",
            Tab::Worktrees => "worktrees",
            Tab::Members => "members",
        }
    }

    pub(super) fn from_id(id: &str) -> Option<Tab> {
        Tab::ALL.into_iter().find(|tab| tab.id() == id)
    }
}

/// The panel while open: its tabs, the shown one (none open: what can open, in its middle), and which turn (and
/// file) Changes shows.
#[derive(Default)]
pub struct Side {
    tabs: Vec<Tab>,
    current: Option<Tab>,
    pub(super) focus: Option<(String, Option<String>)>,
    /// The diff lines picked for a comment, and the comment being written on them.
    pub(super) pick: Option<Pick>,
    /// Opened only to show an agent's browser full screen (a reply's card, from a closed panel): leaving full screen
    /// closes it again, as the web does.
    pub(super) for_card: bool,
    /// What the Terminal tab's menus offer (the project's scripts, the servers), read when the tab opens.
    pub(super) terminal: terminals::Caches,
}

/// A turn's diff, each file's patch parsed once.
pub struct TurnDiff {
    files: Vec<(crate::net::types::FileDiff, Vec<diff::Line>)>,
}

/// A comment on some of one file's diff lines: the turn and file, the press that started the pick and where it is now
/// (indices into the file's lines), whether a drag is on, and, once released, the comment being written.
pub(super) struct Pick {
    turn: String,
    path: String,
    from: usize,
    to: usize,
    dragging: bool,
    comment: Option<Entity<TextareaState>>,
}

/// +added −removed, quiet.
pub(super) fn delta(added: f64, removed: f64, p: &Palette) -> Div {
    div()
        .flex()
        .flex_none()
        .gap(px(space::X1))
        .type_size(TypeScale::Small)
        .child(div().text_color(p.success).child(format!("+{added:.0}")))
        .child(div().text_color(p.danger).child(format!("−{removed:.0}")))
}

/// A changed file's status letter (A, M, D) in its colour.
pub(super) fn status_mark(letter: &'static str, color: Rgba) -> Div {
    div()
        .flex_none()
        .type_size(TypeScale::Small)
        .font_weight(FontWeight::SEMIBOLD)
        .text_color(color)
        .child(letter)
}

/// A change's status as its mark, in a fixed column so the paths line up.
fn change_mark(status: FileChangeStatus, p: &Palette) -> Div {
    let (letter, color) = match status {
        FileChangeStatus::Added => ("A", p.success),
        FileChangeStatus::Modified => ("M", p.warning),
        FileChangeStatus::Deleted => ("D", p.danger),
    };
    status_mark(letter, color).w(px(14.))
}

/// The comment's paragraph for the message box (the web's commentRef): the file, the picked lines' numbers on the side the
/// pick ends on (old for a removed line, else new), and the text. `to` is the line the drag ended on. None when the picked
/// lines have no number on that side.
fn comment_paragraph(path: &str, lines: &[diff::Line], from: usize, to: usize, text: &str) -> Option<String> {
    let old_side = lines.get(to)?.kind == diff::Kind::Removed;
    let picked = lines.get(from.min(to)..=from.max(to))?;
    let numbers: Vec<u32> = picked
        .iter()
        .filter_map(|l| if old_side { l.old } else { l.new })
        .collect();
    let (first, last) = (*numbers.first()?, *numbers.last()?);
    let span = if first == last {
        t!("diff.line", n = first).into_owned()
    } else {
        t!("diff.lines", from = first, to = last).into_owned()
    };
    let side = (if old_side { t!("diff.old") } else { t!("diff.new") }).into_owned();
    Some(t!("diff.commentRef", path = path, lines = span, side = side, text = text).into_owned())
}

/// A panel width after an arrow key: one step wider (left) or narrower (right), within the limits.
pub(super) fn keyed_width(width: f32, step: f32, min: f32, max: f32) -> f32 {
    (width + step).clamp(min, max.max(min))
}

impl ChatScreen {
    /// The changed lines of the chat's turns not undone (for the header's toggle).
    pub fn delta(&self) -> (f64, f64) {
        self.feed
            .log
            .borrow()
            .messages
            .iter()
            .filter(|m| m.reverted_at.is_none())
            .flat_map(|m| m.changes.iter())
            .fold((0., 0.), |(a, r), c| (a + c.added, r + c.removed))
    }

    /// Whether the chat's project has a folder (Files, Pull request and Terminal need one).
    pub(super) fn has_folder(&self, cx: &App) -> bool {
        let store = self.store.read(cx);
        store
            .chat(&self.chat_id)
            .and_then(|c| c.project_id.as_deref())
            .and_then(|id| store.projects.iter().find(|p| p.id == id))
            .is_some_and(|p| p.path.is_some())
    }

    /// What decides which tabs are offered here (`folder` is read by the caller, who already has it).
    fn tab_context(&self, folder: bool, cx: &App) -> TabContext {
        TabContext {
            folder,
            repo: self.has_repo(),
            edited: self.has_edits(),
            team: self.store.read(cx).http.credential.is_team(),
        }
    }

    /// Whether git was found in the chat's folder (read once the side opens; until then, no).
    pub(super) fn has_repo(&self) -> bool {
        self.git.status.as_ref().is_some_and(|s| s.repo)
    }

    /// Whether an agent has edited files in this chat (a reply carries changes).
    pub(super) fn has_edits(&self) -> bool {
        self.feed.log.borrow().messages.iter().any(|m| !m.changes.is_empty())
    }

    pub fn side_open(&self) -> bool {
        self.side.is_some()
    }

    /// The header's toggle: opens empty (what can open, in its middle), or closes.
    pub fn toggle_side(&mut self, cx: &mut Context<Self>) {
        if self.side.is_some() {
            self.close_side(cx);
        } else {
            self.side = Some(Side::default());
            cx.notify();
        }
    }

    /// Closes the panel; the Terminal tabs as they are are remembered for the next time the chat opens.
    fn close_side(&mut self, cx: &mut Context<Self>) {
        self.save_layout(cx);
        self.side = None;
        cx.notify();
    }

    /// "View" on a reply's changes: the panel on that turn.
    pub(super) fn view_turn(&mut self, turn: String, cx: &mut Context<Self>) {
        let side = self.side.get_or_insert_with(Side::default);
        if !side.tabs.contains(&Tab::Changes) {
            side.tabs.push(Tab::Changes);
        }
        side.current = Some(Tab::Changes);
        side.focus = Some((turn, None));
        cx.notify();
    }

    /// Opens the panel on a tab (the + menu's "See what changed" and "Commands run").
    pub(super) fn show_tab(&mut self, tab: Tab, cx: &mut Context<Self>) {
        self.side.get_or_insert_with(Side::default);
        self.open_tab(tab, cx);
    }

    pub(super) fn open_tab(&mut self, tab: Tab, cx: &mut Context<Self>) {
        // The panel opens when a tab is asked for (a pinned tab in the title row may come first).
        self.side.get_or_insert_with(Side::default);
        // Git is read fresh each time it's shown (a shell or an agent may have committed meanwhile).
        if tab == Tab::Git {
            self.load_git(cx);
        }
        if let Some(side) = &mut self.side {
            if !side.tabs.contains(&tab) {
                side.tabs.push(tab);
            }
            side.current = Some(tab);
        }
        // The Terminal tab reads the engine's shells and its menus' lists when it opens.
        if tab == Tab::Terminal {
            self.refresh_terminals(cx);
        }
        cx.notify();
    }

    fn close_tab(&mut self, tab: Tab, cx: &mut Context<Self>) {
        if let Some(side) = &mut self.side {
            let at = side.tabs.iter().position(|t| *t == tab).unwrap_or(0);
            side.tabs.retain(|t| *t != tab);
            // The last one closed leaves the panel open on what can open.
            side.current = side.tabs.get(at.saturating_sub(1)).or(side.tabs.first()).copied();
        }
        cx.notify();
    }

    fn focus_turn(&mut self, focus: Option<(String, Option<String>)>, cx: &mut Context<Self>) {
        if let Some(side) = &mut self.side {
            side.focus = focus;
        }
        cx.notify();
    }

    /// A turn's diff, fetched once.
    fn turn_diff(&mut self, turn: &str, cx: &mut Context<Self>) -> Remote<std::rc::Rc<TurnDiff>> {
        if let Some(known) = self.diffs.get(turn) {
            return known.clone();
        }
        self.diffs.insert(turn.to_string(), Remote::Loading);
        let (http, turn) = (self.store.read(cx).http.clone(), turn.to_string());
        let path = format!("/api/turns/{turn}/diff");
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<ChatsDiffSuccess>(&path).await }).await;
            let parsed = match got {
                Ok(Ok(d)) => {
                    let files = d.files.into_iter().map(|f| {
                        let lines = diff::parse(&f.patch);
                        (f, lines)
                    });
                    Remote::Ready(std::rc::Rc::new(TurnDiff { files: files.collect() }))
                }
                Ok(Err(e)) => {
                    eprintln!("diff: {e}");
                    Remote::Failed
                }
                Err(_) => Remote::Failed,
            };
            let _ = this.update(cx, |this, cx| {
                this.diffs.insert(turn, parsed);
                cx.notify();
            });
        })
        .detach();
        Remote::Loading
    }

    /// The widest the panel may be: what leaves the conversation its room (measured; before the first frame, 70% of
    /// the window), never under its own minimum.
    fn side_max(&self, window: &Window) -> f32 {
        let room = self.room.get();
        let max = if room > 0. {
            room - CHAT_MIN
        } else {
            f32::from(window.viewport_size().width) * 0.7
        };
        max.max(MIN_WIDTH)
    }

    /// The panel's width now (the preference, within what the window allows).
    pub(super) fn side_width(&self, window: &Window) -> f32 {
        self.side_width.clamp(MIN_WIDTH, self.side_max(window))
    }

    /// The left edge was pressed: a drag resizes until the button is let go.
    pub(super) fn start_resize(&mut self, x: f32, window: &Window) {
        self.resizing = Some((x, self.side_width(window)));
    }

    pub(super) fn resize_to(&mut self, x: f32, window: &Window, cx: &mut Context<Self>) {
        let Some((start, width)) = self.resizing else { return };
        self.side_width = (width + (start - x)).clamp(MIN_WIDTH, self.side_max(window));
        cx.notify();
    }

    pub(super) fn end_resize(&mut self, cx: &mut App) {
        if self.resizing.take().is_some() {
            let width = self.side_width;
            Prefs::update(cx, |p| p.side_width = width);
        }
    }

    /// An arrow key on the edge: the panel one step wider (left) or narrower (right), kept in the preferences.
    fn nudge_side(&mut self, step: f32, window: &Window, cx: &mut Context<Self>) {
        self.side_width = keyed_width(self.side_width(window), step, MIN_WIDTH, self.side_max(window));
        let width = self.side_width;
        Prefs::update(cx, |p| p.side_width = width);
        cx.notify();
    }

    pub(super) fn initial_side_width(cx: &App) -> f32 {
        let w = Prefs::get(cx).side_width;
        if w >= MIN_WIDTH { w } else { DEFAULT_WIDTH }
    }

    /// The panel, while open.
    pub(super) fn side_panel(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (tabs, current) = {
            let side = self.side.as_ref()?;
            (side.tabs.clone(), side.current)
        };
        let p = theme::palette(window);
        // Whether the folder is a git repository decides if Changes and Pull request are offered: read it once.
        if self.has_folder(cx) && self.git.status.is_none() {
            self.load_git(cx);
        }
        let width = self.side_width(window);
        let max = self.side_max(window);
        let (added, removed) = self.delta();
        let view = cx.entity().downgrade();
        let pills: Vec<AnyElement> = tabs
            .iter()
            .map(|&tab| {
                let selected = Some(tab) == current;
                let pinned = workspace::memory(cx).side_pinned(tab.id());
                let pill = div()
                    .id(SharedString::from(format!("side-tab-{tab:?}")))
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(px(space::X1_5))
                    .h(px(tokens::CONTROL_H_SM))
                    .pl(px(space::X2_5))
                    .pr(px(space::X1))
                    .rounded(px(tokens::RADIUS_CONTROL_SM))
                    .type_size(TypeScale::Body)
                    .map(|d| crate::ui::layout::chosen(d, selected, p))
                    .when(selected, |d| d.text_color(p.text))
                    .when(!selected, |d| d.text_color(p.text_muted).hover(|s| s.bg(p.bg_control)))
                    .child(icon(tab.icon(), icon::XS))
                    .child(tab.label())
                    .when(tab == Tab::Changes && added + removed > 0., |d| {
                        d.child(delta(added, removed, p))
                    })
                    .when(pinned, |d| {
                        d.child(
                            div()
                                .id(SharedString::from(format!("side-tab-pinned-{tab:?}")))
                                .role(Role::Image)
                                .aria_label(t!("workspace.pinned").into_owned())
                                .child(icon(IconName::Pin, icon::XS).text_color(p.text_dim)),
                        )
                    })
                    .child(
                        Button::icon_only(
                            SharedString::from(format!("side-close-{tab:?}")),
                            IconName::X,
                            t!("workspace.closeTab", name = tab.label()).into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(cx.listener(move |this, _, _, cx| this.close_tab(tab, cx))),
                    )
                    .on_click(cx.listener(move |this, _, _, cx| this.open_tab(tab, cx)));
                // Right-click: pin the tab to the chat's title row, or unpin it.
                let items_view = view.clone();
                let items: Items = Rc::new(move || {
                    let view = items_view.clone();
                    crate::ui::menu::Menu::default()
                        .item(
                            if pinned {
                                t!("workspace.unpin").into_owned()
                            } else {
                                t!("workspace.pin").into_owned()
                            },
                            move |_, cx| {
                                workspace::update_memory(cx, |m| {
                                    m.toggle_side_pin(tab.id());
                                });
                                let _ = view.update(cx, |_, cx| cx.notify());
                            },
                        )
                        .icon(if pinned { IconName::PinOff } else { IconName::Pin })
                        .build()
                });
                crate::ui::menu::on_right_click(
                    &ElementId::from(SharedString::from(format!("side-tab-menu-{tab:?}"))),
                    pill,
                    items,
                    None,
                    window,
                    cx,
                )
            })
            .collect();
        let folder = self.has_folder(cx);
        let at = self.tab_context(folder, cx);
        let items: crate::ui::menu::Items = Rc::new(move || {
            let mut m = crate::ui::menu::Menu::default();
            for tab in Tab::ALL.into_iter().filter(|t| t.offered(at)) {
                let view = view.clone();
                m = m
                    .item(tab.label(), move |_, cx| {
                        let _ = view.update(cx, |this, cx| this.open_tab(tab, cx));
                    })
                    .icon(tab.icon());
            }
            m.build()
        });
        let head = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X2))
            .px(px(space::X3))
            .py(px(space::X2))
            .border_b_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X1))
                    .overflow_hidden()
                    .children(pills),
            )
            // + only beside open tabs; with none, the panel's middle lists them.
            .when(!tabs.is_empty(), |d| {
                d.child(crate::ui::menu::dropdown(
                    "side-add",
                    Button::icon_only("side-add-trigger", IconName::Plus, t!("workspace.openTab").into_owned())
                        .size(Size::Xs),
                    items,
                ))
            })
            .child(
                Button::icon_only("side-close", IconName::X, t!("workspace.closePanel").into_owned())
                    .size(Size::Xs)
                    .on_click(cx.listener(|this, _, _, cx| this.close_side(cx))),
            );
        let body = match current {
            None => self.launcher(folder, window, cx),
            Some(Tab::Changes) => self.changes_tab(window, cx),
            Some(Tab::Files) => self.files_tab(window, cx),
            Some(Tab::Git) => self.git_tab(window, cx),
            Some(Tab::Terminal) => self.terminal_tab(window, cx),
            Some(Tab::Browser) => self.browser_tab(window, cx),
            Some(Tab::Worktrees) => self.worktrees_tab(window, cx),
            Some(Tab::Members) => self.members_tab(window, cx),
        };
        // The left edge: a hairline that lights on hover, a wider grip to drag, and a splitter for the keyboard (the
        // arrow keys move it by a step; the value is read by assistive technology).
        let focus = window.use_keyed_state(
            SharedString::from(format!("side-edge-{}", self.chat_id)),
            cx,
            |_, cx| cx.focus_handle().tab_stop(true),
        );
        let focus = focus.read(cx).clone();
        let edge = crate::ui::splitter::edge(
            "side-edge",
            t!("workspace.resizePanel").into_owned(),
            (width, MIN_WIDTH, max),
            &focus,
            p,
        )
        .left(px(-space::X1))
        .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
            let step = match e.keystroke.key.as_str() {
                "left" => KEY_STEP,
                "right" => -KEY_STEP,
                _ => return,
            };
            this.nudge_side(step, window, cx);
            cx.stop_propagation();
        }))
        .on_mouse_down(
            MouseButton::Left,
            cx.listener(|this, e: &MouseDownEvent, window, cx| {
                this.start_resize(f32::from(e.position.x), window);
                cx.stop_propagation();
            }),
        );
        Some(
            div()
                .relative()
                .flex()
                .flex_col()
                .flex_none()
                .w(px(width))
                .h_full()
                .child(edge)
                .child(head)
                .child(match current {
                    // Files scrolls its own tree and file.
                    Some(Tab::Files | Tab::Terminal | Tab::Browser) => {
                        div().id("side-body").flex_1().min_h_0().child(body)
                    }
                    _ => div().id("side-body").flex_1().min_h_0().overflow_y_scroll().child(body),
                })
                .into_any_element(),
        )
    }

    /// No tab open: what can open (folder-only ones only with a folder), as a centred column of buttons.
    fn launcher(&self, folder: bool, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let at = self.tab_context(folder, cx);
        let options = Tab::ALL.into_iter().filter(|t| t.offered(at)).map(|tab| {
            div()
                .id(SharedString::from(format!("side-open-{tab:?}")))
                .w_full()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .h(px(tokens::CONTROL_H_LG))
                .px(px(space::X3))
                .rounded(px(tokens::RADIUS_CONTROL))
                .border_1()
                .border_color(p.border)
                .bg(p.bg_surface)
                .type_size(TypeScale::Body)
                .font_weight(FontWeight::MEDIUM)
                .text_color(p.text)
                .cursor_pointer()
                .hover(|s| s.bg(p.bg_control).border_color(p.border_strong))
                .child(icon(tab.icon(), icon::SM).text_color(p.text_muted))
                .child(tab.label())
                .on_click(cx.listener(move |this, _, _, cx| this.open_tab(tab, cx)))
        });
        div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .p(px(space::X4))
            .child(
                div()
                    .w_full()
                    .max_w(px(280.))
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .children(options),
            )
            .into_any_element()
    }

    fn changes_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let picker = self.changes_picker(cx);
        let turns: Vec<Message> = self
            .feed
            .log
            .borrow()
            .messages
            .iter()
            .filter(|m| !m.changes.is_empty() && m.turn_id.is_some() && self.keeps_turn(m.agent_id.as_deref()))
            .rev()
            .cloned()
            .collect();
        if turns.is_empty() {
            return crate::ui::scene::empty(
                "changes-empty",
                crate::ui::scene::Moment::AllClear,
                t!("workspace.noChanges").into_owned(),
                Some(t!("workspace.noChangesHint").into_owned().into()),
                window,
                cx,
            )
            .size_full()
            .justify_center()
            .into_any_element();
        }
        let focus = self.side.as_ref().and_then(|s| s.focus.clone());
        let current = focus
            .clone()
            .unwrap_or_else(|| (turns[0].turn_id.clone().unwrap_or_default(), None));
        let mut sections: Vec<AnyElement> = Vec::new();
        for m in &turns {
            let turn = m.turn_id.clone().unwrap_or_default();
            let open = turn == current.0;
            let (added, removed) = m
                .changes
                .iter()
                .fold((0., 0.), |(a, r), c| (a + c.added, r + c.removed));
            let who = self.store.read(cx).agent_name(m.agent_id.as_deref());
            let when = format::time(m.at, format::now_ms(), format::lang());
            let toggle_turn = turn.clone();
            let head = div()
                .id(SharedString::from(format!("side-turn-{turn}")))
                .flex()
                .items_center()
                .gap(px(space::X2))
                .px(px(space::X4))
                .py(px(space::X2_5))
                .hover(|s| s.bg(p.bg_control))
                .child(
                    icon(
                        if open {
                            IconName::ChevronDown
                        } else {
                            IconName::ChevronRight
                        },
                        icon::XS,
                    )
                    .text_color(p.text_muted),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_color(p.text_secondary)
                        .child(t!("workspace.turnBy", agent = who, time = when).into_owned()),
                )
                .child(if m.reverted_at.is_some() {
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(t!("workspace.undone").into_owned())
                } else {
                    delta(added, removed, p)
                })
                .on_click(cx.listener(move |this, _, _, cx| {
                    // Pressing the open turn closes it.
                    let next = (!open).then(|| (toggle_turn.clone(), None));
                    this.focus_turn(next.or(Some((String::new(), None))), cx)
                }));
            let mut section = div().flex().flex_col().border_b_1().border_color(p.border).child(head);
            if open {
                section = section.child(self.turn_files(m, current.1.clone(), window, cx));
            }
            sections.push(section.into_any_element());
        }
        div()
            .flex()
            .flex_col()
            .children(picker)
            .children(sections)
            .into_any_element()
    }

    /// An open turn: its files (one narrows the diffs to it), then the diffs.
    fn turn_files(
        &mut self,
        m: &Message,
        path: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let turn = m.turn_id.clone().unwrap_or_default();
        let diff = self.turn_diff(&turn, cx);
        let rows: Vec<AnyElement> = m
            .changes
            .iter()
            .map(|c| {
                let (turn, file) = (turn.clone(), c.path.clone());
                let selected = path.as_deref() == Some(c.path.as_str());
                div()
                    .id(SharedString::from(format!("side-file-{turn}-{}", c.path)))
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .h(px(tokens::CONTROL_H))
                    .px(px(space::X2))
                    .rounded(px(tokens::RADIUS_ROW))
                    .map(|d| crate::ui::layout::chosen(d, selected, p))
                    .when(!selected, |d| d.hover(|s| s.bg(p.bg_control)))
                    .child(change_mark(c.status, p))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .font_family(MONO)
                            .type_size(TypeScale::Body)
                            .text_color(p.text_secondary)
                            .child(c.path.clone()),
                    )
                    .child(delta(c.added, c.removed, p))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        let next = (!selected).then(|| file.clone());
                        this.focus_turn(Some((turn.clone(), next)), cx)
                    }))
                    .into_any_element()
            })
            .collect();
        let shown: Vec<AnyElement> = match &diff {
            Remote::Failed => vec![
                div()
                    .px(px(space::X2))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(t!("common.loadFailed").into_owned())
                    .into_any_element(),
            ],
            Remote::Loading => vec![
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .px(px(space::X2))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(Loader::new(SharedString::from(format!("diff-{turn}"))).size(icon::XS))
                    .child(t!("workspace.loadingDiff").into_owned())
                    .into_any_element(),
            ],
            Remote::Ready(d) => d
                .files
                .iter()
                .filter(|(f, _)| path.as_deref().is_none_or(|x| x == f.path))
                .map(|(f, lines)| {
                    div()
                        .flex()
                        .flex_col()
                        .rounded(px(tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(p.border)
                        .overflow_hidden()
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X2))
                                .px(px(space::X3))
                                .py(px(space::X1_5))
                                .border_b_1()
                                .border_color(p.border)
                                .bg(p.bg_surface)
                                .child(
                                    div()
                                        .flex_1()
                                        .min_w_0()
                                        .truncate()
                                        .font_family(MONO)
                                        .type_size(TypeScale::Body)
                                        .child(f.path.clone()),
                                )
                                .child(delta(f.added, f.removed, p)),
                        )
                        .child(if f.patch.is_empty() {
                            div()
                                .px(px(space::X3))
                                .py(px(space::X2))
                                .type_size(TypeScale::Body)
                                .text_color(p.text_muted)
                                .child(t!("workspace.binary").into_owned())
                                .into_any_element()
                        } else {
                            self.picking_diff(&turn, &f.path, lines, window, cx)
                        })
                        .into_any_element()
                })
                .collect(),
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .px(px(space::X3))
            .pb(px(space::X3))
            .child(div().flex().flex_col().children(rows))
            .children(shown)
            .into_any_element()
    }

    /// One file's diff for picking: a press on a line starts a comment on the lines, and the comment box sits under the
    /// last picked line once the pick is released.
    fn picking_diff(
        &self,
        turn: &str,
        path: &str,
        lines: &[diff::Line],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let pick = self
            .side
            .as_ref()
            .and_then(|s| s.pick.as_ref())
            .filter(|pk| pk.turn == turn && pk.path == path);
        let picked = pick.map(|pk| (pk.from.min(pk.to), pk.from.max(pk.to)));
        let below = pick.and_then(|pk| {
            let comment = pk.comment.clone()?;
            Some((pk.from.max(pk.to), self.comment_box(comment, window, cx)))
        });
        let key = format!("diff-{turn}-{path}");
        let view = cx.entity().downgrade();
        let (turn, path) = (turn.to_string(), path.to_string());
        let on_pick: diff::PickFn = Rc::new(move |line, phase, window, cx| {
            let _ = view.update(cx, |this, cx| this.diff_pick(&turn, &path, line, phase, window, cx));
        });
        diff::render_picking(&key, lines, window, picked, on_pick, below)
    }

    /// A press, a drag or a release on a diff line (see `ui::diff::render_picking`): a pick starts, moves with the drag,
    /// and its release opens the comment box.
    fn diff_pick(
        &mut self,
        turn: &str,
        path: &str,
        line: usize,
        phase: diff::Phase,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        use diff::Phase;
        let Some(side) = self.side.as_mut() else { return };
        match phase {
            Phase::Start => {
                side.pick = Some(Pick {
                    turn: turn.to_string(),
                    path: path.to_string(),
                    from: line,
                    to: line,
                    dragging: true,
                    comment: None,
                });
            }
            Phase::Extend => {
                if let Some(pick) = side
                    .pick
                    .as_mut()
                    .filter(|pk| pk.dragging && pk.turn == turn && pk.path == path)
                {
                    pick.to = line;
                }
            }
            Phase::End => {
                let dragging = side.pick.as_ref().is_some_and(|pk| pk.dragging);
                if dragging {
                    let input =
                        cx.new(|cx| TextareaState::new(window, cx).placeholder(t!("diff.commentHint").into_owned()));
                    if let Some(pick) = self.side.as_mut().and_then(|s| s.pick.as_mut()) {
                        pick.dragging = false;
                        pick.comment = Some(input);
                    }
                }
            }
        }
        cx.notify();
    }

    /// The comment box under a pick: the text area, Cancel, and Add to chat.
    fn comment_box(&self, input: Entity<TextareaState>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        div()
            .id("diff-comment")
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .p(px(space::X2))
            .border_y_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .child(crate::ui::field::area(Textarea::new(&input), p))
            .child(
                div()
                    .flex()
                    .justify_end()
                    .gap(px(space::X2))
                    .child(
                        Button::new("diff-comment-cancel", t!("common.cancel").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| this.cancel_pick(cx))),
                    )
                    .child(
                        Button::new("diff-comment-add", t!("diff.addComment").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(input.read(cx).value().trim().is_empty())
                            .on_click(cx.listener(|this, _, window, cx| this.send_pick(window, cx))),
                    ),
            )
            .into_any_element()
    }

    /// Drops the pick (its comment is not sent).
    fn cancel_pick(&mut self, cx: &mut Context<Self>) {
        if let Some(side) = self.side.as_mut() {
            side.pick = None;
        }
        cx.notify();
    }

    /// Sends the comment to the message box, as the web does: the file, the lines and their side (old or new, by the
    /// line the pick ends on), then the text. The pick ends.
    fn send_pick(&mut self, _window: &mut Window, cx: &mut Context<Self>) {
        let Some(pick) = self.side.as_mut().and_then(|s| s.pick.take()) else {
            return;
        };
        let Some(comment) = pick.comment.clone() else { return };
        let text = comment.read(cx).value().trim().to_string();
        let message = self.comment_text(&pick, &text);
        if let Some(message) = message {
            self.add_to_chat(message, cx);
        }
        cx.notify();
    }

    /// The comment's paragraph for the message box (the web's commentRef), or None when the picked lines have no number
    /// on their side.
    fn comment_text(&self, pick: &Pick, text: &str) -> Option<String> {
        let Remote::Ready(d) = self.diffs.get(&pick.turn)? else {
            return None;
        };
        let (_, lines) = d.files.iter().find(|(f, _)| f.path == pick.path)?;
        comment_paragraph(&pick.path, lines, pick.from, pick.to, text)
    }

    /// The Browser tab: the chat's browser view, made once and kept while the chat is open. Leaving its full screen
    /// closes a panel that was opened only for it (see `leave_card_full`).
    pub(super) fn browser_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if self.browser.is_none() {
            let (http, store, chat) = (
                self.store.read(cx).http.clone(),
                self.store.clone(),
                self.chat_id.clone(),
            );
            let browser = cx.new(|cx| crate::screens::browser::Browser::new(http, store, chat, window, cx));
            let view = cx.entity().downgrade();
            browser.update(cx, |b, _| {
                b.on_full_exit(Rc::new(move |cx| {
                    let _ = view.update(cx, |this, cx| this.leave_card_full(cx));
                }));
            });
            self.browser = Some(browser);
        }
        div().size_full().children(self.browser.clone()).into_any_element()
    }

    /// Leaving the full-screen browser: a panel opened only for it (from a reply's card, with the panel closed) closes.
    pub(super) fn leave_card_full(&mut self, cx: &mut Context<Self>) {
        if self.side.as_ref().is_some_and(|s| s.for_card) {
            self.close_side(cx);
        }
    }

    /// Opens the Browser tab on a page (a server from Servers, a Run's page): the chat's browser shows it as a new tab.
    pub(super) fn open_page(&mut self, url: String, window: &mut Window, cx: &mut Context<Self>) {
        self.open_tab(Tab::Browser, cx);
        self.browser_tab(window, cx);
        if let Some(browser) = &self.browser {
            browser.update(cx, |b, _| b.open_url(url));
        }
    }

    /// A finished `zorel_preview` step: the Browser tab shows the page the agent started, once per step (the person may
    /// close it afterwards). Called by the feed when such a step ends ok (`Feed::token`).
    pub(super) fn show_preview(&mut self, step: &str, cx: &mut Context<Self>) {
        if workspace::first_showing(cx, step) {
            self.show_tab(Tab::Browser, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Tab, TabContext, comment_paragraph, keyed_width};
    use crate::ui::diff;

    #[test]
    fn changes_and_pull_request_appear_only_with_git_or_edits() {
        let shown = |folder, repo, edited| {
            Tab::ALL
                .into_iter()
                .filter(|t| {
                    t.offered(TabContext {
                        folder,
                        repo,
                        edited,
                        team: false,
                    })
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(
            shown(false, false, false),
            [Tab::Browser],
            "a chat without a folder only has the browser"
        );
        assert_eq!(
            shown(true, false, false),
            [Tab::Files, Tab::Browser, Tab::Terminal],
            "a plain folder: no diff, no PR, no worktrees"
        );
        assert_eq!(
            shown(true, false, true),
            [Tab::Changes, Tab::Files, Tab::Browser, Tab::Terminal],
            "edited files: the diff"
        );
        assert_eq!(
            shown(true, true, false),
            [
                Tab::Changes,
                Tab::Git,
                Tab::Files,
                Tab::Browser,
                Tab::Terminal,
                Tab::Worktrees
            ],
            "a git folder offers everything but the people"
        );
        assert!(
            Tab::Members.offered(TabContext {
                team: true,
                ..TabContext::default()
            }),
            "a team server offers Members"
        );
        assert!(
            !Tab::Members.offered(TabContext {
                folder: true,
                repo: true,
                edited: true,
                team: false
            }),
            "this computer never does"
        );
    }

    #[test]
    fn a_comment_names_its_lines_and_the_side_its_pick_ends_on() {
        // 0 hunk · 1 keep (3, 3) · 2 −old (4, –) · 3 +new (–, 4) · 4 keep2 (5, 5)
        let lines = diff::parse("--- a/x\n+++ b/x\n@@ -3,3 +3,3 @@\n keep\n-old\n+new\n keep2\n");
        assert_eq!(
            comment_paragraph("x.rs", &lines, 3, 3, "rename").as_deref(),
            Some("Review comment on `x.rs` line 4 (new): rename")
        );
        assert_eq!(
            comment_paragraph("x.rs", &lines, 2, 2, "why").as_deref(),
            Some("Review comment on `x.rs` line 4 (old): why")
        );
        assert_eq!(
            comment_paragraph("x.rs", &lines, 1, 4, "wide").as_deref(),
            Some("Review comment on `x.rs` lines 3–5 (new): wide"),
            "a drag names the span, on the side its last line is on"
        );
    }

    #[test]
    fn an_arrow_key_moves_the_edge_one_step_within_the_limits() {
        assert_eq!(keyed_width(560., 32., 360., 900.), 592., "left widens the panel");
        assert_eq!(keyed_width(560., -32., 360., 900.), 528., "right narrows it");
        assert_eq!(keyed_width(370., -32., 360., 900.), 360., "never under the minimum");
        assert_eq!(
            keyed_width(890., 32., 360., 900.),
            900.,
            "never past what the window allows"
        );
        assert_eq!(
            keyed_width(300., 0., 360., 300.),
            360.,
            "a window too small keeps the minimum"
        );
    }
}

#[cfg(test)]
mod preview_tests {
    use gpui_kit::{AnyWindowHandle, AppContext as _, Entity, TestAppContext};
    use serde_json::{Value, json};

    use super::Tab;
    use crate::{
        screens::chat::{
            ChatScreen,
            draws::{Host, feed, frame, store},
        },
        state::prefs::Prefs,
    };

    /// A step's end as the engine streams it (`step-finished`): its tool and how it ended.
    fn finished(id: &str, tool: &str, status: &str) -> Value {
        json!({ "_tag": "step-finished", "step": {
            "id": id, "turnId": "t1", "kind": "tool", "title": "Preview", "detail": "", "output": "", "files": [],
            "changes": [], "durationMs": null, "startedAt": 1, "status": status, "tool": tool } })
    }

    /// The panel's open tab (None when the panel is closed).
    fn current(cx: &mut TestAppContext, chat: &Entity<ChatScreen>) -> Option<Tab> {
        chat.read_with(cx, |screen, _| screen.side.as_ref().and_then(|s| s.current))
    }

    #[gpui_kit::test]
    async fn a_finished_preview_opens_the_browser_once_per_step(cx: &mut TestAppContext) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
        });
        let store = store(cx);
        let host =
            cx.add_window(|window, cx| Host(cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx))));
        let window: AnyWindowHandle = host.into();
        let chat: Entity<ChatScreen> = host
            .read_with(cx, |host, _| host.0.clone())
            .expect("the window is open");
        frame(cx, window);

        feed(cx, &chat, finished("s0", "Read", "ok"));
        feed(cx, &chat, finished("s1", "zorel_preview", "error"));
        frame(cx, window);
        assert_eq!(
            current(cx, &chat),
            None,
            "a read, or a preview that failed, opens nothing"
        );

        feed(cx, &chat, finished("s2", "zorel_preview", "ok"));
        frame(cx, window);
        assert_eq!(
            current(cx, &chat),
            Some(Tab::Browser),
            "a preview that ended ok shows its page"
        );

        // The person closes the panel; the same step ending again does not open it a second time.
        cx.update(|cx| chat.update(cx, |screen, cx| screen.toggle_side(cx)));
        feed(cx, &chat, finished("s2", "zorel_preview", "ok"));
        frame(cx, window);
        assert_eq!(current(cx, &chat), None, "a shown preview is not shown again");
    }
}
