// The Terminal tab (the web app's src/features/workspace.tsx › TerminalPanel): the chat's shells as tabs, each tab one to four
// panes side by side or stacked. The chat's shells are one list in tab order, and each shell names its tab, the tab's
// split and a script's label (screens/terminal.rs), so the list is the layout. Shells live on the engine: closing the
// panel or leaving the chat only detaches them, and opening the chat again lists the engine's shells and brings the
// tabs back in the layout remembered per chat (zorel_model::workspace). Closing a pane or a tab ends its shells, asking
// first when something still runs in one. Run a script opens a tab labelled with the script; Servers lists what runs
// from the folder, opens one in the Browser, or stops it.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::prelude::FluentBuilder;
use rust_i18n::t;
use zorel_model::workspace::{ShellPin, Split, TabLayout, restore};

use super::{
    workspace::{memory, update_memory},
    *,
};
use crate::{
    net::{
        terminal::Attach,
        types::{
            ChatsScriptsSuccess, ChatsScriptsSuccessItem, ChatsServersSuccess, ChatsTerminalsSuccess,
            ChatsTerminalsSuccessItem, LocalServer,
        },
    },
    runtime,
    screens::terminal::{OnText, Shell},
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        layout,
        menu::{Items, Menu},
        space,
        type_scale::{Step as TypeScale, TypeStep},
    },
};

/// Most panes one tab holds (the web's limit).
pub const MAX_PANES: usize = 4;

/// What the Terminal tab's menus offer, read when the tab opens and kept with the open panel: the project's scripts
/// (Run a script) and the servers running from the folder (Servers).
#[derive(Default)]
pub struct Caches {
    pub(super) scripts: Rc<RefCell<Vec<ChatsScriptsSuccessItem>>>,
    pub(super) servers: Rc<RefCell<Vec<LocalServer>>>,
}

/// The tab a new shell lands in next to the others: one past the highest id (ids only need to be distinct).
fn next_tab(shells: &[u32]) -> u32 {
    shells.iter().max().map_or(0, |m| m + 1)
}

impl ChatScreen {
    /// The tabs' ids in order, each once (the shells of a tab are not always next to each other after a split).
    fn tab_ids(&self, cx: &App) -> Vec<u32> {
        let mut ids: Vec<u32> = Vec::new();
        for shell in &self.shells {
            let tab = shell.read(cx).tab;
            if !ids.contains(&tab) {
                ids.push(tab);
            }
        }
        ids
    }

    /// The tab of the shell that is shown (the first tab when none is).
    fn active_tab(&self, cx: &App) -> Option<u32> {
        self.shells
            .get(self.shell_at)
            .or(self.shells.first())
            .map(|s| s.read(cx).tab)
    }

    /// The panes of a tab, left or top first.
    fn panes_of(&self, tab: u32, cx: &App) -> Vec<Entity<Shell>> {
        self.shells.iter().filter(|s| s.read(cx).tab == tab).cloned().collect()
    }

    /// Starts a shell in `tab` (its split and label as given) at `at`, or last. Its session comes when it attaches.
    fn push_shell(
        &mut self,
        tab: u32,
        split: Split,
        label: Option<String>,
        attach: Attach,
        at: Option<usize>,
        cx: &mut Context<Self>,
    ) -> usize {
        let http = self.store.read(cx).http.clone();
        let chat = self.chat_id.clone();
        let view = cx.entity().downgrade();
        let add: OnText = Rc::new(move |text, _, cx| {
            let _ = view.update(cx, |this, cx| this.add_to_chat(text, cx));
        });
        let shell = cx.new(|cx| Shell::new(http, chat, attach, Some(add), cx));
        shell.update(cx, |s, _| {
            s.tab = tab;
            s.split = split;
            s.label = label;
        });
        match at {
            Some(i) if i <= self.shells.len() => {
                self.shells.insert(i, shell);
                i
            }
            _ => {
                self.shells.push(shell);
                self.shells.len() - 1
            }
        }
    }

