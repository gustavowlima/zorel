// A project's page (the web app's src/features/project.tsx): its tabs in the window strip (Overview, Agents, Tools) beside
// "New chat". Overview: who works here (faces, each opens its agent), the project's chats (each opens), and what the
// project is (name, folder, brief: the context every turn here receives), saved when changed. Agents: the agents that
// live only in this project, the global ones it adds (up to 8; removing one leaves it on the Agents screen), and building
// one with AI for it. Tools: the connectors only this project's chats get
// (tools.rs). On a team server, Overview also has who belongs (admins switch each member; owners and admins see every
// project) and whether the agents' browser sign-ins are shared.
mod tools;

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

use crate::screens::agents::{Go, NewAgentMenu, NewStyle, agent_row, request};
use crate::ui::Action;
use crate::ui::select::{Mark, OnPick, Select, SelectOption};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    net::types::{Agent, ChatStatus},
    route::Route,
    state::crew,
    state::store::{Method, Store},
    theme::{self, tokens},
    ui::{
        face::AgentFace,
        segmented::{self, Segmented},
        space,
    },
};

/// The team's faces before "+N more" (the web's TEAM_SHOWN).
const TEAM_SHOWN: usize = 8;

/// The folder's refusal in words: the engine's reason for it (WorkspaceInvalid), else its own message.
fn folder_refusal(refused: &serde_json::Value) -> String {
    match refused["reason"].as_str() {
        Some("relative") => t!("workspace.invalid.relative").into_owned(),
        Some("missing") => t!("workspace.invalid.missing").into_owned(),
        Some("not_directory") => t!("workspace.invalid.not_directory").into_owned(),
        Some("forbidden") => t!("workspace.invalid.forbidden").into_owned(),
        _ => refused["message"]
            .as_str()
            .map_or_else(|| t!("knowledge.saveFailed").into_owned(), str::to_string),
    }
}

pub enum ProjectEvent {
    Navigate(Route),
}

impl EventEmitter<ProjectEvent> for ProjectPage {}

pub struct ProjectPage {
    store: Entity<Store>,
    id: String,
    /// The fields hold this project's data. A page made before the project reached the store loads it once it arrives.
    loaded: bool,
    /// Overview (0), Agents (1) or Tools (2).
    tab: usize,
    name: Entity<InputState>,
    path: Entity<InputState>,
    brief: Entity<TextareaState>,
    /// Why the last save didn't go through (a folder the engine refused).
    error: Option<String>,
    /// On a team server: the team (GET /api/team) and who belongs here (ids). None until loaded or locally.
    people: Option<(Value, Vec<String>)>,
    /// The Tools tab's connectors and what the engine said about them (tools.rs).
    connectors: tools::Connectors,
}

impl ProjectPage {
    pub fn new(store: Entity<Store>, id: String, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe_in(&store, window, |this, _, window, cx| {
            if !this.loaded {
                this.reset(window, cx);
            }
            cx.notify();
        })
        .detach();
        let name = cx.new(|cx| InputState::new(window, cx));
        let path = cx.new(|cx| InputState::new(window, cx).placeholder(t!("workspace.folderPlaceholder").into_owned()));
        let brief = cx.new(|cx| {
            let mut t = TextareaState::new(window, cx);
            t.set_auto_grow(6, 16, cx);
            t
        });
        for input in [&name, &path] {
            cx.subscribe(input, |_, _, _: &gpui_kit::component::input::InputEvent, cx| {
                cx.notify()
            })
            .detach();
        }
        let mut this = Self {
            store,
            id,
            loaded: false,
            tab: 0,
            name,
            path,
            brief,
            error: None,
            people: None,
            connectors: Default::default(),
        };
        this.reset(window, cx);
        this
    }

    /// Opens another project (the same page, its fields from that one).
    pub fn open(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        if id != self.id {
            self.id = id;
            self.tab = 0;
            self.connectors = Default::default();
            self.reset(window, cx);
        }
    }

