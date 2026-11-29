// What every screen reads (spec 019): an entity that loads the lists over REST when the engine is up and keeps them
// current from the status stream (a chat it doesn't know makes it refetch the list). The data and its pure reads are
// zorel_model::store::StoreData; this entity does the I/O and derefs to that data, so a screen reads `store.agents`
// as before. Screens hold an `Entity<Store>` and observe it; mutations go through its `http`/`rpc` and the stream brings
// the result back.
use std::ops::{Deref, DerefMut};

use gpui_kit::*;
use serde_json::Value;
pub use zorel_model::store::StoreData;

use crate::{
    net::{
        http::{Http, HttpError},
        rpc::Rpc,
        types::{
            AccountsListSuccess, AgentsListSuccess, AgentsTeamsSuccess, Approval, ChatStatus, ChatsListSuccess,
            MemoriesListSuccess, Preferences, ProjectsListSuccess, RoutinesListSuccess, RoutinesUncertainSuccess,
            SettingsModelsSuccess, TasksListSuccess,
        },
    },
    runtime,
};

/// How `Store::write` changes something on the engine.
#[derive(Clone, Copy)]
pub enum Method {
    Post,
    Patch,
    Put,
    Delete,
}

/// The open tasks, and the closed ones (newest first) as far as Todas and the history show them.
const OPEN_TASKS: &str = "/api/tasks?open=1";
const CLOSED_TASKS: &str = "/api/tasks?open=0&limit=100";

/// A list fetched by `load`: kept when it came, else the failure is logged and the last one stays.
fn set<T>(field: &mut T, got: Result<T, HttpError>) {
    match got {
        Ok(v) => *field = v,
        Err(e) => eprintln!("store: {e}"),
    }
}

/// What one list's answer (or its failure) does to the store.
type Setter = Box<dyn FnOnce(&mut StoreData) + Send>;
type Fetch = std::pin::Pin<Box<dyn std::future::Future<Output = Setter> + Send>>;

/// One list `load` reads: its route and its setter.
fn fetch<T: serde::de::DeserializeOwned + Send + 'static>(
    http: &Http,
    path: &'static str,
    put: fn(&mut StoreData, Result<T, HttpError>),
) -> Fetch {
    let http = http.clone();
    Box::pin(async move {
        let got = http.get::<T>(path).await;
        Box::new(move |s: &mut StoreData| put(s, got)) as Setter
    })
}

/// Every list `load` reads, each with where its answer goes.
fn lists(http: &Http) -> Vec<Fetch> {
    vec![
        fetch(http, "/api/agents", |s, got: Result<AgentsListSuccess, _>| {
            set(&mut s.agents, got.map(|l| l.0))
        }),
        fetch(http, "/api/projects", |s, got: Result<ProjectsListSuccess, _>| {
            set(&mut s.projects, got.map(|l| l.0))
        }),
        fetch(http, "/api/chats", |s, got: Result<ChatsListSuccess, _>| {
            set(&mut s.chats.chats, got.map(|l| l.0))
        }),
        fetch(http, "/api/routines", |s, got: Result<RoutinesListSuccess, _>| {
            set(&mut s.routines, got.map(|l| l.0))
        }),
        fetch(http, "/api/accounts", |s, got: Result<AccountsListSuccess, _>| {
            set(&mut s.accounts, got.map(|l| l.0))
        }),
        fetch(http, "/api/preferences", |s, got: Result<Preferences, _>| {
            if let Ok(p) = &got {
                s.apply_preferences(p);
            }
            set(&mut s.paused, got.map(|p| p.paused));
        }),
        fetch(http, "/api/teams", |s, got: Result<AgentsTeamsSuccess, _>| {
            set(&mut s.teams, got.map(|l| l.0))
        }),
        fetch(http, "/api/models", |s, got: Result<SettingsModelsSuccess, _>| {
            set(&mut s.models, got.map(|l| l.0))
        }),
        fetch(http, "/api/memories", |s, got: Result<MemoriesListSuccess, _>| {
            s.memories_failed = got.is_err();
            set(&mut s.memories, got.map(|l| l.0));
        }),
        fetch(
            http,
            "/api/routine-steps/uncertain",
            |s, got: Result<RoutinesUncertainSuccess, _>| set(&mut s.uncertain, got.map(|l| l.0)),
        ),
        fetch(http, OPEN_TASKS, |s, got: Result<TasksListSuccess, _>| {
            set(&mut s.tasks, got.map(|l| l.0))
        }),
        fetch(http, CLOSED_TASKS, |s, got: Result<TasksListSuccess, _>| {
            set(&mut s.closed_tasks, got.map(|l| l.0))
        }),
    ]
}

