// The chat's title row (the web app's src/features/chat.tsx: the pinned strip): what was pinned from the side panel as
// shortcuts beside the chat's title. The web app's Run control (workspace.tsx › RunControl) was dropped by the owner on
// 2026-11-17. A pinned side tab opens its tab (right-click unpins); a pinned Git tab shows the
// branch pill (branch, changed files, commits to push, a worktree's folder icon); a pinned shell opens its shell.
// Pins are kept on this computer (zorel_model::workspace): side tabs for every chat, shells per chat. app.rs draws the
// row with `title_row`, which keeps one row per open chat in the window; it redraws when the chat notifies.
use std::{collections::HashSet, rc::Rc};

use gpui_kit::prelude::FluentBuilder;
use rust_i18n::t;
use zorel_model::workspace::{ShellPin, Workspace as Memory};

use super::*;
use crate::ui::{
    button::{Button, Size, Variant},
    code::MONO,
    layout,
    menu::{Items, Menu},
    space,
    type_scale::{Step as TypeScale, TypeStep},
};

/// What the workspace keeps on this computer, one copy for the app.
#[derive(Default)]
pub struct Saved(pub Memory);

impl Global for Saved {}

/// The previews' steps the Browser already opened for (a preview opens it once; the person may close it after).
#[derive(Default)]
pub struct Shown(HashSet<String>);

impl Global for Shown {}

/// Makes the app-wide memory and the shown previews ready (the saved file is read once).
pub fn ensure(cx: &mut App) {
    cx.default_global::<Saved>();
    cx.default_global::<Shown>();
}

/// The saved memory as it is now (a copy: a few short lists).
pub fn memory(cx: &App) -> Memory {
    cx.try_global::<Saved>().map(|s| s.0.clone()).unwrap_or_default()
}

/// Changes the saved memory and writes it to disk.
pub fn update_memory(cx: &mut App, change: impl FnOnce(&mut Memory)) {
    ensure(cx);
    cx.update_global::<Saved, _>(|saved, _| {
        change(&mut saved.0);
        crate::state::prefs::guard_writes();
        saved.0.save();
    });
}

/// Records that a preview's step opened the Browser; false when it did before.
pub fn first_showing(cx: &mut App, step: &str) -> bool {
    ensure(cx);
    cx.update_global::<Shown, _>(|shown, _| shown.0.insert(step.to_string()))
}

/// The chat's title row (one per open chat, kept with the window): its pins.
pub struct TitleRow {
    me: WeakEntity<TitleRow>,
    chat: WeakEntity<ChatScreen>,
    chat_id: String,
    store: Entity<Store>,
    _chat: Subscription,
}

impl TitleRow {
    fn new(chat: &Entity<ChatScreen>, chat_id: String, store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        Self {
            me: cx.entity().downgrade(),
            chat: chat.downgrade(),
            chat_id,
            store,
            _chat: cx.observe(chat, |_, _, cx| cx.notify()),
        }
    }

    /// The project's folder, when the chat has one (the folder-only pins need it).
    fn has_folder(&self, cx: &App) -> bool {
        let store = self.store.read(cx);
        store
            .chat(&self.chat_id)
            .and_then(|c| c.project_id.as_deref())
            .and_then(|id| store.projects.iter().find(|p| p.id == id))
            .is_some_and(|p| p.path.is_some())
    }

    /// Unpins a side tab or a shell (the chat and this row redraw). The menu calls it from inside the row's own update,
    /// so the row is notified through its context: updating it again from here would be a re-entrant update.
    fn unpin(&self, what: Pinned, cx: &mut Context<Self>) {
        let chat_id = self.chat_id.clone();
        update_memory(cx, |m| match what {
            Pinned::Side(tab) => {
                m.toggle_side_pin(tab.id());
            }
            Pinned::Shell(session) => m.drop_shell_pin(&chat_id, &session),
        });
        let _ = self.chat.update(cx, |_, cx| cx.notify());
        cx.notify();
    }

