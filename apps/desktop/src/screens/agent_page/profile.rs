// Agent page › Profile: who it is (name, title, description, its colour, the teams it belongs to), its model and backup
// models, its token limits and its colour (applied at once), and its instructions. The fields are a draft that Save (in the head) saves; a new agent
// has no limits yet, and its Create makes it.
use super::*;
use crate::net::types::AgentTeam;
use crate::ui::switch;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

impl AgentPage {
    pub(super) fn field(label: String, hint: Option<String>, control: AnyElement, p: &tokens::Palette) -> Div {
        div()
            .flex()
            .flex_col()
            .gap(px(space::X0_5))
            .child(crate::ui::field::label(label, p))
            .child(control)
            .when_some(hint, |d, h| {
                d.child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(h))
            })
    }

    pub(super) fn limit_select(&self, a: &Agent, field: &'static str, steps: &[f64], current: Option<f64>) -> Select {
        let mut values: Vec<Option<f64>> = std::iter::once(None).chain(steps.iter().copied().map(Some)).collect();
        if let Some(c) = current.filter(|c| !steps.contains(c)) {
            values.push(Some(c));
        }
        let options = values
            .iter()
            .map(|v| SelectOption {
                id: v.map(|n| (n as i64).to_string()).unwrap_or_default(),
                label: match v {
                    None => t!("agent.noLimit").into_owned().into(),
                    Some(n) => t!("agent.tokens", n = format::compact(*n)).into_owned().into(),
                },
                mark: select::Mark::None,
                ..Default::default()
            })
            .collect();
        let (store, id) = (self.store.clone(), a.id.clone());
        let pick: select::OnPick = Rc::new(move |v, _, cx| {
            let value: Value = v.parse::<i64>().map(Value::from).unwrap_or(Value::Null);
            let (path, body) = (format!("/api/agents/{id}"), json!({ field: value }));
            store.update(cx, |s, cx| {
                s.write(crate::state::store::Method::Patch, path, body, cx).detach()
            });
        });
        Select::new(
            SharedString::from(format!("agent-{field}")),
            field,
            options,
            current.map(|n| (n as i64).to_string()).unwrap_or_default(),
            pick,
        )
        .filled()
    }

    /// A saved agent's colour (ui/color_pick), saved at once: its face, chips, mentions and series follow it. The
    /// prototype's row: its title and hint on the left, the swatches on the right.
    fn color_field(&self, a: &Agent, p: &tokens::Palette, cx: &App) -> AnyElement {
        let chosen = zorel_model::hue::Hue::of_tone(self.store.read(cx).tone(Some(&a.id)));
        let (store, id) = (self.store.clone(), a.id.clone());
        let pick: crate::ui::color_pick::OnPick = Rc::new(move |hue, _, cx| {
            let (path, body) = (format!("/api/agents/{id}"), json!({ "color": hue.key() }));
            store.update(cx, |s, cx| {
                s.write(crate::state::store::Method::Patch, path, body, cx).detach()
            });
        });
        let name = t!("agent.color").into_owned();
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X4))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .min_w_0()
                    .child(
                        div()
                            .type_size(TypeScale::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(name.clone()),
                    )
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .child(t!("agent.colorHint").into_owned()),
                    ),
            )
            .child(div().flex_none().child(crate::ui::color_pick::ColorPick::new(
                SharedString::from(format!("agent-color-{}", a.id)),
                name,
                chosen,
                pick,
            )))
            .into_any_element()
    }

    /// The teams an agent can belong to: a global agent any team, a project's agent that project's teams.
    fn teams_here(&self, home: Option<&str>, cx: &App) -> Vec<AgentTeam> {
        self.store
            .read(cx)
            .teams
            .iter()
            .filter(|t| home.is_none() || t.project_id.is_none() || t.project_id.as_deref() == home)
            .cloned()
            .collect()
    }

    /// One team ticked or unticked on the draft (saved with Save).
    fn set_team(&mut self, team: String, on: bool, cx: &mut Context<Self>) {
        let current = self.draft(cx).teams;
        self.teams = Some(zorel_model::agents::toggle_member(&current, &team, on));
        self.keep(cx);
        cx.notify();
    }

    pub(super) fn profile(&mut self, a: Option<&Agent>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        // Zorel: its model, account and effort only (the model field holds all three).
        if a.is_some_and(crate::state::crew::is_zorel) {
            let model = row(
                t!("agent.model").into_owned(),
                t!("agent.modelHint").into_owned(),
                self.model.clone().into_any_element(),
                p,
            );
            return div()
                .child(list(t!("agent.brain").into_owned(), vec![model], space::X3, p))
                .into_any_element();
        }
        let home = a.and_then(|a| a.project_id.clone()).or_else(|| self.project.clone());
        let teams = self.teams_here(home.as_deref(), cx);
        let picked = self.draft(cx).teams;
        let view = cx.entity().downgrade();
        let team_rows: Vec<AnyElement> = teams
            .iter()
            .map(|team| {
                let on = picked.contains(&team.id);
                let toggle: switch::OnToggle = Rc::new({
                    let (view, id) = (view.clone(), team.id.clone());
                    move |on, _, cx| {
                        let id = id.clone();
                        let _ = view.update(cx, |this, cx| this.set_team(id, on, cx));
                    }
                });
                let control = switch::bare(
                    SharedString::from(format!("agent-team-{}", team.id)),
                    team.name.clone(),
                    on,
                    toggle,
                    window,
                    cx,
                );
                row(team.name.clone(), format!("@{}", team.handle), control, p)
            })
            .collect();
        let saved = (a.is_some() && !self.changed(cx)).then(|| {
            super::status_pill(
                IconName::Check,
                t!("agent.saved").into_owned(),
                p.success,
                p.success_soft,
            )
            .into_any_element()
        });
        let who = div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .px(px(space::X6))
            .py(px(space::X5))
            .rounded(px(tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .child(
                div()
                    .grid()
                    .grid_cols(2)
                    .gap(px(space::X4))
                    .child(Self::field(
                        t!("agent.name").into_owned(),
                        None,
                        crate::ui::field::frame(Input::new(&self.name).appearance(false), p).into_any_element(),
                        p,
                    ))
                    .child(Self::field(
                        t!("agent.role").into_owned(),
                        Some(t!("agent.titleHint").into_owned()),
                        crate::ui::field::frame(Input::new(&self.title).appearance(false), p).into_any_element(),
                        p,
                    )),
            )
            .child(Self::field(
                t!("agent.description").into_owned(),
                Some(t!("agent.descriptionHint").into_owned()),
                crate::ui::field::area(Textarea::new(&self.description), p)
                    .min_h(px(space::X14))
                    .into_any_element(),
                p,
            ))
            .when_some(a, |d, a| {
                d.child(div().h(px(layout::HAIRLINE)).bg(crate::screens::settings::divider(p)))
                    .child(self.color_field(a, p, cx))
            })
            .when(!team_rows.is_empty(), |d| {
                d.child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X2))
                        .child(
                            div()
                                .type_size(TypeScale::Body)
                                .font_weight(FontWeight::MEDIUM)
                                .child(t!("teams.pick").into_owned()),
                        )
                        .child(list(String::new(), team_rows, space::X3, p))
                        .child(
                            div()
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child(t!("teams.pickHint").into_owned()),
                        ),
                )
            });
        // The model, its backup models (in order), and the token limits of a saved agent: rows of one card, each a
        // setting with its control on the right, the text 24px in as the prototype has it.
        let setting = |title: String, hint: String, control: AnyElement| {
            crate::screens::settings::row_in(None, title, hint, control, space::X5, p.text_muted)
        };
        let mut brain = vec![
            setting(
                t!("agent.model").into_owned(),
                t!("agent.modelHint").into_owned(),
                self.model.clone().into_any_element(),
            ),
            div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .px(px(space::X5))
                .py(px(space::X3))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X0_5))
                        .child(
                            div()
                                .font_weight(FontWeight::MEDIUM)
                                .child(t!("failover.title").into_owned()),
                        )
                        .child(
                            div()
                                .max_w(px(crate::ui::layout::PAGE_W))
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child(t!("failover.intro").into_owned()),
                        ),
                )
                .child(self.failover.clone())
                .into_any_element(),
        ];
        if let Some(a) = a {
            brain.push(setting(
                t!("agent.monthlyLimit").into_owned(),
                t!("agent.monthlyLimitHint").into_owned(),
                self.limit_select(a, "monthlyTokens", &MONTHLY, a.monthly_tokens)
                    .into_any_element(),
            ));
            brain.push(setting(
                t!("agent.replyLimit").into_owned(),
                t!("agent.replyLimitHint").into_owned(),
                self.limit_select(a, "replyTokens", &PER_REPLY, a.reply_tokens)
                    .into_any_element(),
            ));
        }
        let instructions = div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(crate::ui::layout::heading(p, t!("agent.instructions").into_owned()))
            .child(
                div()
                    .type_size(TypeScale::Body)
                    .text_color(p.text_muted)
                    .child(t!("agent.roleHint").into_owned()),
            )
            .child(crate::ui::field::area(Textarea::new(&self.instructions), p));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(layout::section(p, t!("agent.identity").into_owned(), saved, who))
            .child(layout::section(
                p,
                t!("agent.brain").into_owned(),
                None,
                super::rows_card(brain, p),
            ))
            .child(instructions)
            .into_any_element()
    }
}
