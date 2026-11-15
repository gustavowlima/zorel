// A project's page (apps/web/src/features/project.tsx): its tabs in the window strip (Overview, Agents) beside
// "New chat". Overview: who works here (faces, each opens its agent), the project's chats (each opens), and what the
// project is (name, folder, brief: the context every turn here receives), saved when changed. Agents: the agents that
// live only in this project, and building one with AI for it. On a team server, Overview also has who belongs (admins
// switch each member; owners and admins see every project) and whether the agents' browser sign-ins are shared.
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

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    route::Route,
    state::store::{Method, Store},
    theme::{self, tokens},
    ui::{
        face::AgentFace,
        segmented::{self, Segmented},
        space,
    },
};

pub enum ProjectEvent {
    Navigate(Route),
}

impl EventEmitter<ProjectEvent> for ProjectPage {}

pub struct ProjectPage {
    store: Entity<Store>,
    id: String,
    /// Overview (0) or Agents (1).
    tab: usize,
    name: Entity<InputState>,
    path: Entity<InputState>,
    brief: Entity<TextareaState>,
    /// Why the last save didn't go through (a folder the engine refused).
    error: Option<String>,
    /// On a team server: the team (GET /api/team) and who belongs here (ids). None until loaded or locally.
    people: Option<(Value, Vec<String>)>,
}

