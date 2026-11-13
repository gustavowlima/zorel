// A project's page (apps/web/src/features/project.tsx): its tabs in the window strip (Overview, Agents) beside
// "New chat". Overview: who works here (faces, each opens its agent), the project's chats (each opens), and what the
// project is (name, folder, brief: the context every turn here receives), saved when changed. Agents: the agents that
// live only in this project, and building one with AI for it.
use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    base::input::{Textarea, TextareaState},
    component::input::{Input, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::json;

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
            .max_w(px(760.))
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
                    .child(div().text_sm().text_color(p.text_muted).child(format::age(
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
        let chips = team.iter().map(|(id, name, tone)| {
            let open = id.clone();
            div()
                .id(SharedString::from(format!("project-agent-{id}")))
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
                .text_sm()
                .child(AgentFace::new(SharedString::from(format!("project-face-{id}")), *tone).size(20.))
                .child(name.clone())
                .on_click(
                    cx.listener(move |_, _, _, cx| cx.emit(ProjectEvent::Navigate(Route::Agent { id: open.clone() }))),
                )
        });
        let dirty = self.name.read(cx).value().trim() != pr.name
            || self.path.read(cx).value().trim() != pr.path.clone().unwrap_or_default()
            || self.brief.read(cx).value().as_ref() != pr.brief;
        let framed = |el: AnyElement| {
            div()
                .px(px(space::X2_5))
                .py(px(space::X1_5))
                .rounded(px(tokens::RADIUS_CONTROL))
                .border_1()
                .border_color(p.border_strong)
                .bg(p.bg_field)
                .child(el)
                .into_any_element()
        };
        let title = |text: String| {
            div()
                .text_sm()
                .font_weight(FontWeight::MEDIUM)
                .text_color(p.text_muted)
                .child(text)
        };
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
                    .child(if chat_rows.is_empty() {
                        div()
                            .text_sm()
                            .text_color(p.text_muted)
                            .child(t!("project.noChats").into_owned())
                            .into_any_element()
                    } else {
                        crate::screens::settings::list(String::new(), chat_rows, space::X3 + 16. + space::X3, p)
                            .into_any_element()
                    }),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(title(t!("project.about").into_owned()))
                    .child(crate::ui::drawer::field(
                        t!("project.name").into_owned(),
                        None,
                        framed(Input::new(&self.name).appearance(false).into_any_element()),
                        window,
                    ))
                    .child(crate::ui::drawer::field(
                        t!("workspace.folder").into_owned(),
                        Some(t!("workspace.folderHint").into_owned()),
                        framed(
                            div()
                                .font_family(crate::ui::code::MONO)
                                .child(Input::new(&self.path).appearance(false))
                                .into_any_element(),
                        ),
                        window,
                    ))
                    .child(crate::ui::drawer::field(
                        t!("project.brief").into_owned(),
                        Some(t!("project.briefHint").into_owned()),
                        framed(Textarea::new(&self.brief).into_any_element()),
                        window,
                    ))
                    .when_some(self.error.clone(), |d, e| {
                        d.child(div().text_sm().text_color(p.danger).child(e))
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
                                        .text_sm()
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
                    .size(28.),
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
                            .text_sm()
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(p.text_muted)
                            .child(t!("project.ownAgents").into_owned()),
                    )
                    .child(
                        crate::ui::button::Button::new("project-new-agent", t!("agents.withAi").into_owned())
                            .icon(IconName::Sparkles)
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
