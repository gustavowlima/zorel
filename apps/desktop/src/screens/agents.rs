// The agents (the web app's src/features/agents.tsx): the teams first (screens/agents/teams.rs), then every teammate, global ones
// first and then each project's, with its face (working, waiting), what it does and its model. A row opens the agent's
// page (Work); its tags say what differs from the default (backup models, an access other than Workspace); on hover
// Watch takes you to the chat it works in when it works, the gear opens its Profile, and ⋯ archives, restores or deletes
// it (never the last one: every chat needs an agent, so that row has no menu). "New agent" is one menu (Build with AI,
// Blank agent); archived agents fold away at the end. A team past 8 agents gets a search field.
// An agent's file is in its menus: Export on the ⋯ (the row and the page), Import in "New agent" (transfer.rs).
pub mod copies;
mod teams;
pub(crate) mod transfer;
pub mod used_by;

#[cfg(test)]
pub(crate) mod testing;

use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::ui::Action;
use crate::ui::long_list::{CardEnds, LongList, card_row, keyed};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    i18n::tn,
    labels::{model_name, provider_label, split_model},
    net::{
        http::Http,
        types::{Agent, AgentAccess, ChatStatusState},
    },
    route::Route,
    runtime,
    screens::agent_page::Tab,
    state::store::{Method, Store},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        face::{AgentFace, FaceState},
        field,
        menu::{self, Menu},
        nav::NavRow,
        space,
    },
};

/// Past this many agents the team gets a search field (the web's threshold).
const SEARCH_AT: usize = 8;

pub enum AgentsEvent {
    Navigate(Route),
    /// Start a chat with this agent (Home, the agent chosen).
    ChatWith(String),
}

impl EventEmitter<AgentsEvent> for Agents {}

/// Where an action on this screen (a menu's item, a row's button) leads: the app's navigation.
pub type Go = Rc<dyn Fn(Route, &mut Window, &mut App)>;

pub struct Agents {
    store: Entity<Store>,
    show_archived: bool,
    /// The team's search field, made on the first frame.
    search: Option<Entity<InputState>>,
    /// The teams, groups and agents as one long list (ui/long_list): only the rows in view are built.
    list: LongList,
}

impl Agents {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        Self {
            store,
            show_archived: false,
            search: None,
            list: LongList::default(),
        }
    }

    /// Navigation for this screen's actions: its own event, which the app turns into a route.
    fn go(cx: &mut Context<Self>) -> Go {
        let view = cx.entity().downgrade();
        Rc::new(move |route, _, cx| {
            let _ = view.update(cx, |_, cx| cx.emit(AgentsEvent::Navigate(route)));
        })
    }

    /// Archives or restores an agent (it keeps its history; archived, it answers no one and runs no routine).
    pub(crate) fn archive(store: &Entity<Store>, id: String, archived: bool, cx: &mut App) {
        // Moves at once; the reload after the engine answers corrects it.
        store.update(cx, |s, cx| {
            if let Some(a) = s.agents.iter_mut().find(|a| a.id == id) {
                a.archived_at = archived.then(crate::format::now_ms);
            }
            cx.notify();
        });
        store.update(cx, |s, cx| {
            let body = json!({ "archived": archived });
            s.write(Method::Patch, format!("/api/agents/{id}"), body, cx).detach()
        });
    }

    /// Deletes an agent after one confirm (its memories go with it). `done` runs once it is gone (a page leaves).
    pub(crate) fn delete(
        store: &Entity<Store>,
        agent: &Agent,
        done: Option<Action>,
        window: &mut Window,
        cx: &mut App,
    ) {
        let (store, id) = (store.clone(), agent.id.clone());
        crate::screens::settings::confirm_window(
            window,
            cx,
            t!("agent.deleteTitle", name = agent.name).into_owned(),
            t!("agent.deleteBody").into_owned(),
            t!("agent.deleteAction").into_owned(),
            move |window, cx| {
                store.update(cx, |s, cx| {
                    s.agents.retain(|a| a.id != id);
                    cx.notify();
                });
                let path = format!("/api/agents/{id}");
                store.update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx).detach());
                if let Some(done) = done.clone() {
                    done(window, cx);
                }
            },
        );
    }
}

/// Sends one request to the engine on the network runtime. Its answer, or its refusal as JSON: the engine's own error
/// body (`message`, `reason`) when it answered with one, else `{ "message": what went wrong }`. Callers show the words.
pub(crate) async fn request(http: Http, method: Method, path: String, body: Value) -> Result<Value, Value> {
    let sent = runtime::spawn(async move {
        let answer = match method {
            Method::Post => http.post::<_, Value>(&path, &body).await,
            Method::Patch => http.patch::<_, Value>(&path, &body).await,
            Method::Put => http.put::<_, Value>(&path, &body).await,
            Method::Delete => http.delete(&path).await.map(|()| Value::Null),
        };
        answer.map_err(|e| e.body_json().unwrap_or_else(|| json!({ "message": e.to_string() })))
    })
    .await;
    match sent {
        Ok(answer) => answer,
        Err(e) => Err(json!({ "message": e.to_string() })),
    }
}

