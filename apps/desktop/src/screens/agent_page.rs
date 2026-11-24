// An agent's page (the web app's src/features/agent.tsx), in tabs: Work (what it does now, Chat with it, its sessions), Profile
// (who it is, its teams, its model and backup models, its token limits, its instructions), Tools and access (files and
// commands, the web, its browser, each connector, what was allowed for good), Memory and skills (what it keeps; Forget),
// Activity (every saved version, any older one restorable). Profile and access edit a draft that one Save (in the head)
// saves, with Discard. The limits and a forgotten memory apply at once. A new agent (the blank form) has the profile and
// the tools only, and Create makes it. Unsaved edits are kept per agent (or per new agent in a place), so leaving the
// page and coming back shows them again. ⋯ archives or deletes it (never the last agent).
mod activity;
mod memory;
pub mod powers;
mod profile;
mod tools;
mod work;

use crate::screens::failover::{FailoverEditor, FailoverEvent};
pub use powers::{Powers, PowersEvent};

use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    base::input::{Textarea, TextareaState},
    component::input::{Input, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};
use zorel_model::agents::Target;

use crate::net::types::{Agent, AgentAccess, AgentRun, AgentVersion, Chat, FileSkill, McpServer, Routine};
use crate::screens::agents::{Agents, request, transfer};
use crate::screens::model_picker::{ModelChoice, ModelPicker, OnChange};
use crate::screens::routines::{self, Routines, RoutinesEvent, RowActs};
use crate::screens::settings::{list, note, row};
use crate::state::remote::Remote;
use crate::ui::segmented::{OnPick, Segmented};
use crate::ui::select::{self, Select, SelectOption};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    route::Route,
    runtime,
    state::store::{Method, Store},
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        icon::{self, icon},
        layout,
        menu::{self, Menu},
        space,
    },
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tab {
    Work,
    Profile,
    Tools,
    Memory,
    Activity,
}

impl Tab {
    /// The tabs a page shows: a new agent has its profile and its tools only; Zorel its work and profile
    /// (its powers, memory modes and versions are Zorel's, fixed).
    pub fn shown(new: bool, zorel: bool) -> &'static [Tab] {
        if new {
            &[Tab::Profile, Tab::Tools]
        } else if zorel {
            &[Tab::Work, Tab::Profile]
        } else {
            &[Tab::Work, Tab::Profile, Tab::Tools, Tab::Memory, Tab::Activity]
        }
    }

    /// The tab's icon, before its label.
    fn icon(self) -> IconName {
        match self {
            Tab::Work => IconName::Briefcase,
            Tab::Profile => IconName::User,
            Tab::Tools => IconName::Wrench,
            Tab::Memory => IconName::Brain,
            Tab::Activity => IconName::Activity,
        }
    }

    fn label(self) -> String {
        match self {
            Tab::Work => t!("agent.tabs.work"),
            Tab::Profile => t!("agent.tabs.profile"),
            Tab::Tools => t!("agent.tabs.tools"),
            Tab::Memory => t!("agent.tabs.memory"),
            Tab::Activity => t!("agent.tabs.activity"),
        }
        .into_owned()
    }
}

pub enum AgentPageEvent {
    Navigate(Route),
    /// Start a chat with this agent (Home, the agent chosen): when it has no chat of its own yet.
    ChatWith(String),
}

impl EventEmitter<AgentPageEvent> for AgentPage {}

/// The limits' steps: the monthly and the per-reply token caps the selects offer.
const MONTHLY: [f64; 5] = [1e6, 5e6, 20e6, 50e6, 100e6];
const PER_REPLY: [f64; 5] = [1e5, 2.5e5, 5e5, 1e6, 2e6];
/// The contract's caps on the profile's text.
const NAME_MAX: usize = 80;
const TITLE_MAX: usize = 60;
const DESCRIPTION_MAX: usize = 300;
const INSTRUCTIONS_MAX: usize = 8000;

/// What the profile holds (the web's Draft): what Save sends, and what "changed" compares.
#[derive(Clone, Debug)]
pub(crate) struct Draft {
    name: String,
    title: String,
    description: String,
    instructions: String,
    choice: ModelChoice,
    backups: Vec<Target>,
    teams: Vec<String>,
    access: AgentAccess,
    permissions: Value,
}

impl Draft {
    /// The profile as the engine holds it (untrimmed: an edit that differs is a change).
    fn json(&self) -> Value {
        let mut teams = self.teams.clone();
        teams.sort();
        json!({
            "name": self.name, "title": self.title, "description": self.description, "instructions": self.instructions,
            "model": self.choice.model, "accountId": self.choice.account_id, "effort": self.choice.effort,
            "failover": self.backups.iter().map(Target::json).collect::<Vec<_>>(),
            "access": serde_json::to_value(self.access).unwrap_or_default(),
            "permissions": self.permissions, "teamIds": teams,
        })
    }

    /// The fields Save sends (trimmed where the engine trims them); the teams are added by the caller when they change.
    fn payload(&self) -> Value {
        json!({
            "name": self.name.trim(), "title": self.title.trim(), "description": self.description.trim(),
            "instructions": self.instructions, "model": self.choice.model, "accountId": self.choice.account_id,
            "effort": self.choice.effort, "failover": self.backups.iter().map(Target::json).collect::<Vec<_>>(),
            "access": serde_json::to_value(self.access).unwrap_or_default(), "permissions": self.permissions,
        })
    }
}

/// A new agent's blank profile (the web's defaults), joining the team it was started from.
fn blank_draft(team: Option<String>) -> Draft {
    Draft {
        name: String::new(),
        title: String::new(),
        description: String::new(),
        instructions: String::new(),
        choice: ModelChoice {
            model: "claude-cli/sonnet".into(),
            account_id: None,
            effort: None,
            pinned: true,
        },
        backups: Vec::new(),
        teams: team.into_iter().collect(),
        access: AgentAccess::Workspace,
        permissions: default_permissions(),
    }
}

fn default_permissions() -> Value {
    json!({ "web": true, "browser": true, "grants": {}, "always": [] })
}

/// An agent's saved profile, with the teams that hold it.
fn saved_draft(a: &Agent, teams: Vec<String>) -> Draft {
    Draft {
        name: a.name.clone(),
        title: a.title.clone(),
        description: a.description.clone(),
        instructions: a.instructions.clone(),
        choice: choice_of(a),
        backups: a
            .failover
            .iter()
            .map(|f| Target {
                model: (*f.model).to_string(),
                account_id: f.account_id.clone(),
            })
            .collect(),
        teams,
        access: a.access,
        permissions: serde_json::to_value(&a.permissions).unwrap_or_else(|_| default_permissions()),
    }
}

fn choice_of(a: &Agent) -> ModelChoice {
    ModelChoice {
        model: a.model.clone(),
        account_id: a.account_id.clone(),
        effort: a.effort.map(|e| e.to_string()),
        pinned: true,
    }
}

fn target_of(choice: &ModelChoice) -> Target {
    Target {
        model: choice.model.clone(),
        account_id: choice.account_id.clone(),
    }
}

