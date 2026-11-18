// A chat's background processes, in its header (parity 6.30; the web app's src/features/processes.tsx ChatProcesses): how many
// servers, shells and agent sessions the chat keeps running, with the CPU and memory of each and a Stop on it, and See
// all, which opens Settings › Processes. Nothing shows when there are none. The list is read when the chat opens, when
// its status changes, and every five seconds while the panel is open: nothing polls with the panel shut.
use std::time::Duration;

use gpui_kit::{assets::IconName, component::popover::Popover, prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_model::processes::{self as rules, ChatProcess, Kind, Stop};
use zorel_wire::{http::uri_encode, types::ProcessList};

use crate::{
    format, runtime,
    state::store::{StatusChanged, Store},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        layout, space,
        type_scale::{Step, TypeStep},
    },
};

/// How often the list is read while the panel is open (the web's `useProcesses(5000)`).
const EVERY: Duration = Duration::from_secs(5);

/// What the header asks of its chat: the panel's See all opens Settings › Processes.
pub enum ProcessesEvent {
    SeeAll,
}

impl EventEmitter<ProcessesEvent> for ChatProcesses {}

pub struct ChatProcesses {
    chat_id: String,
    store: Entity<Store>,
    /// The last list the engine sent (rows of other chats are left out when drawn); kept when a later read fails.
    list: Option<ProcessList>,
    open: bool,
    /// Reads the list while the panel is open; dropped (so it stops) when the panel shuts.
    poll: Option<Task<()>>,
    _status: Subscription,
}

impl ChatProcesses {
    pub fn new(chat_id: String, store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let status = cx.subscribe(&store, |this, _, changed: &StatusChanged, cx| {
            if changed.0.chat_id == this.chat_id {
                this.read(cx);
            }
        });
        let mut this = Self {
            chat_id,
            store,
            list: None,
            open: false,
            poll: None,
            _status: status,
        };
        this.read(cx);
        this
    }

    /// Reads the engine's process list again.
    fn read(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<ProcessList>("/api/processes").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(list)) => this.list = Some(list),
                    Ok(Err(e)) => eprintln!("/api/processes: {e}"),
                    Err(e) => eprintln!("/api/processes: {e}"),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The panel opens or shuts. Open, the list is read now and every few seconds while it stays open.
    fn set_open(&mut self, open: bool, cx: &mut Context<Self>) {
        self.open = open;
        self.poll = open.then(|| {
            cx.spawn(async move |this, cx| {
                loop {
                    cx.background_executor().timer(EVERY).await;
                    if this.update(cx, |this, cx| this.read(cx)).is_err() {
                        return;
                    }
                }
            })
        });
        if open {
            self.read(cx);
        }
        cx.notify();
    }

    /// Stops one process: the server, the shell or the agent's session (the engine's own endpoints, as Settings uses).
    fn stop(&mut self, stop: Stop, cx: &mut Context<Self>) {
        let path = match stop {
            Stop::Server { pid } => format!("/api/processes/servers/{pid}"),
            Stop::Terminal { chat, id } => {
                format!("/api/chats/{}/terminals/{}", uri_encode(&chat), uri_encode(&id))
            }
            Stop::Session { key } => format!("/api/processes/sessions/{}", uri_encode(&key)),
        };
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let _ = runtime::spawn(async move { http.delete(&path).await }).await;
            let _ = this.update(cx, |this, cx| this.read(cx));
        })
        .detach();
    }
}

/// A row's name, worded as the web does: a server's command and ports, a shell's label or number, a session's agent
/// (`agent`, its name as the store has it) and harness.
fn title(kind: &Kind, agent: &str) -> String {
    match kind {
        Kind::Server { command, ports } => {
            let ports: Vec<String> = ports.iter().map(|port| format!(":{port}")).collect();
            format!("{command} · {}", ports.join(" "))
        }
        Kind::Terminal { label, n, .. } => match label {
            Some(label) => label.clone(),
            None => t!("processes.shell", n = n.to_string()).into_owned(),
        },
        Kind::Session { provider, .. } => t!(
            "processes.session",
            agent = agent,
            harness = t!(format!("model.providers.{provider}")).into_owned()
        )
        .into_owned(),
    }
}