    /// The fields back to what the project holds.
    fn reset(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(pr) = self.store.read(cx).projects.iter().find(|p| p.id == self.id).cloned() else {
            self.loaded = false;
            return;
        };
        self.loaded = true;
        self.name.update(cx, |i, cx| i.set_value(pr.name.clone(), window, cx));
        self.path
            .update(cx, |i, cx| i.set_value(pr.path.clone().unwrap_or_default(), window, cx));
        self.brief.update(cx, |i, cx| i.set_value(pr.brief.clone(), window, cx));
        self.error = None;
        self.people = None;
        self.load_people(cx);
    }

    /// The team and this project's members, on a team server only.
    fn load_people(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        if http.credential.device.is_none() {
            return;
        }
        let path = format!("/api/team/projects/{}/members", self.id);
        cx.spawn(async move |this, cx| {
            let got = crate::runtime::spawn(async move {
                let team = http.get::<Value>("/api/team").await.ok()?;
                let members = http.get::<Value>(&path).await.ok()?;
                let ids = members["members"]
                    .as_array()?
                    .iter()
                    .filter_map(|m| m.as_str().map(String::from))
                    .collect();
                Some((team, ids))
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.people = got.ok().flatten();
                cx.notify();
            });
        })
        .detach();
    }

    /// Adds a member to this project or takes them out (admins), then reads the list again.
    fn set_member(&mut self, person: String, member: bool, cx: &mut Context<Self>) {
        let body = json!({ "personId": person, "member": member });
        let path = format!("/api/team/projects/{}/members", self.id);
        let sent = self.store.update(cx, |s, cx| s.write(Method::Put, path, body, cx));
        cx.spawn(async move |this, cx| {
            sent.await;
            let _ = this.update(cx, |this, cx| this.load_people(cx));
        })
        .detach();
    }

