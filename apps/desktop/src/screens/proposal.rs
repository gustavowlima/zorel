// The Builder's pieces in its conversation (the web app's src/features/builder.tsx): the intro before the first message
// (its face, what to say, a few starting points) and its proposal as a card after its turn: each proposed agent's
// face, name, role and "proposed by the Builder", what it does, its model, access and how many permissions it has;
// Create (as proposed or as edited), Edit first (the model and what it may reach, in a drawer) and Discard. Pure
// drawing: the chat screen owns the state and passes what each button does. The drawer's reach is the shared
// permissions editor (screens/agent_page/powers.rs) when the chat passes one (`editor_with`).
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use crate::ui::Action;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    i18n::tn,
    net::types::{Agent, AgentPermissions, ProposedAgent, ProposedAgentAccess},
    screens::agent_page::Powers,
    theme,
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        layout, space,
    },
};

/// The starting points the intro offers (the web's).
const SUGGESTIONS: [&str; 4] = [
    "builder.suggest.review",
    "builder.suggest.triage",
    "builder.suggest.docs",
    "builder.suggest.team",
];

pub type Pick = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;
type OnIndex = Rc<dyn Fn(usize, &mut Window, &mut App) + 'static>;
type OnAccess = Rc<dyn Fn(usize, ProposedAgentAccess, &mut Window, &mut App) + 'static>;

/// Before the first message: the Builder (face, name), what to say, the starting points.
pub fn intro(builder: Option<&Agent>, tone: usize, pick: Pick, window: &Window) -> AnyElement {
    let p = theme::palette(window);
    let name = builder.map_or_else(|| t!("builder.title").into_owned(), |b| b.name.clone());
    div()
        .flex()
        .flex_col()
        .items_center()
        .gap(px(space::X5))
        .pt(px(space::X14))
        .text_center()
        .child(AgentFace::new("builder-intro-face", tone).size(crate::ui::face::FACE_XL))
        .child(
            div()
                .flex()
                .flex_col()
                .items_center()
                .gap(px(space::X1_5))
                .max_w(px(420.))
                .child(div().type_step(Step::Title).child(name))
                .child(
                    div()
                        .text_color(p.text_muted)
                        .child(t!("builder.introBody").into_owned()),
                ),
        )
        .child(
            div()
                .flex()
                .flex_wrap()
                .justify_center()
                .gap(px(space::X1_5))
                .children(SUGGESTIONS.iter().map(|key| {
                    let (text, pick) = (t!(*key).into_owned(), pick.clone());
                    Button::new(SharedString::from(format!("suggest-{key}")), text.clone())
                        .size(Size::Sm)
                        .round()
                        .on_click(move |_, window, cx| pick(text.clone(), window, cx))
                })),
        )
        .into_any_element()
}

/// What a proposed agent looks like once edited here (None: as proposed).
#[derive(Clone, Default)]
pub struct Edit {
    pub model: Option<crate::screens::model_picker::ModelChoice>,
    pub access: Option<ProposedAgentAccess>,
    /// What it may reach, as the permissions editor holds it (the contract's AgentPermissions, as JSON).
    pub permissions: Option<serde_json::Value>,
}

/// How many permissions a proposed agent's permissions amount to (a card's count; 0 when they don't parse).
fn powers_of(permissions: &serde_json::Value) -> usize {
    serde_json::from_value::<AgentPermissions>(permissions.clone()).map_or(0, |p| zorel_model::agents::powers_count(&p))
}

pub struct Card<'a> {
    pub drafts: &'a [ProposedAgent],
    pub edits: &'a [Edit],
    /// Hues for the proposed faces (after the existing agents', so they don't repeat).
    pub first_tone: usize,
    pub busy: bool,
    pub models: &'a [crate::net::types::ModelInfo],
    pub on_create: Action,
    pub on_discard: Action,
    pub on_edit: OnIndex,
}

const ACCESS: [(ProposedAgentAccess, &str); 3] = [
    (ProposedAgentAccess::Workspace, "access.workspace"),
    (ProposedAgentAccess::Ask, "access.ask"),
    (ProposedAgentAccess::Full, "access.full"),
];

fn access_key(a: ProposedAgentAccess) -> &'static str {
    ACCESS
        .iter()
        .find(|(x, _)| *x == a)
        .map_or("access.workspace", |(_, k)| k)
}