/// The draft kept per place: an agent's, or a new agent's in its project (or every project).
fn draft_key(id: Option<&str>, project: Option<&str>) -> String {
    match id {
        Some(id) => format!("agent:{id}"),
        None => format!("new:{}", project.unwrap_or("global")),
    }
}

/// Unsaved profiles, kept for this run (the web keeps them in the browser): leaving the page never loses them.
#[derive(Default)]
struct Drafts(std::collections::HashMap<String, Draft>);

impl Global for Drafts {}

/// The engine's message for a refusal (its own words), else what the page says when there are none.
fn refusal(refused: &Value, fallback: String) -> String {
    refused["message"].as_str().map_or(fallback, str::to_string)
}

fn sorted(mut v: Vec<String>) -> Vec<String> {
    v.sort();
    v
}

pub struct AgentPage {
    store: Entity<Store>,
    /// The agent; None: a new one (the blank form), made by Create in `project` and joining `team`.
    id: Option<String>,
    project: Option<String>,
    team: Option<String>,
    /// The fields hold this agent's profile (or its draft). A page made before the agent reached the store takes it once.
    adopted: bool,
    tab: Tab,
    name: Entity<InputState>,
    title: Entity<InputState>,
    description: Entity<TextareaState>,
    instructions: Entity<TextareaState>,
    model: Entity<ModelPicker>,
    choice: ModelChoice,
    failover: Entity<FailoverEditor>,
    /// The teams picked (None: the ones saved with the agent).
    teams: Option<Vec<String>>,
    powers: Entity<Powers>,
    busy: bool,
    error: Option<String>,
    versions: Option<Vec<AgentVersion>>,
    runs: Option<Vec<AgentRun>>,
    /// The skills on this computer, for the Memory tab (read on each visit).
    files: Remote<Vec<FileSkill>>,
    /// A skill's change that failed, to offer again (Memory).
    skill_change: Option<memory::SkillChange>,
    /// A routine's Run now that did not start, said under the agent's routines (Activity).
    routine_error: Option<String>,
    /// The connectors by id: a watch's row names its connector. Read on each visit, as the versions are.
    servers: Vec<McpServer>,
    /// The Routines page that holds this agent's routine sheets (their history), made on the first one opened.
    routines: Option<Entity<Routines>>,
    _subs: Vec<Subscription>,
}

impl AgentPage {
    /// An agent's page, on the tab asked for.
    pub fn open(store: Entity<Store>, id: String, tab: Tab, window: &mut Window, cx: &mut Context<Self>) -> Self {
        Self::build(store, Some(id), None, None, tab, window, cx)
    }

    /// The blank form for a new agent: in a project (None: every project), joining a team when one is given.
    pub fn blank(
        store: Entity<Store>,
        project: Option<String>,
        team: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        Self::build(store, None, project, team, Tab::Profile, window, cx)
    }