    /// Who belongs here and the shared browser switch; None locally.
    fn people_section(&mut self, shared: bool, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let (team, members) = self.people.clone()?;
        let admin = team["me"]["role"].as_str().is_some_and(|r| r != "member");
        let empty = Vec::new();
        let view = cx.entity().downgrade();
        let rows: Vec<AnyElement> = team["members"]
            .as_array()
            .unwrap_or(&empty)
            .iter()
            .map(|m| {
                let id = m["userId"].as_str().unwrap_or_default().to_string();
                let name = m["name"].as_str().unwrap_or_default().to_string();
                let role = m["role"].as_str().unwrap_or("member");
                let control = if role != "member" {
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(t!("project.seesAll").into_owned())
                        .into_any_element()
                } else if admin {
                    let (view, person) = (view.clone(), id.clone());
                    let toggle: crate::ui::switch::OnToggle = Rc::new(move |on, _, cx| {
                        let person = person.clone();
                        let _ = view.update(cx, |this, cx| this.set_member(person, on, cx));
                    });
                    crate::ui::switch::bare(
                        format!("project-member-{id}"),
                        name.clone(),
                        members.contains(&id),
                        toggle,
                        window,
                        cx,
                    )
                } else {
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(
                            if members.contains(&id) {
                                t!("project.inProject")
                            } else {
                                t!("project.notInProject")
                            }
                            .into_owned(),
                        )
                        .into_any_element()
                };
                crate::screens::settings::row(name, t!(format!("people.roles.{role}")).into_owned(), control, p)
            })
            .collect();
        let project = self.id.clone();
        let store = self.store.downgrade();
        let share: crate::ui::switch::OnToggle = Rc::new(move |on, _, cx| {
            let path = format!("/api/projects/{project}");
            let _ = store.update(cx, |s, cx| {
                s.write(Method::Patch, path, json!({ "sharedBrowser": on }), cx)
                    .detach()
            });
        });
        let browser = crate::screens::settings::row(
            t!("project.sharedBrowser").into_owned(),
            t!("project.sharedBrowserHint").into_owned(),
            if admin {
                crate::ui::switch::bare(
                    "project-shared-browser",
                    t!("project.sharedBrowserOn").into_owned(),
                    shared,
                    share,
                    window,
                    cx,
                )
            } else {
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(
                        if shared {
                            t!("project.sharedYes")
                        } else {
                            t!("project.sharedNo")
                        }
                        .into_owned(),
                    )
                    .into_any_element()
            },
            p,
        );
        Some(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(crate::ui::layout::heading(p, t!("project.people").into_owned()))
                .child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(t!("project.peopleHint").into_owned()),
                )
                .child(crate::screens::settings::list(String::new(), rows, space::X3, p))
                .child(crate::screens::settings::list(
                    String::new(),
                    vec![browser],
                    space::X3,
                    p,
                ))
                .into_any_element(),
        )
    }

    /// The strip's tabs: Overview, Agents, Tools. Opening Tools reads the project's connectors.
    pub fn tabs(page: &Entity<Self>, cx: &App) -> Segmented {
        let view = page.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.tab = ix;
                if ix == 2 {
                    this.load_connectors(cx);
                }
                cx.notify();
            });
        });
        Segmented::new(
            "project-tabs",
            t!("project.overview").into_owned(),
            vec![
                t!("project.overview").into_owned().into(),
                t!("project.agents").into_owned().into(),
                t!("project.tools").into_owned().into(),
            ],
            page.read(cx).tab,
            pick,
        )
        .quiet()
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    /// Navigation for this page's actions: its own event, which the app turns into a route.
    fn go(cx: &mut Context<Self>) -> Go {
        let view = cx.entity().downgrade();
        Rc::new(move |route, _, cx| {
            let _ = view.update(cx, |_, cx| cx.emit(ProjectEvent::Navigate(route)));
        })
    }

    fn save(&mut self, cx: &mut Context<Self>) {
        let name = self.name.read(cx).value().trim().to_string();
        if name.is_empty() {
            return;
        }
        let path = self.path.read(cx).value().trim().to_string();
        let body = json!({
            "name": name,
            "brief": self.brief.read(cx).value().to_string(),
            "path": if path.is_empty() { None } else { Some(path) },
        });
        let (http, store) = (self.store.read(cx).http.clone(), self.store.clone());
        let path = format!("/api/projects/{}", self.id);
        cx.spawn(async move |this, cx| {
            let answer = request(http, Method::Patch, path, body).await;
            let _ = this.update(cx, |this, cx| {
                match answer {
                    Ok(_) => {
                        this.error = None;
                        store.update(cx, |s, cx| s.load(cx));
                    }
                    Err(refused) => this.error = Some(folder_refusal(&refused)),
                }
                cx.notify();
            });
        })
        .detach();
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let page = div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6));
        let page = match self.tab {
            0 => page.child(self.overview(window, cx)),
            1 => page.child(self.agents(window, cx)),
            _ => page.child(self.tools(window, cx)),
        };
        div()
            .id("project")
            .size_full()
            .overflow_y_scroll()
            .child(page)
            .into_any_element()
    }

    fn overview(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let local = crate::shell::workspaces::is_local(&crate::app::current_place(cx));
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let Some(pr) = store.projects.iter().find(|p| p.id == self.id).cloned() else {
            return crate::ui::skeleton::rows("project-sk", 3, window, cx);
        };
        // Who joins this project's chats: the crew (its own agents, the ones it adds, its teams'). Not capped at a chat's 8
        // here: the chips show the first 8 and "+N more" opens the Agents tab for the rest.
        let team: Vec<(String, String, usize)> =
            crate::state::crew::project_crew(&pr.id, &pr.agent_ids, &store.agents, &store.teams)
                .iter()
                .filter_map(|id| {
                    store
                        .agent(id)
                        .map(|a| (a.id.clone(), a.name.clone(), store.tone(Some(&a.id))))
                })
                .collect();
        let mut chats: Vec<_> = store
            .chats
            .chats
            .iter()
            .filter(|c| c.project_id.as_deref() == Some(pr.id.as_str()) && c.parent_id.is_none())
            .cloned()
            .collect();
        chats.sort_by(|a, b| b.created_at.total_cmp(&a.created_at));
        let now = format::now_ms();
        let chat_rows: Vec<AnyElement> = chats
            .iter()
            .map(|c| {
                let id = c.id.clone();
                // A chat that works or waits shows its state (a dot in its colour, and what it is doing) instead of its age.
                let live: Option<(ChatStatus, Rgba)> = store
                    .status(&c.id)
                    .filter(|s| !matches!(s.state, crate::net::types::ChatStatusState::Idle))
                    .map(|s| {
                        let color = match s.state {
                            crate::net::types::ChatStatusState::Waiting => p.warning,
                            crate::net::types::ChatStatusState::Failed => p.danger,
                            _ => p.accent,
                        };
                        (s.clone(), color)
                    });
                let trailing = match &live {
                    Some((s, color)) => div()
                        .type_size(Step::Body)
                        .text_color(*color)
                        .child(crate::labels::status_label(s, store))
                        .into_any_element(),
                    None => div()
                        .type_size(Step::Body)
                        .text_color(p.text_muted)
                        .child(format::age(c.created_at, now, format::lang()))
                        .into_any_element(),
                };
                let mark = match &live {
                    Some((_, color)) => div().size(px(space::X2_5)).rounded_full().bg(*color).into_any_element(),
                    None => crate::ui::icon::icon(IconName::MessageCircle, crate::ui::icon::SM)
                        .text_color(p.text_muted)
                        .into_any_element(),
                };
                div()
                    .id(SharedString::from(format!("project-chat-{}", c.id)))
                    .role(Role::Button)
                    .aria_label(crate::labels::chat_title(c))
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2_5))
                    .rounded(px(tokens::RADIUS_ITEM))
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control))
                    .child(
                        div()
                            .flex_none()
                            .size(px(space::X4))
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(mark),
                    )
                    .child(div().flex_1().min_w_0().truncate().child(crate::labels::chat_title(c)))
                    .child(trailing)
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(ProjectEvent::Navigate(Route::Chat {
                            id: id.clone(),
                            at: None,
                        }))
                    }))
                    .into_any_element()
            })
            .collect();
        let people = self.people_section(pr.shared_browser, window, cx);
        let more = team.len().saturating_sub(TEAM_SHOWN);
        let chips = team.iter().take(TEAM_SHOWN).map(|(id, name, tone)| {
            let open = id.clone();
            div()
                .id(SharedString::from(format!("project-agent-{id}")))
                .role(Role::Button)
                .aria_label(name.clone())
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .pl(px(space::X1))
                .pr(px(space::X2_5))
                .h(px(tokens::CONTROL_H_SM))
                .rounded_full()
                .bg(p.bg_control)
                .cursor_pointer()
                .hover(|d| d.bg(p.bg_control_hover))
                .type_size(Step::Body)
                .child(
                    AgentFace::new(SharedString::from(format!("project-face-{id}")), *tone)
                        .size(crate::ui::face::FACE_S),
                )
                .child(name.clone())
                .on_click(
                    cx.listener(move |_, _, _, cx| cx.emit(ProjectEvent::Navigate(Route::Agent { id: open.clone() }))),
                )
                .test_support()
        });
        let dirty = self.name.read(cx).value().trim() != pr.name
            || self.path.read(cx).value().trim() != pr.path.clone().unwrap_or_default()
            || self.brief.read(cx).value().as_ref() != pr.brief;
        let title = |text: String| crate::ui::layout::heading(p, text);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X8))
            .when(!team.is_empty(), |d| {
                let view = cx.entity().downgrade();
                d.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X2_5))
                        .child(title(t!("project.team").into_owned()))
                        .child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(t!("project.teamHint").into_owned()),
                        )
                        .child(
                            div()
                                .flex()
                                .flex_wrap()
                                .gap(px(space::X1_5))
                                .children(chips)
                                .when(more > 0, |d| {
                                    d.child(
                                        crate::ui::button::Button::new(
                                            "project-more-agents",
                                            tn("project.moreAgents", more as i64),
                                        )
                                        .variant(crate::ui::button::Variant::Ghost)
                                        .size(crate::ui::button::Size::Sm)
                                        .on_click(move |_, _, cx| {
                                            let _ = view.update(cx, |this, cx| {
                                                this.tab = 1;
                                                cx.notify();
                                            });
                                        }),
                                    )
                                }),
                        ),
                )
            })
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(title(t!("project.chats").into_owned()))
                    .child(crate::screens::settings::list(
                        String::new(),
                        if chat_rows.is_empty() {
                            vec![crate::screens::settings::note(t!("project.noChats").into_owned(), p)]
                        } else {
                            chat_rows
                        },
                        space::X3 + 16. + space::X3,
                        p,
                    )),
            )
            .children(people)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(title(t!("project.about").into_owned()))
                    .child(crate::ui::drawer::field(
                        t!("project.name").into_owned(),
                        None,
                        crate::ui::field::frame(Input::new(&self.name).appearance(false), p).into_any_element(),
                        window,
                    ))
                    .child(crate::ui::drawer::field(
                        t!("workspace.folder").into_owned(),
                        Some(t!("workspace.folderHint").into_owned()),
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(
                                crate::ui::field::frame(
                                    div()
                                        .font_family(crate::ui::code::MONO)
                                        .child(Input::new(&self.path).appearance(false)),
                                    p,
                                )
                                .flex_1(),
                            )
                            // This computer's picker sees only this computer's folders.
                            .when(local, |row| {
                                row.child(crate::ui::folder_browser::browse_button(
                                    "project-path-browse",
                                    &self.path,
                                ))
                            })
                            .into_any_element(),
                        window,
                    ))
                    .child(crate::ui::drawer::field(
                        t!("project.brief").into_owned(),
                        Some(t!("project.briefHint").into_owned()),
                        crate::ui::field::area(Textarea::new(&self.brief), p).into_any_element(),
                        window,
                    ))
                    .when_some(self.error.clone(), |d, e| {
                        d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
                    })
                    .when(dirty, |d| {
                        d.child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X3))
                                .child(
                                    crate::ui::button::Button::new("project-save", t!("common.save").into_owned())
                                        .variant(crate::ui::button::Variant::Primary)
                                        .size(crate::ui::button::Size::Sm)
                                        .on_click(cx.listener(|this, _, _, cx| this.save(cx))),
                                )
                                .child(
                                    crate::ui::button::Button::new("project-discard", t!("common.cancel").into_owned())
                                        .variant(crate::ui::button::Variant::Ghost)
                                        .size(crate::ui::button::Size::Sm)
                                        .on_click(cx.listener(|this, _, window, cx| {
                                            this.reset(window, cx);
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    div()
                                        .type_size(Step::Body)
                                        .text_color(p.text_muted)
                                        .child(t!("project.unsaved").into_owned()),
                                ),
                        )
                    }),
            )
            .into_any_element()
    }

    /// The Agents tab: the project's own agents (each row as on the Agents screen, and "New agent" for this project),
    /// then the global ones it adds (remove takes one out, the agent stays).
    fn agents(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let go = Self::go(cx);
        let (own, added, options, added_ids, teammates) = {
            let s = self.store.read(cx);
            // Only global teammates can be added; the project's own agents are already here.
            let in_reach = |a: &Agent| a.builtin.is_none() && a.archived_at.is_none() && a.project_id.is_none();
            // Only ids that still name a global agent: a deleted agent's id must not take a place (or make the PATCH 404).
            let added_ids: Vec<String> = s
                .projects
                .iter()
                .find(|p| p.id == self.id)
                .map(|p| p.agent_ids.clone())
                .unwrap_or_default()
                .into_iter()
                .filter(|id| s.agent(id).is_some_and(in_reach))
                .collect();
            let own: Vec<Agent> = s
                .agents
                .iter()
                .filter(|a| a.archived_at.is_none() && a.project_id.as_deref() == Some(self.id.as_str()))
                .cloned()
                .collect();
            let added: Vec<Agent> = added_ids
                .iter()
                .filter_map(|id| s.agent(id))
                .filter(|a| in_reach(a))
                .cloned()
                .collect();
            let options: Vec<SelectOption> = s
                .agents
                .iter()
                .filter(|a| in_reach(a) && !added_ids.contains(&a.id))
                .map(|a| SelectOption {
                    id: a.id.clone(),
                    label: a.name.clone().into(),
                    mark: Mark::Face(s.tone(Some(&a.id))),
                    keys: crate::labels::model_keys(&a.model, &s.models),
                    ..Default::default()
                })
                .collect();
            let teammates = s
                .agents
                .iter()
                .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
                .count();
            (own, added, options, added_ids, teammates)
        };
        let last = teammates == 1;
        let mut rows: Vec<AnyElement> = own
            .iter()
            .map(|a| agent_row(&self.store, a, last, &go, None, window, cx))
            .collect();
        rows.extend(added.iter().map(|a| {
            let remove = self.remove_from_project(a.id.clone(), &added_ids);
            agent_row(&self.store, a, last, &go, Some(remove), window, cx)
        }));
        let full = added_ids.len() >= crew::PROJECT_AGENTS_MAX;
        let add: Option<AnyElement> = if full {
            Some(
                div()
                    .id("project-add-full")
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("project.addFull", max = crew::PROJECT_AGENTS_MAX).into_owned())
                    .into_any_element(),
            )
        } else if options.is_empty() {
            None
        } else {
            Some(self.add_agent_select(options, added_ids))
        };
        let new_agent = NewAgentMenu::new("project-new-agent", Some(self.id.clone()), NewStyle::Full, go.clone())
            .importing(self.store.clone());
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(crate::ui::layout::heading(p, t!("project.ownAgents").into_owned()).flex_1())
                    .children(add)
                    .child(new_agent),
            )
            .child(if rows.is_empty() {
                crate::ui::scene::inset(
                    "project-agents-empty",
                    crate::ui::scene::Moment::Team,
                    t!("project.ownAgentsEmpty").into_owned(),
                    Some(t!("project.ownAgentsHint").into_owned().into()),
                    window,
                    cx,
                )
                .into_any_element()
            } else {
                crate::screens::settings::list(String::new(), rows, 52., p).into_any_element()
            })
            .into_any_element()
    }

    /// "Add agent": the global agents not here yet, picked from a search; the pick saves the project's list (8 at most).
    fn add_agent_select(&self, options: Vec<SelectOption>, current: Vec<String>) -> AnyElement {
        let (store, project) = (self.store.clone(), self.id.clone());
        let pick: OnPick = Rc::new(move |agent_id: &str, _, cx: &mut App| {
            if let Some(ids) = crew::with_project_agent(&current, agent_id) {
                store
                    .update(cx, |s, cx| {
                        s.write(
                            Method::Patch,
                            format!("/api/projects/{project}"),
                            json!({ "agentIds": ids }),
                            cx,
                        )
                    })
                    .detach();
            }
        });
        Select::new(
            "project-add-agent",
            t!("project.addAgent").into_owned(),
            options,
            String::new(),
            pick,
        )
        .search(t!("project.addAgent").into_owned())
        .into_any_element()
    }

    /// Takes an agent the project adds out of its list (the agent itself stays on the Agents screen).
    fn remove_from_project(&self, agent_id: String, current: &[String]) -> Action {
        let (store, project) = (self.store.clone(), self.id.clone());
        let ids = crew::without_project_agent(current, &agent_id);
        Rc::new(move |_: &mut Window, cx: &mut App| {
            store
                .update(cx, |s, cx| {
                    s.write(
                        Method::Patch,
                        format!("/api/projects/{project}"),
                        json!({ "agentIds": ids }),
                        cx,
                    )
                })
                .detach();
        })
    }
}