    /// A new tab: a plain shell, or one that runs the project script `run`. It is shown, and focused.
    pub(super) fn add_tab(&mut self, run: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        self.add_shell_tab(run, cx);
        self.focus_shell(window, cx);
        self.save_layout(cx);
        cx.notify();
    }

    /// "Abrir no Terminal" on a worktree: a new tab whose shell starts in that agent's worktree, shown and focused.
    pub(super) fn add_worktree_tab(&mut self, agent: String, window: &mut Window, cx: &mut Context<Self>) {
        self.open_tab(super::Tab::Terminal, cx);
        let tab = next_tab(&self.tab_ids(cx));
        self.shell_at = self.push_shell(tab, Split::Row, None, Attach::Worktree(agent), None, cx);
        self.focus_shell(window, cx);
        self.save_layout(cx);
        cx.notify();
    }

    /// Starts the new tab's shell and shows it (without a window: the engine's shells come in from a read in the
    /// background, and a new tab from there is not focused).
    fn add_shell_tab(&mut self, run: Option<String>, cx: &mut Context<Self>) {
        let tab = next_tab(&self.tab_ids(cx));
        let attach = run.clone().map_or(Attach::New, Attach::Run);
        self.shell_at = self.push_shell(tab, Split::Row, run, attach, None, cx);
    }

    /// Splits the shown tab: a new pane right of it (or below, for a column), up to four panes.
    pub(super) fn split_tab(&mut self, split: Split, window: &mut Window, cx: &mut Context<Self>) {
        let Some(tab) = self.active_tab(cx) else { return };
        let panes = self.panes_of(tab, cx);
        if panes.len() >= MAX_PANES {
            return;
        }
        for pane in &panes {
            pane.update(cx, |s, _| s.split = split);
        }
        let last = self
            .shells
            .iter()
            .rposition(|s| s.read(cx).tab == tab)
            .map_or(self.shells.len(), |i| i + 1);
        self.shell_at = self.push_shell(tab, split, None, Attach::New, Some(last), cx);
        self.focus_shell(window, cx);
        self.save_layout(cx);
        cx.notify();
    }

    /// Shows a tab: its first pane, focused.
    pub(super) fn show_tab_of(&mut self, tab: u32, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(i) = self.shells.iter().position(|s| s.read(cx).tab == tab) {
            self.shell_at = i;
            self.focus_shell(window, cx);
            cx.notify();
        }
    }

    /// A pinned shell was pressed in the title row: its tab comes to the front, in the Terminal tab.
    pub(super) fn show_shell(&mut self, session: &str, window: &mut Window, cx: &mut Context<Self>) {
        let found = self
            .shells
            .iter()
            .position(|s| s.read(cx).session.as_deref() == Some(session));
        if let Some(i) = found {
            self.shell_at = i;
            self.open_tab(super::Tab::Terminal, cx);
            self.focus_shell(window, cx);
        }
    }

    fn focus_shell(&self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(shell) = self.shells.get(self.shell_at) {
            shell.update(cx, |s, cx| s.focus(window, cx));
        }
    }

    /// Closes panes or tabs: the shells that are running something are asked about first (the engine says which).
    pub(super) fn close_shells(&mut self, gone: Vec<Entity<Shell>>, window: &mut Window, cx: &mut Context<Self>) {
        let ids: Vec<String> = gone
            .iter()
            .filter_map(|s| {
                let s = s.read(cx);
                (!s.ended).then(|| s.session.clone()).flatten()
            })
            .collect();
        if ids.is_empty() {
            return self.drop_shells(gone, window, cx);
        }
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/chats/{}/terminals", self.chat_id);
        let view = cx.entity().downgrade();
        cx.spawn_in(window, async move |_, cx| {
            let listed = runtime::spawn(async move { http.get::<ChatsTerminalsSuccess>(&path).await }).await;
            let busy = matches!(&listed, Ok(Ok(list)) if list.iter().any(|t| t.busy && ids.contains(&t.id)));
            let _ = view.update_in(cx, move |this, window, cx| {
                if !busy {
                    return this.drop_shells(gone, window, cx);
                }
                let answers = [
                    t!("workspace.closeBusyAction").into_owned(),
                    t!("common.cancel").into_owned(),
                ];
                let answers: Vec<&str> = answers.iter().map(String::as_str).collect();
                let answer = window.prompt(
                    PromptLevel::Warning,
                    &t!("workspace.closeBusyTitle"),
                    Some(&t!("workspace.closeBusyBody")),
                    &answers,
                    cx,
                );
                cx.spawn_in(window, async move |this, cx| {
                    if let Ok(0) = answer.await {
                        let _ = this.update_in(cx, |this, window, cx| this.drop_shells(gone, window, cx));
                    }
                })
                .detach();
            });
        })
        .detach();
    }