    fn build(
        store: Entity<Store>,
        id: Option<String>,
        project: Option<String>,
        team: Option<String>,
        tab: Tab,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let (agent, saved_teams) = {
            let s = store.read(cx);
            let agent = id.as_ref().and_then(|id| s.agent(id).cloned());
            let teams: Vec<String> = match &agent {
                Some(a) => s
                    .teams
                    .iter()
                    .filter(|t| t.agent_ids.contains(&a.id))
                    .map(|t| t.id.clone())
                    .collect(),
                None => team.iter().cloned().collect(),
            };
            (agent, teams)
        };
        let saved = match &agent {
            Some(a) => saved_draft(a, saved_teams),
            None => blank_draft(team.clone()),
        };
        let key = draft_key(id.as_deref(), project.as_deref());
        let draft = cx.default_global::<Drafts>().0.get(&key).cloned();
        let from_draft = draft.is_some();
        let start = draft.unwrap_or_else(|| saved.clone());
        let name = text_input(&start.name, "", window, cx);
        let title = text_input(&start.title, &t!("agent.titlePlaceholder"), window, cx);
        let description = text_area(
            &start.description,
            (2, 4),
            &t!("agent.descriptionPlaceholder"),
            window,
            cx,
        );
        let instructions = text_area(&start.instructions, (10, 30), "", window, cx);
        let view = cx.entity().downgrade();
        let set_up_view = view.clone();
        let on_change: OnChange = Rc::new(move |choice, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.choice = choice.clone();
                let target = target_of(&choice);
                this.failover.update(cx, |f, cx| f.set_primary(target, cx));
                this.keep(cx);
                cx.notify();
            });
        });
        let model = cx.new(|cx| {
            ModelPicker::new(store.clone(), false, on_change, window, cx).on_set_up(Rc::new(move |page, _, cx| {
                let _ = set_up_view.update(cx, |_, cx| {
                    cx.emit(AgentPageEvent::Navigate(Route::Settings {
                        section: crate::screens::settings::Section::Providers,
                        provider: Some(page.to_string()),
                        skill: None,
                    }))
                });
            }))
        });
        let choice = start.choice.clone();
        model.update(cx, |m, cx| m.set_value(choice.clone(), cx));
        let backups = start.backups.clone();
        let failover =
            cx.new(|cx| FailoverEditor::new(store.clone(), Some(target_of(&choice)), backups, window, cx).falls_back());
        // A row's Set up opens that provider's page as a route (parity 6.17); an empty list's link, the default list.
        cx.subscribe(&failover, |_, _, e: &FailoverEvent, cx| {
            let (section, provider) = match e {
                FailoverEvent::SetUp(page) => (crate::screens::settings::Section::Providers, Some(page.to_string())),
                FailoverEvent::OpenDefaults => (crate::screens::settings::Section::General, None),
                FailoverEvent::Changed => return,
            };
            cx.emit(AgentPageEvent::Navigate(crate::route::Route::Settings {
                section,
                provider,
                skill: None,
            }));
        })
        .detach();
        let http = store.read(cx).http.clone();
        let connectors_in = agent
            .as_ref()
            .and_then(|a| a.project_id.clone())
            .or_else(|| project.clone());
        let (access, permissions) = (start.access, start.permissions.clone());
        let powers = cx.new(|cx| Powers::new(http, id.clone(), connectors_in, access, permissions, true, cx));
        let subs = vec![
            cx.observe_in(&name, window, |this, input, window, cx| {
                cap_input(&input, NAME_MAX, window, cx);
                this.keep(cx);
                cx.notify();
            }),
            cx.observe_in(&title, window, |this, input, window, cx| {
                cap_input(&input, TITLE_MAX, window, cx);
                this.keep(cx);
                cx.notify();
            }),
            cx.observe_in(&description, window, |this, input, window, cx| {
                cap_area(&input, DESCRIPTION_MAX, window, cx);
                this.keep(cx);
                cx.notify();
            }),
            cx.observe_in(&instructions, window, |this, input, window, cx| {
                cap_area(&input, INSTRUCTIONS_MAX, window, cx);
                this.keep(cx);
                cx.notify();
            }),
            cx.observe_in(&store, window, |this, _, window, cx| {
                this.adopt_when_it_arrives(window, cx);
                this.keep(cx);
                cx.notify();
            }),
            cx.observe(&failover, |this, _, cx| {
                this.keep(cx);
                cx.notify();
            }),
            cx.observe(&powers, |this, _, cx| {
                this.keep(cx);
                cx.notify();
            }),
        ];
        let mut page = Self {
            adopted: agent.is_some() || from_draft,
            store,
            id,
            project,
            team,
            tab,
            name,
            title,
            description,
            instructions,
            model,
            choice,
            failover,
            teams: None,
            powers,
            busy: false,
            error: None,
            versions: None,
            runs: None,
            files: Remote::Loading,
            skill_change: None,
            routine_error: None,
            servers: Vec::new(),
            routines: None,
            _subs: subs,
        };
        // A kept draft holds its teams too: they stay as picked.
        if from_draft {
            page.teams = Some(start.teams.clone());
        }
        page.load(cx);
        page.load_files(cx);
        page
    }

    fn key(&self) -> String {
        draft_key(self.id.as_deref(), self.project.as_deref())
    }

    /// Zorel's page: only its model, account and effort change (the engine refuses the rest).
    fn is_zorel(&self, cx: &App) -> bool {
        self.agent(cx).as_ref().is_some_and(crate::state::crew::is_zorel)
    }

    fn agent(&self, cx: &App) -> Option<Agent> {
        let id = self.id.as_ref()?;
        self.store.read(cx).agent(id).cloned()
    }

    /// The profile as it is on the page now.
    fn draft(&self, cx: &App) -> Draft {
        Draft {
            name: self.name.read(cx).value().to_string(),
            title: self.title.read(cx).value().to_string(),
            description: self.description.read(cx).value().to_string(),
            instructions: self.instructions.read(cx).value().to_string(),
            choice: self.choice.clone(),
            backups: self.failover.read(cx).targets(),
            teams: self.teams.clone().unwrap_or_else(|| self.saved(cx).teams),
            access: self.powers.read(cx).access(),
            permissions: self.powers.read(cx).permissions().clone(),
        }
    }

    /// What is saved: the agent's profile, or the blank one for a new agent.
    fn saved(&self, cx: &App) -> Draft {
        match self.agent(cx) {
            Some(a) => {
                let teams = self
                    .store
                    .read(cx)
                    .teams
                    .iter()
                    .filter(|t| t.agent_ids.contains(&a.id))
                    .map(|t| t.id.clone())
                    .collect();
                saved_draft(&a, teams)
            }
            None => blank_draft(self.team.clone()),
        }
    }

    fn changed(&self, cx: &App) -> bool {
        self.draft(cx).json() != self.saved(cx).json()
    }

    /// Keeps the unsaved profile for this place (or drops it once it matches what is saved).
    fn keep(&self, cx: &mut App) {
        let key = self.key();
        let draft = self.draft(cx);
        let keep = self.changed(cx) && (self.id.is_some() || !draft.name.trim().is_empty());
        let drafts = cx.default_global::<Drafts>();
        if keep {
            drafts.0.insert(key, draft);
        } else {
            drafts.0.remove(&key);
        }
    }

    /// Its versions, its sessions, and the engine's preferences' terms (read by the failover editor).
    fn load(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.id.clone() else { return };
        let http = self.store.read(cx).http.clone();
        let (h1, id1, h3) = (http.clone(), id.clone(), http.clone());
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                h1.get::<Vec<AgentVersion>>(&format!("/api/agents/{id1}/versions"))
                    .await
            })
            .await;
            if let Ok(Ok(versions)) = got {
                let _ = this.update(cx, |this, cx| {
                    this.versions = Some(versions);
                    cx.notify();
                });
            }
        })
        .detach();
        cx.spawn(async move |this, cx| {
            let got =
                runtime::spawn(async move { http.get::<Vec<AgentRun>>(&format!("/api/agents/{id}/runs")).await }).await;
            if let Ok(Ok(runs)) = got {
                let _ = this.update(cx, |this, cx| {
                    this.runs = Some(runs);
                    cx.notify();
                });
            }
        })
        .detach();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { h3.get::<Vec<McpServer>>("/api/mcp").await }).await;
            if let Ok(Ok(servers)) = got {
                let _ = this.update(cx, |this, cx| {
                    this.servers = servers;
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// The agent of a page made before it reached the store (the page opens right after Create): its fields take what it
    /// holds, once. A draft kept for this page was already loaded in the constructor.
    fn adopt_when_it_arrives(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.adopted || self.id.is_none() || self.agent(cx).is_none() {
            return;
        }
        self.adopted = true;
        self.discard(window, cx);
    }

    /// Back to what's saved.
    fn discard(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let saved = self.saved(cx);
        self.name
            .update(cx, |s, cx| s.set_value(saved.name.clone(), window, cx));
        self.title
            .update(cx, |s, cx| s.set_value(saved.title.clone(), window, cx));
        self.description
            .update(cx, |s, cx| s.set_value(saved.description.clone(), window, cx));
        self.instructions
            .update(cx, |s, cx| s.set_value(saved.instructions.clone(), window, cx));
        self.choice = saved.choice.clone();
        self.model.update(cx, |m, cx| m.set_value(self.choice.clone(), cx));
        self.failover
            .update(cx, |f, cx| f.reset(saved.backups.clone(), window, cx));
        self.powers
            .update(cx, |p, cx| p.reset(saved.access, saved.permissions.clone(), cx));
        self.teams = None;
        self.keep(cx);
        cx.notify();
    }

    /// Save (an agent's profile) or Create (a new agent), with what is on the page. Refused: the engine's words.
    fn save(&mut self, cx: &mut Context<Self>) {
        let draft = self.draft(cx);
        if self.busy || draft.name.trim().is_empty() || self.failover.read(cx).terms_pending(cx) {
            return;
        }
        let saved = self.saved(cx);
        let http = self.store.read(cx).http.clone();
        let mut payload = draft.payload();
        if self.is_zorel(cx) {
            let c = &draft.choice;
            payload = json!({ "model": c.model, "accountId": c.account_id, "effort": c.effort });
        }
        let teams_changed = sorted(draft.teams.clone()) != sorted(saved.teams.clone());
        let (method, path) = match &self.id {
            Some(id) => (Method::Patch, format!("/api/agents/{id}")),
            None => {
                payload["projectId"] = json!(self.project);
                (Method::Post, "/api/agents".to_string())
            }
        };
        if teams_changed || (self.id.is_none() && !draft.teams.is_empty()) {
            payload["teamIds"] = json!(draft.teams);
        }
        let is_new = self.id.is_none();
        self.busy = true;
        self.error = None;
        cx.notify();
        let store = self.store.clone();
        cx.spawn(async move |this, cx| {
            let answer = request(http, method, path, payload).await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match answer {
                    Ok(made) => {
                        store.update(cx, |s, cx| s.load(cx));
                        if is_new {
                            if let Some(id) = made["id"].as_str() {
                                cx.emit(AgentPageEvent::Navigate(Route::Agent { id: id.to_string() }));
                            }
                        } else {
                            this.teams = None;
                            this.versions = None;
                            this.load(cx);
                        }
                    }
                    Err(refused) => this.error = Some(refusal(&refused, t!("agent.saveFailed").into_owned())),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// "Chat with": the agent's own chat with you when it has one, else a new one with it (the app starts it).
    fn talk(&mut self, cx: &mut Context<Self>) {
        let Some(agent) = self.agent(cx) else { return };
        let direct = {
            let s = self.store.read(cx);
            zorel_model::agents::direct_chat(&s.chats.chats, &agent).map(|c| c.id.clone())
        };
        match direct {
            Some(id) => cx.emit(AgentPageEvent::Navigate(Route::Chat { id, at: None })),
            None => cx.emit(AgentPageEvent::ChatWith(agent.id)),
        }
    }

    /// Archives or restores the agent (it keeps its history); the page stays.
    fn set_archived(&mut self, id: &str, archived: bool, cx: &mut Context<Self>) {
        Agents::archive(&self.store, id.to_string(), archived, cx);
    }

    /// Where the page goes after its agent is deleted: the Agents screen.
    fn leave(cx: &mut Context<Self>) -> crate::ui::Action {
        let view = cx.entity().downgrade();
        Rc::new(move |_, cx| {
            let _ = view.update(cx, |_, cx| cx.emit(AgentPageEvent::Navigate(Route::Agents)));
        })
    }

    fn head(&mut self, a: Option<&Agent>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let tone = match a {
            Some(a) => store.tone(Some(&a.id)),
            None => store.agents.len(),
        };
        let subtitle = match a.and_then(|a| a.project_id.as_deref()).or(self.project.as_deref()) {
            Some(id) => match store.projects.iter().find(|p| p.id == id) {
                Some(pr) => t!("agent.of", project = pr.name).into_owned(),
                None => t!("agent.globalHint").into_owned(),
            },
            None => t!("agent.globalHint").into_owned(),
        };
        let title = match a {
            Some(a) => a.name.clone(),
            // A new agent's header carries the name as it is typed; the placeholder title until there is one.
            None => match self.name.read(cx).value().trim() {
                "" => t!("agent.newTitle").into_owned(),
                typed => typed.to_string(),
            },
        };
        let last = store
            .agents
            .iter()
            .filter(|x| x.builtin.is_none() && x.archived_at.is_none())
            .count()
            <= 1
            && a.is_none_or(|a| a.archived_at.is_none());
        let face_id = SharedString::from(format!("page-face-{}", self.id.clone().unwrap_or_else(|| "new".into())));
        let dirty = match a {
            Some(_) => self.changed(cx),
            None => true,
        };
        let terms = self.failover.read(cx).terms_pending(cx);
        let can_save = !self.busy && !terms && !self.name.read(cx).value().trim().is_empty();
        let zorel = a.is_some_and(crate::state::crew::is_zorel);
        let subtitle = if zorel {
            t!("agents.zorelDescription").into_owned()
        } else {
            subtitle
        };
        // Zorel has nothing to export, archive or delete: no ⋯.
        let menu_items: Option<menu::Items> = a.filter(|_| !zorel).cloned().map(|a| {
            let (store_a, store_d, a_d, id) = (self.store.clone(), self.store.clone(), a.clone(), a.id.clone());
            let archived = a.archived_at.is_some();
            let done = Self::leave(cx);
            let items: menu::Items = Rc::new(move || {
                let (store_a, store_d, a_d, id, done) =
                    (store_a.clone(), store_d.clone(), a_d.clone(), id.clone(), done.clone());
                // Export first, as the web's page does; the last agent can still be exported (it can't be archived).
                let menu = transfer::export_item(Menu::default(), &a_d).separator();
                if last {
                    return menu.act("agent.lastAgent", |_, _| {}).build();
                }
                menu.item(
                    if archived {
                        t!("agent.restoreArchived")
                    } else {
                        t!("agent.archive")
                    }
                    .into_owned(),
                    move |_, cx| Agents::archive(&store_a, id.clone(), !archived, cx),
                )
                .icon(if archived { IconName::Undo2 } else { IconName::Box })
                .separator()
                .act_danger("agent.deleteAction", move |window, cx| {
                    Agents::delete(&store_d, &a_d, Some(done.clone()), window, cx)
                })
                .build()
            });
            items
        });
        // The status line: the success dot with its 3px ring, then where the agent is available (Zorel's is its description).
        let status = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .type_size(Step::Body)
            .text_color(p.text_muted)
            .when(!zorel, |d| {
                d.child(
                    div()
                        .flex_none()
                        .size(px(space::X3))
                        .flex()
                        .items_center()
                        .justify_center()
                        .rounded_full()
                        .bg(crate::ui::motion::fade(p.success, 0.18))
                        .child(div().size(px(space::X1_5)).rounded_full().bg(p.success)),
                )
            })
            .child(div().min_w_0().truncate().child(subtitle));
        // The header's face is the one that glows (the prototype's glow="yes"): the agent's hue as a halo.
        let head = div()
            .w_full()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X5))
            .py(px(space::X4))
            .rounded(px(crate::theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_surface)
            .child(AgentFace::new(face_id, tone).size(crate::ui::face::FACE_XL))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(div().type_step(Step::Title).truncate().child(title))
                    .child(status),
            );
        let head = head.when(dirty && a.is_some(), |d| {
            d.child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("agent.unsaved").into_owned()),
            )
            .child(
                Button::new("agent-discard", t!("agent.discard").into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.discard(window, cx))),
            )
        });
        let head = head
            .when_some(menu_items, |d, items| {
                d.child(menu::dropdown(
                    "agent-page-more",
                    Button::icon_only(
                        "agent-page-more-btn",
                        IconName::Ellipsis,
                        t!("common.more").into_owned(),
                    )
                    .variant(Variant::Secondary)
                    .size(Size::Sm),
                    items,
                ))
            })
            // A saved agent's usage, in the Usage screen filtered to it (parity 2.15).
            .when_some(a.as_ref().map(|a| a.id.clone()), |d, id| {
                d.child(
                    Button::new("agent-usage", t!("usage.title").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |_, _, _, cx| {
                            cx.emit(AgentPageEvent::Navigate(crate::route::Route::Usage {
                                agent: Some(id.clone()),
                            }))
                        })),
                )
            })
            // Edited (or new): Save (Create) takes the place of the page's everyday action, talking with it.
            .child(if dirty {
                let label = if a.is_some() {
                    t!("common.save")
                } else {
                    t!("agent.create")
                }
                .into_owned();
                Button::new("agent-save", label)
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .disabled(!can_save)
                    .on_click(cx.listener(|this, _, _, cx| this.save(cx)))
                    .into_any_element()
            } else {
                Button::new("agent-talk", t!("agent.work.talk", name = title_of(a)).into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| this.talk(cx)))
                    .into_any_element()
            });
        head.into_any_element()
    }
}

