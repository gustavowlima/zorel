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
            SettingsModelsSuccess,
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

/// A list fetched by `load`: kept when it came, else the failure is logged and the last one stays.
fn set<T>(field: &mut T, got: Result<T, HttpError>) {
    match got {
        Ok(v) => *field = v,
        Err(e) => eprintln!("store: {e}"),
    }
}

/// A chat's status changed (for notifications and screens that react to it).
pub struct StatusChanged(pub ChatStatus);

impl EventEmitter<StatusChanged> for Store {}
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
        store.refresh_approvals(cx);
        store.follow_statuses(cx);
        store.follow_changes(cx);
        store
    }

    /// Reloads everything from REST, every list at once; one that fails keeps what it had.
    pub fn load(&self, cx: &mut Context<Self>) {
        let http = self.http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                tokio::join!(
                    http.get::<AgentsListSuccess>("/api/agents"),
                    http.get::<ProjectsListSuccess>("/api/projects"),
                    http.get::<ChatsListSuccess>("/api/chats"),
                    http.get::<RoutinesListSuccess>("/api/routines"),
                    http.get::<AccountsListSuccess>("/api/accounts"),
                    http.get::<Preferences>("/api/preferences"),
                    http.get::<AgentsTeamsSuccess>("/api/teams"),
                    http.get::<SettingsModelsSuccess>("/api/models"),
                    http.get::<MemoriesListSuccess>("/api/memories"),
                    http.get::<RoutinesUncertainSuccess>("/api/routine-steps/uncertain"),
                )
            })
            .await;
            let Ok((agents, projects, chats, routines, accounts, preferences, teams, models, memories, uncertain)) =
                got
            else {
                return;
            };
            let _ = this.update(cx, |this, cx| {
                set(&mut this.agents, agents.map(|l| l.0));
                set(&mut this.projects, projects.map(|l| l.0));
                set(&mut this.chats.chats, chats.map(|l| l.0));
                set(&mut this.routines, routines.map(|l| l.0));
                set(&mut this.accounts, accounts.map(|l| l.0));
                if let Ok(p) = &preferences {
                    this.apply_preferences(p);
                }
                set(&mut this.paused, preferences.map(|p| p.paused));
                set(&mut this.teams, teams.map(|l| l.0));
                set(&mut this.models, models.map(|l| l.0));
                this.memories_failed = memories.is_err();
                set(&mut this.memories, memories.map(|l| l.0));
                set(&mut this.uncertain, uncertain.map(|l| l.0));
                this.loaded = true;
                cx.notify();
            });
        })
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
