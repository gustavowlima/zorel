// Settings › Processes (the web app's src/features/processes.tsx): Zorel's use with a little personality on top (how it
// feels now, memory and CPU live), its last 24 hours as a chart (a reading every 5 minutes, kept by the engine) and
// where it goes by part; then what runs in the background now, read every 5 s while the section shows: servers the
// agents started (Stop), shells (Close), agent sessions (Close), connections (Disconnect), each with its use.
use super::*;

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    format,
    net::types::{ChatStatusState, ProcessList, UsageSample},
    state::connection::ConnectionState,
    ui::{
        button::{Button, Size, Variant},
        chart,
        face::AgentFace,
    },
};

/// How often the 24-hour history is read again while the section shows (the engine adds a reading every 5 minutes).
const HISTORY_EVERY: std::time::Duration = std::time::Duration::from_secs(60);
const DAY_MS: f64 = 24. * 60. * 60. * 1000.;

/// Where a process's line opens: its chat, its server's page, or Settings › Connectors.
#[derive(Clone)]
enum Target {
    Chat(String),
    Url(String),
    Connectors,
}

/// What one process line shows: its name, whose it is, its use (none: "–"), where it opens, and its action.
struct ProcessLine {
    key: String,
    title: String,
    detail: String,
    usage: Option<(f64, f64)>,
    open: Option<Target>,
    action: Option<AnyElement>,
    nested: bool,
}

#[derive(Default)]
pub struct Processes {
    list: Option<ProcessList>,
    /// The list could not be read (Try again reads it again; a list shown already stays).
    failed: bool,
    polling: Option<Task<()>>,
    history: Vec<UsageSample>,
    history_at: Option<std::time::Instant>,
    /// The memory each other running workspace's engine uses (spec 023), read with the list.
    engines: std::collections::HashMap<String, f64>,
}

/// How Zorel feels now, by how much of the computer it takes: its i18n key under processes.usage.mood.
fn mood(cpu: f64, memory: f64, total: f64) -> &'static str {
    let share = memory / total.max(1.);
    if cpu >= 150. || share >= 0.25 {
        "busy"
    } else if cpu >= 25. || share >= 0.08 {
        "working"
    } else {
        "calm"
    }
}

impl Settings {
    fn load_processes(&mut self, cx: &mut Context<Self>) {
        self.load_engines(cx);
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<ProcessList>("/api/processes").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(l)) => {
                        this.processes.list = Some(l);
                        this.processes.failed = false;
                    }
                    _ => this.processes.failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Each other running workspace's memory, from its own engine (the open one's is the list's).
    fn load_engines(&mut self, cx: &mut Context<Self>) {
        let current = crate::app::current_place(cx);
        for id in crate::shell::workspaces::Workspaces::get(cx).ids() {
            let http = crate::app::workspace_connection(&id, cx).and_then(|c| c.read(cx).http.clone());
            let Some(http) = http.filter(|_| id != current) else {
                self.processes.engines.remove(&id);
                continue;
            };
            cx.spawn(async move |this, cx| {
                let got = runtime::spawn(async move { http.get::<ProcessList>("/api/processes").await }).await;
                let _ = this.update(cx, |this, cx| {
                    match got {
                        Ok(Ok(l)) => this.processes.engines.insert(id, l.usage.memory),
                        _ => this.processes.engines.remove(&id),
                    };
                    cx.notify();
                });
            })
            .detach();
        }
    }