    /// Ends the shells on the engine and drops them: a tab that had none left gets a fresh shell.
    fn drop_shells(&mut self, gone: Vec<Entity<Shell>>, window: &mut Window, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        for shell in &gone {
            // The socket's kill covers a shell not attached yet; the engine's close covers one that is.
            shell.read(cx).kill();
            if let Some(session) = shell.read(cx).session.clone() {
                let (http, path) = (http.clone(), format!("/api/chats/{}/terminals/{session}", self.chat_id));
                runtime::spawn(async move {
                    if let Err(e) = http.delete(&path).await {
                        eprintln!("close terminal: {e}");
                    }
                });
                let chat_id = self.chat_id.clone();
                update_memory(cx, |m| m.drop_shell_pin(&chat_id, &session));
            }
        }
        self.shells.retain(|s| !gone.contains(s));
        if self.shells.is_empty() {
            self.add_tab(None, window, cx);
            return;
        }
        self.shell_at = self.shell_at.min(self.shells.len() - 1);
        self.focus_shell(window, cx);
        self.save_layout(cx);
        cx.notify();
    }

    /// Remembers the tabs as they are (which sessions share a tab, and how): the next open brings them back.
    pub(super) fn save_layout(&self, cx: &mut App) {
        let mut tabs: Vec<(u32, TabLayout)> = Vec::new();
        for shell in &self.shells {
            let s = shell.read(cx);
            let Some(session) = s.session.clone() else { continue };
            match tabs.iter_mut().find(|(tab, _)| *tab == s.tab) {
                Some((_, layout)) => layout.sessions.push(session),
                None => tabs.push((
                    s.tab,
                    TabLayout {
                        split: s.split,
                        sessions: vec![session],
                    },
                )),
            }
        }
        let layout: Vec<TabLayout> = tabs.into_iter().map(|(_, t)| t).collect();
        let chat_id = self.chat_id.clone();
        update_memory(cx, |m| m.set_layout(&chat_id, layout));
    }