/// The access level's i18n stem (access.workspace, access.ask, access.full).
pub(crate) fn access_key(access: AgentAccess) -> &'static str {
    match access {
        AgentAccess::Workspace => "access.workspace",
        AgentAccess::Ask => "access.ask",
        AgentAccess::Full => "access.full",
    }
}

/// A small label on a row: what differs from the default. Its hint says what it means (for readers).
pub(crate) fn tag(id: String, text: String, hint: String, p: &Palette) -> AnyElement {
    div()
        .id(SharedString::from(id))
        .aria_description(hint)
        .flex_none()
        .flex()
        .items_center()
        .h(px(crate::theme::tokens::CONTROL_H_XS))
        .px(px(space::X2))
        .rounded_full()
        .bg(p.bg_control)
        .type_size(Step::Small)
        .text_color(p.text_muted)
        .child(text)
        .into_any_element()
}

/// The agent's model as the provider's mark in a round control (its name is the accessible name).
fn model_glyph(id: &str, name: String, mark: Option<&'static str>, p: &Palette) -> AnyElement {
    div()
        .id(SharedString::from(format!("agent-model-{id}")))
        .aria_label(name)
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(px(crate::theme::tokens::CONTROL_H_SM))
        .rounded_full()
        .bg(p.bg_control)
        .children(mark.map(|path| {
            svg()
                .path(path)
                .size(px(crate::ui::icon::MD))
                .text_color(p.text_secondary)
        }))
        .into_any_element()
}

/// A group's or a section's hint: small, muted (the frame's 12.5px line under a heading).
pub(crate) fn hint(text: String, p: &Palette) -> Div {
    div().type_size(Step::Small).text_color(p.text_muted).child(text)
}