    /// The workspaces' engines (spec 023): each one's state and memory, with Stop or Start (never the open one's Stop).
    fn engines_group(&self, l: &ProcessList, window: &Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let workspaces = crate::shell::workspaces::Workspaces::get(cx).workspaces.clone();
        if workspaces.len() < 2 {
            return None;
        }
        let current = crate::app::current_place(cx);
        let rows = workspaces
            .into_iter()
            .map(|w| {
                let state = crate::app::workspace_connection(&w.id, cx).map(|c| match &c.read(cx).state {
                    ConnectionState::Ready | ConnectionState::Reconnecting => 1,
                    ConnectionState::Starting => 0,
                    _ => 2,
                });
                let open = w.id == current;
                let memory = if open {
                    Some(l.usage.memory)
                } else {
                    self.processes.engines.get(&w.id).copied()
                };
                let hint = match (state, memory) {
                    (Some(1), Some(m)) => t!("workspaces.memory", memory = format::bytes(m)).into_owned(),
                    (Some(1), None) => t!("workspaces.running").into_owned(),
                    (Some(0), _) => t!("workspaces.startingState").into_owned(),
                    _ => t!("workspaces.stoppedState").into_owned(),
                };
                let id = w.id.clone();
                let control = if open {
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(t!("servers.here").into_owned())
                        .into_any_element()
                } else if state == Some(2) || state.is_none() {
                    Button::new(
                        format!("ws-engine-start-{id}"),
                        t!("workspaces.startAgain").into_owned(),
                    )
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |_, _, _, cx| {
                        crate::app::start_workspace(&id, cx);
                        cx.notify();
                    }))
                    .into_any_element()
                } else {
                    Button::new(format!("ws-engine-stop-{id}"), t!("workspaces.stop").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .disabled(state == Some(0))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            crate::app::stop_workspace(&id, cx);
                            this.processes.engines.remove(&id);
                            cx.notify();
                        }))
                        .into_any_element()
                };
                row(w.name, hint, control, p)
            })
            .collect();
        Some(
            group_with(
                t!("workspaces.engines").into_owned(),
                Some(t!("workspaces.enginesHint").into_owned()),
                None,
                rows,
                p,
            )
            .into_any_element(),
        )
    }

    fn load_history(&mut self, cx: &mut Context<Self>) {
        let fresh = self.processes.history_at.is_some_and(|at| at.elapsed() < HISTORY_EVERY);
        if fresh {
            return;
        }
        self.processes.history_at = Some(std::time::Instant::now());
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<UsageSample>>("/api/processes/history").await }).await;
            if let Ok(Ok(h)) = got {
                let _ = this.update(cx, |this, cx| {
                    this.processes.history = h;
                    cx.notify();
                });
            }
        })
        .detach();
    }

    fn end_process(&mut self, path: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let _ = runtime::spawn(async move { http.delete(&path).await }).await;
            let _ = this.update(cx, |this, cx| this.load_processes(cx));
        })
        .detach();
    }

    /// One process as a line: its name and whose it is (the name opens it when it can be opened), its CPU and memory in
    /// fixed columns ("–" for a turn, which runs in its session, and a remote connection), and its action. A nested one
    /// (a server in a shell) sits in from the left.
    fn process_line(&self, line: ProcessLine, p: &theme::tokens::Palette, cx: &mut Context<Self>) -> AnyElement {
        let ProcessLine {
            key,
            title,
            detail,
            usage,
            open,
            action,
            nested,
        } = line;
        let (cpu, memory) = match usage {
            Some((cpu, memory)) => (format!("{cpu:.0}%"), format::bytes(memory)),
            None => ("–".to_string(), "–".to_string()),
        };
        let name = div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .child(div().truncate().child(title))
            .child(
                div()
                    .truncate()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(detail),
            );
        let name = match open {
            None => name.into_any_element(),
            Some(target) => name
                .id(SharedString::from(format!("process-open-{key}")))
                .cursor_pointer()
                .rounded(px(crate::theme::tokens::RADIUS_ROW))
                .hover(|d| d.bg(p.bg_control))
                .on_click(cx.listener(move |this, _, _, cx| this.open_process(target.clone(), cx)))
                .test_support()
                .into_any_element(),
        };
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .py(px(space::X2))
            .when(nested, |d| d.pl(px(space::X6)))
            .child(name)
            .child(
                div()
                    .flex_none()
                    .w(px(64.))
                    .text_right()
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(cpu),
            )
            .child(
                div()
                    .flex_none()
                    .w(px(72.))
                    .text_right()
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(memory),
            )
            .children(action)
            .into_any_element()
    }

    /// A process's action (Stop, Close, Disconnect): a quiet button that runs `then` on this view.
    fn process_action(
        id: String,
        label: String,
        then: impl Fn(&mut Self, &mut Context<Self>) + 'static,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        Button::new(SharedString::from(id), label)
            .variant(Variant::Ghost)
            .size(Size::Xs)
            .on_click(cx.listener(move |this, _, _, cx| then(this, cx)))
            .into_any_element()
    }

    /// Opens what a process belongs to: its chat, its server's page (http or https only), or Settings › Connectors.
    fn open_process(&mut self, target: Target, cx: &mut Context<Self>) {
        match target {
            Target::Chat(id) => cx.emit(SettingsEvent::Navigate(crate::route::Route::Chat { id, at: None })),
            Target::Url(url) if web_link(&url) => cx.open_url(&url),
            Target::Url(_) => {}
            Target::Connectors => self.open(Section::Connectors, None, None, cx),
        }
    }

    /// Stops an agent's turn in its chat (the same RPC the chat's Stop sends); the list reads again on its next pass.
    fn interrupt_turn(&mut self, chat_id: String, cx: &mut Context<Self>) {
        let rpc = self.store.read(cx).rpc.clone();
        runtime::spawn(async move {
            if let Err(e) = rpc
                .call::<serde_json::Value>("interrupt", Some(json!({ "chatId": chat_id })))
                .await
            {
                eprintln!("interrupt: {e}");
            }
        });
    }

    pub(super) fn processes_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.processes.polling.is_none() {
            self.processes.polling = Some(cx.spawn(async move |this, cx| {
                loop {
                    let Ok(showing) = this.update(cx, |this, cx| {
                        let on = this.section == Section::Processes;
                        if on {
                            this.load_processes(cx);
                            this.load_history(cx);
                        }
                        on
                    }) else {
                        break;
                    };
                    if !showing {
                        let _ = this.update(cx, |this, _| this.processes.polling = None);
                        break;
                    }
                    cx.background_executor().timer(std::time::Duration::from_secs(5)).await;
                }
            }));
        }
        let Some(l) = self.processes.list.clone() else {
            if self.processes.failed {
                let view = cx.entity().downgrade();
                return crate::ui::layout::retry_row(
                    p,
                    "processes-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| this.load_processes(cx));
                    },
                )
                .into_any_element();
            }
            return div()
                .flex()
                .flex_col()
                .gap(px(space::X6))
                .child(crate::ui::skeleton::row("processes-sk-mood", window, cx))
                .child(crate::ui::skeleton::tiles("processes-sk-tiles", 2, window, cx))
                .child(crate::ui::skeleton::card("processes-sk-day", 220., window, cx))
                .into_any_element();
        };
        // Names read up front, so the rows below can use `cx` freely: the chats each process belongs to, the agents
        // working now (a chat's status, in the order of their chats), the projects, and the sessions' agents.
        let (turns, chat_titles, agent_names, project_names) = {
            let store = self.store.read(cx);
            let title = |id: &str| {
                store
                    .chat(id)
                    .map(crate::labels::chat_title)
                    .unwrap_or_else(|| t!("processes.hiddenChat").into_owned())
            };
            let mut turns: Vec<(String, String, String)> = store
                .chats
                .statuses
                .values()
                .filter(|s| matches!(s.state, ChatStatusState::Running | ChatStatusState::Waiting))
                .map(|s| {
                    let label = if s.label.is_empty() {
                        store.agent_name(s.agent_id.as_deref())
                    } else {
                        s.label.clone()
                    };
                    (s.chat_id.clone(), label, title(&s.chat_id))
                })
                .collect();
            turns.sort();
            let chat_ids = l
                .terminals
                .iter()
                .map(|t| t.chat_id.clone())
                .chain(l.sessions.iter().map(|s| s.chat_id.clone()))
                .chain(l.servers.iter().flat_map(|s| s.chat_ids.clone()));
            let chat_titles: std::collections::HashMap<String, String> = chat_ids
                .map(|id| {
                    let name = title(&id);
                    (id, name)
                })
                .collect();
            let agent_names: std::collections::HashMap<String, String> = l
                .sessions
                .iter()
                .map(|s| (s.key.clone(), store.agent_name(s.agent_id.as_deref())))
                .collect();
            let project_names: std::collections::HashMap<String, String> = store
                .projects
                .iter()
                .map(|pr| (pr.id.clone(), pr.name.clone()))
                .collect();
            (turns, chat_titles, agent_names, project_names)
        };
        // A server belongs to its one chat, or to its project when several chats use the folder.
        let owner_of = |chat_ids: &[String], project: Option<&String>| -> String {
            match chat_ids {
                [one] => chat_titles
                    .get(one)
                    .cloned()
                    .unwrap_or_else(|| t!("processes.hiddenChat").into_owned()),
                _ => project
                    .and_then(|id| project_names.get(id))
                    .cloned()
                    .unwrap_or_else(|| t!("common.general").into_owned()),
            }
        };
        let turn_rows: Vec<AnyElement> = turns
            .iter()
            .map(|(chat, label, owner)| {
                let stop = chat.clone();
                self.process_line(
                    ProcessLine {
                        key: format!("turn-{chat}"),
                        title: label.clone(),
                        detail: owner.clone(),
                        usage: None,
                        open: Some(Target::Chat(chat.clone())),
                        action: Some(Self::process_action(
                            format!("stop-turn-{chat}"),
                            t!("processes.stopTurn").into_owned(),
                            move |this, cx| this.interrupt_turn(stop.clone(), cx),
                            cx,
                        )),
                        nested: false,
                    },
                    p,
                    cx,
                )
            })
            .collect();
        let servers: Vec<AnyElement> = l
            .servers
            .iter()
            .map(|s| {
                let ports = s
                    .ports
                    .iter()
                    .map(|p| format!(":{}", *p as i64))
                    .collect::<Vec<_>>()
                    .join(" ");
                let pid = s.pid as i64;
                let owner = owner_of(&s.chat_ids, s.project_id.as_ref());
                let open = s
                    .ports
                    .first()
                    .map(|port| Target::Url(format!("http://localhost:{}", *port as i64)));
                self.process_line(
                    ProcessLine {
                        key: format!("server-{pid}"),
                        title: s.command.clone(),
                        detail: format!("{owner} · {} {ports}", s.folder),
                        usage: Some((s.cpu, s.memory)),
                        open,
                        action: Some(Self::process_action(
                            format!("stop-{pid}"),
                            t!("processes.stop").into_owned(),
                            move |this, cx| this.end_process(format!("/api/processes/servers/{pid}"), cx),
                            cx,
                        )),
                        nested: s.nested,
                    },
                    p,
                    cx,
                )
            })
            .collect();
        let terminals: Vec<AnyElement> = l
            .terminals
            .iter()
            .map(|t| {
                let chat = chat_titles
                    .get(&t.chat_id)
                    .cloned()
                    .unwrap_or_else(|| t!("processes.hiddenChat").into_owned());
                let state = if t.busy {
                    t!("processes.busy")
                } else {
                    t!("processes.idle")
                };
                let (chat_id, terminal) = (t.chat_id.clone(), t.id.clone());
                self.process_line(
                    ProcessLine {
                        key: format!("terminal-{}", t.id),
                        title: t
                            .label
                            .clone()
                            .unwrap_or_else(|| t!("processes.shell", n = t.n as i64).into_owned()),
                        detail: format!("{chat} · {state}"),
                        usage: Some((t.cpu, t.memory)),
                        open: Some(Target::Chat(t.chat_id.clone())),
                        action: Some(Self::process_action(
                            format!("close-terminal-{}", t.id),
                            t!("processes.close").into_owned(),
                            move |this, cx| {
                                let path = format!(
                                    "/api/chats/{}/terminals/{}",
                                    crate::net::http::uri_encode(&chat_id),
                                    crate::net::http::uri_encode(&terminal)
                                );
                                this.end_process(path, cx)
                            },
                            cx,
                        )),
                        nested: false,
                    },
                    p,
                    cx,
                )
            })
            .collect();
        let sessions: Vec<AnyElement> = l
            .sessions
            .iter()
            .map(|s| {
                let agent = agent_names.get(&s.key).cloned().unwrap_or_default();
                let chat = chat_titles
                    .get(&s.chat_id)
                    .cloned()
                    .unwrap_or_else(|| t!("processes.hiddenChat").into_owned());
                let used = t!(
                    "processes.usedAgo",
                    age = format::age(s.used_at, format::now_ms(), format::lang())
                )
                .into_owned();
                let key = s.key.clone();
                self.process_line(
                    ProcessLine {
                        key: format!("session-{}", s.key),
                        title: t!("processes.session", agent = agent, harness = s.provider).into_owned(),
                        detail: format!("{chat} · {used}"),
                        usage: Some((s.cpu, s.memory)),
                        open: Some(Target::Chat(s.chat_id.clone())),
                        action: Some(Self::process_action(
                            format!("close-{}", s.key),
                            t!("processes.close").into_owned(),
                            move |this, cx| {
                                this.end_process(
                                    format!("/api/processes/sessions/{}", crate::net::http::uri_encode(&key)),
                                    cx,
                                )
                            },
                            cx,
                        )),
                        nested: false,
                    },
                    p,
                    cx,
                )
            })
            .collect();
        let connections: Vec<AnyElement> = l
            .connections
            .iter()
            .map(|c| {
                let id = c.id.clone();
                self.process_line(
                    ProcessLine {
                        key: format!("connection-{}", c.id),
                        title: c.name.clone(),
                        detail: if c.local {
                            t!("processes.localConnection")
                        } else {
                            t!("processes.remoteConnection")
                        }
                        .into_owned(),
                        usage: c.local.then_some((c.cpu, c.memory)),
                        open: Some(Target::Connectors),
                        action: Some(Self::process_action(
                            format!("disconnect-{}", c.id),
                            t!("processes.disconnect").into_owned(),
                            move |this, cx| this.end_process(format!("/api/processes/connections/{id}"), cx),
                            cx,
                        )),
                        nested: false,
                    },
                    p,
                    cx,
                )
            })
            .collect();
        let mut groups: Vec<AnyElement> = Vec::new();
        let kinds: [(&str, Vec<AnyElement>); 5] = [
            ("turn", turn_rows),
            ("server", servers),
            ("terminal", terminals),
            ("session", sessions),
            ("connection", connections),
        ];
        for (kind, rows) in kinds {
            if !rows.is_empty() {
                groups.push(group(t!(format!("processes.kinds.{kind}")).into_owned(), rows, p).into_any_element());
            }
        }
        let top = self.usage_now(&l, window, cx);
        let day = self.usage_day(&l, window, cx);
        let split = usage_split(&l, window);
        let engines = self.engines_group(&l, window, cx);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .child(top)
            .child(day)
            .children(split)
            .when(groups.is_empty(), |d| {
                d.child(crate::ui::scene::inset(
                    "processes-empty",
                    crate::ui::scene::Moment::Resting,
                    t!("processes.empty").into_owned(),
                    Some(t!("processes.emptyHint").into_owned().into()),
                    window,
                    cx,
                ))
            })
            .children(groups)
            .children(engines)
            .into_any_element()
    }
}

