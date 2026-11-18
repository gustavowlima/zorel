// Sending: the composer's menus' sources, what you submit (now, or queued while a reply runs), Send now, Stop,
// Try again and the chat's model.
use std::path::PathBuf;

use zorel_model::prefs::QueuedMessage;

use super::*;
use crate::state::prefs::Prefs;

impl ChatScreen {
    /// What the composer's menus offer here: the chat's people and teams, the skills in its reach, the commands.
    pub(super) fn sources(
        chat_id: &str,
        store: &Entity<Store>,
        commands: Rc<std::cell::RefCell<Vec<crate::net::types::EngineCommand>>>,
        files: Rc<std::cell::RefCell<Vec<String>>>,
        view: WeakEntity<Self>,
    ) -> crate::screens::composer::Sources {
        use crate::screens::composer::{Mark, MenuOption, Trigger};
        let (chat_id, store) = (chat_id.to_string(), store.clone());
        Rc::new(move |trigger, cx| {
            let s = store.read(cx);
            let Some(chat) = s.chat(&chat_id) else {
                return Vec::new();
            };
            match trigger {
                Trigger::Mention => {
                    // Agents and teams, then the project's files: a file's path goes in, and the agent reads it.
                    let mut out =
                        crate::screens::mentions::people(s, chat.project_id.as_deref(), Some(&chat.agent_ids));
                    let hint = t!("composer.file").into_owned();
                    out.extend(files.borrow().iter().map(|path| MenuOption {
                        id: path.clone(),
                        label: path.clone(),
                        hint: Some(hint.clone()),
                        mark: Mark::Icon(IconName::File),
                        run: None,
                    }));
                    out
                }
                Trigger::More => Vec::new(),
                Trigger::Skill => {
                    let mut scopes = vec!["user".to_string()];
                    scopes.extend(chat.project_id.as_ref().map(|p| format!("project:{p}")));
                    scopes.extend(chat.agent_ids.iter().map(|a| format!("agent:{a}")));
                    crate::screens::mentions::skills(s, &scopes)
                }
                Trigger::Command => {
                    let project = chat.project_id.clone();
                    let folder = project
                        .as_deref()
                        .and_then(|id| s.projects.iter().find(|p| p.id == id))
                        .is_some_and(|p| p.path.is_some());
                    let (compact, fresh) = (view.clone(), view.clone());
                    let mut out = vec![
                        MenuOption {
                            id: "compact".into(),
                            label: t!("composer.command.compact").into_owned(),
                            hint: Some(t!("composer.command.compactHint").into_owned()),
                            mark: Mark::Icon(IconName::Minimize2),
                            run: Some(Rc::new(move |_, cx| {
                                let _ = compact.update(cx, |this, cx| this.compact(cx));
                            })),
                        },
                        MenuOption {
                            id: "new".into(),
                            label: t!("composer.command.newChat").into_owned(),
                            hint: Some(t!("composer.command.newChatHint").into_owned()),
                            mark: Mark::Icon(IconName::SquarePen),
                            run: Some(Rc::new(move |_, cx| {
                                let project_id = project.clone();
                                let _ = fresh.update(cx, |_, cx| {
                                    cx.emit(ChatEvent::Navigate(crate::route::Route::Home { project_id }))
                                });
                            })),
                        },
                    ];
                    // With a folder: what changed and the commands the agents ran (the web's commands list).
                    if folder {
                        let (changes, terminal) = (view.clone(), view.clone());
                        out.push(MenuOption {
                            id: "changes".into(),
                            label: t!("composer.command.changes").into_owned(),
                            hint: Some(t!("composer.command.changesHint").into_owned()),
                            mark: Mark::Icon(IconName::FileDiff),
                            run: Some(Rc::new(move |_, cx| {
                                let _ = changes.update(cx, |this, cx| this.show_tab(super::side::Tab::Changes, cx));
                            })),
                        });
                        out.push(MenuOption {
                            id: "terminal".into(),
                            label: t!("composer.command.terminal").into_owned(),
                            hint: Some(t!("composer.command.terminalHint").into_owned()),
                            mark: Mark::Icon(IconName::SquareTerminal),
                            run: Some(Rc::new(move |_, cx| {
                                let _ = terminal.update(cx, |this, cx| this.show_tab(super::side::Tab::Terminal, cx));
                            })),
                        });
                    }
                    out.extend(commands.borrow().iter().map(|c| MenuOption {
                        id: c.name.clone(),
                        label: match &c.argument_hint {
                            Some(h) => format!("/{} {h}", c.name),
                            None => format!("/{}", c.name),
                        },
                        hint: Some(c.description.clone()),
                        mark: Mark::Icon(IconName::SquareTerminal),
                        run: None,
                    }));
                    out
                }
            }
        })
    }