/// One agent as a row of a group (the Agents screen, a project's Agents tab). `last`: the only teammate, which has no ⋯.
/// One agent's row. `remove`: the project's Agents tab gives an agent it only adds (not its own) an "Remove from project" in
/// its ⋯ menu; the agent stays on the Agents screen.
pub(crate) fn agent_row(
    store: &Entity<Store>,
    agent: &Agent,
    last: bool,
    go: &Go,
    remove: Option<Action>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    // Zorel, the built-in teammate: its own line, no tags, and nothing to archive or delete.
    let zorel = crate::state::crew::is_zorel(agent);
    let last = last || zorel;
    let (status, tone, model, backups) = {
        let s = store.read(cx);
        let status = s
            .chats
            .statuses
            .values()
            .find(|st| st.agent_id.as_deref() == Some(&agent.id) && !matches!(st.state, ChatStatusState::Idle))
            .cloned();
        let (provider, _) = split_model(&agent.model);
        let model = format!("{} · {}", provider_label(provider), model_name(&agent.model, &s.models));
        let glyph = crate::assets::provider_mark(provider);
        (status, s.tone(Some(&agent.id)), (model, glyph), agent.failover.len())
    };
    let state = match status.as_ref().map(|s| &s.state) {
        Some(ChatStatusState::Running) => FaceState::Working,
        Some(ChatStatusState::Waiting) => FaceState::Waiting,
        Some(ChatStatusState::Failed) => FaceState::Failed,
        _ => FaceState::Idle,
    };
    let line = status
        .as_ref()
        .map(|s| s.label.clone())
        .filter(|l| !l.is_empty())
        .or_else(|| zorel.then(|| t!("agents.zorelDescription").into_owned()))
        .or_else(|| (!agent.title.is_empty()).then(|| agent.title.clone()))
        .or_else(|| (!agent.description.is_empty()).then(|| agent.description.clone()))
        .unwrap_or_else(|| agent.instructions.lines().next().unwrap_or_default().to_string());
    // Every agent is a face, Zorel's the default lavender one, with no glow in a list.
    let face: AnyElement = AgentFace::new(SharedString::from(format!("agents-face-{}", agent.id)), tone)
        .size(crate::ui::face::FACE_M)
        .state(state)
        .glow(false)
        .into_any_element();
    let id = agent.id.clone();
    let mut tags: Vec<AnyElement> = Vec::new();
    if backups > 0 && !zorel {
        tags.push(tag(
            format!("agent-fallbacks-{id}"),
            tn("builder.fallbacks", backups as i64),
            t!("builder.fallbacksHint").into_owned(),
            p,
        ));
    }
    if agent.access != AgentAccess::Workspace && !zorel {
        let key = access_key(agent.access);
        tags.push(tag(
            format!("agent-access-{id}"),
            t!("builder.accessIs", access = t!(key)).into_owned(),
            t!(format!("{key}Hint")).into_owned(),
            p,
        ));
    }
    // ⋯ and right-click: archive or restore, delete. The only agent has neither: every chat needs one.
    let archived = agent.archived_at.is_some();
    // A row with no menu is the only teammate, which can't be archived or deleted; a removable one keeps its menu.
    let menu_shown = !last || remove.is_some();
    let menu_items: menu::Items = {
        let (store_a, store_d, a2, id2) = (store.clone(), store.clone(), agent.clone(), id.clone());
        let remove = remove.clone();
        Rc::new(move || {
            let (store_a, store_d, a2, id2) = (store_a.clone(), store_d.clone(), a2.clone(), id2.clone());
            let mut menu = transfer::export_item(Menu::default(), &a2);
            if let Some(remove) = remove.clone() {
                menu = menu
                    .separator()
                    .item(t!("project.removeAgent").into_owned(), move |window, cx| {
                        remove(window, cx)
                    })
                    .icon(IconName::Minus);
            }
            if last {
                return menu.build();
            }
            menu.separator()
                .item(
                    if archived {
                        t!("agent.restoreArchived")
                    } else {
                        t!("agent.archive")
                    }
                    .into_owned(),
                    move |_, cx| Agents::archive(&store_a, id2.clone(), !archived, cx),
                )
                .icon(if archived { IconName::Undo2 } else { IconName::Box })
                .separator()
                .act_danger("agent.deleteAction", move |window, cx| {
                    Agents::delete(&store_d, &a2, None, window, cx)
                })
                .build()
        })
    };
    let more = menu::dropdown(
        SharedString::from(format!("agent-more-{id}")),
        Button::icon_only(
            SharedString::from(format!("agent-more-btn-{id}")),
            IconName::Ellipsis,
            t!("agents.actions", name = agent.name).into_owned(),
        )
        .size(Size::Xs),
        menu_items.clone(),
    );
    let (go_watch, go_gear, go_row) = (go.clone(), go.clone(), go.clone());
    let watch = status.map(|s| {
        let chat = s.chat_id.clone();
        Button::new(
            SharedString::from(format!("agent-watch-{id}")),
            t!("agent.work.watch").into_owned(),
        )
        .variant(Variant::Secondary)
        .size(Size::Xs)
        .on_click(move |_, window, cx| {
            go_watch(
                Route::Chat {
                    id: chat.clone(),
                    at: None,
                },
                window,
                cx,
            )
        })
    });
    let gear = Button::icon_only(
        SharedString::from(format!("agent-gear-{id}")),
        IconName::Settings,
        t!("agent.work.settings", name = agent.name).into_owned(),
    )
    .size(Size::Xs)
    .on_click({
        let id = id.clone();
        move |_, window, cx| {
            go_gear(
                Route::AgentTab {
                    id: id.clone(),
                    tab: Tab::Profile,
                },
                window,
                cx,
            )
        }
    });
    let hover = div()
        .flex()
        .items_center()
        .gap(px(space::X1))
        .children(watch)
        .child(gear)
        // A row with no menu (Zorel) keeps the menu's slot, so the gear sits in the same column as on every other row.
        .child(if !menu_shown {
            div()
                .flex_none()
                .size(px(crate::theme::tokens::CONTROL_H_XS))
                .into_any_element()
        } else {
            more.into_any_element()
        });
    let row = NavRow::new(SharedString::from(format!("agent-nav-{id}")), agent.name.clone())
        .leading(face)
        .detail(line, (state == FaceState::Waiting).then_some(p.warning))
        .emphasis(true)
        .when(menu_shown, |r| r.menu(menu_items))
        .hover_beside()
        .on_hover_trailing(hover)
        .trailing(
            div()
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .children(tags)
                .child(model_glyph(&id, model.0, model.1, p)),
        )
        .on_click(move |_, window, cx| go_row(Route::Agent { id: id.clone() }, window, cx));
    row.into_any_element()
}

/// A group of agents, as every list in the app: a quiet title (with its action on the right), a hint under it, one card
/// of rows.
pub(crate) fn group(
    p: &Palette,
    title: String,
    hint: Option<String>,
    action: Option<AnyElement>,
    rows: Vec<AnyElement>,
) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(
            div()
                .flex()
                .items_center()
                .min_h(px(space::X7))
                .child(crate::ui::layout::heading(p, title).flex_1())
                .children(action),
        )
        .when_some(hint, |d, h| d.child(self::hint(h, p)))
        .when(!rows.is_empty(), |d| {
            // The hairline starts at the face's left edge, as the frame draws it.
            d.child(crate::screens::settings::list(String::new(), rows, space::X4, p))
        })
        .into_any_element()
}