impl Settings {
    /// On top: the face and how Zorel feels now, in a sentence with its memory and CPU, and the live mark.
    fn usage_now(&self, l: &ProcessList, window: &Window, _: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let u = &l.usage;
        let feeling = mood(u.cpu, u.memory, u.total_memory);
        let stat = |label: String, value: String, hint: String, color: Rgba| {
            div()
                .flex()
                .flex_col()
                .flex_1()
                .gap(px(space::X1))
                .p(px(crate::ui::layout::CONTENT_PAD))
                .rounded(px(theme::tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .border_1()
                .border_color(p.border)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(div().size(px(8.)).rounded_full().bg(color))
                        .child(label),
                )
                .child(div().type_step(TypeScale::Title).tabular_nums().child(value))
                .child(div().type_step(TypeScale::Small).text_color(p.text_muted).child(hint))
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(AgentFace::new("processes-face", 0).size(36.))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .type_step(TypeScale::Lead)
                                    .child(t!(format!("processes.usage.mood.{feeling}")).into_owned()),
                            )
                            .child(
                                div().type_size(TypeScale::Body).text_color(p.text_muted).child(
                                    t!(
                                        "processes.usage.moodHint",
                                        memory = format::bytes(u.memory),
                                        cpu = format!("{:.0}%", u.cpu)
                                    )
                                    .into_owned(),
                                ),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1_5))
                            .px(px(space::X2_5))
                            .py(px(space::X1))
                            .rounded_full()
                            .bg(crate::ui::motion::fade(p.success, 0.12))
                            .type_size(TypeScale::Label)
                            .text_color(p.success)
                            .child(div().size(px(6.)).rounded_full().bg(p.success))
                            .child(t!("processes.usage.live").into_owned()),
                    ),
            )
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .child(stat(
                        t!("processes.usage.memory").into_owned(),
                        format::bytes(u.memory),
                        t!("processes.usage.ofMemory", total = format::bytes(u.total_memory)).into_owned(),
                        p.series_7,
                    ))
                    .child(stat(
                        t!("processes.usage.cpu").into_owned(),
                        format!("{:.0}%", u.cpu),
                        crate::i18n::tn("processes.usage.cores", u.cores as i64),
                        p.series_1,
                    )),
            )
            .into_any_element()
    }

    /// The last 24 hours: memory or CPU as an area over the day, its peak, and when.
    /// The last 24 hours in one chart: memory and CPU as two lines, each on its own scale (the units differ), the
    /// pointer showing both readings at that moment.
    fn usage_day(&self, l: &ProcessList, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let now = format::now_ms();
        let mut samples: Vec<(f64, f64, f64)> = self
            .processes
            .history
            .iter()
            .filter(|s| now - s.at <= DAY_MS)
            .map(|s| (s.at, s.memory, s.cpu))
            .collect();
        // The reading now closes the lines, so they reach "now".
        samples.push((now, l.usage.memory, l.usage.cpu));
        let (mem_peak, cpu_peak) = samples
            .iter()
            .fold((0f64, 0f64), |(m, c), (_, mem, cpu)| (m.max(*mem), c.max(*cpu)));
        let mem_top = (mem_peak * 1.15).max(64. * 1024. * 1024.);
        let cpu_top = (cpu_peak * 1.15).max(10.);
        let when = |at: f64| format::time(at, now, format::lang());
        let labels: Vec<SharedString> = samples
            .iter()
            .enumerate()
            .map(|(i, (at, _, _))| {
                if i + 1 == samples.len() {
                    t!("processes.usage.now").into_owned()
                } else {
                    when(*at)
                }
                .into()
            })
            .collect();
        let line = |name: String, color, values: Vec<f32>, tips: Vec<String>| chart::Series {
            name: name.into(),
            color,
            values,
            tips,
        };
        let series = vec![
            line(
                t!("processes.usage.memory").into_owned(),
                p.series_7,
                samples.iter().map(|(_, m, _)| (m / mem_top * 100.) as f32).collect(),
                samples.iter().map(|(_, m, _)| format::bytes(*m)).collect(),
            ),
            line(
                t!("processes.usage.cpu").into_owned(),
                p.series_1,
                samples.iter().map(|(_, _, c)| (c / cpu_top * 100.) as f32).collect(),
                samples.iter().map(|(_, _, c)| format!("{c:.0}%")).collect(),
            ),
        ];
        let peaks = format!("{} · {cpu_peak:.0}%", format::bytes(mem_peak));
        let chart = chart::lines(
            "processes-day",
            labels,
            series,
            100.,
            Rc::new(|_| String::new()),
            Default::default(),
            window,
            cx,
        );
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .p(px(crate::ui::layout::CONTENT_PAD))
            .rounded(px(theme::tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .font_weight(FontWeight::MEDIUM)
                            .child(t!("processes.usage.day").into_owned()),
                    )
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .child(t!("processes.usage.peak", value = peaks).into_owned()),
                    ),
            )
            .child(div().h(px(200.)).child(chart))
            .when(self.processes.history.len() < 2, |d| {
                d.child(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(t!("processes.usage.dayEmpty").into_owned()),
                )
            })
            .into_any_element()
    }
}