fn title_of(a: Option<&Agent>) -> String {
    a.map(|a| a.name.clone()).unwrap_or_default()
}

fn text_input(v: &str, placeholder: &str, window: &mut Window, cx: &mut Context<AgentPage>) -> Entity<InputState> {
    let (v, placeholder) = (v.to_string(), placeholder.to_string());
    cx.new(|cx| {
        let mut s = InputState::new(window, cx);
        s.set_value(v, window, cx);
        s.set_placeholder(placeholder, window, cx);
        s
    })
}

fn text_area(
    v: &str,
    rows: (usize, usize),
    placeholder: &str,
    window: &mut Window,
    cx: &mut Context<AgentPage>,
) -> Entity<TextareaState> {
    let (v, placeholder) = (v.to_string(), placeholder.to_string());
    cx.new(|cx| {
        let mut s = TextareaState::new(window, cx);
        s.set_auto_grow(rows.0, rows.1, cx);
        s.set_value(v, window, cx);
        s.set_placeholder(placeholder, window, cx);
        s
    })
}

/// Cuts a single-line field to its cap (the contract's length), as the browser's maxLength does.
fn cap_input(input: &Entity<InputState>, max: usize, window: &mut Window, cx: &mut App) {
    let value = input.read(cx).value().to_string();
    if value.chars().count() > max {
        let cut: String = value.chars().take(max).collect();
        input.update(cx, |s, cx| s.set_value(cut, window, cx));
    }
}