    /// A pinned side tab: its pill opens the tab (Git: the branch pill); right-click unpins it.
    fn side_pin(&self, tab: Tab, selected: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let id = SharedString::from(format!("title-pin-{}", tab.id()));
        let chat = self.chat.clone();
        let pill: AnyElement = if tab == Tab::Git {
            self.git_pill(window, cx)
        } else {
            Button::new(id.clone(), tab.label())
                .icon(tab.icon())
                .variant(if selected { Variant::Secondary } else { Variant::Ghost })
                .size(Size::Sm)
                .on_click(move |_, _, cx| {
                    let _ = chat.update(cx, |chat, cx| chat.open_tab(tab, cx));
                })
                .into_any_element()
        };
        let row = self.me.clone();
        let items: Items = Rc::new(move || {
            let row = row.clone();
            Menu::default()
                .item(t!("workspace.unpin").into_owned(), move |_, cx| {
                    let _ = row.update(cx, |this, cx| this.unpin(Pinned::Side(tab), cx));
                })
                .icon(IconName::PinOff)
                .build()
        });
        wrapped(&id, pill, items, window, cx)
    }

    /// The branch pill of a pinned Git tab: the branch (none when detached), the changed files, the commits to push,
    /// and a folder for a worktree. It opens the Pull request tab, and shows only in a repository.
    fn git_pill(&self, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(chat) = self.chat.upgrade() else {
            return div().into_any_element();
        };
        let summary = chat
            .read(cx)
            .git
            .status
            .as_ref()
            .filter(|s| s.repo)
            .map(|s| (s.branch.clone(), s.files.len(), s.ahead));
        let Some((branch, files, ahead)) = summary else {
            return div().into_any_element();
        };
        let worktree = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .is_some_and(|c| c.worktree.is_some());
        let weak = self.chat.clone();
        let p = theme::palette(window);
        // The pill's name is its branch (or "detached"): what a screen reader hears, and what a test reads.
        let name = branch.unwrap_or_else(|| t!("git.detached").into_owned());
        div()
            .id("title-pin-git")
            .test_support()
            .aria_label(name.clone())
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X1_5))
            .h(px(tokens::CONTROL_H_SM))
            .max_w(px(layout::PILL_NARROW_W))
            .px(px(space::X2_5))
            .rounded_full()
            .type_size(TypeScale::Body)
            .text_color(p.text_secondary)
            .hover(|s| s.bg(p.bg_control))
            .cursor_pointer()
            .child(
                div()
                    .id(if worktree {
                        "title-pin-git-worktree"
                    } else {
                        "title-pin-git-branch"
                    })
                    .test_support()
                    .flex_none()
                    .child(
                        icon(
                            if worktree {
                                IconName::FolderOpen
                            } else {
                                IconName::GitBranch
                            },
                            icon::XS,
                        )
                        .text_color(p.text_muted),
                    ),
            )
            .child(div().min_w_0().truncate().child(name))
            .when(files > 0, |d| {
                d.child(
                    div()
                        .id("title-pin-git-files")
                        .test_support()
                        .flex_none()
                        .font_family(MONO)
                        .text_color(p.warning)
                        .child(files.to_string()),
                )
            })
            .when(ahead > 0., |d| {
                d.child(
                    div()
                        .id("title-pin-git-ahead")
                        .test_support()
                        .flex_none()
                        .font_family(MONO)
                        .text_color(p.text_secondary)
                        .child(format!("↑{ahead:.0}")),
                )
            })
            .on_click(move |_, _, cx| {
                let _ = weak.update(cx, |chat, cx| chat.open_tab(Tab::Git, cx));
            })
            .into_any_element()
    }

    /// A pinned shell: its pill shows the shell in the Terminal tab; right-click unpins it.
    fn shell_pin(&self, pin: &ShellPin, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let id = SharedString::from(format!("title-shell-{}", pin.session));
        let (chat, session) = (self.chat.clone(), pin.session.clone());
        let pill = Button::new(id.clone(), pin.label.clone())
            .icon(IconName::SquareTerminal)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(move |_, window, cx| {
                let _ = chat.update(cx, |chat, cx| chat.show_shell(&session, window, cx));
            });
        let (row, session) = (self.me.clone(), pin.session.clone());
        let items: Items = Rc::new(move || {
            let (row, session) = (row.clone(), session.clone());
            Menu::default()
                .item(t!("workspace.unpin").into_owned(), move |_, cx| {
                    let _ = row.update(cx, |this, cx| this.unpin(Pinned::Shell(session.clone()), cx));
                })
                .icon(IconName::PinOff)
                .build()
        });
        wrapped(&id, pill, items, window, cx)
    }
}

/// What a right-click on a pin unpins.
enum Pinned {
    Side(Tab),
    Shell(String),
}

