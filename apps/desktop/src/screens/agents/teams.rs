// Teams (the web app's src/features/teams.tsx) on the Agents screen: named groups of agents, global or in a project. Here the
// list (each team's members, its @handle, where it lives), a dialog to create or edit one (name, where, members, their
// order: the first answers when none fits), and a delete with a confirm (its agents stay). The server's refusal (a taken
// handle, a member out of reach) is shown as it says it. The order is set by dragging a member's grip (or Alt+↑/↓),
// as the sidebar's rows (ui/reorder `Sortable`).
use std::rc::Rc;

use gpui_kit::component::WindowExt as _;
use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{Go, group, request};
use crate::net::types::{Agent, AgentTeam};
use crate::screens::settings;
use crate::state::crew;
use crate::state::store::{Method, Store};
use crate::ui::button::{Button, Size, Variant};
use crate::ui::face::AgentFace;
use crate::ui::nav::NavRow;
use crate::ui::reorder::{DragMark, SortRow, Sortable};
use crate::ui::select::{self, Select, SelectOption};
use crate::ui::switch::{self, OnToggle};
use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{drawer, icon::icon, menu::Menu, menu::dropdown, space};
use crate::{i18n::tn, route::Route, theme};

/// How many agents a team holds (the contract's TEAM_MAX).
const TEAM_MAX: usize = 20;
/// The members a team's row shows as faces.
const FACES: usize = 6;

/// The Teams section: the title with a count, its hint, "New team"; then one row per team, a click edits it.
pub(super) fn section(store: &Entity<Store>, go: &Go, window: &mut Window, cx: &mut App) -> AnyElement {
    let p = theme::palette(window);
    let (teams, agents, projects) = {
        let s = store.read(cx);
        (s.teams.clone(), s.agents.clone(), s.projects.clone())
    };
    let rows: Vec<AnyElement> = teams
        .iter()
        .map(|team| {
            let members: Vec<&Agent> = team
                .agent_ids
                .iter()
                .filter_map(|id| agents.iter().find(|a| &a.id == id))
                .collect();
            let where_ = match &team.project_id {
                Some(id) => projects
                    .iter()
                    .find(|p| &p.id == id)
                    .map_or_else(String::new, |p| p.name.clone()),
                None => t!("teams.global").into_owned(),
            };
            let hint = format!(
                "@{} · {} · {}",
                team.handle,
                where_,
                tn("teams.count", members.len() as i64)
            );
            let faces: Vec<AnyElement> = members
                .iter()
                .take(FACES)
                .enumerate()
                .map(|(i, a)| {
                    let tone = agents.iter().position(|x| x.id == a.id).unwrap_or(0);
                    div()
                        .when(i > 0, |d| d.ml(px(-space::X1_5)))
                        .child(
                            AgentFace::new(SharedString::from(format!("team-{}-face-{}", team.id, a.id)), tone)
                                .size(crate::ui::face::FACE_S),
                        )
                        .into_any_element()
                })
                .collect();
            let id = team.id.clone();
            let (store_edit, store_menu, team_menu) = (store.clone(), store.clone(), team.clone());
            let go_new = go.clone();
            let (project_new, team_new) = (team.project_id.clone(), team.id.clone());
            let items: crate::ui::menu::Items = Rc::new(move || {
                let (store_e, store_d, go_n) = (store_menu.clone(), store_menu.clone(), go_new.clone());
                let (team_e, team_d) = (team_menu.clone(), team_menu.clone());
                let (project_n, team_n) = (project_new.clone(), team_new.clone());
                let name = team_menu.name.clone();
                Menu::default()
                    .item(t!("teams.edit", name = name).into_owned(), move |window, cx| {
                        open_editor(&store_e, Some(team_e.clone()), window, cx)
                    })
                    .icon(IconName::Pencil)
                    .item(t!("teams.newAgent").into_owned(), move |window, cx| {
                        go_n(
                            Route::NewAgent {
                                project_id: project_n.clone(),
                                team_id: Some(team_n.clone()),
                            },
                            window,
                            cx,
                        )
                    })
                    .icon(IconName::Plus)
                    .separator()
                    .act_danger("common.delete", move |window, cx| {
                        ask_delete(&store_d, &team_d, window, cx)
                    })
                    .build()
            });
            let more = dropdown(
                SharedString::from(format!("team-more-{id}")),
                Button::icon_only(
                    SharedString::from(format!("team-more-btn-{id}")),
                    IconName::Ellipsis,
                    t!("teams.actions", name = team.name).into_owned(),
                )
                .size(Size::Xs),
                items.clone(),
            );
            let edit = team.clone();
            NavRow::new(SharedString::from(format!("team-row-{id}")), team.name.clone())
                .concentric()
                .leading(icon(IconName::Users, crate::ui::icon::MD).text_color(p.text_muted))
                .detail(hint, None)
                .emphasis(true)
                .menu(items)
                .hover_beside()
                .on_hover_trailing(more)
                .trailing(div().flex().items_center().children(faces))
                .on_click({
                    let store = store_edit.clone();
                    move |_, window, cx| open_editor(&store, Some(edit.clone()), window, cx)
                })
                .into_any_element()
        })
        .collect();
    let (store_new, count) = (store.clone(), teams.len());
    let title = if count > 0 {
        format!("{} · {count}", t!("teams.title"))
    } else {
        t!("teams.title").into_owned()
    };
    let new = Button::new("teams-new", t!("teams.new").into_owned())
        .icon(IconName::Plus)
        .variant(Variant::Secondary)
        .size(Size::Sm)
        .on_click(move |_, window, cx| open_editor(&store_new, None, window, cx))
        .into_any_element();
    // No team yet: say what a team is for, instead of a header with nothing under it.
    let rows = if rows.is_empty() { vec![empty(p)] } else { rows };
    group(p, title, Some(t!("teams.hint").into_owned()), Some(new), rows)
}