/// The proposal: one card per proposed agent, then Create · Edit first · Discard for all of them.
pub fn card(c: Card, window: &Window) -> AnyElement {
    let p = theme::palette(window);
    let team = c.drafts.len() > 1;
    let members: Vec<AnyElement> = c
        .drafts
        .iter()
        .enumerate()
        .map(|(i, d)| {
            let edit = c.edits.get(i).cloned().unwrap_or_default();
            let model = edit.model.as_ref().map_or(d.model.clone(), |m| m.model.clone());
            let access = edit.access.unwrap_or(d.access);
            let reach = match &edit.permissions {
                Some(p) => powers_of(p),
                None => zorel_model::agents::powers_count(&d.permissions),
            };
            let mut facts = format!(
                "{} · {}",
                crate::labels::model_name(&model, c.models),
                t!(access_key(access))
            );
            if reach > 0 {
                facts.push_str(" · ");
                facts.push_str(&tn("builder.powerCount", reach as i64));
            }
            let on_edit = c.on_edit.clone();
            layout::card(p)
                .p(px(space::X4))
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(
                            AgentFace::new(SharedString::from(format!("draft-face-{i}")), c.first_tone + i).size(36.),
                        )
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .flex_1()
                                .min_w_0()
                                .child(div().font_weight(FontWeight::MEDIUM).truncate().child(d.name.clone()))
                                .child(
                                    div()
                                        .type_size(Step::Small)
                                        .text_color(p.text_muted)
                                        .truncate()
                                        .child(format!("{} · {}", d.title, t!("builder.proposedBy"))),
                                ),
                        )
                        .child(
                            Button::icon_only(
                                SharedString::from(format!("draft-edit-{i}")),
                                IconName::Pencil,
                                t!("builder.editFirst").into_owned(),
                            )
                            .size(Size::Sm)
                            .on_click(move |_, window, cx| on_edit(i, window, cx)),
                        ),
                )
                .when(!d.description.is_empty(), |c| {
                    c.child(
                        div()
                            .text_color(p.text_secondary)
                            .line_clamp(3)
                            .child(d.description.clone()),
                    )
                })
                .child(div().type_size(Step::Body).text_color(p.text_muted).child(facts))
                .into_any_element()
        })
        .collect();
    let (create, discard) = (c.on_create.clone(), c.on_discard.clone());
    let create_label = if team {
        tn("builder.createAll", c.drafts.len() as i64)
    } else {
        t!(
            "builder.createNamed",
            name = c.drafts.first().map(|d| d.name.as_str()).unwrap_or_default()
        )
        .into_owned()
    };
    div()
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .when(team, |d| {
            d.child(
                div()
                    .text_color(p.text_muted)
                    .child(t!("builder.teamHint").into_owned()),
            )
        })
        .children(members)
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(
                    Button::new("proposal-create", create_label)
                        .variant(Variant::Primary)
                        .size(Size::Sm)
                        .disabled(c.busy)
                        .on_click(move |_, window, cx| create(window, cx)),
                )
                .child(
                    Button::new("proposal-discard", t!("builder.discard").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .disabled(c.busy)
                        .on_click(move |_, window, cx| discard(window, cx)),
                ),
        )
        .into_any_element()
}

/// After a proposal: what this conversation made, each a row that opens it (the hint says what to do there).
pub fn created(agents: &[(Agent, usize)], open: Pick, window: &Window) -> AnyElement {
    let p = theme::palette(window);
    let rows = agents.iter().map(|(a, tone)| {
        let (id, open) = (a.id.clone(), open.clone());
        crate::ui::nav::NavRow::new(SharedString::from(format!("made-{}", a.id)), a.name.clone())
            .leading(
                AgentFace::new(SharedString::from(format!("made-face-{}", a.id)), *tone).size(crate::ui::face::FACE_M),
            )
            .detail(
                if a.title.is_empty() {
                    a.model.clone()
                } else {
                    a.title.clone()
                },
                None,
            )
            .emphasis(true)
            .on_click(move |_, window, cx| open(id.clone(), window, cx))
    });
    layout::section(
        p,
        t!("builder.created").into_owned(),
        None,
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("builder.createdHint").into_owned()),
            )
            .child(layout::rows(p).children(rows)),
    )
    .into_any_element()
}

/// While the agents are being made.
pub fn creating(window: &Window) -> AnyElement {
    let p = theme::palette(window);
    div()
        .type_size(Step::Body)
        .text_color(p.text_muted)
        .child(t!("builder.creating").into_owned())
        .into_any_element()
}