fn cap_area(input: &Entity<TextareaState>, max: usize, window: &mut Window, cx: &mut App) {
    let value = input.read(cx).value().to_string();
    if value.chars().count() > max {
        let cut: String = value.chars().take(max).collect();
        input.update(cx, |s, cx| s.set_value(cut, window, cx));
    }
}

impl AgentPage {
    /// The page's tabs, for the window's strip (what the page shows, the current one selected).
    pub fn tabs(page: &Entity<Self>, cx: &App) -> Segmented {
        let (current, new, zorel) = {
            let p = page.read(cx);
            (p.tab, p.id.is_none(), p.is_zorel(cx))
        };
        let shown = Tab::shown(new, zorel);
        let selected = shown.iter().position(|t| *t == current).unwrap_or(0);
        let labels = shown.iter().map(|t| t.label().into()).collect();
        let icons = shown.iter().map(|t| t.icon()).collect();
        let view = page.downgrade();
        let pick: OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.tab = Tab::shown(this.id.is_none(), this.is_zorel(cx))[ix];
                cx.notify();
            });
        });
        Segmented::new("agent-tabs", t!("agents.title").into_owned(), labels, selected, pick)
            .quiet()
            .icons(icons)
    }
}

impl Render for AgentPage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl AgentPage {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let agent = self.agent(cx);
        if self.id.is_some() && agent.is_none() {
            return div()
                .p(px(space::X6))
                .text_color(p.text_muted)
                .child(t!("agents.empty").into_owned())
                .into_any_element();
        }
        let head = self.head(agent.as_ref(), window, cx);
        // A new agent has no Work, Memory or Activity: a tab it can't show reads as its profile.
        let zorel = agent.as_ref().is_some_and(crate::state::crew::is_zorel);
        let tab = if (agent.is_none() && !Tab::shown(true, false).contains(&self.tab))
            || (zorel && !Tab::shown(false, true).contains(&self.tab))
        {
            Tab::Profile
        } else {
            self.tab
        };
        let body = match (tab, agent.as_ref()) {
            (Tab::Work, Some(a)) => self.work(a, window, cx),
            (Tab::Memory, Some(a)) => self.memory(a, window, cx),
            (Tab::Activity, Some(_)) => self.activity(window, cx),
            (Tab::Tools, _) => self.tools(window, cx),
            _ => self.profile(agent.as_ref(), window, cx),
        };
        // One scroll position per tab: a tab opens at its top, not where the last one was scrolled to.
        let scroll =
            div()
                .id(format!("agent-page-{tab:?}"))
                .test_support()
                .size_full()
                .overflow_y_scroll()
                .child(
                    div()
                        .w_full()
                        .max_w(px(crate::ui::layout::PAGE_W))
                        .mx_auto()
                        .px(px(space::X6))
                        .py(px(space::X6))
                        .flex()
                        .flex_col()
                        .gap(px(space::X6))
                        // The prototype's Memory and Activity tabs start at their first section: no agent card.
                        .when(!matches!(tab, Tab::Memory | Tab::Activity), |d| d.child(head))
                        .when(agent.as_ref().is_some_and(|a| a.archived_at.is_some()), |d| {
                            let restore = self.id.clone();
                            d.child(
                                layout::card(p)
                                    .p(px(space::X4))
                                    .flex()
                                    .flex_col()
                                    .gap(px(space::X1))
                                    .child(
                                        div()
                                            .font_weight(FontWeight::MEDIUM)
                                            .child(t!("agent.archivedTitle").into_owned()),
                                    )
                                    .child(
                                        div()
                                            .type_size(Step::Body)
                                            .text_color(p.text_muted)
                                            .child(t!("agent.archivedBody").into_owned()),
                                    )
                                    .when_some(restore, |c, id| {
                                        c.child(
                                            div().pt(px(space::X1)).child(
                                                Button::new("agent-restore", t!("agent.restoreArchived").into_owned())
                                                    .variant(Variant::Secondary)
                                                    .size(Size::Sm)
                                                    .on_click(cx.listener(move |this, _, _, cx| {
                                                        this.set_archived(&id, false, cx)
                                                    })),
                                            ),
                                        )
                                    }),
                            )
                        })
                        .child(body),
                );
        // The panel is lit from above in the agent's own hue (teal for Duda) and, faintly, in the accent.
        let hue = {
            let store = self.store.read(cx);
            crate::ui::face::hue(
                p,
                agent.as_ref().map_or(store.agents.len(), |a| store.tone(Some(&a.id))),
            )
        };
        div()
            .relative()
            .size_full()
            .child(lit_from_above(hue, p.accent))
            .child(scroll)
            .into_any_element()
    }
}

/// The ellipses a glow is built from.
const GLOW_LAYERS: usize = 10;

/// One soft glow: `layers` stacked ellipses from the full radius in, each a slice of `alpha`, so the light is
/// strongest at its centre and gone at its edge. `at` is the centre and `radii` the reach, both as shares of the box.
fn glow(window: &mut Window, bounds: Bounds<Pixels>, color: Rgba, alpha: f32, at: (f32, f32), radii: (f32, f32)) {
    let centre = point(
        bounds.origin.x + bounds.size.width * at.0,
        bounds.origin.y + bounds.size.height * at.1,
    );
    let step = alpha / GLOW_LAYERS as f32;
    for i in 0..GLOW_LAYERS {
        let k = 1. - i as f32 / GLOW_LAYERS as f32;
        let (rx, ry) = (bounds.size.width * radii.0 * k, bounds.size.height * radii.1 * k);
        window.paint_quad(
            fill(
                Bounds::centered_at(centre, size(rx * 2., ry * 2.)),
                crate::ui::motion::fade(color, step),
            )
            .corner_radii(ry),
        );
    }
}