/// No team yet (the frame's empty card): an icon tile, what a team is for, centred in the card.
fn empty(p: &theme::tokens::Palette) -> AnyElement {
    div()
        .id("teams-empty")
        .test_support()
        .flex()
        .flex_col()
        .items_center()
        .gap(px(space::X2))
        .p(px(space::X6))
        .text_center()
        .child(
            div()
                .flex()
                .items_center()
                .justify_center()
                .size(px(space::X10))
                .mb(px(space::X2))
                .rounded(px(crate::theme::tokens::RADIUS_CONTROL))
                .bg(p.bg_control)
                .child(icon(IconName::Users, crate::ui::icon::MD).text_color(p.text_secondary)),
        )
        .child(
            div()
                .type_size(Step::Body)
                .font_weight(FontWeight::MEDIUM)
                .text_color(p.text)
                .child(t!("teams.emptyTitle").into_owned()),
        )
        .child(
            div()
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(t!("teams.emptyHint").into_owned()),
        )
        .into_any_element()
}

/// The create or edit dialog: the editor's form in the sheet, Cancel and Save (disabled until it can save).
pub(crate) fn open_editor(store: &Entity<Store>, team: Option<AgentTeam>, window: &mut Window, cx: &mut App) {
    use gpui_kit::component::WindowExt as _;
    let title = match &team {
        Some(t) => t!("teams.edit", name = t.name).into_owned(),
        None => t!("teams.new").into_owned(),
    };
    let save_label = if team.is_some() {
        t!("teams.save")
    } else {
        t!("teams.create")
    }
    .into_owned();
    let store = store.clone();
    let editor = cx.new(|cx| TeamEditor::new(store, team, window, cx));
    window.open_dialog(cx, move |dialog, window, cx| {
        let save = editor.clone();
        let can = editor.read(cx).can_save(cx);
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Lg,
            crate::ui::dialog::Sheet {
                title: title.clone(),
                description: None,
                body: Some(editor.clone().into_any_element()),
                actions: vec![
                    Button::new("team-cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("team-save", save_label.clone())
                        .variant(Variant::Primary)
                        .disabled(!can)
                        .on_click(move |_, window, cx| save.update(cx, |e, cx| e.save(window, cx)))
                        .into_any_element(),
                ],
            },
        )
    });
}

/// Deletes a team after one confirm. Its agents stay (the store reloads the teams once the engine answers).
fn ask_delete(store: &Entity<Store>, team: &AgentTeam, window: &mut Window, cx: &mut App) {
    let (store, id) = (store.clone(), team.id.clone());
    settings::confirm_text(
        window,
        cx,
        t!("teams.deleteTitle", name = team.name).into_owned(),
        t!("teams.deleteBody").into_owned(),
        t!("common.delete").into_owned(),
        move |cx| {
            let path = format!("/api/teams/{id}");
            store.update(cx, |s, cx| s.write(Method::Delete, path, Value::Null, cx).detach());
        },
    );
}

