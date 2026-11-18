// Where Home's next chat lives and who answers (design spec, phases 1–2: inside the box's bar): the project select, then
// the project crew's faces or the "who answers" select. Its own view, handed to the composer's bar as a child, so it
// redraws itself when the choice or the lists change and tells Home with `ScopeEvent::Changed` (Home forgets the model
// it picked and the draft chat). The crew rules live in state/crew.rs.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::{
    i18n::tn,
    net::types::{Agent, Chat},
    state::{crew, store::Store},
    theme::{self, tokens},
    ui::{
        face::{self, AgentFace},
        select::{Mark, OnPick, Select, SelectOption},
        space,
        type_scale::{Step, TypeStep},
    },
};

pub enum ScopeEvent {
    /// The project or who answers changed.
    Changed,
}

impl EventEmitter<ScopeEvent> for HomeScope {}

pub struct HomeScope {
    store: Entity<Store>,
    project_id: Option<String>,
    /// Who answers when the project has no crew (picked here); else the agent used last.
    chosen: Option<String>,
    _store: Subscription,
}

impl HomeScope {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        // Projects, agents and crews come from the store: redraw when they change.
        let sub = cx.observe(&store, |_, _, cx| cx.notify());
        Self {
            store,
            project_id: None,
            chosen: None,
            _store: sub,
        }
    }

    pub fn project_id(&self) -> Option<&str> {
        self.project_id.as_deref()
    }

    /// The route's project: picking another one forgets who was chosen.
    pub fn set_project(&mut self, project_id: Option<String>, cx: &mut Context<Self>) {
        if self.project_id == project_id {
            return;
        }
        self.project_id = project_id;
        self.chosen = None;
        self.changed(cx);
    }

    /// Start with this agent: its project, it answers.
    pub fn choose(&mut self, agent_id: String, cx: &mut Context<Self>) {
        self.project_id = self.store.read(cx).agent(&agent_id).and_then(|a| a.project_id.clone());
        self.chosen = Some(agent_id);
        self.changed(cx);
    }

    fn pick_agent(&mut self, agent_id: String, cx: &mut Context<Self>) {
        self.chosen = Some(agent_id);
        self.changed(cx);
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        cx.emit(ScopeEvent::Changed);
        cx.notify();
    }

    /// The agents that can be called here.
    pub fn callable<'a>(&self, store: &'a Store) -> Vec<&'a Agent> {
        crew::callable(&store.agents, self.project_id.as_deref())
    }

    /// The project's crew: its agents and its teams' members.
    fn crew<'a>(&self, store: &'a Store) -> Vec<&'a Agent> {
        let Some(project) = self
            .project_id
            .as_deref()
            .and_then(|id| store.projects.iter().find(|p| p.id == id))
        else {
            return Vec::new();
        };
        let callable = self.callable(store);
        let callable_ids: Vec<&str> = callable.iter().map(|a| a.id.as_str()).collect();
        let teams: Vec<(&str, &[String])> = crew::teams_in(&store.teams, self.project_id.as_deref())
            .into_iter()
            .map(|t| (t.id.as_str(), t.agent_ids.as_slice()))
            .collect();
        crew::project_crew(&project.agent_ids, &project.team_ids, &teams, &callable_ids)
            .iter()
            .filter_map(|id| store.agent(id))
            .collect()
    }

    /// Who answers outside a crew: the one picked here, else the one used last.
    fn single<'a>(&self, store: &'a Store) -> Option<&'a Agent> {
        let callable = self.callable(store);
        if let Some(chosen) = self
            .chosen
            .as_deref()
            .and_then(|id| callable.iter().find(|a| a.id == id))
        {
            return Some(chosen);
        }
        let ids: Vec<&str> = callable.iter().map(|a| a.id.as_str()).collect();
        let chats: Vec<&Chat> = store.chats.chats.iter().collect();
        crew::last_used(&chats, &ids).and_then(|id| store.agent(&id))
    }

    /// Who the chat starts with: the crew, else the single agent.
    pub fn members<'a>(&self, store: &'a Store) -> Vec<&'a Agent> {
        let crew = self.crew(store);
        if crew.is_empty() {
            self.single(store).into_iter().collect()
        } else {
            crew
        }
    }
}

impl Render for HomeScope {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl HomeScope {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let projects = std::iter::once(SelectOption {
            id: String::new(),
            label: t!("home.noProject").into_owned().into(),
            mark: Mark::None,
            ..Default::default()
        })
        .chain(store.projects.iter().map(|p| SelectOption {
            id: p.id.clone(),
            label: p.name.clone().into(),
            mark: Mark::None,
            ..Default::default()
        }))
        .collect();
        let view = cx.entity().downgrade();
        let pick: OnPick = Rc::new(move |id, _, cx| {
            let id = (!id.is_empty()).then(|| id.to_string());
            let _ = view.update(cx, |this, cx| this.set_project(id, cx));
        });
        let project = Select::new(
            "project",
            t!("home.project").into_owned(),
            projects,
            self.project_id.clone().unwrap_or_default(),
            pick,
        )
        .prefix(IconName::Folder)
        .search(t!("home.searchProjects").into_owned());
        let crew = self.crew(store);
        let who: AnyElement = match crew.as_slice() {
            [] if self.single(store).is_none() => div().into_any_element(),
            [] => {
                let options = self
                    .callable(store)
                    .iter()
                    .map(|a| SelectOption {
                        id: a.id.clone(),
                        label: a.name.clone().into(),
                        mark: Mark::Face(store.tone(Some(&a.id))),
                        keys: crate::labels::model_keys(&a.model, &store.models),
                        ..Default::default()
                    })
                    .collect();
                let view = cx.entity().downgrade();
                let pick: OnPick = Rc::new(move |id, _, cx| {
                    let _ = view.update(cx, |this, cx| this.pick_agent(id.to_string(), cx));
                });
                let single = self.single(store).map(|a| a.id.clone()).unwrap_or_default();
                Select::new("who-answers", t!("home.whoAnswers").into_owned(), options, single, pick)
                    .search(t!("home.searchAgents").into_owned())
                    .into_any_element()
            }
            crew => {
                let one = crew.len() == 1;
                let hue = face::hue(p, store.tone(Some(&crew[0].id)));
                let label = if one {
                    t!("home.answers", name = crew[0].name).into_owned()
                } else {
                    tn("home.crew", crew.len() as i64)
                };
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .h(px(tokens::CONTROL_H_SM))
                    .px(px(space::X1))
                    .pr(px(space::X2_5))
                    .rounded_full()
                    .border_1()
                    .type_step(Step::Body)
                    .map(|d| {
                        if one {
                            d.bg(face::mix(hue, 0.12, p.bg_canvas))
                                .border_color(face::mix(hue, 0.35, p.bg_canvas))
                        } else {
                            d.bg(p.bg_control).border_color(p.bg_control)
                        }
                    })
                    .child(div().flex().children(crew.iter().take(3).enumerate().map(|(i, a)| {
                        div().when(i > 0, |d| d.ml(px(-6.))).child(
                            AgentFace::new(SharedString::from(format!("crew-{}", a.id)), store.tone(Some(&a.id)))
                                .size(face::FACE_S),
                        )
                    })))
                    .child(div().max_w(px(192.)).truncate().child(label))
                    .into_any_element()
            }
        };
        div()
            .flex()
            .items_center()
            .gap(px(space::X1))
            .min_w_0()
            .child(project)
            .child(who)
    }
}