// ponytail: gpui has no radial gradient, so each glow is a few stacked ellipses (a pill whose end is the ellipse's
// height); a real radial fill replaces this when the kit gains one.
/// The content panel's light (prototype: a teal glow, 11% at 18% across and -6% down, and a blue one, 7% at 92% and
/// -10%), drawn behind the page and clipped to it.
fn lit_from_above(hue: Rgba, accent: Rgba) -> impl IntoElement {
    div().absolute().size_full().overflow_hidden().child(
        canvas(
            |_, _, _| (),
            move |bounds, _, window, _| {
                glow(window, bounds, hue, 0.11, (0.18, -0.06), (0.4, 0.25));
                glow(window, bounds, accent, 0.07, (0.92, -0.1), (0.32, 0.22));
            },
        )
        .absolute()
        .size_full(),
    )
}

/// A card of rows on the surface (the prototype's card: the card radius, a hairline, the rows' text 24px in), a hairline
/// between rows that starts 20 px in. The same card as settings' own, which keeps it private.
pub(crate) fn rows_card(rows: Vec<AnyElement>, p: &tokens::Palette) -> Div {
    list_card(rows, p, tokens::INSET_CARD, space::X5, space::X5)
}

/// The card of power rows (the prototype's `.card` of `.pw`): no card padding, the rows carry their own, and the rule
/// between them starts under the text column (70px in) and stops 20px short of the edge.
pub(crate) fn power_card(rows: Vec<AnyElement>, p: &tokens::Palette) -> Div {
    list_card(rows, p, 0., space::X14 + space::X3_5, space::X5)
}

fn list_card(rows: Vec<AnyElement>, p: &tokens::Palette, pad: f32, left: f32, right: f32) -> Div {
    let last = rows.len().saturating_sub(1);
    div()
        .flex()
        .flex_col()
        .p(px(pad))
        .rounded(px(tokens::RADIUS_CARD))
        .overflow_hidden()
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .shadow(vec![crate::ui::layout::lit_top(p)])
        .children(rows.into_iter().enumerate().map(|(i, r)| {
            div().child(r).when(i < last, |d| {
                d.child(
                    div()
                        .h(px(layout::HAIRLINE))
                        .ml(px(left))
                        .mr(px(right))
                        .bg(crate::screens::settings::divider(p)),
                )
            })
        }))
}