/// "New agent" as one menu (the web's NewAgentMenu): Build with AI and Blank agent. The header's split button goes
/// straight to the Builder, its chevron keeps the blank form; a project's "+" and its Agents tab show the menu alone.
#[derive(IntoElement)]
pub struct NewAgentMenu {
    id: SharedString,
    project: Option<String>,
    label: String,
    style: NewStyle,
    go: Go,
    /// Where an agent's file is imported into: the menu offers Import from file only when there is a store to create in.
    store: Option<Entity<Store>>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum NewStyle {
    /// The header: a primary button (Build with AI) and a chevron (the blank form).
    Split,
    /// A group's "+": an icon.
    Compact,
    /// The project's Agents tab: a labelled button with the menu.
    Full,
}

impl NewAgentMenu {
    pub fn new(id: impl Into<SharedString>, project: Option<String>, style: NewStyle, go: Go) -> Self {
        Self {
            id: id.into(),
            project,
            label: t!("nav.newAgent").into_owned(),
            style,
            go,
            store: None,
        }
    }

    /// Named after its project (a group's "+" says which project it adds to).
    pub fn named(mut self, label: String) -> Self {
        self.label = label;
        self
    }

    /// Adds Import from file, which creates the agent in this menu's project through `store`.
    pub fn importing(mut self, store: Entity<Store>) -> Self {
        self.store = Some(store);
        self
    }
}

/// The "+" menu's rows for `project`: Build with AI, then a blank agent. The header's split button keeps Build with AI as
/// its main button, so its menu holds the blank agent only.
fn new_agent_items(project: Option<String>, go: Go, style: NewStyle, store: Option<Entity<Store>>) -> menu::Items {
    Rc::new(move || {
        let (go_b, go_n, project_b, project_n) = (go.clone(), go.clone(), project.clone(), project.clone());
        let mut menu = Menu::default();
        if style != NewStyle::Split {
            menu = menu
                .item(t!("agents.withAi").into_owned(), move |window, cx| {
                    go_b(
                        Route::Builder {
                            project_id: project_b.clone(),
                        },
                        window,
                        cx,
                    )
                })
                .icon(IconName::Sparkles);
        }
        let menu = menu
            .item(t!("agents.blank").into_owned(), move |window, cx| {
                go_n(
                    Route::NewAgent {
                        project_id: project_n.clone(),
                        team_id: None,
                    },
                    window,
                    cx,
                )
            })
            .icon(IconName::Plus);
        match &store {
            Some(store) => transfer::import_item(menu, store.clone(), project.clone(), go.clone()).build(),
            None => menu.build(),
        }
    })
}

impl RenderOnce for NewAgentMenu {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let (project, go, id, style, label, store) =
            (self.project, self.go, self.id, self.style, self.label, self.store);
        let items = new_agent_items(project.clone(), go.clone(), style, store);
        let key = SharedString::from(format!("{id}-menu"));
        match style {
            NewStyle::Full => menu::dropdown(
                key,
                Button::new(id.clone(), label.clone())
                    .icon(IconName::Plus)
                    .trailing(IconName::ChevronDown)
                    .variant(Variant::Secondary)
                    .size(Size::Sm),
                items,
            )
            .into_any_element(),
            NewStyle::Compact => menu::dropdown(
                key,
                Button::icon_only(id.clone(), IconName::Plus, label).size(Size::Sm),
                items,
            )
            .into_any_element(),
            NewStyle::Split => {
                let (go_build, project_build) = (go.clone(), project.clone());
                let main = Button::new(
                    SharedString::from(format!("{id}-main")),
                    t!("nav.newAgent").into_owned(),
                )
                .icon(IconName::Plus)
                .variant(Variant::Primary)
                .size(Size::Sm)
                .on_click(move |_, window, cx| {
                    go_build(
                        Route::Builder {
                            project_id: project_build.clone(),
                        },
                        window,
                        cx,
                    )
                });
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1))
                    .child(main)
                    .child(menu::dropdown(
                        key,
                        Button::icon_only(
                            SharedString::from(format!("{id}-chevron")),
                            IconName::ChevronDown,
                            t!("nav.newAgent").into_owned(),
                        )
                        .size(Size::Sm),
                        items,
                    ))
                    .into_any_element()
            }
        }
    }
}