/// A pill with a right-click menu, wrapped in its own element (the pill keeps its id).
fn wrapped(id: &SharedString, pill: impl IntoElement, items: Items, window: &mut Window, cx: &mut App) -> AnyElement {
    let key = SharedString::from(format!("{id}-wrap"));
    crate::ui::menu::on_right_click(
        &ElementId::from(key.clone()),
        div().id(key).test_support().child(pill),
        items,
        None,
        window,
        cx,
    )
}

impl Render for TitleRow {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl TitleRow {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let Some(chat) = self.chat.upgrade() else {
            return div().into_any_element();
        };
        let memory = memory(cx);
        let folder = self.has_folder(cx);
        let shown = chat.read(cx).side.as_ref().and_then(|s| s.current);
        let mut pins: Vec<AnyElement> = Vec::new();
        // A shared channel says so, with how many people: "Compartilhado · 3 pessoas", opening Membros.
        let people = self
            .store
            .read(cx)
            .chat(&self.chat_id)
            .filter(|c| zorel_model::people::is_shared(c))
            .map(|c| c.people.len());
        if let Some(n) = people {
            let chat = self.chat.clone();
            pins.push(
                Button::new("title-shared", tn("channel.shared", n as i64))
                    .icon(IconName::Users)
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        let _ = chat.update(cx, |chat, cx| chat.open_tab(Tab::Members, cx));
                    })
                    .into_any_element(),
            );
        }
        for id in &memory.side_pins {
            let Some(tab) = Tab::from_id(id) else { continue };
            if tab.folder_only() && !folder {
                continue;
            }
            pins.push(self.side_pin(tab, shown == Some(tab), window, cx));
        }
        for pin in memory.shell_pins(&self.chat_id) {
            pins.push(self.shell_pin(pin, window, cx));
        }
        div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X1))
            .children(pins)
            .into_any_element()
    }
}