    /// What the + menu adds in a chat (design spec phase 3 §2.3): summarize it; in a project, start over in it; with a
    /// folder, what changed; with the developer tools on, the commands run.
    pub(super) fn more(chat_id: &str, store: &Entity<Store>, view: WeakEntity<Self>) -> crate::screens::composer::More {
        use crate::screens::composer::{Mark, MenuOption};
        let (chat_id, store) = (chat_id.to_string(), store.clone());
        Rc::new(move |cx| {
            let s = store.read(cx);
            let Some(chat) = s.chat(&chat_id) else {
                return Vec::new();
            };
            let project = chat.project_id.clone();
            let folder = project
                .as_deref()
                .and_then(|id| s.projects.iter().find(|p| p.id == id))
                .is_some_and(|p| p.path.is_some());
            let dev = crate::state::prefs::Prefs::get(cx).advanced;
            let on_view = |f: fn(&mut ChatScreen, &mut Context<ChatScreen>)| -> crate::ui::Action {
                let view = view.clone();
                Rc::new(move |_, cx| {
                    let _ = view.update(cx, f);
                })
            };
            let mut out = vec![MenuOption {
                id: "summarize".into(),
                label: t!("composer.command.compact").into_owned(),
                hint: Some(t!("composer.command.compactHint").into_owned()),
                mark: Mark::Icon(IconName::Minimize2),
                run: Some(on_view(|this, cx| this.compact(cx))),
            }];
            if let Some(project_id) = project {
                let view = view.clone();
                out.push(MenuOption {
                    id: "new-chat".into(),
                    label: t!("composer.command.newChat").into_owned(),
                    hint: Some(t!("composer.command.newChatHint").into_owned()),
                    mark: Mark::Icon(IconName::SquarePen),
                    run: Some(Rc::new(move |_, cx| {
                        let project_id = Some(project_id.clone());
                        let _ = view.update(cx, |_, cx| {
                            cx.emit(ChatEvent::Navigate(crate::route::Route::Home { project_id }))
                        });
                    })),
                });
            }
            if folder {
                out.push(MenuOption {
                    id: "changes".into(),
                    label: t!("composer.command.changes").into_owned(),
                    hint: None,
                    mark: Mark::Icon(IconName::FileDiff),
                    run: Some(on_view(|this, cx| this.show_tab(super::side::Tab::Changes, cx))),
                });
                if dev {
                    out.push(MenuOption {
                        id: "commands-run".into(),
                        label: t!("composer.command.terminal").into_owned(),
                        hint: None,
                        mark: Mark::Icon(IconName::SquareTerminal),
                        run: Some(on_view(|this, cx| this.show_tab(super::side::Tab::Terminal, cx))),
                    });
                }
            }
            out
        })
    }

    /// Folds the older messages into the chat's summary (the /compact command).
    pub(super) fn compact(&mut self, cx: &mut Context<Self>) {
        let view = cx.entity().downgrade();
        let store = self.store.read(cx);
        let (http, path) = (store.http.clone(), format!("/api/chats/{}/consolidate", self.chat_id));
        let reload = self.store.downgrade();
        cx.spawn(async move |_, cx| {
            if let Ok(Err(e)) =
                runtime::spawn(async move { http.post::<_, serde_json::Value>(&path, &json!({})).await }).await
            {
                eprintln!("compact: {e}");
            }
            let _ = reload.update(cx, |s, cx| s.reload_chats(cx));
            let _ = view.update(cx, |this, cx| this.load_context(cx));
        })
        .detach();
    }

    /// Who the text names that isn't in the chat yet: they join it before the message goes (a chat holds 8).
    pub(super) fn joining(&self, text: &str, cx: &App) -> Option<Vec<String>> {
        let store = self.store.read(cx);
        let chat = store.chat(&self.chat_id)?;
        let callable = crate::state::crew::callable(&store.agents, chat.project_id.as_deref());
        let pairs: Vec<(&str, &str)> = callable.iter().map(|a| (a.id.as_str(), a.name.as_str())).collect();
        let teams: Vec<(&str, &[String])> = crate::state::crew::teams_in(&store.teams, chat.project_id.as_deref())
            .into_iter()
            .map(|t| (t.name.as_str(), t.agent_ids.as_slice()))
            .collect();
        let mut named = crate::state::crew::to_join(text, &chat.agent_ids, &pairs, &teams);
        named.truncate(crate::state::crew::CHAT_MEMBERS_MAX.saturating_sub(chat.agent_ids.len()));
        (!named.is_empty()).then(|| chat.agent_ids.iter().cloned().chain(named).collect())
    }