impl Render for Agents {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Agents {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let go = Self::go(cx);
        let search = self
            .search
            .get_or_insert_with(|| {
                let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("agents.search").into_owned()));
                cx.subscribe(&input, |_, _, _: &InputEvent, cx| cx.notify()).detach();
                input
            })
            .clone();
        let query = search.read(cx).value().trim().to_lowercase();
        let store = self.store.read(cx);
        let team: Vec<Agent> = store
            .agents
            .iter()
            .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
            .cloned()
            .collect();
        let archived: Vec<Agent> = store
            .agents
            .iter()
            .filter(|a| a.builtin.is_none() && a.archived_at.is_some())
            .cloned()
            .collect();
        let projects: Vec<(Option<String>, String)> = store
            .projects
            .iter()
            .map(|pr| (Some(pr.id.clone()), pr.name.clone()))
            .collect();
        let loaded = store.loaded;
        let matches = |a: &Agent| {
            query.is_empty()
                || format!("{} {} {}", a.name, a.title, a.description)
                    .to_lowercase()
                    .contains(&query)
        };
        let last = team.len() == 1;
        let groups: Vec<(Option<String>, String, Option<String>)> = std::iter::once((
            None,
            t!("agents.global").into_owned(),
            Some(t!("agents.globalHint").into_owned()),
        ))
        .chain(projects.into_iter().map(|(id, name)| (id, name, None)))
        .collect();
        let mut rows: Vec<(String, Row)> = Vec::new();
        rows.push((keyed("agents-intro", 0), Row::Intro));
        // Zorel, pinned on top (its own card, no group): always there, it builds and tunes the team.
        if let Some(zorel) = store
            .agents
            .iter()
            .find(|a| crate::state::crew::is_zorel(a) && matches(a))
        {
            let ends = CardEnds {
                first: true,
                last: true,
            };
            rows.push((
                keyed("agent-zorel", (zorel.model.as_str(), zorel.name.as_str(), ends)),
                Row::Agent {
                    agent: Box::new(zorel.clone()),
                    ends,
                    only_teammate: false,
                    before: None,
                },
            ));
        }
        // The teams come first, as the web's: not while a search narrows the agents. Its key is its membership.
        if !team.is_empty() && query.is_empty() {
            let teams: Vec<(String, usize)> = store.teams.iter().map(|t| (t.id.clone(), t.agent_ids.len())).collect();
            rows.push((keyed("teams", &teams), Row::Teams));
        }
        let mut shown = 0;
        for (project, name, hint) in groups {
            let agents: Vec<Agent> = team
                .iter()
                .filter(|a| a.project_id == project && matches(a))
                .cloned()
                .collect();
            if agents.is_empty() {
                continue;
            }
            shown += agents.len();
            let id = project.clone().unwrap_or_else(|| "global".to_string());
            let action = project.map(|project| GroupAction::New {
                project,
                name: name.clone(),
            });
            // The hint reads on the title's line ("Global · 2 · available in every project"), as the frame has it.
            let title = match hint {
                Some(h) => format!("{name} · {} · {}", agents.len(), lowered(&h)),
                None => format!("{name} · {}", agents.len()),
            };
            group_rows(&mut rows, &id, title, None, action, agents, last);
        }
        if !archived.is_empty() {
            let open = self.show_archived;
            let listed: Vec<Agent> = if open {
                archived.iter().filter(|a| matches(a)).cloned().collect()
            } else {
                Vec::new()
            };
            let title = format!("{} · {}", t!("agents.archived"), archived.len());
            let hint = Some(t!("agents.archivedHint").into_owned());
            group_rows(
                &mut rows,
                "archived",
                title,
                hint,
                Some(GroupAction::Archived { open }),
                listed,
                false,
            );
        }
        let empty = loaded && team.is_empty();
        let none_shown = loaded && !team.is_empty() && shown == 0;
        let search_field = (team.len() > SEARCH_AT).then(|| {
            div()
                .flex()
                .justify_end()
                .child(field::search_sm(Input::new(&search).appearance(false), p).flex_none())
        });
        // The header stays; the groups scroll below it, as one list. Before the team has loaded: the shape of a list.
        let (store_rows, go_rows, view) = (self.store.clone(), go.clone(), cx.entity().downgrade());
        let list = self.list.list(rows, move |row, window, cx| {
            agents_row(row, &store_rows, &go_rows, &view, window, cx)
        });
        // The header keeps only what stays in view (the search, the empty states); the description scrolls as the list's first row.
        let header = (search_field.is_some() || empty || none_shown).then(|| {
            div()
                .w_full()
                .max_w(px(crate::ui::layout::PAGE_W))
                .mx_auto()
                .px(px(space::X6))
                .pt(px(space::X6))
                .pb(px(space::X4))
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .children(search_field)
                .when(empty, |c| {
                    c.child(crate::ui::scene::empty(
                        "agents-empty",
                        crate::ui::scene::Moment::Team,
                        t!("agents.empty").into_owned(),
                        Some(t!("agents.emptyHint").into_owned().into()),
                        window,
                        cx,
                    ))
                })
                .when(none_shown, |c| {
                    c.child(
                        div()
                            .py(px(space::X6))
                            .text_color(p.text_muted)
                            .child(t!("agents.noMatch").into_owned()),
                    )
                })
        });
        let body = if loaded {
            div()
                .flex_1()
                .min_h_0()
                .child(
                    list.size_full()
                        .max_w(px(crate::ui::layout::PAGE_W))
                        .mx_auto()
                        .px(px(space::X6))
                        .pb(px(space::X6)),
                )
                .into_any_element()
        } else {
            div()
                .max_w(px(crate::ui::layout::PAGE_W))
                .mx_auto()
                .px(px(space::X6))
                .child(crate::ui::skeleton::rows("agents-sk", 4, window, cx))
                .into_any_element()
        };
        div()
            .id("agents")
            .size_full()
            .flex()
            .flex_col()
            .children(header)
            .child(body)
    }
}