/// A chat's status changed (for notifications and screens that react to it).
pub struct StatusChanged(pub ChatStatus);

/// The engine's "tasks" change arrived (the suggestions on Tarefas › Hoje read again with the tasks).
pub struct TasksChanged;

impl EventEmitter<StatusChanged> for Store {}
impl EventEmitter<TasksChanged> for Store {}
impl EventEmitter<DecisionMissed> for Store {}

pub struct Store {
    pub http: Http,
    pub rpc: Rpc,
    data: StoreData,
}

impl Deref for Store {
    type Target = StoreData;

    fn deref(&self) -> &StoreData {
        &self.data
    }
}

impl DerefMut for Store {
    fn deref_mut(&mut self) -> &mut StoreData {
        &mut self.data
    }
}

/// A decision that did not land (the engine refused it, or the link failed): the request was decided or expired, and
/// its chat says so (parity 2.8). Carries the chat when the store knew the request.
#[derive(Clone, Debug)]
pub struct DecisionMissed {
    pub approval_id: String,
    pub chat_id: Option<String>,
}

impl Store {
    pub fn new(http: Http, rpc: Rpc, cx: &mut Context<Self>) -> Self {
        let mut store = Self {
            http,
            rpc,
            data: StoreData::default(),
        };
        store.load(cx);
        store.load_people(cx);
        store.refresh_approvals(cx);
        store.follow_statuses(cx);
        store.follow_changes(cx);
        store
    }