impl ProjectPage {
    pub fn new(store: Entity<Store>, id: String, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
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
            tab: 0,
            name,
            path,
            brief,
            error: None,
            people: None,
        };
        this.reset(window, cx);
        this
    }

    /// Opens another project (the same page, its fields from that one).
    pub fn open(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        if id != self.id {
            self.id = id;
            self.tab = 0;
            self.reset(window, cx);
        }
    }

    /// The fields back to what the project holds.
    fn reset(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(pr) = self.store.read(cx).projects.iter().find(|p| p.id == self.id).cloned() else {
            return;
        };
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

    /// Saves who takes part (agentIds or teamIds, up to 8 each).
    fn save_crew(&mut self, field: &'static str, ids: Vec<String>, cx: &mut Context<Self>) {
        let body = json!({ field: ids });
        let sent = self.store.update(cx, |s, cx| {
            s.write(Method::Patch, format!("/api/projects/{}", self.id), body, cx)
        });
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.error = (!ok).then(|| t!("project.crewFailed").into_owned());
                cx.notify();
            });
        })
        .detach();
    }

    /// Who takes part in the project's chats (apps/web project.tsx): teams and agents, each a switch; the router gives
    /// each message to whoever it fits.
    fn crew_section(
        &mut self,
        pr: &crate::net::types::Project,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let agents: Vec<(String, String, String)> = crate::state::crew::callable(&store.agents, Some(&pr.id))
            .into_iter()
            .map(|a| {
                let hint = if !a.title.is_empty() {
                    a.title.clone()
                } else if a.project_id.is_some() {
                    t!("project.onlyHere").into_owned()
                } else {
                    t!("agents.global").into_owned()
                };
                (a.id.clone(), a.name.clone(), hint)
            })
            .collect();
        let teams: Vec<(String, String, usize)> = crate::state::crew::teams_in(&store.teams, Some(&pr.id))
            .into_iter()
            .map(|t| (t.id.clone(), t.name.clone(), t.agent_ids.len()))
            .collect();
        let team_members: Vec<(String, Vec<String>)> = store
            .teams
            .iter()
            .map(|t| (t.id.clone(), t.agent_ids.clone()))
            .collect();
        let pairs: Vec<(&str, &[String])> = team_members.iter().map(|(id, m)| (id.as_str(), m.as_slice())).collect();
        let ids: Vec<&str> = agents.iter().map(|a| a.0.as_str()).collect();
        let crew = crate::state::crew::project_crew(&pr.agent_ids, &pr.team_ids, &pairs, &ids).len();
        // One switch: on adds the id (while there's room), off takes it out.
        let mut switch_row = |field: &'static str, current: &[String], id: String, title: String, hint: String| {
            let on = current.contains(&id);
            let full = current.len() >= crate::state::crew::CHAT_MEMBERS_MAX;
            let (view, current) = (cx.entity().downgrade(), current.to_vec());
            let key = id.clone();
            let toggle: crate::ui::switch::OnToggle = Rc::new(move |turn_on, _, cx| {
                let mut next: Vec<String> = current.iter().filter(|x| **x != key).cloned().collect();
                if turn_on {
                    next.push(key.clone());
                }
                let _ = view.update(cx, |this, cx| this.save_crew(field, next, cx));
            });
            let control = if on || !full {
                crate::ui::switch::bare(format!("crew-{field}-{id}"), title.clone(), on, toggle, window, cx)
            } else {
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("project.crewFull").into_owned())
                    .into_any_element()
            };
            crate::screens::settings::row(title, hint, control, p)
        };
        let team_rows: Vec<AnyElement> = if teams.is_empty() {
            vec![crate::screens::settings::note(
                t!("project.crewNoTeams").into_owned(),
                p,
            )]
        } else {
            teams
                .into_iter()
                .map(|(id, name, n)| {
                    switch_row(
                        "teamIds",
                        &pr.team_ids,
                        id,
                        name,
                        crate::i18n::tn("home.crew", n as i64),
                    )
                })
                .collect()
        };
        let agent_rows: Vec<AnyElement> = agents
            .into_iter()
            .map(|(id, name, hint)| switch_row("agentIds", &pr.agent_ids, id, name, hint))
            .collect();
        let summary = if crew == 0 {
            t!("project.crewEmpty").into_owned()
        } else {
            crate::i18n::tn("project.crewCount", crew as i64)
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(crate::ui::layout::heading(p, t!("project.crew").into_owned()))
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("project.crewHint").into_owned()),
            )
            .child(crate::screens::settings::list(
                t!("project.crewTeams").into_owned(),
                team_rows,
                space::X3,
                p,
            ))
            .child(crate::screens::settings::list(
                t!("project.crewAgents").into_owned(),
                agent_rows,
                space::X3,
                p,
            ))
            .child(div().type_size(Step::Body).text_color(p.text_muted).child(summary))
            .into_any_element()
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

    /// The strip's tabs: Overview, Agents.
    pub fn tabs(page: &Entity<Self>, cx: &App) -> Segmented {
        let view = page.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.tab = ix;
                cx.notify();
            });
        });
        Segmented::new(
            "project-tabs",
            t!("project.overview").into_owned(),
            vec![
                t!("project.overview").into_owned().into(),
                t!("project.agents").into_owned().into(),
            ],
            page.read(cx).tab,
            pick,
        )
        .quiet()
    }

    pub fn id(&self) -> &str {
        &self.id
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
        let written = self.store.update(cx, |s, cx| {
            s.write(Method::Patch, format!("/api/projects/{}", self.id), body, cx)
        });
        cx.spawn(async move |this, cx| {
            let ok = written.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.error = (!ok).then(|| t!("knowledge.saveFailed").into_owned());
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
        let page = if self.tab == 0 {
            page.child(self.overview(window, cx))
        } else {
            page.child(self.agents(window, cx))
        };
        div()
            .id("project")
            .size_full()
            .overflow_y_scroll()
            .child(page)
            .into_any_element()
    }

    fn overview(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let Some(pr) = store.projects.iter().find(|p| p.id == self.id).cloned() else {
            return crate::ui::skeleton::rows("project-sk", 3, window, cx);
        };
        // Who works here: its own agents and the ones it calls in.
        let team: Vec<_> = store
            .agents
            .iter()
            .filter(|a| a.archived_at.is_none() && a.builtin.is_none())
            .filter(|a| a.project_id.as_deref() == Some(pr.id.as_str()) || pr.agent_ids.contains(&a.id))
            .map(|a| (a.id.clone(), a.name.clone(), store.tone(Some(&a.id))))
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
                div()
                    .id(SharedString::from(format!("project-chat-{}", c.id)))
                    .role(Role::Button)
                    .aria_label(crate::labels::chat_title(c))
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2_5))
                    .rounded(px(tokens::RADIUS_ROW))
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control))
                    .child(crate::ui::icon::icon(IconName::MessageCircle, crate::ui::icon::SM).text_color(p.text_muted))
                    .child(div().flex_1().min_w_0().truncate().child(crate::labels::chat_title(c)))
                    .child(div().type_size(Step::Body).text_color(p.text_muted).child(format::age(
                        c.created_at,
                        now,
                        format::lang(),
                    )))
                    .on_click(
                        cx.listener(move |_, _, _, cx| cx.emit(ProjectEvent::Navigate(Route::Chat { id: id.clone() }))),
                    )
                    .into_any_element()
            })
            .collect();
        let people = self.people_section(pr.shared_browser, window, cx);
        let crew = self.crew_section(&pr, window, cx);
        let chips = team.iter().map(|(id, name, tone)| {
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
                d.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X2_5))
                        .child(title(t!("project.team").into_owned()))
                        .child(div().flex().flex_wrap().gap(px(space::X1_5)).children(chips)),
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
            .child(crew)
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
                        crate::ui::field::frame(
                            div()
                                .font_family(crate::ui::code::MONO)
                                .child(Input::new(&self.path).appearance(false)),
                            p,
                        )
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

    /// The agents that work only here, each opening its page, and building one with AI for this project.
    fn agents(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let rows: Vec<AnyElement> = store
            .agents
            .iter()
            .filter(|a| a.archived_at.is_none() && a.project_id.as_deref() == Some(self.id.as_str()))
            .map(|a| {
                let id = a.id.clone();
                crate::ui::nav::NavRow::new(
                    SharedString::from(format!("project-agent-row-{}", a.id)),
                    a.name.clone(),
                )
                .leading(
                    AgentFace::new(
                        SharedString::from(format!("project-agent-face-{}", a.id)),
                        store.tone(Some(&a.id)),
                    )
                    .size(crate::ui::face::FACE_M),
                )
                .detail(a.title.clone(), None)
                .emphasis(true)
                .on_click(
                    cx.listener(move |_, _, _, cx| cx.emit(ProjectEvent::Navigate(Route::Agent { id: id.clone() }))),
                )
                .into_any_element()
            })
            .collect();
        let project = self.id.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_center()
                    .child(
                        div()
                            .flex_1()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(p.text_muted)
                            .child(t!("project.ownAgents").into_owned()),
                    )
                    .child(
                        crate::ui::button::Button::new("project-new-agent", t!("agents.withAi").into_owned())
                            .icon(IconName::Plus)
                            .variant(crate::ui::button::Variant::Secondary)
                            .size(crate::ui::button::Size::Sm)
                            .on_click(cx.listener(move |_, _, _, cx| {
                                cx.emit(ProjectEvent::Navigate(Route::Builder {
                                    project_id: Some(project.clone()),
                                }))
                            })),
                    ),
            )
            .child(if rows.is_empty() {
                crate::ui::scene::inset(
                    "project-agents-empty",
                    crate::ui::scene::Moment::Team,
                    t!("project.ownAgentsHint").into_owned(),
                    None,
                    window,
                    cx,
                )
                .into_any_element()
            } else {
                crate::screens::settings::list(String::new(), rows, 52., p).into_any_element()
            })
            .into_any_element()
    }
}

impl Render for ProjectPage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}