    /// The Terminal tab opened: its menus' lists are read again, and a chat with no shell here yet takes the engine's
    /// (see `adopt_shells`).
    pub(super) fn refresh_terminals(&mut self, cx: &mut Context<Self>) {
        let Some(side) = &self.side else { return };
        let (scripts_cache, servers_cache) = (side.terminal.scripts.clone(), side.terminal.servers.clone());
        let http = self.store.read(cx).http.clone();
        let chat = self.chat_id.clone();
        cx.spawn(async move |this, cx| {
            // Each read is kept on its own: one that fails leaves its list as it was.
            let got = runtime::spawn(async move {
                let listed = http
                    .get::<ChatsTerminalsSuccess>(&format!("/api/chats/{chat}/terminals"))
                    .await
                    .ok();
                let scripts = http
                    .get::<ChatsScriptsSuccess>(&format!("/api/chats/{chat}/scripts"))
                    .await
                    .ok();
                let servers = http
                    .get::<ChatsServersSuccess>(&format!("/api/chats/{chat}/servers"))
                    .await
                    .ok();
                (listed, scripts, servers)
            })
            .await;
            let (listed, scripts, servers) = got.unwrap_or((None, None, None));
            let _ = this.update(cx, |this, cx| {
                if let Some(list) = scripts {
                    *scripts_cache.borrow_mut() = list.0;
                }
                if let Some(list) = servers {
                    *servers_cache.borrow_mut() = list.0;
                }
                match listed {
                    Some(list) => this.adopt_shells(list.0, cx),
                    // The engine's list is out of reach: a shell opens anyway, so the tab is never empty.
                    None if this.shells.is_empty() => this.adopt_shells(Vec::new(), cx),
                    None => {}
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The engine's shells come into the tabs: with none here yet, the remembered tabs come back (only the shells the
    /// engine still has, each once) and a shell no remembered tab holds gets one of its own; otherwise only the shells
    /// this chat does not show yet are added, each as a tab of its own.
    fn adopt_shells(&mut self, listed: Vec<ChatsTerminalsSuccessItem>, cx: &mut Context<Self>) {
        let alive: Vec<String> = listed.iter().map(|t| t.id.clone()).collect();
        let label_of = |id: &str| listed.iter().find(|t| t.id == id).and_then(|t| t.label.clone());
        if self.shells.is_empty() {
            let saved = memory(cx).layout(&self.chat_id).to_vec();
            for tab in restore(&saved, &alive) {
                let id = next_tab(&self.tab_ids(cx));
                for session in tab.sessions {
                    let label = label_of(&session);
                    self.push_shell(id, tab.split, label, Attach::Session(session), None, cx);
                }
            }
            if self.shells.is_empty() {
                self.add_shell_tab(None, cx);
            }
        } else {
            let known: Vec<String> = self.shells.iter().filter_map(|s| s.read(cx).session.clone()).collect();
            for session in alive.into_iter().filter(|id| !known.contains(id)) {
                let label = label_of(&session);
                let tab = next_tab(&self.tab_ids(cx));
                self.push_shell(tab, Split::Row, label, Attach::Session(session), None, cx);
            }
        }
        self.shell_at = self.shell_at.min(self.shells.len().saturating_sub(1));
        self.save_layout(cx);
    }

    /// Pins or unpins a shell in the title row (its session names it; the label is what the row shows).
    fn toggle_shell_pin(&self, session: &str, label: String, cx: &mut App) {
        let chat_id = self.chat_id.clone();
        let pin = ShellPin {
            session: session.to_string(),
            label,
        };
        update_memory(cx, |m| m.toggle_shell_pin(&chat_id, pin));
    }

    /// The Terminal tab: the strip of tabs (with split, Run a script, Servers and a new shell), and the shown tab's panes.
    pub(super) fn terminal_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.shells.is_empty() {
            // The engine's shells are on their way (see `refresh_terminals`).
            return div()
                .flex()
                .justify_center()
                .py(px(space::X10))
                .child(Loader::new("terminal-loading").size(icon::MD))
                .into_any_element();
        }
        let active = self.active_tab(cx);
        let tabs = self.tab_ids(cx);
        let closable = tabs.len() > 1 || self.shells.iter().all(|s| s.read(cx).ended);
        let view = cx.entity().downgrade();
        let mut strip: Vec<AnyElement> = Vec::new();
        for (index, &tab) in tabs.iter().enumerate() {
            let panes = self.panes_of(tab, cx);
            let first = panes[0].read(cx);
            let name = match &first.label {
                Some(label) => label.clone(),
                None => t!(
                    "workspace.shell",
                    n = if first.n > 0 { first.n } else { index as u32 + 1 }
                )
                .into_owned(),
            };
            let (session, script, ended) = (
                first.session.clone(),
                first.label.is_some(),
                panes.iter().all(|s| s.read(cx).ended),
            );
            let pinned = session
                .as_deref()
                .is_some_and(|id| memory(cx).shell_pinned(&self.chat_id, id));
            let selected = Some(tab) == active;
            let pill = div()
                .id(SharedString::from(format!("shell-tab-{tab}")))
                .role(Role::Tab)
                .aria_label(name.clone())
                .aria_selected(selected)
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X1))
                .pl(px(space::X2_5))
                .pr(px(space::X1))
                .h(px(tokens::CONTROL_H_SM))
                .rounded(px(tokens::RADIUS_CONTROL_SM))
                .type_size(TypeScale::Body)
                .map(|d| {
                    if selected {
                        d.bg(p.bg_control).text_color(p.text)
                    } else {
                        d.text_color(p.text_muted)
                    }
                })
                .when(ended, |d| d.text_color(p.text_dim))
                .hover(|s| s.bg(p.bg_control))
                .child(icon(IconName::SquareTerminal, icon::XS))
                .when(script, |d| d.child(icon(IconName::Play, icon::XS)))
                .child(name.clone())
                .when(panes.len() > 1, |d| {
                    d.child(div().text_color(p.text_dim).child(format!("· {}", panes.len())))
                })
                .when(pinned, |d| {
                    d.child(
                        div()
                            .id(SharedString::from(format!("shell-tab-pinned-{tab}")))
                            .role(Role::Image)
                            .aria_label(t!("workspace.pinned").into_owned())
                            .child(icon(IconName::Pin, icon::XS).text_color(p.text_dim)),
                    )
                })
                .when(closable, |d| {
                    d.child(
                        Button::icon_only(
                            SharedString::from(format!("shell-close-{tab}")),
                            IconName::X,
                            t!("workspace.closeShellNamed", name = name.clone()).into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(cx.listener(move |this, _, window, cx| {
                            let gone = this.panes_of(tab, cx);
                            this.close_shells(gone, window, cx);
                        })),
                    )
                })
                .on_click(cx.listener(move |this, _, window, cx| this.show_tab_of(tab, window, cx)));
            // Right-click: pin the tab (its first shell), or close it.
            let items_view = view.clone();
            let items: Items = Rc::new(move || {
                let mut menu = Menu::default();
                if let Some(session) = session.clone() {
                    let (view, label) = (items_view.clone(), name.clone());
                    let pin_label = if pinned {
                        t!("workspace.unpin").into_owned()
                    } else {
                        t!("workspace.pin").into_owned()
                    };
                    menu = menu
                        .item(pin_label, move |_, cx| {
                            let _ = view.update(cx, |this, cx| {
                                this.toggle_shell_pin(&session, label.clone(), cx);
                                cx.notify();
                            });
                        })
                        .icon(if pinned { IconName::PinOff } else { IconName::Pin });
                }
                if closable {
                    let view = items_view.clone();
                    menu = menu
                        .item(
                            t!("workspace.closeShellNamed", name = name.clone()).into_owned(),
                            move |window, cx| {
                                let _ = view.update(cx, |this, cx| {
                                    let gone = this.panes_of(tab, cx);
                                    this.close_shells(gone, window, cx);
                                });
                            },
                        )
                        .icon(IconName::X);
                }
                menu.build()
            });
            strip.push(crate::ui::menu::on_right_click(
                &ElementId::from(SharedString::from(format!("shell-tab-menu-{tab}"))),
                pill,
                items,
                None,
                window,
                cx,
            ));
        }
        // Split, Run a script, Servers and a new shell: the tools of the strip.
        let shown_panes = active.map_or(0, |tab| self.panes_of(tab, cx).len());
        let mut tools: Vec<AnyElement> = Vec::new();
        if shown_panes < MAX_PANES && active.is_some() {
            tools.push(
                Button::icon_only(
                    "terminal-split-right",
                    IconName::PanelRight,
                    t!("workspace.splitRight").into_owned(),
                )
                .size(Size::Xs)
                .variant(Variant::Ghost)
                .on_click(cx.listener(|this, _, window, cx| this.split_tab(Split::Row, window, cx)))
                .into_any_element(),
            );
            tools.push(
                Button::icon_only(
                    "terminal-split-down",
                    IconName::PanelBottom,
                    t!("workspace.splitDown").into_owned(),
                )
                .size(Size::Xs)
                .variant(Variant::Ghost)
                .on_click(cx.listener(|this, _, window, cx| this.split_tab(Split::Col, window, cx)))
                .into_any_element(),
            );
        }
        if let Some(side) = &self.side {
            let scripts = side.terminal.scripts.clone();
            if !scripts.borrow().is_empty() {
                let items_view = view.clone();
                let items: Items = Rc::new(move || {
                    let mut menu = Menu::default();
                    for script in scripts.borrow().iter() {
                        let (view, name) = (items_view.clone(), script.name.clone());
                        menu = menu
                            .item(script.name.clone(), move |window, cx| {
                                let _ = view.update(cx, |this, cx| this.add_tab(Some(name.clone()), window, cx));
                            })
                            .hint(script.command.clone(), false);
                    }
                    menu.build()
                });
                tools.push(
                    crate::ui::menu::dropdown(
                        "terminal-scripts",
                        Button::icon_only(
                            "terminal-scripts-trigger",
                            IconName::Play,
                            t!("workspace.runScript").into_owned(),
                        )
                        .size(Size::Xs)
                        .variant(Variant::Ghost),
                        items,
                    )
                    .into_any_element(),
                );
            }
            tools.push(self.servers_menu(side.terminal.servers.clone(), view.clone()));
        }
        tools.push(
            Button::icon_only("terminal-new", IconName::Plus, t!("workspace.newShell").into_owned())
                .size(Size::Xs)
                .variant(Variant::Ghost)
                .on_click(cx.listener(|this, _, window, cx| this.add_tab(None, window, cx)))
                .into_any_element(),
        );
        let head = div()
            .id("shell-strip")
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X1))
            .px(px(space::X3))
            .py(px(space::X1_5))
            .overflow_x_scroll()
            .border_b_1()
            .border_color(p.border)
            .children(strip)
            .child(div().flex_1())
            .children(tools);
        let body = match active {
            Some(tab) => self.tab_body(tab, window, cx),
            None => div().into_any_element(),
        };
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(head)
            .child(div().flex_1().min_h_0().child(body))
            .into_any_element()
    }

    /// The shown tab's panes: one shell, or the panes side by side (or stacked) with a close on each.
    fn tab_body(&mut self, tab: u32, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let panes = self.panes_of(tab, cx);
        if panes.len() == 1 {
            return div().size_full().child(panes[0].clone()).into_any_element();
        }
        let split = panes[0].read(cx).split;
        let cells: Vec<AnyElement> = panes
            .iter()
            .enumerate()
            .map(|(i, pane)| {
                let key = pane
                    .read(cx)
                    .session
                    .clone()
                    .unwrap_or_else(|| format!("pane-{tab}-{i}"));
                let close = pane.clone();
                div()
                    .id(SharedString::from(format!("pane-{key}")))
                    .relative()
                    .flex_1()
                    .min_w_0()
                    .min_h_0()
                    .child(pane.clone())
                    .child(
                        div().absolute().top(px(space::X1)).right(px(space::X2)).child(
                            Button::icon_only(
                                SharedString::from(format!("pane-close-{key}")),
                                IconName::X,
                                t!("workspace.closePane", n = i as u32 + 1).into_owned(),
                            )
                            .size(Size::Xs)
                            .variant(Variant::Ghost)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.close_shells(vec![close.clone()], window, cx);
                            })),
                        ),
                    )
                    .into_any_element()
            })
            .collect();
        let grid = match split {
            Split::Row => div().flex().flex_row(),
            Split::Col => div().flex().flex_col(),
        };
        grid.size_full()
            .gap(px(layout::HAIRLINE))
            .bg(p.border)
            .children(cells)
            .into_any_element()
    }

    /// Servers: the servers running from the folder, each port opens in the Browser, and each stops.
    fn servers_menu(&self, servers: Rc<RefCell<Vec<LocalServer>>>, view: WeakEntity<ChatScreen>) -> AnyElement {
        let chat_id = self.chat_id.clone();
        let items: Items = Rc::new(move || {
            let list = servers.borrow();
            let mut menu = Menu::default();
            if list.is_empty() {
                menu = menu.item(t!("workspace.noServers").into_owned(), |_, _| {});
            }
            for server in list.iter() {
                for port in &server.ports {
                    let (view, url) = (view.clone(), format!("http://localhost:{port}"));
                    menu = menu
                        .item(format!("localhost:{port}"), move |window, cx| {
                            let _ = view.update(cx, |this, cx| this.open_page(url.clone(), window, cx));
                        })
                        .hint(server.command.clone(), false);
                }
                let (view, pid, chat_id) = (view.clone(), server.pid as u64, chat_id.clone());
                menu = menu
                    .danger(t!("workspace.stopServer").into_owned(), move |_, cx| {
                        let _ = view.update(cx, |this, cx| this.stop_server(&chat_id, pid, cx));
                    })
                    .hint(server.command.clone(), true);
            }
            menu.build()
        });
        crate::ui::menu::dropdown(
            "terminal-servers",
            Button::icon_only(
                "terminal-servers-trigger",
                IconName::Server,
                t!("workspace.servers").into_owned(),
            )
            .size(Size::Xs)
            .variant(Variant::Ghost),
            items,
        )
        .into_any_element()
    }

    /// Stops a server of the folder, then reads the list again.
    fn stop_server(&mut self, chat_id: &str, pid: u64, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/chats/{chat_id}/servers/{pid}");
        runtime::spawn(async move {
            if let Err(e) = http.delete(&path).await {
                eprintln!("stop server: {e}");
            }
        });
        self.refresh_terminals(cx);
    }
}