impl Render for ProjectPage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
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
    use crate::screens::agents::testing::{frame, host, store};

    fn agent(id: &str) -> crate::net::types::Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": id, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn window_has(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .unwrap()
    }

    /// A project with nine agents in its crew: the overview shows the first eight, and "+1 more" opens the Agents tab.
    fn team_shows_eight_then_more_opens_the_agents_tab(cx: &mut TestAppContext) {
        let ids: Vec<String> = (1..=9).map(|i| format!("a{i}")).collect();
        let store = store(cx, |s| {
            s.loaded = true;
            // The crew is the agents this project owns (projectId) plus the ones it adds (agentIds), as the Agents tab shows.
            s.agents = ids
                .iter()
                .map(|id| {
                    let mut a = agent(id);
                    a.project_id = Some("p1".into());
                    a
                })
                .collect();
            s.projects = vec![
                serde_json::from_value(json!({
                    "id": "p1", "name": "Atlas", "brief": "", "path": null, "agentIds": ids, "teamIds": [],
                    "sharedBrowser": false, "createdAt": 0
                }))
                .expect("a project"),
            ];
        });
        let slot: Rc<RefCell<Option<Entity<ProjectPage>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let page = cx.new(|cx| ProjectPage::new(store.clone(), "p1".into(), window, cx));
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        frame(cx, window);
        for i in 1..=8 {
            assert!(window_has(cx, window, &format!("project-agent-a{i}")), "chip a{i}");
        }
        assert!(
            !window_has(cx, window, "project-agent-a9"),
            "the ninth waits behind +N more"
        );
        assert!(window_has(cx, window, "project-more-agents"));
        cx.update_window(window.into(), |_, window, cx| window.click("project-more-agents", cx))
            .unwrap();
        cx.run_until_parked();
        assert_eq!(page.read_with(cx, |p, _| p.tab), 1);
    }

    #[gpui_kit::test]
    async fn the_team_shows_eight_faces_and_more_opens_the_agents_tab(cx: &mut TestAppContext) {
        team_shows_eight_then_more_opens_the_agents_tab(cx);
    }

    /// A global agent the project adds is listed on its Agents tab, with a ⋯ menu to take it out (the agent stays).
    #[gpui_kit::test]
    async fn an_added_agent_is_listed_on_the_agents_tab(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("g1")];
            s.projects = vec![
                serde_json::from_value(json!({
                    "id": "p1", "name": "Atlas", "brief": "", "path": null, "agentIds": ["g1"], "teamIds": [],
                    "sharedBrowser": false, "createdAt": 0
                }))
                .expect("a project"),
            ];
        });
        let slot: Rc<RefCell<Option<Entity<ProjectPage>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let page = cx.new(|cx| ProjectPage::new(store.clone(), "p1".into(), window, cx));
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        page.update(cx, |p, cx| {
            p.tab = 1;
            cx.notify();
        });
        frame(cx, window);
        assert!(
            window_has(cx, window, "agent-nav-g1"),
            "the added agent is on the Agents tab"
        );
        assert!(
            window_has(cx, window, "agent-more-btn-g1"),
            "and its ⋯ menu offers Remove from project"
        );
    }

    #[gpui_kit::test]
    async fn a_deleted_agent_does_not_fill_the_project_list(cx: &mut TestAppContext) {
        // Seven ids name agents that were deleted; with the one live agent the list holds one, so it is not full.
        let mut ids: Vec<String> = (1..=7).map(|i| format!("gone{i}")).collect();
        ids.push("g1".into());
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("g1")];
            s.projects = vec![
                serde_json::from_value(json!({
                    "id": "p1", "name": "Atlas", "brief": "", "path": null, "agentIds": ids, "teamIds": [],
                    "sharedBrowser": false, "createdAt": 0
                }))
                .expect("a project"),
            ];
        });
        let slot: Rc<RefCell<Option<Entity<ProjectPage>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let page = cx.new(|cx| ProjectPage::new(store.clone(), "p1".into(), window, cx));
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        page.update(cx, |p, cx| {
            p.tab = 1;
            cx.notify();
        });
        frame(cx, window);
        assert!(
            !window_has(cx, window, "project-add-full"),
            "deleted ids do not count toward the eight"
        );
        assert!(window_has(cx, window, "agent-nav-g1"), "the live agent is still listed");
    }
}
