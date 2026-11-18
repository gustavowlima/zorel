// Agent page › Work (the web app's src/features/agent-work.tsx): what the agent is doing this moment (every chat it is working
// in, live, waiting on you first), and its sessions: every run it made, newest first, each with its project and chat, how
// it ended, when, how long, its steps, errors and tokens; a run opens its chat. "Chat with" continues its own chat.
// ponytail: a run opens its chat, not the reply in it: that needs the chat screen to scroll to a message (section 3).
use super::*;
use crate::labels::chat_title;
use crate::net::types::{AgentRun, AgentRunState, ChatStatus, ChatStatusState, StepStatus};
use crate::ui::loader::Loader;
use crate::ui::nav::NavRow;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// The steps a run shows (the web's workSteps: no thoughts and no reply text).
fn work_steps(steps: &[crate::net::types::Step]) -> usize {
    steps
        .iter()
        .filter(|s| s.tool != "thought" && s.tool != "reply")
        .count()
}

impl AgentPage {
    pub(super) fn work(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        // What it does now: its live chats (the statuses of its own), waiting on you first.
        let now: Vec<(ChatStatus, Chat, String)> = {
            let s = self.store.read(cx);
            let mut now: Vec<(ChatStatus, Chat, String)> = s
                .chats
                .statuses
                .values()
                .filter(|st| {
                    st.agent_id.as_deref() == Some(a.id.as_str()) && !matches!(st.state, ChatStatusState::Idle)
                })
                .filter_map(|st| {
                    let chat = s.chat(&st.chat_id).filter(|c| c.agent_ids.contains(&a.id))?.clone();
                    let place = project_name(&s.projects, chat.project_id.as_deref());
                    Some((st.clone(), chat, place))
                })
                .collect();
            now.sort_by_key(|(st, _, _)| !matches!(st.state, ChatStatusState::Waiting));
            now
        };
        let view = cx.entity().downgrade();
        let talk = {
            let view = view.clone();
            Button::new("agent-work-talk", t!("agent.work.talk", name = a.name).into_owned())
                .icon(IconName::MessageCircle)
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.talk(cx));
                })
                .into_any_element()
        };
        let now_rows: Vec<AnyElement> = now
            .iter()
            .map(|(st, chat, place)| {
                let (word, color) = match st.state {
                    ChatStatusState::Running => (t!("agent.work.running"), p.accent),
                    ChatStatusState::Waiting => (t!("agent.work.waiting"), p.warning),
                    _ => (t!("agent.work.failed"), p.danger),
                };
                let id = chat.id.clone();
                NavRow::new(SharedString::from(format!("agent-now-{id}")), chat_title(chat))
                    .leading(div().size(px(space::X2_5)).rounded_full().bg(color))
                    .detail(
                        if st.label.is_empty() {
                            word.to_string()
                        } else {
                            format!("{word} · {}", st.label)
                        },
                        Some(color),
                    )
                    .emphasis(true)
                    .trailing(
                        div()
                            .type_size(TypeScale::Body)
                            .text_color(p.text_muted)
                            .child(place.clone()),
                    )
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(AgentPageEvent::Navigate(Route::Chat {
                            id: id.clone(),
                            at: None,
                        }))
                    }))
                    .into_any_element()
            })
            .collect();
        let now_body = if now_rows.is_empty() {
            vec![note(t!("agent.work.idle").into_owned(), p)]
        } else {
            now_rows
        };
        let now_list = layout::section(
            p,
            t!("agent.work.now").into_owned(),
            Some(talk),
            list(String::new(), now_body, space::X3, p),
        );
        // Sessions: the runs the engine keeps (the newest 200), each opening its chat.
        // Each run with its chat and the projects' names, read before the rows are built.
        let runs: Option<Vec<(AgentRun, Option<Chat>)>> = {
            let s = self.store.read(cx);
            self.runs
                .as_ref()
                .map(|runs| runs.iter().map(|r| (r.clone(), s.chat(&r.chat_id).cloned())).collect())
        };
        let projects: Vec<crate::net::types::Project> = self.store.read(cx).projects.clone();
        let runs_body: Vec<AnyElement> = match runs {
            None => vec![
                div()
                    .px(px(space::X3))
                    .py(px(space::X3))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(t!("common.checking").into_owned())
                    .into_any_element(),
            ],
            Some(runs) if runs.is_empty() => vec![note(t!("agent.work.noSessions").into_owned(), p)],
            Some(runs) => {
                let (when_now, l) = (format::now_ms(), format::lang());
                runs.iter()
                    .map(|(r, chat)| run_row(r, a, chat.as_ref(), &projects, when_now, l, p, cx))
                    .collect()
            }
        };
        let sessions = layout::section(
            p,
            t!("agent.work.sessions").into_owned(),
            None,
            list(String::new(), runs_body, space::X3 + 16. + space::X3, p),
        );
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(now_list)
            .child(sessions)
            .into_any_element()
    }
}