/// A row's stop is Stop for a server and Close for a shell or a session (the web's stopLabel).
fn stop_label(kind: &Kind) -> String {
    match kind {
        Kind::Server { .. } => t!("processes.stop").into_owned(),
        Kind::Terminal { .. } | Kind::Session { .. } => t!("processes.close").into_owned(),
    }
}

/// The CPU as a percent, and the memory as a size.
fn usage(cpu: f64, memory: f64) -> String {
    format!("{cpu:.0}% · {}", format::bytes(memory))
}

impl Render for ChatProcesses {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl ChatProcesses {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let Some(list) = self.list.as_ref() else {
            return div().into_any_element();
        };
        let chat = rules::of_chat(list, &self.chat_id);
        if chat.rows.is_empty() {
            return div().into_any_element();
        }
        let p = theme::palette(window);
        let count = chat.rows.len();
        let names = self.store.clone();
        let rows: Vec<AnyElement> = chat.rows.iter().map(|row| self.row(row, &names, p, cx)).collect();
        let view = cx.entity().downgrade();
        let see_all = {
            let view = view.clone();
            Button::new("chat-processes-see-all", t!("processes.seeAll").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |_, cx| cx.emit(ProcessesEvent::SeeAll));
                })
        };
        let panel = layout::panel("chat-processes-panel", p)
            .w(px(layout::LIST_W))
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .p(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_baseline()
                    .justify_between()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(zorel_model::i18n::tn("processes.inChat", count as i64)),
                    )
                    .child(
                        div()
                            .flex_none()
                            .type_size(Step::Label)
                            .text_color(p.text_muted)
                            .child(usage(chat.cpu, chat.memory)),
                    ),
            )
            .children(rows)
            .child(see_all);
        Popover::new("chat-processes")
            .anchor(Anchor::BottomRight)
            .appearance(false)
            .open(self.open)
            .on_open_change(move |open, _, cx| {
                let open = *open;
                let _ = view.update(cx, |this, cx| this.set_open(open, cx));
            })
            .trigger(
                Button::new("chat-processes-trigger", count.to_string())
                    .icon(IconName::Server)
                    .variant(Variant::Ghost)
                    .size(Size::Sm),
            )
            .child(panel)
            .into_any_element()
    }

    /// One process: its name, its CPU and memory, and its Stop (the row's id is the process's own id).
    fn row(&self, row: &ChatProcess, store: &Entity<Store>, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let agent = match &row.kind {
            Kind::Session { agent, .. } => agent.as_deref(),
            _ => None,
        };
        let agent_label = store.read(cx).agent_name(agent);
        let name = title(&row.kind, &agent_label);
        let id = match &row.stop {
            Stop::Server { pid } => format!("chat-process-server-{pid}"),
            Stop::Terminal { id, .. } => format!("chat-process-terminal-{id}"),
            Stop::Session { key } => format!("chat-process-session-{key}"),
        };
        let stop = row.stop.clone();
        let view = cx.entity().downgrade();
        div()
            .id(SharedString::from(id.clone()))
            .flex()
            .items_center()
            .gap(px(space::X2))
            .py(px(space::X1))
            .when(row.nested, |d| d.pl(px(space::X4)))
            .child(div().flex_1().min_w_0().truncate().type_size(Step::Body).child(name))
            .child(
                div()
                    .flex_none()
                    .type_size(Step::Label)
                    .text_color(p.text_muted)
                    .child(usage(row.cpu, row.memory)),
            )
            .child(
                // The app's Stop (the filled square, as on a live reply); its name and tooltip say what it does.
                Button::stop(SharedString::from(format!("{id}-stop")), stop_label(&row.kind)).on_click(
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| this.stop(stop.clone(), cx));
                    },
                ),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::title;
    use zorel_model::processes::Kind;

    #[test]
    fn a_row_is_named_after_what_it_is() {
        assert_eq!(
            title(
                &Kind::Server {
                    command: "vite".into(),
                    ports: vec![5173, 5174]
                },
                "Assistant"
            ),
            "vite · :5173 :5174"
        );
        assert_eq!(
            title(
                &Kind::Terminal {
                    label: Some("api".into()),
                    n: 2,
                    busy: false
                },
                "Assistant"
            ),
            "api"
        );
    }
}