#[cfg(test)]
mod tests {
    use super::next_tab;

    #[test]
    fn a_new_tab_takes_the_next_id_after_the_highest() {
        assert_eq!(next_tab(&[]), 0);
        assert_eq!(next_tab(&[0, 1, 0]), 2);
        assert_eq!(next_tab(&[4]), 5);
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::{AnyWindowHandle, AppContext as _, Entity, TestAppContext};
    use zorel_model::workspace::Split;

    use crate::{
        screens::chat::{
            ChatScreen,
            draws::{Host, frame, store},
        },
        state::prefs::Prefs,
    };

    /// A tab splits into at most four panes, a split asked for past that is refused, and closing one pane leaves the
    /// others (no session yet, so nothing asks first). The panel draws the panes.
    #[gpui_kit::test]
    async fn a_tab_holds_four_panes_at_most_and_a_pane_closes_alone(cx: &mut TestAppContext) {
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

        cx.update_window(window, |_, window, cx| {
            chat.update(cx, |chat, cx| chat.add_tab(None, window, cx));
        })
        .expect("the chat window is open");
        for split in [Split::Row, Split::Row, Split::Col, Split::Row] {
            cx.update_window(window, |_, window, cx| {
                chat.update(cx, |chat, cx| chat.split_tab(split, window, cx));
            })
            .expect("the chat window is open");
        }
        frame(cx, window);

        let panes = chat.read_with(cx, |chat, cx| {
            chat.shells
                .iter()
                .map(|s| (s.read(cx).tab, s.read(cx).split))
                .collect::<Vec<_>>()
        });
        assert_eq!(panes.len(), 4, "four panes at most: the fifth split is refused");
        assert!(
            panes
                .iter()
                .all(|(tab, split)| *tab == panes[0].0 && *split == Split::Col),
            "the panes share their tab and its column split; the fourth split, past four panes, changed nothing"
        );

        let second = chat.read_with(cx, |chat, _| chat.shells[1].clone());
        cx.update_window(window, |_, window, cx| {
            chat.update(cx, |chat, cx| chat.close_shells(vec![second], window, cx));
        })
        .expect("the chat window is open");
        frame(cx, window);
        assert_eq!(
            chat.read_with(cx, |chat, _| chat.shells.len()),
            3,
            "only that pane closed"
        );
    }
}