/// The chat's title row, kept with the window: made on first use, then reused while the chat is open.
pub fn title_row(chat: &Entity<ChatScreen>, window: &mut Window, cx: &mut App) -> Entity<TitleRow> {
    ensure(cx);
    let (chat_id, store) = {
        let screen = chat.read(cx);
        (screen.chat_id.clone(), screen.store.clone())
    };
    let key = SharedString::from(format!("chat-title-{chat_id}"));
    let chat = chat.clone();
    window.use_keyed_state(key, cx, move |_, cx| TitleRow::new(&chat, chat_id, store, cx))
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: the module imports no glob, so nothing shadows it.
    use std::cell::RefCell;
    use std::rc::Rc;
    use std::time::Duration;

    use gpui_kit::{
        AnyWindowHandle, AppContext as _, Context, Entity, IntoElement, Render, TestAppContext, Window,
        test::TestWindowExt,
    };
    use rust_i18n::t;
    use serde_json::{Value, json};
    use zorel_model::workspace::{ShellPin, Workspace as Pins};

    use super::{Saved, TitleRow, memory, title_row};
    use crate::{
        net::types::{Chat, GitStatus},
        screens::{
            agents::testing::{host, recording_engine, store_at},
            chat::{ChatScreen, draws, side::Tab},
        },
        state::{prefs::Prefs, store::Store},
    };

    /// The chat's title row, drawn over the chat it belongs to. Both are kept for the test to read and change.
    struct Strip {
        chat: Entity<ChatScreen>,
        row_slot: Rc<RefCell<Option<Entity<TitleRow>>>>,
    }

    impl Render for Strip {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let row = title_row(&self.chat, window, cx);
            *self.row_slot.borrow_mut() = Some(row.clone());
            row
        }
    }

    /// A window with the chat `chat-1` and its title row, over `store`. The pins are set on the app's memory directly,
    /// so the test writes nothing to disk. The window is the app's kind (its root takes dialogs and menus).
    fn strip(
        cx: &mut TestAppContext,
        store: Entity<Store>,
        pins: Pins,
    ) -> (AnyWindowHandle, Entity<ChatScreen>, Entity<TitleRow>) {
        cx.update(|cx| {
            cx.set_global(Prefs::default());
            cx.set_global(Saved(pins));
        });
        let chat_slot: Rc<RefCell<Option<Entity<ChatScreen>>>> = Rc::default();
        let row_slot: Rc<RefCell<Option<Entity<TitleRow>>>> = Rc::default();
        let (keep_chat, keep_row) = (chat_slot.clone(), row_slot.clone());
        let window: AnyWindowHandle = host(cx, move |window, cx| {
            let chat = cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx));
            *keep_chat.borrow_mut() = Some(chat.clone());
            cx.new(|_| Strip {
                chat,
                row_slot: keep_row,
            })
        })
        .into();
        let chat = chat_slot.borrow().clone().expect("the chat is made");
        // The title row is made by the first draw.
        frame(cx, window);
        let row = row_slot.borrow().clone().expect("the title row is drawn");
        (window, chat, row)
    }

    /// Draws the window a few times, the way a real window keeps drawing while what it drew still asks for it (a menu
    /// is placed on the frame after its trigger is).
    fn frame(cx: &mut TestAppContext, window: AnyWindowHandle) {
        cx.executor().advance_clock(Duration::from_secs(1));
        cx.run_until_parked();
        for _ in 0..3 {
            cx.update_window(window, |_, window, cx| window.render_frame(cx))
                .expect("the window is open");
        }
    }

    /// Draws a frame, then whether an element with this id is on it.
    fn shows(cx: &mut TestAppContext, window: AnyWindowHandle, id: &str) -> bool {
        frame(cx, window);
        cx.update_window(window, |_, window, _| window.try_find(id.to_string()).is_some())
            .expect("the window is open")
    }

    fn press(cx: &mut TestAppContext, window: AnyWindowHandle, id: &str) {
        let id = id.to_string();
        cx.update_window(window, move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    /// The chat `chat-1` in project `p1`, which has a folder (the folder-only pins need one), and `worktree`.
    fn folder_store(s: &mut crate::state::store::StoreData, worktree: Value) {
        s.loaded = true;
        s.projects = serde_json::from_value(json!([{
            "id": "p1", "name": "App", "brief": "", "path": "/Users/me/app", "agentIds": [], "teamIds": [],
            "sharedBrowser": false, "createdAt": 1
        }]))
        .expect("a project");
        let chat: Chat = serde_json::from_value(json!({
            "id": "chat-1", "projectId": "p1", "agentIds": [], "title": "Ideas", "parentId": null,
            "accountId": null, "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "",
            "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "learnedUntil": 0, "position": null, "worktree": worktree,
            "agentWorktrees": {}, "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
        }))
        .expect("a chat");
        s.chats.chats = vec![chat];
    }

    fn git_status(repo: bool, branch: Option<&str>, ahead: u32, files: usize) -> GitStatus {
        let files: Vec<Value> = (0..files)
            .map(|i| json!({ "path": format!("file{i}.rs"), "status": "modified" }))
            .collect();
        serde_json::from_value(json!({
            "repo": repo, "branch": branch, "base": null, "upstream": null, "ahead": ahead, "behind": 0,
            "files": files, "conflicts": [], "remote": true, "gh": false, "pr": null, "commits": []
        }))
        .expect("a git status")
    }

    // Pinned Git tab (parity 4.1): the branch pill is in the title row only in a repository, shows the changed files
    // and the commits to push it has, a folder icon for a worktree, and opens the Git tab.
    fn a_pinned_git_tab_shows_its_branch_pill_in_a_repository_checks(cx: &mut TestAppContext) {
        let mut pins = Pins::default();
        assert!(pins.toggle_side_pin(Tab::Git.id()), "the Git tab is pinned");
        let (url, _sent) = recording_engine();
        let store = store_at(cx, &url, |s| folder_store(s, Value::Null));
        let (window, chat, _) = strip(cx, store, pins);
        assert!(
            !shows(cx, window, "title-pin-git"),
            "a chat whose folder is no repository shows no branch pill"
        );

        chat.update(cx, |c, cx| {
            c.git.status = Some(git_status(true, Some("main"), 2, 1));
            cx.notify();
        });
        assert!(shows(cx, window, "title-pin-git"), "a repository shows its branch pill");
        let named = cx
            .update_window(window, |_, window, _| {
                window.find("title-pin-git".to_string()).label() == Some("main")
            })
            .expect("the window is open");
        assert!(named, "the pill names the branch");
        assert!(shows(cx, window, "title-pin-git-files"), "with the changed files");
        assert!(shows(cx, window, "title-pin-git-ahead"), "and the commits to push");
        assert!(
            shows(cx, window, "title-pin-git-branch"),
            "a plain checkout has the branch icon"
        );
        assert!(!shows(cx, window, "title-pin-git-worktree"), "and no worktree folder");

        press(cx, window, "title-pin-git");
        assert!(
            chat.read_with(cx, |c, _| c.side.as_ref().and_then(|s| s.current) == Some(Tab::Git)),
            "the pill opens the Git tab"
        );
    }

    #[gpui_kit::test]
    async fn a_pinned_git_tab_shows_its_branch_pill_in_a_repository(cx: &mut TestAppContext) {
        a_pinned_git_tab_shows_its_branch_pill_in_a_repository_checks(cx);
    }

    // A worktree's pill shows the folder icon, and a chat with no branch name shows the detached line in the pill.
    fn a_worktree_pill_shows_its_folder_checks(cx: &mut TestAppContext) {
        let mut pins = Pins::default();
        pins.toggle_side_pin(Tab::Git.id());
        let (url, _sent) = recording_engine();
        let store = store_at(cx, &url, |s| folder_store(s, json!("/Users/me/app-feature")));
        let (window, chat, _) = strip(cx, store, pins);
        chat.update(cx, |c, cx| {
            c.git.status = Some(git_status(true, None, 0, 0));
            cx.notify();
        });
        assert!(
            shows(cx, window, "title-pin-git"),
            "a worktree in a repository shows the pill"
        );
        let detached = t!("git.detached").into_owned();
        let named = cx
            .update_window(window, move |_, window, _| {
                window.find("title-pin-git".to_string()).label() == Some(detached.as_str())
            })
            .expect("the window is open");
        assert!(named, "a detached checkout says so in the pill");
        assert!(
            shows(cx, window, "title-pin-git-worktree"),
            "with the folder icon of a worktree"
        );
        assert!(!shows(cx, window, "title-pin-git-branch"), "not the branch icon");
        assert!(!shows(cx, window, "title-pin-git-files"), "no changed files, no count");
        assert!(!shows(cx, window, "title-pin-git-ahead"), "nothing to push, no count");
    }

    #[gpui_kit::test]
    async fn a_worktree_pill_shows_its_folder(cx: &mut TestAppContext) {
        a_worktree_pill_shows_its_folder_checks(cx);
    }

    /// A pinned shell shows in the title row (parity 4.1), and its right-click Unpin takes it out of the row and off
    /// the saved pins.
    fn a_pinned_shell_shows_in_the_title_row_and_unpin_takes_it_out_checks(cx: &mut TestAppContext) {
        let mut pins = Pins::default();
        pins.toggle_shell_pin(
            "chat-1",
            ShellPin {
                session: "s1".to_string(),
                label: "zsh".to_string(),
            },
        );
        let (url, _sent) = recording_engine();
        let store = store_at(cx, &url, |s| folder_store(s, Value::Null));
        let (window, _, _) = strip(cx, store, pins);
        assert!(
            shows(cx, window, "title-shell-s1-wrap"),
            "the pinned shell is in the title row"
        );

        cx.update_window(window, |_, window, cx| window.right_click("title-shell-s1-wrap", cx))
            .expect("the window is open");
        frame(cx, window);
        press(cx, window, "title-shell-s1-wrap-item-0");
        assert!(
            !shows(cx, window, "title-shell-s1-wrap"),
            "Unpin takes the shell out of the row"
        );
        assert!(
            !cx.update(|cx| memory(cx).shell_pinned("chat-1", "s1")),
            "and out of the saved pins"
        );
    }

    #[gpui_kit::test]
    async fn a_pinned_shell_shows_in_the_title_row_and_unpin_takes_it_out(cx: &mut TestAppContext) {
        a_pinned_shell_shows_in_the_title_row_and_unpin_takes_it_out_checks(cx);
    }

    /// A side tab pinned from the panel shows in the chat's title row (parity 4.1): its pill is there, and an unpinned tab
    /// has none. The pins are set on the app's memory directly, so the test writes nothing to disk.
    #[gpui_kit::test]
    async fn a_pinned_side_tab_shows_in_the_title_row(cx: &mut TestAppContext) {
        let mut pins = Pins::default();
        assert!(pins.toggle_side_pin(Tab::Browser.id()), "the tab is pinned");
        let store = draws::store(cx);
        let (window, _, _) = strip(cx, store, pins);
        assert!(
            shows(cx, window, "title-pin-browser-wrap"),
            "the pinned Browser tab is in the title row"
        );
        assert!(
            !shows(cx, window, "title-pin-terminal-wrap"),
            "a tab that is not pinned is not"
        );
    }
}