/// The team's form: its name (its @handle shows as typed), where it lives (only when it is made), who is in it and in
/// what order. Members are only the agents in its reach; a save sends those, in order, and shows a refusal's words.
pub struct TeamEditor {
    store: Entity<Store>,
    /// The team edited (None: a new one, which lives in `project`).
    team: Option<AgentTeam>,
    project: Option<String>,
    name: Entity<InputState>,
    pub(super) ids: Vec<String>,
    error: Option<String>,
    busy: bool,
    sort: Sortable,
    _subs: Vec<Subscription>,
}

impl TeamEditor {
    pub fn new(store: Entity<Store>, team: Option<AgentTeam>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let value = team.as_ref().map_or_else(String::new, |t| t.name.clone());
        let name = cx.new(|cx| {
            let mut s = InputState::new(window, cx);
            s.set_value(value, window, cx);
            s
        });
        let subs = vec![
            cx.subscribe(&name, |_, _, _: &InputEvent, cx| cx.notify()),
            cx.observe(&store, |_, _, cx| cx.notify()),
        ];
        Self {
            store,
            project: team.as_ref().and_then(|t| t.project_id.clone()),
            ids: team.as_ref().map(|t| t.agent_ids.clone()).unwrap_or_default(),
            team,
            name,
            error: None,
            busy: false,
            sort: Sortable::default(),
            _subs: subs,
        }
    }

    /// The members a save would send: in reach, in the order set here.
    fn members(&self, cx: &App) -> Vec<String> {
        let s = self.store.read(cx);
        let reach = zorel_model::agents::team_reach(&s.agents, self.project.as_deref());
        self.ids
            .iter()
            .filter(|id| reach.iter().any(|a| &a.id == *id))
            .cloned()
            .collect()
    }

    fn can_save(&self, cx: &App) -> bool {
        !self.busy && !self.name.read(cx).value().trim().is_empty() && self.ids.len() <= TEAM_MAX
    }

    /// Ticks or unticks a member (a new one joins at the end).
    fn set_member(&mut self, id: String, on: bool, cx: &mut Context<Self>) {
        self.ids = zorel_model::agents::toggle_member(&self.ids, &id, on);
        cx.notify();
    }

    /// The members in a new order (a drop or Alt+↑/↓); those out of reach keep their place at the end.
    fn reorder(&mut self, ids: Vec<String>, cx: &mut Context<Self>) {
        let rest: Vec<String> = self.ids.iter().filter(|id| !ids.contains(id)).cloned().collect();
        self.ids = ids.into_iter().chain(rest).collect();
        cx.notify();
    }

    /// Where a new team lives: a project (its agents and the global ones) or every project. Members out of reach leave.
    fn set_project(&mut self, project: Option<String>, cx: &mut Context<Self>) {
        self.project = project;
        let reach: Vec<String> = {
            let s = self.store.read(cx);
            zorel_model::agents::team_reach(&s.agents, self.project.as_deref())
                .into_iter()
                .map(|a| a.id.clone())
                .collect()
        };
        self.ids.retain(|id| reach.contains(id));
        cx.notify();
    }

    fn save(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_save(cx) {
            return;
        }
        let name = self.name.read(cx).value().trim().to_string();
        let agent_ids = self.members(cx);
        let (http, store) = (self.store.read(cx).http.clone(), self.store.clone());
        let (method, path, body) = match &self.team {
            Some(team) => (
                Method::Patch,
                format!("/api/teams/{}", team.id),
                json!({ "name": name, "agentIds": agent_ids }),
            ),
            None => (
                Method::Post,
                "/api/teams".to_string(),
                json!({ "projectId": self.project, "name": name, "agentIds": agent_ids }),
            ),
        };
        self.busy = true;
        self.error = None;
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let answer = request(http, method, path, body).await;
            let _ = this.update_in(cx, |this, window, cx| {
                this.busy = false;
                match answer {
                    Ok(_) => {
                        store.update(cx, |s, cx| s.load(cx));
                        window.close_dialog(cx);
                    }
                    Err(refused) => {
                        this.error = Some(
                            refused["message"]
                                .as_str()
                                .map_or_else(|| t!("teams.saveFailed").into_owned(), str::to_string),
                        );
                        cx.notify();
                    }
                }
            });
        })
        .detach();
    }
}

