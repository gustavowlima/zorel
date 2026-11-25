// Used by (the web app's src/features/used-by.tsx): which agents see a skill. The badge a list row shows ("All agents",
// "No agent", "Only X", "X +N" with every name on hover) and the editor's field: everyone, or a pick of agents (ticked
// ones first, as they were when the field opened). A removed or archived agent stays listed, so it can be unticked; the
// engine refuses it. The skill editors (Settings › Skills, Knowledge) keep one `UsedBy` and send `value()` when `valid()`.
use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::net::types::Agent;
use crate::screens::settings;
use crate::state::store::Store;
use crate::ui::face::AgentFace;
use crate::ui::segmented::{OnPick, Segmented};
use crate::ui::switch::{self, OnToggle};
use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{field, space};
use crate::{theme, theme::tokens};
use zorel_model::agents::{UsedBy as Reach, gone, used_by};

/// Past this many agents the picker gets a search field (the web's SEARCH_FROM).
const SEARCH_FROM: usize = 8;

/// The badge a list row shows for a skill's agents.
pub fn badge(
    id: impl Into<SharedString>,
    ids: &[String],
    store: &Entity<Store>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let (text, danger, names) = {
        let s = store.read(cx);
        match used_by(ids, &s.agents) {
            Reach::All => (t!("usedBy.all").into_owned(), false, String::new()),
            Reach::None => (t!("usedBy.none").into_owned(), true, String::new()),
            Reach::Some(names) => {
                let text = match names.as_slice() {
                    [one] => t!("usedBy.only", name = one.clone()).into_owned(),
                    [first, rest @ ..] => t!("usedBy.some", name = first.clone(), count = rest.len()).into_owned(),
                    [] => String::new(),
                };
                (text, false, names.join(", "))
            }
        }
    };
    let id = id.into();
    div()
        .id(id)
        .aria_description(names)
        .flex_none()
        .flex()
        .items_center()
        .h(px(tokens::CONTROL_H_XS))
        .px(px(space::X2))
        .rounded_full()
        .bg(p.bg_control)
        .type_size(Step::Small)
        .text_color(if danger { p.danger } else { p.text_muted })
        .child(text)
        .into_any_element()
}

/// The field's state: the mode, the ticked agents (in the order set), and the search while the list is long.
pub struct UsedBy {
    store: Entity<Store>,
    all: bool,
    ids: Vec<String>,
    /// The agents ticked when the field opened: they stay on top, so rows don't jump while ticking.
    first: Vec<String>,
    /// What the skill had (a change is what differs from it).
    initial: Vec<String>,
    search: Option<Entity<InputState>>,
    _subs: Vec<Subscription>,
}

impl UsedBy {
    pub fn new(store: Entity<Store>, initial: Vec<String>, cx: &mut Context<Self>) -> Self {
        let subs = vec![cx.observe(&store, |_, _, cx| cx.notify())];
        Self {
            store,
            all: initial.is_empty(),
            ids: initial.clone(),
            first: initial.clone(),
            initial,
            search: None,
            _subs: subs,
        }
    }

    /// What the skill is saved with: nobody (everyone) or these agents.
    pub fn value(&self) -> Vec<String> {
        if self.all { Vec::new() } else { self.ids.clone() }
    }

    /// Whether it can be saved: everyone, or a pick with agents in it, none removed or archived.
    pub fn valid(&self, cx: &App) -> bool {
        if self.all {
            return true;
        }
        let agents = &self.store.read(cx).agents;
        !self.ids.is_empty() && gone(&self.ids, agents).is_empty()
    }

    /// Whether the value differs from what the skill had.
    pub fn changed(&self) -> bool {
        let mut now = self.value();
        let mut was = self.initial.clone();
        now.sort();
        was.sort();
        now != was
    }

    fn set_all(&mut self, all: bool, cx: &mut Context<Self>) {
        self.all = all;
        cx.notify();
    }

    fn toggle(&mut self, id: String, on: bool, cx: &mut Context<Self>) {
        self.ids = zorel_model::agents::toggle_member(&self.ids, &id, on);
        cx.notify();
    }
}