    /// A chat's queue as the preferences keep it: what was written while its replies ran, waiting to go.
    pub(super) fn restored_queue(chat_id: &str, cx: &App) -> Vec<Draft> {
        Prefs::get(cx)
            .queues
            .get(chat_id)
            .map(|queued| {
                queued
                    .iter()
                    .map(|m| Draft {
                        text: m.text.clone(),
                        files: m.files.iter().map(PathBuf::from).collect(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Saves this chat's queue to the preferences after each change of it (an empty one is dropped).
    pub(super) fn save_queue(&self, cx: &mut App) {
        let chat_id = self.chat_id.clone();
        let queued: Vec<QueuedMessage> = self
            .queue
            .iter()
            .map(|d| QueuedMessage {
                text: d.text.clone(),
                files: d.files.iter().map(|p| p.to_string_lossy().into_owned()).collect(),
            })
            .collect();
        Prefs::update(cx, |p| {
            if queued.is_empty() {
                p.queues.remove(&chat_id);
            } else {
                p.queues.insert(chat_id, queued);
            }
        });
    }

    pub(super) fn submit(&mut self, draft: Draft, window: &mut Window, cx: &mut Context<Self>) {
        // With the Builder's proposal out, what you write asks for a change: the proposal is declined with your words
        // (its turn waits on that decision; a plain message would queue behind it, unread).
        if let Some(id) = self.feed.proposal().map(|a| a.id.clone()) {
            self.store
                .update(cx, |s, cx| s.decide(id, "denied", Some(draft.text), cx));
            return;
        }
        // Every agent of the chat is gone: nobody can answer, so the text waits in the box until someone is picked.
        if self.orphaned(cx) {
            let (text, reason) = (draft.text, t!("chat.needsAgent").into_owned());
            self.composer.update(cx, |c, cx| c.restore(text, reason, window, cx));
            return;
        }
        // While the queue's head is on its way (draining), this one waits too, so they reach the engine in order.
        if self.draining || self.feed.busy() || !self.queue.is_empty() {
            self.queue.push(draft); // sent when the chat is free
            self.save_queue(cx);
            cx.notify();
            return;
        }
        self.deliver(draft, window, cx);
    }

    /// Sends a message: first adds the agents it @mentions to the chat, then delivers it. Resolves to why it failed.
    pub(super) fn send(&self, draft: Draft, cx: &App) -> impl std::future::Future<Output = Result<(), String>> + use<> {
        let store = self.store.read(cx);
        let (http, rpc, chat_id) = (store.http.clone(), self.rpc.clone(), self.chat_id.clone());
        let join = self.joining(&draft.text, cx);
        let task = runtime::spawn(async move {
            if let Some(agent_ids) = join {
                http.patch::<_, serde_json::Value>(&format!("/api/chats/{chat_id}"), &json!({ "agentIds": agent_ids }))
                    .await
                    .map_err(|_| t!("chat.addFailed").into_owned())?;
            }
            crate::net::send::deliver(&http, &rpc, &chat_id, &draft.text, draft.files).await
        });
        async move { task.await.unwrap_or_else(|_| Err(t!("chat.sendFailed").into_owned())) }
    }

    /// Sends what was typed; failed, the text goes back in the box with why.
    pub(super) fn deliver(&mut self, draft: Draft, window: &mut Window, cx: &mut Context<Self>) {
        let typed = draft.text.clone();
        let sent = self.send(draft, cx);
        cx.spawn_in(window, async move |this, cx| {
            let failed = sent.await.err();
            let _ = this.update_in(cx, |this, window, cx| match failed {
                Some(msg) => this.composer.update(cx, |c, cx| c.restore(typed, msg, window, cx)),
                None => this.store.update(cx, |s, cx| s.reload_chats(cx)), // someone may have joined
            });
        })
        .detach();
    }

    /// The chat is free: the next queued message goes, one at a time. Failed, it stays at the queue's front.
    pub(super) fn drain(&mut self, cx: &mut Context<Self>) {
        if self.draining || self.feed.busy() || self.queue.is_empty() {
            return;
        }
        self.draining = true;
        let draft = self.queue.remove(0);
        self.save_queue(cx);
        let sent = self.send(draft.clone(), cx);
        cx.spawn(async move |this, cx| {
            let result = sent.await;
            let _ = this.update(cx, |this, cx| {
                this.draining = false;
                match result {
                    Ok(()) => this.store.update(cx, |s, cx| s.reload_chats(cx)),
                    Err(e) => {
                        eprintln!("queue: {e}");
                        this.queue.insert(0, draft);
                        this.save_queue(cx);
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// "Send now": the queued message leaves the queue and joins the reply in progress (Claude, Codex, no files) or
    /// stops it and goes as a turn of its own; a short note says which. Refused, it goes back to the queue's front.
    pub(super) fn send_now(&mut self, n: usize, cx: &mut Context<Self>) {
        if n >= self.queue.len() {
            return;
        }
        let draft = self.queue.remove(n);
        self.save_queue(cx);
        cx.notify();
        let store = self.store.read(cx);
        let (http, rpc, chat_id) = (store.http.clone(), self.rpc.clone(), self.chat_id.clone());
        let (text, files) = (draft.text.clone(), draft.files.clone());
        let task = runtime::spawn(async move { crate::net::send::steer(&http, &rpc, &chat_id, &text, files).await });
        cx.spawn(async move |this, cx| {
            let done = task.await;
            let _ = this.update(cx, |this, cx| {
                match done {
                    Ok(Ok(joined)) => {
                        this.sent = Some(if joined {
                            "queue.sentJoined"
                        } else {
                            "queue.sentStopped"
                        });
                        // The note says what happened for a few seconds.
                        cx.spawn(async move |this, cx| {
                            cx.background_executor().timer(Duration::from_secs(6)).await;
                            let _ = this.update(cx, |this, cx| {
                                this.sent = None;
                                cx.notify();
                            });
                        })
                        .detach();
                    }
                    _ => this.queue.insert(0, draft),
                }
                this.save_queue(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// Whether "Send now" joins the running reply (its engine takes messages mid-reply, and nothing is attached).
    pub(super) fn joins_turn(&self, draft: &Draft, cx: &App) -> bool {
        let model = self
            .feed
            .log
            .borrow()
            .turns
            .first()
            .map(|t| t.model.clone())
            .or_else(|| self.store.read(cx).chat(&self.chat_id).map(|c| c.model.clone()))
            .unwrap_or_default();
        let (provider, _) = crate::labels::split_model(&model);
        draft.files.is_empty() && ["claude-cli", "codex-cli"].contains(&provider)
    }

    /// Stops a reply: the one `turn` names (each reply has its own Stop while several run), else the chat's replies.
    /// The queue stays: its messages go on once the chat is free, as the web keeps them on Stop.
    pub(super) fn stop(&self, turn: Option<String>) {
        let (rpc, chat_id) = (self.rpc.clone(), self.chat_id.clone());
        let mut payload = json!({ "chatId": chat_id });
        if let Some(turn) = turn {
            payload["turnId"] = json!(turn);
        }
        runtime::spawn(async move {
            if let Err(e) = rpc.call::<serde_json::Value>("interrupt", Some(payload)).await {
                eprintln!("interrupt: {e}");
            }
        });
    }

    /// "Use another model" on a failed turn: this chat's model becomes `model`, then the turn runs again once the
    /// switch is saved (a retry before it would run on the model that just failed).
    pub(super) fn retry_with(&mut self, model: String, message_id: String, cx: &mut Context<Self>) {
        let id = self.chat_id.clone();
        self.store.update(cx, |s, cx| {
            if let Some(c) = s.chats.chats.iter_mut().find(|c| c.id == id) {
                c.model = model.clone();
                c.account_id = None;
            }
            cx.notify();
        });
        let store = self.store.read(cx);
        let (http, path) = (store.http.clone(), format!("/api/chats/{}", self.chat_id));
        let (rpc, chat_id) = (self.rpc.clone(), self.chat_id.clone());
        let reload = self.store.downgrade();
        let body = json!({ "model": model, "accountId": null, "effort": null });
        cx.spawn(async move |_, cx| {
            let done = runtime::spawn(async move {
                if let Err(e) = http.patch::<_, serde_json::Value>(&path, &body).await {
                    return Err(e.to_string());
                }
                rpc.call::<serde_json::Value>("retry", Some(json!({ "chatId": chat_id, "messageId": message_id })))
                    .await
                    .map_err(|e| e.to_string())
            })
            .await;
            if let Ok(Err(e)) = done {
                eprintln!("retry with another model: {e}");
            }
            let _ = reload.update(cx, |s, cx| s.reload_chats(cx));
        })
        .detach();
    }

    pub(super) fn retry(&mut self, message_id: String) {
        let (rpc, chat_id) = (self.rpc.clone(), self.chat_id.clone());
        runtime::spawn(async move {
            if let Err(e) = rpc
                .call::<serde_json::Value>("retry", Some(json!({ "chatId": chat_id, "messageId": message_id })))
                .await
            {
                eprintln!("retry: {e}");
            }
        });
    }

    pub(super) fn set_model(&mut self, choice: ModelChoice, cx: &mut Context<Self>) {
        let id = self.chat_id.clone();
        self.store.update(cx, |s, cx| {
            if let Some(c) = s.chats.chats.iter_mut().find(|c| c.id == id) {
                c.model = choice.model.clone();
                c.account_id = choice.account_id.clone();
            }
            cx.notify();
        });
        let store = self.store.read(cx);
        let (http, path) = (store.http.clone(), format!("/api/chats/{}", self.chat_id));
        let reload = self.store.downgrade();
        let body = json!({ "model": choice.model, "accountId": choice.account_id, "effort": choice.effort });
        cx.spawn(async move |this, cx| {
            if let Ok(Err(e)) =
                runtime::spawn(async move { http.patch::<_, serde_json::Value>(&path, &body).await }).await
            {
                eprintln!("model: {e}");
            }
            let _ = reload.update(cx, |s, cx| s.reload_chats(cx));
            // The context depends on the model: it is read again (the web's refetch on a model change).
            let _ = this.update(cx, |this, cx| this.load_context(cx));
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{TestAppContext, WeakEntity};
    use serde_json::{Value, json};

    use super::ChatScreen;
    use crate::screens::agents::testing::store;
    use crate::state::prefs::Prefs;

    /// The ids of the + menu's options for a chat in a project, with or without its folder, in Simple or Advanced.
    fn more_ids(cx: &mut TestAppContext, folder: bool, advanced: bool) -> Vec<String> {
        let path = if folder { json!("/Users/me/app") } else { Value::Null };
        let store = store(cx, |s| {
            s.loaded = true;
            s.projects = serde_json::from_value(json!([{
                "id": "p1", "name": "App", "brief": "", "path": path, "agentIds": [], "teamIds": [],
                "sharedBrowser": false, "createdAt": 1
            }]))
            .expect("a project");
            s.chats.chats = serde_json::from_value(json!([{
                "id": "chat-1", "projectId": "p1", "agentIds": [], "title": "Ideas", "parentId": null,
                "accountId": null, "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "",
                "summaryUntil": 0, "learnedUntil": 0, "position": null, "worktree": null,
                "agentWorktrees": {}, "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
            }]))
            .expect("a chat");
        });
        cx.update(|cx| {
            cx.set_global(Prefs::default());
            if advanced {
                Prefs::update(cx, |p| p.advanced = true);
            }
        });
        let more = ChatScreen::more("chat-1", &store, WeakEntity::new_invalid());
        cx.update(|cx| more(cx).into_iter().map(|option| option.id).collect())
    }

    // The + menu's "commands run" is an Advanced entry (owner decision 3): it lists the terminal only with a folder
    // and only in Advanced mode.
    fn the_more_menu_lists_the_commands_run_only_in_advanced_mode_checks(cx: &mut TestAppContext) {
        assert_eq!(
            more_ids(cx, true, false),
            ["summarize", "new-chat", "changes"],
            "Simple"
        );
        assert_eq!(
            more_ids(cx, true, true),
            ["summarize", "new-chat", "changes", "commands-run"],
            "Advanced adds the commands run, with a folder"
        );
        assert_eq!(
            more_ids(cx, false, true),
            ["summarize", "new-chat"],
            "without a folder there is no terminal to show"
        );
    }

    #[gpui_kit::test]
    async fn the_more_menu_lists_the_commands_run_only_in_advanced_mode(cx: &mut TestAppContext) {
        the_more_menu_lists_the_commands_run_only_in_advanced_mode_checks(cx);
    }
}