    /// A team server's people and who the caller is (spec 030); nothing on this computer.
    pub fn load_people(&self, cx: &mut Context<Self>) {
        if !self.http.credential.is_team() {
            return;
        }
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Value>("/api/team").await }).await;
            if let Ok(Ok(team)) = got {
                let (me, people) = zorel_model::people::parse_team(&team);
                let _ = this.update(cx, |this, cx| {
                    this.me = me;
                    this.people = people;
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// Reloads everything from REST, every list at once; one that fails keeps what it had.
    pub fn load(&self, cx: &mut Context<Self>) {
        let lists = lists(&self.http);
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                let mut all = tokio::task::JoinSet::new();
                for list in lists {
                    all.spawn(list);
                }
                all.join_all().await
            })
            .await;
            let Ok(setters) = got else {
                return;
            };
            let _ = this.update(cx, |this, cx| {
                for put in setters {
                    put(this);
                }
                this.loaded = true;
                cx.notify();
            });
        })
        .detach();
    }

    /// Closes a task as done (`Some("done")`), or reopens it (`None`).
    pub fn close_task(&self, id: &str, closed: Option<&str>, cx: &mut Context<Self>) {
        self.write(
            Method::Patch,
            format!("/api/tasks/{id}"),
            serde_json::json!({ "closed": closed }),
            cx,
        )
        .detach();
    }

    /// Writes to the engine, then reloads everything (the engine's answer corrects any change shown ahead of it).
    /// Resolves to the engine's answer; a failure is logged and resolves to None.
    pub fn write(
        &self,
        method: Method,
        path: impl Into<String>,
        body: Value,
        cx: &mut Context<Self>,
    ) -> Task<Option<Value>> {
        let sent = self.write_tagged(method, path, body, cx);
        cx.spawn(async move |_, _| sent.await.ok())
    }

    /// `write`, but a refusal says why: the engine's error tag (`_tag`, "Conflict" when a memory's text is another's,
    /// parity 8.3), or None when it sent none. The reload follows either way.
    pub fn write_tagged(
        &self,
        method: Method,
        path: impl Into<String>,
        body: Value,
        cx: &mut Context<Self>,
    ) -> Task<Result<Value, Option<String>>> {
        let (http, path) = (self.http.clone(), path.into());
        cx.spawn(async move |this, cx| {
            let sent = runtime::spawn(async move {
                let answer = match method {
                    Method::Post => http.post(&path, &body).await,
                    Method::Patch => http.patch(&path, &body).await,
                    Method::Put => http.put(&path, &body).await,
                    Method::Delete => http.delete(&path).await.map(|()| Value::Null),
                };
                answer.map_err(|e| (e.tag(), format!("{path}: {e}")))
            })
            .await;
            let answer = match sent {
                Ok(Ok(v)) => Ok(v),
                Ok(Err((tag, e))) => {
                    eprintln!("write {e}");
                    Err(tag)
                }
                Err(e) => {
                    eprintln!("write: {e}");
                    Err(None)
                }
            };
            let _ = this.update(cx, |s, cx| s.load(cx));
            answer
        })
    }

    /// Refetches the chat list (a chat created, renamed or removed elsewhere).
    pub fn reload_chats(&self, cx: &mut Context<Self>) {
        self.reload("/api/chats", |s, l: ChatsListSuccess| s.chats.chats = l.0, cx);
    }

    /// Reads one list again, from its own route, into its field.
    fn reload<T: serde::de::DeserializeOwned + Send + 'static>(
        &self,
        path: &'static str,
        put: fn(&mut Self, T),
        cx: &mut Context<Self>,
    ) {
        let http = self.http.clone();
        cx.spawn(
            async move |this, cx| match runtime::spawn(async move { http.get::<T>(path).await }).await {
                Ok(Ok(list)) => {
                    let _ = this.update(cx, |this, cx| {
                        put(this, list);
                        cx.notify();
                    });
                }
                Ok(Err(e)) => eprintln!("{path}: {e}"),
                Err(e) => eprintln!("{path}: {e}"),
            },
        )
        .detach();
    }

    /// Lists someone changed (another person, another device, or this app): each is read again (RPC `changes`).
    fn follow_changes(&self, cx: &mut Context<Self>) {
        let mut changes = self.rpc.stream::<serde_json::Value>("changes", None);
        cx.spawn(async move |this, cx| {
            while let Some(change) = changes.recv().await {
                let alive = this.update(cx, |this, cx| match change["list"].as_str().unwrap_or_default() {
                    "projects" => this.reload("/api/projects", |s, l: ProjectsListSuccess| s.projects = l.0, cx),
                    "agents" => this.reload("/api/agents", |s, l: AgentsListSuccess| s.agents = l.0, cx),
                    "teams" => this.reload("/api/teams", |s, l: AgentsTeamsSuccess| s.teams = l.0, cx),
                    "routines" => {
                        this.reload("/api/routines", |s, l: RoutinesListSuccess| s.routines = l.0, cx);
                        this.reload_uncertain(cx);
                    }
                    "chats" => this.reload_chats(cx),
                    "memories" => this.reload_memories(cx),
                    "tasks" => {
                        this.reload_tasks(cx);
                        cx.emit(TasksChanged);
                    }
                    _ => {}
                });
                if alive.is_err() {
                    return;
                }
            }
        })
        .detach();
    }

    /// Re-reads the open approvals (RPC `approvals`): one read at a time, and one more if asked meanwhile, so a burst
    /// of statuses costs two reads, not one each.
    fn refresh_approvals(&mut self, cx: &mut Context<Self>) {
        if !self.approvals_wanted() {
            return;
        }
        let rpc = self.rpc.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { rpc.call::<Vec<Approval>>("approvals", None).await }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(approvals)) = got {
                    this.approvals = approvals;
                    cx.notify();
                }
                if this.approvals_done() {
                    this.refresh_approvals(cx);
                }
            });
        })
        .detach();
    }

    /// Decides an approval (or answers a question); it leaves the list at once, the refresh confirms.
    pub fn decide(&mut self, id: String, outcome: &'static str, reason: Option<String>, cx: &mut Context<Self>) {
        let missed = DecisionMissed {
            chat_id: self.approvals.iter().find(|a| a.id == id).map(|a| a.chat_id.clone()),
            approval_id: id.clone(),
        };
        self.drop_approval(&id);
        cx.notify();
        let reason = reason
            .map(|r| r.trim().chars().take(2000).collect::<String>())
            .filter(|r| !r.is_empty());
        let mut payload = serde_json::json!({ "approvalId": id, "outcome": outcome });
        if let Some(reason) = &reason {
            payload["reason"] = serde_json::json!(reason);
        }
        let (rpc, credential) = (self.rpc.clone(), self.http.credential.clone());
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move {
                // On a team server the app is a device: its approvals go signed (the plain decide is refused there).
                if let Some(device) = &credential.device {
                    let (name, value) = credential.header();
                    let bearer = (name, value.to_str().unwrap_or_default().to_string());
                    return device
                        .approve(bearer, &id, outcome, reason.as_deref())
                        .await
                        .map_err(|e| e.to_string());
                }
                rpc.call::<serde_json::Value>("decide", Some(payload))
                    .await
                    .map(|_| ())
                    .map_err(|e| e.to_string())
            })
            .await;
            if let Ok(Err(e)) | Err(e) = done.map_err(|e| e.to_string()) {
                eprintln!("decide: {e}");
                // It didn't land: say so (the chat's tray), and read the list again so the request comes back if it is still open.
                let _ = this.update(cx, |this, cx| {
                    cx.emit(missed);
                    this.refresh_approvals(cx)
                });
            }
        })
        .detach();
    }

    /// Re-reads the open and the recently closed tasks (Tarefas, Notificações).
    pub fn reload_tasks(&self, cx: &mut Context<Self>) {
        self.reload(OPEN_TASKS, |s, l: TasksListSuccess| s.tasks = l.0, cx);
        self.reload(CLOSED_TASKS, |s, l: TasksListSuccess| s.closed_tasks = l.0, cx);
    }

    /// Re-reads the approvals that expired lately (Notificações' history, RPC `expiredApprovals`).
    pub fn reload_expired(&self, cx: &mut Context<Self>) {
        self.reload_rpc("expiredApprovals", |s, l: Vec<Approval>| s.expired = l, cx);
    }

    /// `reload`, over the RPC: calls `method` (no params) and puts its answer in its field.
    fn reload_rpc<T: serde::de::DeserializeOwned + Send + 'static>(
        &self,
        method: &'static str,
        put: fn(&mut Self, T),
        cx: &mut Context<Self>,
    ) {
        let rpc = self.rpc.clone();
        cx.spawn(
            async move |this, cx| match runtime::spawn(async move { rpc.call::<T>(method, None).await }).await {
                Ok(Ok(got)) => {
                    let _ = this.update(cx, |this, cx| {
                        put(this, got);
                        cx.notify();
                    });
                }
                Ok(Err(e)) => eprintln!("{method}: {e}"),
                Err(e) => eprintln!("{method}: {e}"),
            },
        )
        .detach();
    }

    /// Re-reads the routine steps that may have sent something (Needs you's Check cards, parity 5.21).
    pub fn reload_uncertain(&self, cx: &mut Context<Self>) {
        self.reload(
            "/api/routine-steps/uncertain",
            |s, l: RoutinesUncertainSuccess| s.uncertain = l.0,
            cx,
        );
    }

    /// Reads the memories again (a summary may have proposed new ones). A read that fails is kept as a failure, so
    /// Memory says it couldn't be read rather than reading "Nothing kept yet" (parity 8.5).
    pub fn reload_memories(&self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<MemoriesListSuccess>("/api/memories").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(list)) => {
                        this.memories = list.0;
                        this.memories_failed = false;
                    }
                    Ok(Err(e)) => {
                        eprintln!("/api/memories: {e}");
                        this.memories_failed = true;
                    }
                    Err(e) => {
                        eprintln!("/api/memories: {e}");
                        this.memories_failed = true;
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Undo of a memory kept in a chat: it is forgotten, shown at once, then saved; the list is read again after.
    pub fn forget_memory(&mut self, id: &str, cx: &mut Context<Self>) {
        self.set_memory_state(id, "forgotten");
        cx.notify();
        let (http, path) = (self.http.clone(), format!("/api/memories/{id}"));
        cx.spawn(async move |this, cx| {
            let body = serde_json::json!({ "state": "forgotten" });
            if let Ok(Err(e)) = runtime::spawn(async move { http.patch::<_, Value>(&path, &body).await }).await {
                eprintln!("memory: {e}");
            }
            let _ = this.update(cx, |this, cx| this.reload_memories(cx));
        })
        .detach();
    }

    /// Moves a memory kept in a chat to another owner (you, a project, an agent's notes): it moves at once, then is saved,
    /// and the list is read again after.
    pub fn move_memory(&mut self, id: &str, scope: &str, cx: &mut Context<Self>) {
        if let Some(memory) = self.memories.iter_mut().find(|m| m.id == id) {
            memory.scope = scope.to_string();
        }
        cx.notify();
        let (http, path) = (self.http.clone(), format!("/api/memories/{id}"));
        let body = serde_json::json!({ "scope": scope });
        cx.spawn(async move |this, cx| {
            if let Ok(Err(e)) = runtime::spawn(async move { http.patch::<_, Value>(&path, &body).await }).await {
                eprintln!("memory: {e}");
            }
            let _ = this.update(cx, |this, cx| this.reload_memories(cx));
        })
        .detach();
    }

    /// Pauses or resumes every agent (running work stops; new messages and routines wait).
    pub fn set_paused(&mut self, paused: bool, cx: &mut Context<Self>) {
        self.paused = paused;
        cx.notify();
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move {
                http.put::<_, serde_json::Value>("/api/pause", &serde_json::json!({ "paused": paused }))
                    .await
            })
            .await;
            if !matches!(done, Ok(Ok(_))) {
                eprintln!("pause: didn't change");
                // Put the banner back as it was.
                let _ = this.update(cx, |this, cx| {
                    this.paused = !paused;
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// Reads every subscription account's limits again (one at a time, as the web), then reloads the accounts.
    pub fn refresh_limits(&mut self, cx: &mut Context<Self>) {
        if self.refreshing_limits {
            return;
        }
        self.refreshing_limits = true;
        cx.notify();
        let http = self.http.clone();
        let ids = self.subscription_ids();
        cx.spawn(async move |this, cx| {
            let fetched = runtime::spawn(async move {
                for id in ids {
                    if let Err(e) = http
                        .post::<_, serde_json::Value>(
                            &format!("/api/accounts/{id}/limits?fresh=1"),
                            &serde_json::json!({}),
                        )
                        .await
                    {
                        eprintln!("limits: {e}");
                    }
                }
                http.get::<AccountsListSuccess>("/api/accounts").await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(accounts)) = fetched {
                    this.accounts = accounts.0;
                }
                this.refreshing_limits = false;
                cx.notify();
            });
        })
        .detach();
    }

    fn follow_statuses(&self, cx: &mut Context<Self>) {
        let mut statuses = self.rpc.stream::<ChatStatus>("subscribeStatus", None);
        cx.spawn(async move |this, cx| {
            while let Some(status) = statuses.recv().await {
                let alive = this.update(cx, |this, cx| {
                    cx.emit(StatusChanged(status.clone()));
                    // A chat it doesn't know: the list is refetched (before the first load, that load brings it).
                    if this.chats.apply_status(status) && this.loaded {
                        this.reload_chats(cx);
                    }
                    this.refresh_approvals(cx); // approvals come and go with statuses
                    this.reload_uncertain(cx); // so do the routine steps that may have sent something
                    cx.notify();
                });
                if alive.is_err() {
                    return;
                }
            }
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::TasksListSuccess;

    /// The open list as the engine sends it: a task handed over by mention (no task chat, `blocked` outcome) next to a
    /// task started by hand. One task the wire type rejects would empty the whole list, so both must decode.
    #[test]
    fn the_open_list_decodes_a_mention_task_that_is_blocked() {
        let body = json!([
            {
                "id": "t-mention", "chatId": "c1", "taskChatId": null, "agentId": "a1", "byAgentId": "a2",
                "title": "Revisar o hand-off", "detail": null, "closed": null, "outcome": "blocked",
                "projectId": null, "chatTitle": "Zorel", "createdAt": 1795709052881.0, "updatedAt": 1795709052881.0,
                "closedAt": null
            },
            {
                "id": "t-started", "chatId": "c1", "taskChatId": "tc-1", "agentId": "a1", "byAgentId": null,
                "title": "Tarefa iniciada", "detail": null, "closed": null, "outcome": null,
                "projectId": "p1", "chatTitle": "Zorel", "createdAt": 1795709052097.0, "updatedAt": 1795709052097.0,
                "closedAt": null
            }
        ]);
        let list: TasksListSuccess = serde_json::from_value(body).expect("the open list decodes");
        assert_eq!(list.0.len(), 2);
        assert_eq!(list.0[0].task_chat_id, None);
        assert_eq!(list.0[0].outcome.map(|o| o.to_string()), Some("blocked".to_string()));
        assert_eq!(list.0[1].outcome, None);
    }
}