/// A hint as the tail of a title: no final full stop, the first letter lower case.
fn lowered(text: &str) -> String {
    let text = text.trim_end_matches('.');
    let mut chars = text.chars();
    chars
        .next()
        .map_or(String::new(), |c| c.to_lowercase().chain(chars).collect())
}

/// A row of the agents list: the teams, a group's title (with its action) or its hint, or one agent in its group's card.
/// `before` is the space above the row: the groups are spaced, and a card's first row follows its title and hint.
#[derive(Clone)]
enum Row {
    Intro,
    Teams,
    Title {
        title: String,
        action: Option<GroupAction>,
        before: Option<Pixels>,
    },
    Hint {
        text: String,
        before: Pixels,
    },
    Agent {
        agent: Box<Agent>,
        ends: CardEnds,
        only_teammate: bool,
        before: Option<Pixels>,
    },
}

/// What sits on a group's title: a project's "+" (the menu that makes an agent in it), or the archived group's toggle.
#[derive(Clone, Hash)]
enum GroupAction {
    New { project: String, name: String },
    Archived { open: bool },
}

/// A group as the list's rows: its title (with its action on the right), its hint under it, then its agents as one card.
/// The spacing is the group block's: a title sits 20px below what comes before it, a hint and the card 8px below.
fn group_rows(
    rows: &mut Vec<(String, Row)>,
    id: &str,
    title: String,
    hint: Option<String>,
    action: Option<GroupAction>,
    agents: Vec<Agent>,
    only_teammate: bool,
) {
    let has_rows = !agents.is_empty();
    let before_title = (!rows.is_empty()).then(|| px(space::X5));
    let title_key = keyed(
        &format!("title-{id}"),
        (&title, &action, has_rows || hint.is_some(), before_title.is_some()),
    );
    rows.push((
        title_key,
        Row::Title {
            title,
            action,
            before: before_title,
        },
    ));
    if let Some(text) = hint {
        rows.push((
            keyed(&format!("hint-{id}"), (&text, has_rows)),
            Row::Hint {
                text,
                before: px(space::X2),
            },
        ));
    }
    let count = agents.len();
    for (i, agent) in agents.into_iter().enumerate() {
        let ends = CardEnds {
            first: i == 0,
            last: i + 1 == count,
        };
        let before = (i == 0).then(|| px(space::X2));
        let shape = (
            agent.name.as_str(),
            agent.title.as_str(),
            agent.description.as_str(),
            agent.instructions.lines().next().unwrap_or_default(),
            agent.model.as_str(),
            agent.failover.len(),
            access_key(agent.access),
            agent.archived_at.is_some(),
            ends,
            only_teammate,
        );
        rows.push((
            keyed(&format!("agent-{}", agent.id), shape),
            Row::Agent {
                agent: Box::new(agent),
                ends,
                only_teammate,
                before,
            },
        ));
    }
}