#[cfg(test)]
mod ui_tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::{ChatProcesses, ProcessesEvent};
    use crate::{net::types::ProcessList, screens::home::harness};

    /// Two processes of chat-1 (a server and an agent's session) and one of chat-2, which the header leaves out.
    fn running() -> ProcessList {
        serde_json::from_value(json!({
            "connections": [],
            "servers": [
                { "chatIds": ["chat-1"], "command": "vite", "cpu": 4.0, "folder": "/p", "memory": 100.0, "nested": false,
                  "pid": 40.0, "ports": [5173.0], "projectId": null },
                { "chatIds": ["chat-2"], "command": "other", "cpu": 1.0, "folder": "/q", "memory": 1.0, "nested": false,
                  "pid": 41.0, "ports": [], "projectId": null }
            ],
            "sessions": [
                { "agentId": null, "chatId": "chat-1", "cpu": 2.0, "key": "s-1", "memory": 30.0, "provider": "claude-cli", "usedAt": 0.0 }
            ],
            "terminals": [],
            "usage": { "cores": 8.0, "cpu": 10.0, "memory": 1000.0, "parts": [], "totalMemory": 16000.0 }
        }))
        .expect("a process list")
    }

    fn nothing() -> ProcessList {
        serde_json::from_value(json!({
            "connections": [], "servers": [], "sessions": [], "terminals": [],
            "usage": { "cores": 8.0, "cpu": 0.0, "memory": 0.0, "parts": [], "totalMemory": 16000.0 }
        }))
        .expect("a process list")
    }

    /// The header's processes of chat-1 in a window, with `list` as the last read.
    fn header(cx: &mut TestAppContext, list: ProcessList) -> (WindowHandle<Root>, Entity<ChatProcesses>) {
        harness::globals(cx);
        let store = harness::store(cx);
        let (window, view) = cx.update(|cx| {
            let store = store.clone();
            let (window, view) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|cx| ChatProcesses::new("chat-1".to_string(), store, cx))
            })
            .expect("the window opens");
            (window.downcast::<Root>().expect("the window's root"), view)
        });
        view.update(cx, |p, cx| {
            p.list = Some(list);
            cx.notify();
        });
        (window, view)
    }

    fn drawn(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        harness::frame(cx, window, |w| w.try_find(id.to_string()).is_some())
    }

    #[gpui_kit::test]
    async fn a_chat_counts_its_processes_and_lists_them_with_stop_and_see_all(cx: &mut TestAppContext) {
        let (window, view) = header(cx, running());
        assert!(
            drawn(cx, window, "chat-processes-trigger"),
            "a chat with processes counts them in its header"
        );
        view.update(cx, |p, cx| p.set_open(true, cx));
        assert!(
            drawn(cx, window, "chat-process-server-40-stop"),
            "a server of the chat is listed, with its Stop"
        );
        assert!(
            drawn(cx, window, "chat-process-session-s-1-stop"),
            "an agent session of the chat is listed too"
        );
        assert!(
            !drawn(cx, window, "chat-process-server-41-stop"),
            "another chat's process is left out"
        );
        let asked = Rc::new(RefCell::new(0));
        let counted = asked.clone();
        let _subscription =
            cx.update(|cx| cx.subscribe(&view, move |_, _: &ProcessesEvent, _| *counted.borrow_mut() += 1));
        cx.update_window(window.into(), |_, window, cx| {
            window.click("chat-processes-see-all", cx)
        })
        .expect("the window is open");
        assert_eq!(*asked.borrow(), 1, "See all asks to open Settings › Processes");
    }

    #[gpui_kit::test]
    async fn a_chat_with_nothing_running_shows_no_count(cx: &mut TestAppContext) {
        let (window, _) = header(cx, nothing());
        assert!(
            !drawn(cx, window, "chat-processes-trigger"),
            "nothing running: no count in the header"
        );
    }
}