/// A status as the prototype's DeskStatus: its icon, then the word, on a soft wash of the tone.
pub(crate) fn status_pill(icon_name: IconName, label: String, tone: Rgba, wash: Rgba) -> Div {
    div()
        .flex()
        .items_center()
        .gap(px(space::X1_5))
        .h(px(space::X6))
        .px(px(space::X2_5))
        .rounded_full()
        .bg(wash)
        .text_color(tone)
        .type_size(Step::Small)
        .font_weight(FontWeight::MEDIUM)
        .child(icon(icon_name, icon::XS))
        .child(label)
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: `use super::*` brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use core::prelude::v1::test;
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::*;
    use crate::net::types::ProviderAccount;
    use crate::screens::agents::testing::{frame, store};

    fn agent(id: &str, name: &str, failover: Value) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": failover, "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn chat(id: &str, agents: &[&str]) -> Chat {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "agentIds": agents, "title": "Ideas", "parentId": null, "accountId": null,
            "effort": null, "access": null, "model": "claude-cli/sonnet", "summary": "", "modelPinned": false, "summaryUntil": 0,
            "learnedUntil": 0, "position": null, "worktree": null, "agentWorktrees": {},
            "resumeAt": null, "preview": null, "lastAt": 5, "createdAt": 0
        }))
        .expect("a chat")
    }

    fn account(id: &str, default: bool) -> ProviderAccount {
        serde_json::from_value(json!({
            "id": id, "label": id, "kind": "subscription", "provider": "claude", "isDefault": default,
            "installed": true, "loggedIn": true, "loggingIn": false, "identity": null, "limitedUntil": null,
            "usage": null, "createdAt": 0
        }))
        .expect("an account")
    }

    /// A page in a window, kept in `slot` for the test to read and change.
    fn page_in(
        cx: &mut TestAppContext,
        store: Entity<Store>,
        id: Option<String>,
    ) -> (WindowHandle<Root>, Entity<AgentPage>) {
        let slot: Rc<RefCell<Option<Entity<AgentPage>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = crate::screens::agents::testing::host(cx, move |window, cx| {
            let page = cx.new(|cx| match id {
                Some(id) => AgentPage::open(store.clone(), id, Tab::Work, window, cx),
                None => AgentPage::blank(store.clone(), None, None, window, cx),
            });
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        (window, page)
    }

    fn set_name(cx: &mut TestAppContext, window: WindowHandle<Root>, page: &Entity<AgentPage>, value: &str) {
        let (page, value) = (page.clone(), value.to_string());
        cx.update_window(window.into(), move |_, window, cx| {
            page.update(cx, |p, cx| {
                p.name.update(cx, |s, cx| s.set_value(value, window, cx));
            });
        })
        .unwrap();
    }

    /// Whether the element is drawn disabled after a frame (None: it isn't on the frame). An enabled element reports no
    /// disabled flag at all, so "drawn and not disabled" is Some(false).
    fn disabled(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> Option<bool> {
        cx.update_window(window.into(), |_, window, _| {
            window.try_find(id.to_string()).map(|e| e.disabled() == Some(true))
        })
        .unwrap()
    }

    fn drawn(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .unwrap()
    }

    fn blank_form_needs_a_name_to_create(cx: &mut TestAppContext) {
        let store = store(cx, |s| s.loaded = true);
        let (window, page) = page_in(cx, store, None);
        frame(cx, window);
        assert_eq!(page.read_with(cx, |p, _| p.tab), Tab::Profile);
        assert_eq!(disabled(cx, window, "agent-save"), Some(true));
        set_name(cx, window, &page, "Nova");
        frame(cx, window);
        assert_eq!(disabled(cx, window, "agent-save"), Some(false));
    }

    // A new agent's page has its profile and tools only; Create waits for a name.
    #[gpui_kit::test]
    async fn a_new_agent_has_its_profile_and_tools_and_creates_once_named(cx: &mut TestAppContext) {
        blank_form_needs_a_name_to_create(cx);
    }

    fn edits_survive_leaving(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
        });
        let (window, page) = page_in(cx, store.clone(), Some("a1".into()));
        frame(cx, window);
        set_name(cx, window, &page, "Atlas 2");
        frame(cx, window);
        assert!(
            drawn(cx, window, "agent-discard"),
            "an edited agent shows Unsaved and Discard"
        );
        // Leaving the page and coming back: the same agent's page starts from the kept edit.
        let (window2, again) = page_in(cx, store, Some("a1".into()));
        frame(cx, window2);
        assert_eq!(
            again.read_with(cx, |p, app| p.name.read(app).value().to_string()),
            "Atlas 2"
        );
        assert!(again.read_with(cx, |p, app| p.changed(app)));
    }

    // Unsaved edits survive leaving the page (kept per agent; "Unsaved changes" again on return).
    #[gpui_kit::test]
    async fn unsaved_edits_survive_leaving_the_page(cx: &mut TestAppContext) {
        edits_survive_leaving(cx);
    }

    // A saved agent opens with nothing to save: the form holds exactly what the agent holds.
    fn a_saved_agent_opens_without_unsaved_changes(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
        });
        let (window, page) = page_in(cx, store, Some("a1".into()));
        frame(cx, window);
        let (draft, saved) = page.read_with(cx, |p, app| (p.draft(app).json(), p.saved(app).json()));
        assert_eq!(draft, saved, "a saved agent's form differs from what it holds");
    }

    #[gpui_kit::test]
    async fn saved_agents_open_clean(cx: &mut TestAppContext) {
        a_saved_agent_opens_without_unsaved_changes(cx);
    }

    // The page opens right after Create, before the store holds the agent: when it arrives, the page takes its profile.
    fn a_page_made_before_its_agent_arrives_takes_the_saved_profile(cx: &mut TestAppContext) {
        let store = store(cx, |s| s.loaded = true);
        let (window, page) = page_in(cx, store.clone(), Some("a1".into()));
        frame(cx, window);
        store.update(cx, |s, cx| {
            s.agents = vec![agent("a1", "Atlas", json!([]))];
            cx.notify();
        });
        cx.run_until_parked();
        frame(cx, window);
        let (draft, saved) = page.read_with(cx, |p, app| (p.draft(app).json(), p.saved(app).json()));
        assert_eq!(draft, saved, "an arrived agent's form still differs from what it holds");
    }

    #[gpui_kit::test]
    async fn a_page_made_before_its_agent_takes_the_saved_profile(cx: &mut TestAppContext) {
        a_page_made_before_its_agent_arrives_takes_the_saved_profile(cx);
    }

    fn talk_continues_the_chat_or_asks_for_one(cx: &mut TestAppContext) {
        let with_chat = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
            s.chats.chats = vec![chat("c1", &["a1"])];
        });
        let log = Rc::new(RefCell::new(Vec::new()));
        let (window, page) = page_in(cx, with_chat, Some("a1".into()));
        let sink = log.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| match event {
                AgentPageEvent::Navigate(route) => sink.borrow_mut().push(format!("{route:?}")),
                AgentPageEvent::ChatWith(id) => sink.borrow_mut().push(format!("with:{id}")),
            })
            .detach();
        });
        frame(cx, window);
        cx.update_window(window.into(), |_, window, cx| window.click("agent-talk", cx))
            .unwrap();
        cx.run_until_parked();
        assert_eq!(
            log.borrow().as_slice(),
            [format!(
                "{:?}",
                Route::Chat {
                    id: "c1".into(),
                    at: None
                }
            )]
        );
    }

    // "Chat with X" continues the latest one-to-one chat, else starts one with the agent.
    #[gpui_kit::test]
    async fn chat_with_continues_the_one_to_one_chat(cx: &mut TestAppContext) {
        talk_continues_the_chat_or_asks_for_one(cx);
    }

    // An agent without backups of its own says it uses the default list, and its link opens it (Settings › General).
    #[gpui_kit::test]
    async fn an_empty_backup_list_points_at_the_default_one_in_settings(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
        });
        let log = Rc::new(RefCell::new(Vec::new()));
        let (window, page) = page_in(cx, store, Some("a1".into()));
        let sink = log.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| {
                if let AgentPageEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        frame(cx, window);
        page.update(cx, |p, cx| {
            p.tab = Tab::Profile;
            cx.notify();
        });
        frame(cx, window);
        assert!(
            drawn(cx, window, "failover-open-defaults"),
            "the empty list links to Settings"
        );
        cx.update_window(window.into(), |_, window, cx| {
            window.click("failover-open-defaults", cx)
        })
        .unwrap();
        cx.run_until_parked();
        assert_eq!(
            log.borrow().as_slice(),
            [Route::Settings {
                section: crate::screens::settings::Section::General,
                provider: None,
                skill: None,
            }]
        );
    }

    fn two_subscriptions_hold_save_until_accepted(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.accounts = vec![account("home", true), account("work", false)];
            s.agents = vec![agent(
                "a1",
                "Atlas",
                json!([{ "model": "claude-cli/opus", "accountId": "work" }]),
            )];
        });
        let (window, page) = page_in(cx, store, Some("a1".into()));
        frame(cx, window);
        set_name(cx, window, &page, "Atlas 2");
        page.update(cx, |p, cx| {
            p.failover.update(cx, |f, cx| {
                f.accepted = Some(false);
                cx.notify();
            })
        });
        frame(cx, window);
        assert_eq!(disabled(cx, window, "agent-save"), Some(true), "the terms hold Save");
        page.update(cx, |p, cx| {
            p.failover.update(cx, |f, cx| {
                f.accepted = Some(true);
                cx.notify();
            })
        });
        frame(cx, window);
        assert_eq!(disabled(cx, window, "agent-save"), Some(false));
    }

    // Two subscriptions of one provider in the chain: Save waits until the terms are accepted.
    #[gpui_kit::test]
    async fn backup_models_hold_save_until_the_terms_are_accepted(cx: &mut TestAppContext) {
        two_subscriptions_hold_save_until_accepted(cx);
    }

    // The Tools tab mounts the agent's computer (its choice and lent folders) and its computer apps: a change to either
    // is in the permissions Save sends, and the page's draft carries it until it is saved.
    fn computer_and_apps_are_what_save_sends(cx: &mut TestAppContext) {
        use crate::net::types::AgentPermissionsComputer as Own;

        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        page.update(cx, |p, _| p.tab = Tab::Tools);
        frame(cx, window);
        assert!(
            drawn(cx, window, "computer-own"),
            "the computer's choice is on the Tools tab"
        );
        let (computer, apps) = page.read_with(cx, |p, cx| {
            (p.powers.read(cx).computer.clone(), p.powers.read(cx).apps.clone())
        });
        cx.update_window(window.into(), move |_, _, cx| {
            computer.update(cx, |c, cx| c.choose(Own::Host, cx));
            apps.update(cx, |a, cx| a.toggle("Notes", cx));
        })
        .unwrap();
        frame(cx, window);
        let permissions = page.read_with(cx, |p, cx| p.draft(cx).payload()["permissions"].clone());
        assert_eq!(permissions["computer"], "host", "the choice is in what Save sends");
        assert_eq!(permissions["lent"], json!([]), "no folder is lent");
        assert_eq!(
            permissions["apps"][0]["name"], "Notes",
            "the chosen app is in what Save sends"
        );
        assert_eq!(permissions["apps"][0]["level"], "read", "an app starts at read only");
    }

    #[gpui_kit::test]
    async fn the_computer_and_its_apps_are_what_save_sends(cx: &mut TestAppContext) {
        computer_and_apps_are_what_save_sends(cx);
    }

    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .unwrap();
    }

    fn skill_memory(id: &str, scope: &str, agents: Value) -> crate::net::types::Memory {
        serde_json::from_value(json!({
            "agentId": null, "agents": agents, "chatId": null, "confirmedAt": 0, "createdAt": 0, "id": id,
            "kind": "skill", "origin": "manual", "reason": null, "replaces": null, "scope": scope, "state": "active",
            "text": "Check the diff\nthen the tests", "title": id
        }))
        .expect("a skill")
    }

    fn file_skill(path: &str, agents: Value) -> crate::net::types::FileSkill {
        serde_json::from_value(json!({
            "agents": agents, "description": "", "enabled": true, "name": "Review", "path": path, "plugin": null,
            "source": "claude"
        }))
        .expect("a file skill")
    }

    // The Memory tab: a place opens its owner's tab in Memory, and a skill's button writes this agent in or out (Edit,
    // when it is the only user, opens the skill in Settings instead).
    /// The Usage link opens the Usage screen filtered to this agent (parity 2.15).
    #[gpui_kit::test]
    async fn the_usage_link_opens_usage_for_this_agent(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        let routes = Rc::new(RefCell::new(Vec::new()));
        let sink = routes.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| {
                if let AgentPageEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        frame(cx, window);
        click(cx, window, "agent-usage");
        assert_eq!(
            routes.borrow().as_slice(),
            [crate::route::Route::Usage {
                agent: Some("a1".to_string()),
            }]
        );
    }

    fn memory_tab_places_and_skills(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([])), agent("a2", "Nova", json!([]))];
            s.memories = vec![
                skill_memory("s1", "user", json!([])),
                skill_memory("s2", "user", json!(["a2"])),
                skill_memory("s3", "user", json!(["a1"])),
            ];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        page.update(cx, |p, _| p.tab = Tab::Memory);
        frame(cx, window);
        assert!(
            drawn(cx, window, "agent-skill-stop-s1"),
            "everyone's skill: this agent can stop using it"
        );
        assert!(
            drawn(cx, window, "agent-skill-use-s2"),
            "Nova's skill: this agent can use it"
        );
        assert!(
            drawn(cx, window, "agent-skill-edit-s3"),
            "its only user: edit it, nothing to stop"
        );
        assert!(drawn(cx, window, "agent-place-user") && drawn(cx, window, "agent-place-agent:a1"));
        let routes = Rc::new(RefCell::new(Vec::new()));
        let sink = routes.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| {
                if let AgentPageEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        click(cx, window, "agent-place-user");
        assert_eq!(
            routes.borrow().as_slice(),
            [crate::route::Route::Memory {
                owner: Some("user".to_string()),
                pages: false,
            }],
            "the place opens Memory on its owner's tab"
        );
        // An agent's only skill is edited in Settings › Skills, on that skill (parity 6.17). The skills are at the foot
        // of the page: it scrolls down to them first.
        cx.update_window(window.into(), |_, window, cx| {
            window.scroll("agent-page-Memory", ScrollDelta::Lines(point(0., -200.)), cx);
        })
        .expect("the window is open");
        frame(cx, window);
        click(cx, window, "agent-skill-edit-s3");
        assert_eq!(
            routes.borrow().last(),
            Some(&crate::route::Route::Settings {
                section: crate::screens::settings::Section::Skills,
                provider: None,
                skill: Some(crate::route::SkillLanding::Zorel("s3".to_string())),
            }),
            "the skill opens in Settings › Skills"
        );
    }

    #[gpui_kit::test]
    async fn the_memory_tab_offers_its_places_and_the_skills_it_uses(cx: &mut TestAppContext) {
        memory_tab_places_and_skills(cx);
    }

    // The skills on this computer are used or stopped the same way; the file's list is read on each visit.
    fn skills_on_this_computer(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([])), agent("a2", "Nova", json!([]))];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        frame(cx, window);
        // The page's own read of the skills (no engine here) settles first, so it can't overwrite the list set below.
        cx.run_until_parked();
        page.update(cx, |p, _| {
            p.tab = Tab::Memory;
            p.files = Remote::Ready(vec![file_skill("/skills/review/SKILL.md", json!(["a2"]))]);
        });
        frame(cx, window);
        assert!(
            drawn(cx, window, "agent-file-use-/skills/review/SKILL.md"),
            "a file skill Nova uses is offered to this agent"
        );
    }

    #[gpui_kit::test]
    async fn the_skills_on_this_computer_are_used_too(cx: &mut TestAppContext) {
        skills_on_this_computer(cx);
    }

    // The Zorel skills are read with the memories: when that read failed, the tab says so, with Try again, where "no
    // skills yet" would read as an answer (parity 8.5).
    fn skills_that_failed_to_read(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
            s.memories_failed = true;
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        frame(cx, window);
        cx.run_until_parked();
        page.update(cx, |p, _| {
            p.tab = Tab::Memory;
            p.files = Remote::Ready(vec![]);
        });
        frame(cx, window);
        assert!(
            drawn(cx, window, "agent-skills-retry"),
            "a read of the skills that failed offers Try again"
        );
        assert!(
            !drawn(cx, window, "agent-skills-open"),
            "and does not offer to open Knowledge as if the agent had none"
        );
    }

    #[gpui_kit::test]
    async fn skills_that_failed_to_read_say_so_and_retry(cx: &mut TestAppContext) {
        skills_that_failed_to_read(cx);
    }

    fn routine(id: &str, agent: &str) -> Routine {
        serde_json::from_value(json!({
            "id": id, "agentId": agent, "chatId": "c1", "name": id, "prompt": "p", "cron": null, "token": null,
            "watch": null, "enabled": true, "nextRunAt": null, "lastRunAt": null, "lastStatus": null, "createdAt": 0,
            "onDayStart": false, "dayRanOn": null, "lookFirst": false, "delivery": { "channels": [] },
            "tell": "something", "urgent": false
        }))
        .expect("a routine")
    }

    // Activity lists this agent's routines (one row each, by its id) and New routine; another agent's has no row here.
    fn activity_lists_only_this_agents_routines(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([])), agent("a2", "Nova", json!([]))];
            s.routines = vec![routine("r1", "a1"), routine("r2", "a2")];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        page.update(cx, |p, _| p.tab = Tab::Activity);
        frame(cx, window);
        assert!(drawn(cx, window, "agent-routine-r1"), "its own routine has a row");
        assert!(
            !drawn(cx, window, "agent-routine-r2"),
            "another agent's routine has no row here"
        );
        assert!(drawn(cx, window, "agent-routine-new"), "New routine is on the list");
    }

    #[gpui_kit::test]
    async fn the_activity_tab_lists_only_this_agents_routines(cx: &mut TestAppContext) {
        activity_lists_only_this_agents_routines(cx);
    }

    // New routine on an agent's page navigates to the editor with that agent fixed (Route::RoutineNew's agent).
    fn new_routine_fixes_this_agent(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", json!([]))];
            s.routines = vec![routine("r1", "a1")];
        });
        let (window, page) = page_in(cx, store, Some("a1".to_string()));
        page.update(cx, |p, _| p.tab = Tab::Activity);
        let routes = Rc::new(RefCell::new(Vec::new()));
        let sink = routes.clone();
        cx.update(|cx| {
            cx.subscribe(&page, move |_, event: &AgentPageEvent, _| {
                if let AgentPageEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        frame(cx, window);
        click(cx, window, "agent-routine-new");
        assert_eq!(
            routes.borrow().as_slice(),
            [Route::RoutineNew {
                slot: None,
                agent: Some("a1".to_string()),
            }]
        );
    }

    #[gpui_kit::test]
    async fn new_routine_on_an_agent_page_starts_one_with_that_agent(cx: &mut TestAppContext) {
        new_routine_fixes_this_agent(cx);
    }
}