/// One row of the agents list, drawn: the teams, a group's title and hint, or an agent inside its group's card.
fn agents_row(
    row: &Row,
    store: &Entity<Store>,
    go: &Go,
    view: &WeakEntity<Agents>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let (before, element): (Option<Pixels>, AnyElement) = match row {
        Row::Intro => (
            None,
            div()
                .pt(px(space::X6))
                .pb(px(space::X4))
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(t!("agents.subtitle").into_owned())
                .into_any_element(),
        ),
        Row::Teams => (Some(px(space::X5)), teams::section(store, go, window, cx)), // below Zorel's card
        Row::Title { title, action, before } => {
            let action = action.as_ref().map(|action| match action {
                GroupAction::New { project, name } => NewAgentMenu::new(
                    SharedString::from(format!("agents-new-{project}")),
                    Some(project.clone()),
                    NewStyle::Compact,
                    go.clone(),
                )
                .importing(store.clone())
                .named(t!("nav.newAgentIn", name = name).into_owned())
                .into_any_element(),
                GroupAction::Archived { open } => {
                    let view = view.clone();
                    let label = if *open {
                        t!("agents.hideArchived")
                    } else {
                        t!("agents.showArchived")
                    };
                    Button::new("agents-archived-toggle", label.into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| {
                            let _ = view.update(cx, |this, cx| {
                                this.show_archived = !this.show_archived;
                                cx.notify();
                            });
                        })
                        .into_any_element()
                }
            });
            let head = div()
                .flex()
                .items_center()
                .min_h(px(space::X7))
                .child(crate::ui::layout::heading(p, title.clone()).flex_1())
                .children(action);
            (*before, head.into_any_element())
        }
        Row::Hint { text, before } => (Some(*before), hint(text.clone(), p).into_any_element()),
        Row::Agent {
            agent,
            ends,
            only_teammate,
            before,
        } => {
            // The hairline starts at the face's left edge and runs under the model, as the frame draws it.
            let inset = px(space::X4);
            let line = agent_row(store, agent, *only_teammate, go, None, window, cx);
            (*before, card_row(line, *ends, inset, p))
        }
    };
    div()
        .when_some(before, |d, b| d.pt(b))
        .child(element)
        .into_any_element()
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: `use super::*` brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use core::prelude::v1::test;
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use super::testing::{frame, host, store};
    use super::*;
    use crate::net::types::AgentTeam;

    fn agent(id: &str, name: &str, project: Option<&str>) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": project, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn project(id: &str, name: &str) -> crate::net::types::Project {
        serde_json::from_value(json!({
            "id": id, "name": name, "brief": "", "path": null, "agentIds": [], "teamIds": [],
            "sharedBrowser": false, "createdAt": 0
        }))
        .expect("a project")
    }

    /// Whether the window draws an element with this id (after its frame).
    fn window_has(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .unwrap()
    }

    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        cx.update_window(window.into(), |_, window, cx| window.click(id.to_string(), cx))
            .unwrap();
    }

    /// The Agents screen in a window, with the navigation it asks for collected in `log`.
    fn screen(
        cx: &mut TestAppContext,
        store: Entity<Store>,
    ) -> (WindowHandle<Root>, Entity<Agents>, Rc<RefCell<Vec<Route>>>) {
        let agents = cx.update(|cx| cx.new(|cx| Agents::new(store, cx)));
        let log = Rc::new(RefCell::new(Vec::new()));
        let sink = log.clone();
        let subscribed = agents.clone();
        cx.update(|cx| {
            cx.subscribe(&subscribed, move |_, event: &AgentsEvent, _| {
                if let AgentsEvent::Navigate(route) = event {
                    sink.borrow_mut().push(route.clone());
                }
            })
            .detach();
        });
        let window = host(cx, |_, _| agents.clone());
        (window, agents, log)
    }

    fn plus_menu_in_a_project(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.projects = vec![project("p1", "Atlas")];
            s.agents = vec![agent("a1", "Nova", Some("p1"))];
        });
        let (window, agents, log) = screen(cx, store);
        frame(cx, window);
        click(cx, window, "agents-new-p1");
        frame(cx, window);
        assert!(
            window_has(cx, window, "agents-new-p1-menu-surface"),
            "the group's + opens its menu"
        );
        // ui/menu.rs observes the surface only, so the rows can't be clicked: each row's action runs with the
        // screen's own navigation, as a click on that row would run it.
        let go = agents.update(cx, |_, cx| Agents::go(cx));
        let rows = new_agent_items(Some("p1".into()), go, NewStyle::Compact, None)();
        cx.update_window(window.into(), |_, window, cx| {
            for row in rows {
                if let menu::Entry::Item { action, .. } = row {
                    action(window, cx);
                }
            }
        })
        .unwrap();
        cx.run_until_parked();
        let routes = log.borrow().clone();
        assert_eq!(routes.len(), 2);
        assert!(matches!(
            &routes[0],
            Route::Builder { project_id: Some(p) } if p.as_str() == "p1"
        ));
        assert!(matches!(
            &routes[1],
            Route::NewAgent { project_id: Some(p), team_id: None } if p.as_str() == "p1"
        ));
    }

    // Import from file is offered where an agent can be made (with the store it is created through), and nowhere else.
    #[gpui_kit::test]
    async fn import_from_file_is_offered_only_where_an_agent_can_be_made(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.projects = vec![project("p1", "Atlas")];
        });
        let go: Go = Rc::new(|_, _, _| {});
        let import = t!("agents.importFile").into_owned();
        let offered = |items: menu::Items| {
            items()
                .into_iter()
                .any(|entry| matches!(entry, menu::Entry::Item { label, .. } if label.as_ref() == import.as_str()))
        };
        assert!(offered(new_agent_items(
            Some("p1".into()),
            go.clone(),
            NewStyle::Full,
            Some(store)
        )));
        assert!(!offered(new_agent_items(Some("p1".into()), go, NewStyle::Full, None)));
    }

    // The group's "+" is one menu: Build with AI and a blank agent, both for that project.
    #[gpui_kit::test]
    async fn a_projects_plus_offers_build_or_a_blank_agent_in_that_project(cx: &mut TestAppContext) {
        plus_menu_in_a_project(cx);
    }

    fn search_narrows_past_eight(cx: &mut TestAppContext) {
        let names = ["Atlas", "Bruno", "Cleo", "Dara", "Ezra", "Fay", "Gus", "Hana", "Nova"];
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = names
                .iter()
                .enumerate()
                .map(|(i, n)| agent(&format!("a{i}"), n, None))
                .collect();
        });
        let (window, agents, _) = screen(cx, store);
        frame(cx, window);
        // The first frame mounts the rows in view: the description now leads the list, so the ninth agent is below it.
        assert!(window_has(cx, window, "agent-nav-a0"));
        cx.update_window(window.into(), |_, window, cx| {
            agents.update(cx, |this, cx| {
                let search = this
                    .search
                    .clone()
                    .expect("the search field is made on the first frame");
                search.update(cx, |s, cx| s.set_value("nova".to_string(), window, cx));
                cx.notify();
            });
        })
        .unwrap();
        frame(cx, window);
        assert!(window_has(cx, window, "agent-nav-a8"));
        assert!(!window_has(cx, window, "agent-nav-a0"));
    }

    // Past 8 agents the team gets a search: the rows narrow to what it holds.
    #[gpui_kit::test]
    async fn past_eight_agents_the_search_narrows_the_rows(cx: &mut TestAppContext) {
        search_narrows_past_eight(cx);
    }

    fn member_joins_and_leaves(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", None), agent("a2", "Nova", None)];
        });
        let team: AgentTeam = serde_json::from_value(json!({
            "id": "t1", "projectId": null, "name": "Core", "handle": "core", "agentIds": ["a1"],
            "createdAt": 0, "updatedAt": 0
        }))
        .expect("a team");
        let slot: Rc<RefCell<Option<Entity<teams::TeamEditor>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let editor = cx.new(|cx| teams::TeamEditor::new(store.clone(), Some(team.clone()), window, cx));
            *keep.borrow_mut() = Some(editor.clone());
            editor
        });
        let editor = slot.borrow().clone().expect("the editor is made");
        frame(cx, window);
        click(cx, window, "team-member-a2-switch");
        cx.run_until_parked();
        assert_eq!(editor.read_with(cx, |e, _| e.ids.clone()), ["a1", "a2"]);
        click(cx, window, "team-member-a1-switch");
        cx.run_until_parked();
        assert_eq!(editor.read_with(cx, |e, _| e.ids.clone()), ["a2"]);
    }

    #[gpui_kit::test]
    async fn a_long_group_mounts_the_agents_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.agents = (0..500)
                .map(|i| agent(&format!("a{i}"), &format!("Agent {i}"), None))
                .collect();
            s.loaded = true;
        });
        let (window, agents, _) = screen(cx, store);
        // The agents whose rows the frame drew: the ones a person can see, with the overscan.
        let mounted = |cx: &mut TestAppContext| {
            frame(cx, window);
            cx.update_window(window.into(), |_, window, _| {
                (0..500)
                    .filter(|i| window.try_find(format!("agent-nav-a{i}")).is_some())
                    .collect::<Vec<usize>>()
            })
            .expect("the window is open")
        };
        let top = mounted(cx);
        assert!(top.contains(&0), "the first agent is in view");
        assert!(
            !top.is_empty() && top.len() < 20,
            "{} of 500 agents mounted at the top",
            top.len()
        );
        agents.update(cx, |a, cx| {
            a.list.state().scroll_to_end();
            cx.notify();
        });
        let end = mounted(cx);
        assert!(
            end.contains(&499) && !end.contains(&0),
            "the last agent is in view after scrolling"
        );
        assert!(
            !end.is_empty() && end.len() < 20,
            "{} of 500 agents mounted at the end",
            end.len()
        );
    }

    // A team's member is ticked and joins at the end; ticking it off takes it out again.
    #[gpui_kit::test]
    async fn a_team_member_joins_at_the_end_and_leaves_when_unticked(cx: &mut TestAppContext) {
        member_joins_and_leaves(cx);
    }

    fn no_team_says_what_a_team_is(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", None)];
        });
        let (window, _, _) = screen(cx, store);
        frame(cx, window);
        assert!(
            window_has(cx, window, "teams-empty"),
            "with no team, the Teams section says what a team is instead of a header with nothing under it"
        );
    }

    #[gpui_kit::test]
    async fn an_empty_teams_section_says_what_a_team_is(cx: &mut TestAppContext) {
        no_team_says_what_a_team_is(cx);
    }
}