impl Render for UsedBy {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl UsedBy {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let search = self
            .search
            .get_or_insert_with(|| {
                let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("usedBy.search").into_owned()));
                cx.subscribe(&input, |_, _, _: &InputEvent, cx| cx.notify()).detach();
                input
            })
            .clone();
        let query = search.read(cx).value().trim().to_lowercase();
        // Teammates, then the picked ones that are no longer (their name is still known when the store has it).
        let (rows, problem) = {
            let s = self.store.read(cx);
            let team: Vec<Agent> = s
                .agents
                .iter()
                .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
                .cloned()
                .collect();
            let removed = gone(&self.ids, &s.agents);
            let mut rows: Vec<(String, Option<Agent>, usize)> = team
                .iter()
                .map(|a| (a.id.clone(), Some(a.clone()), s.tone(Some(&a.id))))
                .chain(removed.iter().map(|id| {
                    let agent = s.agent(id).cloned();
                    (id.clone(), agent, 0)
                }))
                .collect();
            rows.sort_by_key(|(id, _, _)| usize::from(!self.first.contains(id)));
            let gone_any = !removed.is_empty();
            let problem = if gone_any {
                Some(t!("usedBy.goneHint").into_owned())
            } else if !self.all && self.ids.is_empty() {
                Some(t!("usedBy.pickOne").into_owned())
            } else {
                None
            };
            (rows, problem)
        };
        let mode = Segmented::new(
            "used-by-mode",
            t!("usedBy.title").into_owned(),
            vec![
                t!("usedBy.allAgents").into_owned().into(),
                t!("usedBy.choose").into_owned().into(),
            ],
            usize::from(!self.all),
            {
                let view = view.clone();
                let pick: OnPick = std::rc::Rc::new(move |i, _, cx| {
                    let _ = view.update(cx, |this, cx| this.set_all(i == 0, cx));
                });
                pick
            },
        );
        let picker = (!self.all).then(|| {
            let shown: Vec<AnyElement> = rows
                .iter()
                .filter(|(id, agent, _)| {
                    let name = agent.as_ref().map(|a| a.name.to_lowercase()).unwrap_or_default();
                    self.ids.contains(id) || query.is_empty() || name.contains(&query)
                })
                .map(|(id, agent, tone)| {
                    let on = self.ids.contains(id);
                    let toggle: OnToggle = std::rc::Rc::new({
                        let (view, id) = (view.clone(), id.clone());
                        move |on, _, cx| {
                            let id = id.clone();
                            let _ = view.update(cx, |this, cx| this.toggle(id, on, cx));
                        }
                    });
                    let switch_control = switch::bare(
                        SharedString::from(format!("used-by-{id}")),
                        agent
                            .as_ref()
                            .map_or_else(|| t!("usedBy.removedAgent").into_owned(), |a| a.name.clone()),
                        on,
                        toggle,
                        window,
                        cx,
                    );
                    let (title, hint) = match agent {
                        Some(a) if a.archived_at.is_some() => (a.name.clone(), t!("usedBy.archived").into_owned()),
                        Some(a) => (a.name.clone(), a.title.clone()),
                        None => (
                            t!("usedBy.removedAgent").into_owned(),
                            t!("usedBy.removed").into_owned(),
                        ),
                    };
                    let lead = match agent {
                        Some(_) => AgentFace::new(SharedString::from(format!("used-by-face-{id}")), *tone)
                            .size(crate::ui::face::FACE_S)
                            .into_any_element(),
                        None => div().size(px(crate::ui::face::FACE_S)).into_any_element(),
                    };
                    settings::lead_row(lead, title, hint, switch_control, p)
                })
                .collect();
            let list = settings::list(String::new(), shown, space::X3, p);
            let none = !query.is_empty()
                && rows
                    .iter()
                    .all(|(_, agent, _)| !agent.as_ref().is_some_and(|a| a.name.to_lowercase().contains(&query)));
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .when(rows.len() > SEARCH_FROM, |d| {
                    d.child(field::search_sm(Input::new(&search).appearance(false), p))
                })
                .child(list)
                .when(none, |d| {
                    d.child(
                        div()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("usedBy.noMatch").into_owned()),
                    )
                })
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2_5))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(p.text)
                            .child(t!("usedBy.title").into_owned()),
                    )
                    .child(
                        div()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("usedBy.hint").into_owned()),
                    ),
            )
            .child(mode)
            .children(picker)
            .when_some(problem, |d, text| {
                d.child(
                    div()
                        .type_size(Step::Body)
                        .text_color(if self.ids.is_empty() { p.text_muted } else { p.danger })
                        .child(text),
                )
            })
    }
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: `use super::*` brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use core::prelude::v1::test;
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use super::*;
    use crate::screens::agents::testing::store;

    fn agent(id: &str, name: &str, archived: bool) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] },
            "archivedAt": if archived { json!(1) } else { json!(null) },
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    fn a_skill_is_saved_only_with_live_agents(cx: &mut TestAppContext) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas", false), agent("a2", "Nova", true)];
        });
        // Nova is archived: the engine refuses her, so the pick can't be saved until she is unticked.
        let used = cx.update(|cx| cx.new(|cx| UsedBy::new(store.clone(), vec!["a1".into(), "a2".into()], cx)));
        assert!(!used.read_with(cx, |u, app| u.valid(app)));
        used.update(cx, |u, cx| u.toggle("a2".into(), false, cx));
        assert!(used.read_with(cx, |u, app| u.valid(app)));
        assert_eq!(used.read_with(cx, |u, _| u.value()), ["a1"]);
        assert!(used.read_with(cx, |u, _| u.changed()));
        // Everyone is a valid value with nothing picked.
        let everyone = cx.update(|cx| cx.new(|cx| UsedBy::new(store.clone(), Vec::new(), cx)));
        assert!(everyone.read_with(cx, |u, app| u.valid(app)));
        assert!(everyone.read_with(cx, |u, _| u.value().is_empty()));
    }

    // A skill is saved for everyone or for a pick of live agents: a removed or archived one must be unticked first.
    #[gpui_kit::test]
    async fn a_skill_is_saved_for_everyone_or_for_live_agents_only(cx: &mut TestAppContext) {
        a_skill_is_saved_only_with_live_agents(cx);
    }
}