/// The setup drawer for one proposed agent: who it is (its profile as the Builder wrote it), its AI (the model) and
/// how far it may act without asking (access, each level with what it means). What's changed here is what Create
/// makes.
pub struct Editor<'a> {
    pub index: usize,
    pub draft: &'a ProposedAgent,
    pub edit: Edit,
    pub tone: usize,
    pub picker: AnyElement,
    pub on_access: OnAccess,
    pub on_close: Action,
}

/// The drawer's reach, when the chat gives one: the proposed agent's permissions editor (its access, web, browser and
/// connectors), which replaces the access choices.
pub struct Reach(pub Entity<Powers>);

pub fn editor(e: Editor, window: &mut Window, cx: &mut App) -> AnyElement {
    editor_with(e, None, window, cx)
}

pub fn editor_with(e: Editor, reach: Option<Reach>, window: &mut Window, cx: &mut App) -> AnyElement {
    use crate::ui::drawer::{self, Drawer};
    let p = theme::palette(window);
    let d = e.draft;
    let i = e.index;
    let access = e.edit.access.unwrap_or(d.access);
    let selected = ACCESS.iter().position(|(x, _)| *x == access).unwrap_or(0);
    let on_access = e.on_access.clone();
    let pick: drawer::OnPick = Rc::new(move |ix, window, cx| on_access(i, ACCESS[ix].0, window, cx));
    let access_options: Vec<(String, String)> = ACCESS
        .iter()
        .map(|(_, key)| (t!(*key).into_owned(), t!(format!("{key}Hint")).into_owned()))
        .collect();
    let text = |s: &str| {
        div()
            .text_color(p.text_secondary)
            .child(s.to_string())
            .into_any_element()
    };
    let mut profile = vec![drawer::field(
        t!("agents.title").into_owned(),
        None,
        text(&d.title),
        window,
    )];
    if !d.description.is_empty() {
        profile.push(drawer::field(
            t!("builder.details", name = d.name).into_owned(),
            None,
            text(&d.description),
            window,
        ));
    }
    if !d.reason.is_empty() {
        profile.push(drawer::field(
            t!("builder.why").into_owned(),
            None,
            text(&d.reason),
            window,
        ));
    }
    if !d.instructions.is_empty() {
        profile.push(drawer::field(
            t!("builder.seeInstructions").into_owned(),
            None,
            div()
                .px(px(space::X3))
                .py(px(space::X2_5))
                .rounded(px(crate::theme::tokens::RADIUS_CONTROL))
                .bg(p.bg_code)
                .type_size(Step::Body)
                .text_color(p.text_secondary)
                .child(d.instructions.clone())
                .into_any_element(),
            window,
        ));
    }
    let close = e.on_close.clone();
    Drawer {
        id: SharedString::from(format!("draft-drawer-{i}")),
        mark: Some(
            AgentFace::new(SharedString::from(format!("draft-drawer-face-{i}")), e.tone)
                .size(36.)
                .into_any_element(),
        ),
        title: d.name.clone(),
        subtitle: Some(t!("builder.proposedBy").into_owned()),
        sections: vec![
            drawer::section(t!("builder.details", name = d.name).into_owned(), None, profile, window),
            drawer::section(
                t!("builder.model").into_owned(),
                None,
                vec![div().flex().child(e.picker).into_any_element()],
                window,
            ),
            match reach {
                Some(reach) => drawer::section(
                    t!("agent.tabs.tools").into_owned(),
                    None,
                    vec![crate::screens::agent_page::powers::view(&reach.0, window, cx)],
                    window,
                ),
                None => drawer::section(
                    t!("access.title").into_owned(),
                    None,
                    vec![drawer::choices(
                        &format!("draft-access-{i}"),
                        access_options,
                        selected,
                        pick,
                        window,
                        cx,
                    )],
                    window,
                ),
            },
        ],
        actions: vec![
            Button::new(
                SharedString::from(format!("draft-done-{i}")),
                t!("builder.done").into_owned(),
            )
            .variant(Variant::Primary)
            .size(Size::Sm)
            .on_click(move |_, window, cx| close(window, cx))
            .into_any_element(),
        ],
        close_label: t!("common.close").into_owned(),
        on_close: e.on_close,
    }
    .render(window)
}