/// Where Zorel's memory goes: one bar split by part in its colour, and a legend with each part's share.
fn usage_split(l: &ProcessList, window: &Window) -> Option<AnyElement> {
    let p = theme::palette(window);
    let tint = |id: &str| match id {
        "app" => p.series_1,
        "server" => p.series_2,
        "agents" => p.series_3,
        "terminals" => p.series_4,
        "connections" => p.series_5,
        _ => p.series_6,
    };
    let parts: Vec<(String, f64, Rgba)> = l
        .usage
        .parts
        .iter()
        .filter(|x| x.memory > 0.)
        .map(|x| {
            let id = x.id.to_string();
            (
                t!(format!("processes.usage.parts.{id}")).into_owned(),
                x.memory,
                tint(&id),
            )
        })
        .collect();
    let total: f64 = parts.iter().map(|(_, m, _)| m).sum();
    if total <= 0. {
        return None;
    }
    Some(
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(crate::ui::layout::heading(p, t!("processes.usage.split").into_owned()))
            .child(
                div()
                    .flex()
                    .h(px(10.))
                    .rounded_full()
                    .overflow_hidden()
                    .gap(px(2.))
                    .children(
                        parts
                            .iter()
                            .map(|(_, m, c)| div().h_full().flex_basis(relative((m / total) as f32)).bg(*c)),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_x(px(space::X5))
                    .gap_y(px(space::X2))
                    .children(parts.iter().map(|(name, m, c)| {
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1_5))
                            .type_size(TypeScale::Body)
                            .child(div().size(px(8.)).rounded_full().bg(*c))
                            .child(div().text_color(p.text_secondary).child(name.clone()))
                            .child(div().text_color(p.text_muted).child(format::bytes(*m)))
                    })),
            )
            .into_any_element(),
    )
}