/// The project a chat is in, by name (General when it has none).
fn project_name(projects: &[crate::net::types::Project], id: Option<&str>) -> String {
    id.and_then(|id| projects.iter().find(|p| p.id == id))
        .map_or_else(|| t!("agent.work.general").into_owned(), |p| p.name.clone())
}

/// One run: where (project › chat, a Task tag for a task), how it ended and when, how long, its steps, errors and
/// tokens. Pressing it opens its chat.
#[allow(clippy::too_many_arguments)]
fn run_row(
    r: &AgentRun,
    a: &Agent,
    chat: Option<&Chat>,
    projects: &[crate::net::types::Project],
    now: f64,
    l: format::Lang,
    p: &theme::tokens::Palette,
    cx: &mut Context<AgentPage>,
) -> AnyElement {
    let failed = matches!(r.state, AgentRunState::Failed);
    let stopped = matches!(r.state, AgentRunState::Interrupted);
    let errors = r.steps.iter().filter(|s| matches!(s.status, StepStatus::Error)).count();
    let took = match (r.started_at, r.ended_at) {
        (Some(s), Some(e)) => Some(e - s),
        _ => None,
    };
    let tokens = r.input_tokens + r.output_tokens;
    let mut meta = vec![if matches!(r.state, AgentRunState::Running) {
        t!("agent.work.running").into_owned()
    } else {
        format::age(r.ended_at.or(r.started_at).unwrap_or(now), now, l)
    }];
    if let Some(took) = took.filter(|t| *t >= 1000.) {
        meta.push(format::duration(took, l));
    }
    meta.push(crate::i18n::tn("activity.steps", work_steps(&r.steps) as i64));
    if errors > 0 {
        meta.push(crate::i18n::tn("activity.errors", errors as i64));
    }
    if tokens > 0. {
        meta.push(t!("agent.tokens", n = format::compact(tokens)).into_owned());
    }
    let name = chat.map_or_else(|| t!("agent.work.deletedChat").into_owned(), chat_title);
    let project = chat.map_or_else(
        || t!("agent.work.general").into_owned(),
        |c| project_name(projects, c.project_id.as_deref()),
    );
    let task = chat.is_some_and(|c| c.title.starts_with(&format!("{}: ", a.name)));
    let icon_el = match r.state {
        AgentRunState::Running => Loader::new(SharedString::from(format!("run-{}", r.turn_id)))
            .size(icon::XS)
            .color(p.text_secondary)
            .into_any_element(),
        AgentRunState::Failed => icon(IconName::CircleX, icon::MD)
            .text_color(p.danger)
            .into_any_element(),
        AgentRunState::Interrupted => icon(IconName::CircleStop, icon::MD)
            .text_color(p.warning)
            .into_any_element(),
        _ => icon(IconName::CircleCheck, icon::MD)
            .text_color(p.success)
            .into_any_element(),
    };
    let preview = r.preview.trim().to_string();
    let hint = if failed || stopped {
        let word = if failed {
            t!("agent.work.failed")
        } else {
            t!("agent.work.stopped")
        };
        if preview.is_empty() {
            word.into_owned()
        } else {
            format!("{word} · {preview}")
        }
    } else if preview.is_empty() {
        meta.join(" · ")
    } else {
        preview
    };
    let id = r.turn_id.clone();
    let chat_id = r.chat_id.clone();
    let mut row = NavRow::new(
        SharedString::from(format!("agent-run-{id}")),
        format!("{project} › {name}"),
    )
    .leading(icon_el)
    .detail(hint, failed.then_some(p.warning))
    .trailing(
        div()
            .type_size(TypeScale::Body)
            .text_color(p.text_muted)
            .child(meta.join(" · ")),
    );
    if task {
        row = row.trailing(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(crate::screens::agents::tag(
                    format!("agent-run-task-{id}"),
                    t!("agent.work.task").into_owned(),
                    t!("agent.work.task").into_owned(),
                    p,
                ))
                .child(
                    div()
                        .type_size(TypeScale::Body)
                        .text_color(p.text_muted)
                        .child(meta.join(" · ")),
                ),
        );
    }
    // A run opens its chat on its reply (parity 7.15): the run's message, when the engine kept one.
    let at = r.message_id.clone();
    row.on_click(cx.listener(move |_, _, _, cx| {
        cx.emit(AgentPageEvent::Navigate(Route::Chat {
            id: chat_id.clone(),
            at: at.clone(),
        }))
    }))
    .into_any_element()
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: the module's glob brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use core::prelude::v1::test;
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::{Value, json};

    use crate::net::types::{Agent, AgentRun, Chat};
    use crate::route::Route;
    use crate::screens::agent_page::{AgentPage, AgentPageEvent, Tab};
    use crate::screens::agents::testing::{frame, host, store};
    use crate::state::store::Store;

    fn agent(id: &str, name: &str) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn chat(id: &str, agents: &[&str]) -> Chat {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "agentIds": agents, "title": "Ideas", "parentId": null, "accountId": null,
            "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "", "summaryUntil": 0,
            "learnedUntil": 0, "position": null, "worktree": null, "agentWorktrees": {},
            "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
        }))
        .expect("a chat")
    }

    /// A finished run of the agent in `chat`, whose reply is `message` (null when the engine kept none).
    fn run(turn: &str, chat: &str, message: Value) -> AgentRun {
        serde_json::from_value(json!({
            "turnId": turn, "chatId": chat, "messageId": message, "state": "completed", "startedAt": 1000,
            "endedAt": 2000, "error": null, "inputTokens": 10, "outputTokens": 5, "preview": "Done.", "steps": []
        }))
        .expect("a run")
    }

    /// The agent's Work tab in a window, over a store that holds the agent and its chat.
    fn work_in(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<AgentPage>) {
        let store: Entity<Store> = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas")];
            s.chats.chats = vec![chat("c1", &["a1"])];
        });
        let slot: Rc<RefCell<Option<Entity<AgentPage>>>> = Rc::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let page = cx.new(|cx| AgentPage::open(store, "a1".to_string(), Tab::Work, window, cx));
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        (window, page)
    }

    // A session (a run) opens its chat on the reply it made (parity 7.15): the run's message is the anchor, and a run
    // whose reply the engine did not keep opens the chat at its top.
    fn a_run_opens_its_chat_at_its_reply_checks(cx: &mut TestAppContext) {
        let (window, page) = work_in(cx);
        let opened: Rc<RefCell<Vec<Route>>> = Rc::default();
        let sink = opened.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| {
                if let AgentPageEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        page.update(cx, |p, _| {
            p.runs = Some(vec![run("t1", "c1", json!("m7")), run("t2", "c1", Value::Null)]);
        });
        frame(cx, window);

        cx.update_window(window.into(), |_, window, cx| window.click("agent-run-t1", cx))
            .expect("the window is open");
        cx.update_window(window.into(), |_, window, cx| window.click("agent-run-t2", cx))
            .expect("the window is open");
        assert_eq!(
            *opened.borrow(),
            vec![
                Route::Chat {
                    id: "c1".to_string(),
                    at: Some("m7".to_string()),
                },
                Route::Chat {
                    id: "c1".to_string(),
                    at: None,
                },
            ],
            "a run opens its chat on its reply, or at the top when no reply was kept"
        );
    }

    #[gpui_kit::test]
    async fn a_run_opens_its_chat_at_its_reply(cx: &mut TestAppContext) {
        a_run_opens_its_chat_at_its_reply_checks(cx);
    }
}