impl Render for TeamEditor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl TeamEditor {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let (reach, projects) = {
            let s = self.store.read(cx);
            let reach: Vec<(String, String, String, usize)> =
                zorel_model::agents::team_reach(&s.agents, self.project.as_deref())
                    .into_iter()
                    .map(|a| (a.id.clone(), a.name.clone(), a.title.clone(), s.tone(Some(&a.id))))
                    .collect();
            let projects: Vec<(String, String)> =
                s.projects.iter().map(|pr| (pr.id.clone(), pr.name.clone())).collect();
            (reach, projects)
        };
        let typed = self.name.read(cx).value().trim().to_string();
        let handle = (!typed.is_empty()).then(|| t!("teams.handle", handle = crew::handle_of(&typed)).into_owned());
        let name_field = drawer::field(
            t!("teams.name").into_owned(),
            handle,
            crate::ui::field::frame(Input::new(&self.name).appearance(false), p).into_any_element(),
            window,
        );
        // Where it lives: only a new team picks (an existing one stays where it is).
        let scope = (self.team.is_none() && !projects.is_empty()).then(|| {
            let mut options = vec![SelectOption {
                id: String::new(),
                label: t!("teams.global").into_owned().into(),
                mark: select::Mark::None,
                ..Default::default()
            }];
            options.extend(projects.iter().map(|(id, name)| SelectOption {
                id: id.clone(),
                label: name.clone().into(),
                mark: select::Mark::None,
                ..Default::default()
            }));
            let pick: select::OnPick = Rc::new({
                let view = view.clone();
                move |v, _, cx| {
                    let project = (!v.is_empty()).then(|| v.to_string());
                    let _ = view.update(cx, |this, cx| this.set_project(project, cx));
                }
            });
            drawer::field(
                t!("teams.scope").into_owned(),
                None,
                Select::new(
                    "team-scope",
                    t!("teams.scope").into_owned(),
                    options,
                    self.project.clone().unwrap_or_default(),
                    pick,
                )
                .filled()
                .into_any_element(),
                window,
            )
        });
        // Who is in it: a switch per agent that can join (its title under its name).
        let count = (!self.ids.is_empty()).then(|| format!("{}/{TEAM_MAX}", self.ids.len()));
        let members = if reach.is_empty() {
            settings::note(t!("teams.none").into_owned(), p)
        } else {
            let rows: Vec<AnyElement> = reach
                .iter()
                .map(|(id, name, title, tone)| {
                    let on = self.ids.contains(id);
                    let toggle: OnToggle = Rc::new({
                        let (view, id) = (view.clone(), id.clone());
                        move |on, _, cx| {
                            let id = id.clone();
                            let _ = view.update(cx, |this, cx| this.set_member(id, on, cx));
                        }
                    });
                    let control = switch::bare(
                        SharedString::from(format!("team-member-{id}-switch")),
                        name.clone(),
                        on,
                        toggle,
                        window,
                        cx,
                    )
                    .into_any_element();
                    settings::lead_row(
                        AgentFace::new(SharedString::from(format!("team-face-{id}")), *tone)
                            .size(crate::ui::face::FACE_S)
                            .into_any_element(),
                        name.clone(),
                        title.clone(),
                        control,
                        p,
                    )
                })
                .collect();
            settings::list(String::new(), rows, space::X3, p).into_any_element()
        };
        let members_field = drawer::field(t!("teams.members").into_owned(), count, members, window);
        // The order: the first answers when nobody clearly fits; drag a member's grip (or Alt+↑/↓) to move it.
        let chosen = self.members(cx);
        let order = (chosen.len() > 1).then(|| {
            let rows: Vec<SortRow> = chosen
                .iter()
                .enumerate()
                .map(|(i, id)| {
                    let (name, tone) = reach
                        .iter()
                        .find(|r| &r.0 == id)
                        .map_or_else(|| (String::new(), 0), |r| (r.1.clone(), r.3));
                    let row = div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .py(px(space::X1))
                        .child(
                            div()
                                .w(px(space::X4))
                                .type_size(Step::Body)
                                .text_color(p.text_dim)
                                .child(format!("{}", i + 1)),
                        )
                        .child(div().flex_1().min_w_0().truncate().child(name.clone()))
                        .into_any_element();
                    SortRow {
                        id: id.clone(),
                        label: name.into(),
                        mark: DragMark::Face(tone),
                        row,
                    }
                })
                .collect();
            let list = self.sort.list(
                "team-order",
                rows,
                0.,
                |this: &mut Self| &mut this.sort,
                Self::reorder,
                window,
                cx,
            );
            drawer::field(
                t!("teams.order").into_owned(),
                Some(t!("teams.orderHint").into_owned()),
                list.into_any_element(),
                window,
            )
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(name_field)
            .children(scope)
            .child(members_field)
            .children(order)
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
    }
}