#[cfg(test)]
mod tests {
    use super::mood;

    #[test]
    fn the_mood_follows_how_much_of_the_computer_zorel_takes() {
        let gb = 1024. * 1024. * 1024.;
        assert_eq!(mood(3., 0.3 * gb, 16. * gb), "calm");
        assert_eq!(mood(40., 0.3 * gb, 16. * gb), "working");
        assert_eq!(mood(3., 2. * gb, 16. * gb), "working");
        assert_eq!(mood(200., 0.3 * gb, 16. * gb), "busy");
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use crate::screens::settings::{Section, harness};

    #[gpui_kit::test]
    async fn processes_that_cannot_be_read_say_so_and_offer_try_again(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Processes);
        open.edit(cx, |s, _| s.processes.failed = true);
        assert!(
            open.shows(cx, "processes-retry"),
            "a list that couldn't be read says so, with Try again"
        );
    }

    #[gpui_kit::test]
    async fn a_running_turn_and_a_shell_can_be_stopped_and_closed_from_the_list(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Processes);
        open.store(cx, |s| {
            s.chats.statuses.insert(
                "c1".to_string(),
                harness::wire(json!({
                    "agentId": null, "agentIds": [], "chatId": "c1", "label": "Building",
                    "state": "running", "unread": false, "updatedAt": 0, "waits": []
                })),
            );
        });
        open.edit(cx, |s, _| {
            s.processes.list = Some(harness::wire(json!({
                "connections": [], "servers": [], "sessions": [],
                "terminals": [{ "busy": true, "chatId": "c1", "cpu": 0, "id": "t1", "label": null, "memory": 0, "n": 1 }],
                "usage": { "cores": 8, "cpu": 0, "memory": 0, "parts": [], "totalMemory": 1 }
            })));
        });
        assert!(open.shows(cx, "stop-turn-c1"), "an agent working now can be stopped");
        assert!(
            open.shows(cx, "close-terminal-t1"),
            "a shell can be closed from the list"
        );
    }

    #[gpui_kit::test]
    async fn a_server_opens_its_page_and_stops_from_the_list(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Processes);
        open.edit(cx, |s, _| {
            s.processes.list = Some(harness::wire(json!({
                "connections": [], "terminals": [], "sessions": [],
                "servers": [{ "chatIds": ["c1"], "command": "bun dev", "cpu": 1, "folder": "/app", "memory": 1,
                    "nested": false, "pid": 42, "ports": [5173], "projectId": null }],
                "usage": { "cores": 8, "cpu": 1, "memory": 1, "parts": [], "totalMemory": 2 }
            })));
        });
        assert!(
            open.shows(cx, "process-open-server-42"),
            "a server opens its page from its name"
        );
        assert!(open.shows(cx, "stop-42"), "and can be stopped from the list");
    }
}
