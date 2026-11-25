// Novo canal (spec 030, the Doop frames "Novo canal"): a name, a project, and who takes part. On a team server the
// person chooses Só eu (private) or Adicionar membros (shared, a checked list of the team's people); on this computer a
// channel is private and a note says how to get shared ones. Agentes suggests who answers (the project's crew, or the
// agent used last) and may be cleared: a channel with no agent exists but can't be sent to until one is added. Creating
// asks the engine for the chat, names it, and opens it. The engine decides who may see it: it ignores people on a private chat.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{
    assets::IconName,
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::json;
use zorel_model::{crew, search, types::Chat};

use crate::{
    runtime,
    state::store::{Store, StoreData},
    theme::{self, tokens},
    ui::{
        button::{Button, Variant},
        dialog, field,
        icon::{self, icon},
        person,
        select::{OnPick, Select, SelectOption},
        space,
        type_scale::{Step, TypeStep},
    },
};

/// The tallest a checked list (agents, people) grows before it scrolls.
const PEOPLE_LIST_H: f32 = 220.;

/// Opens a chat by its id once it exists.
pub type Opened = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

#[derive(Default)]
struct Form {
    project: Option<String>,
    shared: bool,
    picked: Vec<String>,
    /// The agents the person picked; None until they touch the list (the suggestion stands).
    agents: Option<Vec<String>>,
    busy: bool,
    problem: Option<String>,
}

/// The agents suggested for a new channel: the project's crew, or the agent used last outside a project.
fn suggested(store: &StoreData, project: Option<&str>) -> Vec<String> {
    let mut ids: Vec<String> = match project.and_then(|id| store.projects.iter().find(|p| p.id == id)) {
        Some(p) => crew::project_crew(&p.id, &p.agent_ids, &store.agents, &store.teams),
        None => {
            let callable: Vec<&str> = crew::callable(&store.agents, None)
                .iter()
                .map(|a| a.id.as_str())
                .collect();
            let chats: Vec<&Chat> = store.chats.chats.iter().collect();
            crew::default_answer(None, &chats, &callable).into_iter().collect()
        }
    };
    ids.truncate(crew::CHAT_MEMBERS_MAX);
    ids
}

/// The agents the channel starts with: the person's pick, else the suggestion.
fn chosen(form: &Form, store: &StoreData) -> Vec<String> {
    form.agents
        .clone()
        .unwrap_or_else(|| suggested(store, form.project.as_deref()))
}

/// The model the chat takes: its lead's, or with no agent any usable agent's (the engine needs one; adding an agent
/// later gives the chat its lead's). None only when there is no agent at all.
fn model_for(store: &StoreData, agents: &[String], project: Option<&str>) -> Option<String> {
    agents
        .first()
        .and_then(|id| store.agent(id))
        .or_else(|| crew::callable(&store.agents, project).into_iter().next())
        .map(|a| a.model.clone())
}

/// The body of POST /api/chats for the form: people only for a shared channel with someone ticked.
fn create_body(
    agents: &[String],
    model: &str,
    project: Option<&str>,
    shared: bool,
    picked: &[String],
) -> serde_json::Value {
    let mut body = json!({ "projectId": project, "model": model, "agentIds": agents });
    if shared && !picked.is_empty() {
        body["people"] = json!(picked);
    }
    body
}

pub fn open(store: Entity<Store>, project: Option<String>, opened: Opened, window: &mut Window, cx: &mut App) {
    let team = store.read(cx).http.credential.is_team();
    store.update(cx, |s, cx| {
        if team {
            s.load_people(cx);
        }
    });
    let form = Rc::new(RefCell::new(Form {
        project,
        ..Form::default()
    }));
    let name = cx.new(|cx| InputState::new(window, cx));
    let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("channel.searchPeople").into_owned()));
    window
        .subscribe(&query, cx, |_, e: &InputEvent, window, _| {
            if let InputEvent::Change = e {
                window.refresh()
            }
        })
        .detach();
    let submit: crate::ui::Action = {
        let (form, store, name, opened) = (form.clone(), store.clone(), name.clone(), opened);
        Rc::new(move |window, cx| {
            create(
                &form,
                &store,
                name.read(cx).value().trim().to_string(),
                &opened,
                window,
                cx,
            )
        })
    };
    {
        let submit = submit.clone();
        window
            .subscribe(&name, cx, move |_, e: &InputEvent, window, cx| {
                if let InputEvent::PressEnter { .. } = e {
                    submit(window, cx)
                }
            })
            .detach();
    }
    let focus = std::cell::Cell::new(true);
    window.open_dialog(cx, move |dialog, window, cx| {
        if focus.replace(false) {
            name.focus_handle(cx).focus(window, cx);
        }
        let p = theme::palette(window);
        let s = form.borrow();
        let st = store.read(cx);
        let hint = if s.project.is_some() {
            "channel.projectHint"
        } else {
            "channel.noProjectHint"
        };
        let mut options = vec![SelectOption {
            id: String::new(),
            label: t!("channel.projectNone").into_owned().into(),
            ..Default::default()
        }];
        options.extend(st.projects.iter().map(|pr| SelectOption {
            id: pr.id.clone(),
            label: pr.name.clone().into(),
            ..Default::default()
        }));
        let pick_project: OnPick = {
            let form = form.clone();
            Rc::new(move |id, window, _| {
                let mut f = form.borrow_mut();
                f.project = (!id.is_empty()).then(|| id.to_string());
                f.agents = None; // another place, another suggestion
                window.refresh();
            })
        };
        let labeled = |text: String, control: AnyElement| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(field::label(text, p))
                .child(control)
        };
        let mut body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(labeled(
                t!("channel.name").into_owned(),
                dialog::field(window, Input::new(&name).appearance(false)).into_any_element(),
            ))
            .child(labeled(
                t!("channel.project").into_owned(),
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(
                        Select::new(
                            "channel-project",
                            t!("channel.project").into_owned(),
                            options,
                            s.project.clone().unwrap_or_default(),
                            pick_project,
                        )
                        .filled(),
                    )
                    .child(field::hint(t!(hint).into_owned(), p))
                    .into_any_element(),
            ))
            .child(agents_section(&form, &s, st, p));
        if team {
            body = body.child(who_section(&form, &s, st, &query, p, cx));
        } else {
            body = body.child(
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X3))
                    .p(px(space::X3))
                    .rounded(px(tokens::RADIUS_CARD))
                    .bg(p.bg_surface)
                    .border_1()
                    .border_color(p.border)
                    .type_size(Step::Body)
                    .text_color(p.text_secondary)
                    .child(icon(IconName::Lock, icon::SM).text_color(p.text_muted))
                    .child(div().flex_1().min_w_0().child(t!("channel.localNote").into_owned())),
            );
        }
        let ready = model_for(st, &chosen(&s, st), s.project.as_deref()).is_some();
        body = body.when(!ready, |b| b.child(field::hint(t!("channel.noAgent").into_owned(), p)));
        body = body.when_some(s.problem.clone(), |b, text| {
            b.child(div().type_size(Step::Small).text_color(p.danger).child(text))
        });
        let (busy, submit) = (s.busy, submit.clone());
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!("channel.new").into_owned(),
                description: None,
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("channel-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("channel-create", t!("channel.create").into_owned())
                        .variant(Variant::Primary)
                        .disabled(busy || !ready)
                        .on_click(move |_, window, cx| submit(window, cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

/// A boxed, scrolling list of check rows (agents, people).
fn checked_list(id: &'static str, rows: Vec<AnyElement>, p: &theme::tokens::Palette) -> Stateful<Div> {
    div()
        .id(id)
        .max_h(px(PEOPLE_LIST_H))
        .overflow_y_scroll()
        .p(px(space::X1))
        .rounded(px(tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(p.border)
        .children(rows)
}

/// "Agentes": a checked list of the agents usable here, the suggestion ticked until the person changes it.
fn agents_section(form: &Rc<RefCell<Form>>, s: &Form, store: &StoreData, p: &theme::tokens::Palette) -> Div {
    let on_now = chosen(s, store);
    let rows: Vec<AnyElement> = crew::callable(&store.agents, s.project.as_deref())
        .into_iter()
        .map(|a| {
            let on = on_now.contains(&a.id);
            let (form, id, start) = (form.clone(), a.id.clone(), on_now.clone());
            person::pick_row(
                p,
                SharedString::from(format!("channel-agent-{}", a.id)),
                &a.name,
                None,
                on,
            )
            .on_click(move |_, window, _| {
                let mut f = form.borrow_mut();
                let list = f.agents.get_or_insert_with(|| start.clone());
                match list.iter().position(|x| *x == id) {
                    Some(at) => {
                        list.remove(at);
                    }
                    None if list.len() < crew::CHAT_MEMBERS_MAX => list.push(id.clone()),
                    None => {}
                }
                window.refresh();
            })
            .into_any_element()
        })
        .collect();
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .child(field::label(t!("channel.agents").into_owned(), p))
                .child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(t!("channel.chosen", count = on_now.len()).into_owned()),
                ),
        )
        .when(!rows.is_empty(), |d| d.child(checked_list("channel-agents", rows, p)))
        .child(field::hint(t!("channel.agentsLater").into_owned(), p))
}

/// "Quem participa?": the two choices, and for Adicionar membros the team's people to check.
fn who_section(
    form: &Rc<RefCell<Form>>,
    s: &Form,
    store: &StoreData,
    query: &Entity<InputState>,
    p: &theme::tokens::Palette,
    cx: &App,
) -> Div {
    let choice = |shared: bool, title: String, hint: String| {
        let on = s.shared == shared;
        let form = form.clone();
        div()
            .id(SharedString::from(format!("channel-who-{shared}")))
            .role(Role::RadioButton)
            .aria_toggled(if on { Toggled::True } else { Toggled::False })
            .flex_1()
            .flex()
            .flex_col()
            .gap(px(space::X1))
            .p(px(space::X3))
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(if on { p.accent_line } else { p.border })
            .bg(if on { p.accent_faint } else { p.bg_surface })
            .cursor_pointer()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex()
                            .flex_none()
                            .items_center()
                            .justify_center()
                            .size(px(space::X4))
                            .rounded_full()
                            .border_1()
                            .border_color(if on { p.accent } else { p.border_strong })
                            .when(on, |d| d.child(div().size(px(space::X2)).rounded_full().bg(p.accent))),
                    )
                    .child(div().type_size(Step::Body).font_weight(FontWeight::MEDIUM).child(title)),
            )
            .child(div().type_size(Step::Small).text_color(p.text_muted).child(hint))
            .on_click(move |_, window, _| {
                form.borrow_mut().shared = shared;
                window.refresh();
            })
    };
    let mut section = div()
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .child(field::label(t!("channel.who").into_owned(), p))
        .child(
            div()
                .flex()
                .gap(px(space::X3))
                .child(choice(
                    false,
                    t!("channel.onlyMe").into_owned(),
                    t!("channel.onlyMeHint").into_owned(),
                ))
                .child(choice(
                    true,
                    t!("channel.addMembers").into_owned(),
                    t!("channel.addMembersHint").into_owned(),
                )),
        );
    if !s.shared {
        return section;
    }
    let q = query.read(cx).value().to_string();
    let others: Vec<_> = store
        .people
        .iter()
        .filter(|pe| Some(&pe.id) != store.me.as_ref())
        .filter(|pe| search::hit(&pe.name, &[] as &[&str], &q).is_some())
        .collect();
    let rows: Vec<AnyElement> = others
        .iter()
        .map(|pe| {
            let on = s.picked.contains(&pe.id);
            let (form, id) = (form.clone(), pe.id.clone());
            person::pick_row(
                p,
                SharedString::from(format!("channel-person-{}", pe.id)),
                &pe.name,
                None,
                on,
            )
            .on_click(move |_, window, _| {
                let mut f = form.borrow_mut();
                match f.picked.iter().position(|x| *x == id) {
                    Some(at) => {
                        f.picked.remove(at);
                    }
                    None => f.picked.push(id.clone()),
                }
                window.refresh();
            })
            .into_any_element()
        })
        .collect();
    section = section
        .child(
            div()
                .flex()
                .items_center()
                .justify_between()
                .child(field::label(t!("channel.people").into_owned(), p))
                .child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(t!("channel.chosen", count = s.picked.len()).into_owned()),
                ),
        )
        .child(field::search_sm(Input::new(query).appearance(false), p))
        .child(checked_list("channel-people", rows, p));
    section
}

/// Creates the chat, names it, and opens it; a refusal stays in the dialog.
fn create(
    form: &Rc<RefCell<Form>>,
    store: &Entity<Store>,
    title: String,
    opened: &Opened,
    window: &mut Window,
    cx: &mut App,
) {
    let (project, shared, picked, agents) = {
        let f = form.borrow();
        if f.busy {
            return;
        }
        (
            f.project.clone(),
            f.shared,
            f.picked.clone(),
            chosen(&f, store.read(cx)),
        )
    };
    let Some(model) = model_for(store.read(cx), &agents, project.as_deref()) else {
        form.borrow_mut().problem = Some(t!("channel.noAgent").into_owned());
        return window.refresh();
    };
    let body = create_body(&agents, &model, project.as_deref(), shared, &picked);
    {
        let mut f = form.borrow_mut();
        f.busy = true;
        f.problem = None;
    }
    window.refresh();
    let http = store.read(cx).http.clone();
    let (form, store, opened) = (form.clone(), store.clone(), opened.clone());
    window
        .spawn(cx, async move |cx| {
            let made = runtime::spawn(async move {
                let chat = http.post::<_, Chat>("/api/chats", &body).await?;
                if !title.is_empty() {
                    // A name that can't be set leaves the channel untitled; it still exists and opens.
                    let _ = http
                        .patch::<_, serde_json::Value>(&format!("/api/chats/{}", chat.id), &json!({ "title": title }))
                        .await;
                }
                Ok::<_, crate::net::http::HttpError>(chat.id)
            })
            .await;
            let _ = cx.update(|window, cx| match made {
                Ok(Ok(id)) => {
                    window.close_dialog(cx);
                    store.update(cx, |s, cx| s.reload_chats(cx));
                    opened(id, window, cx);
                }
                _ => {
                    let mut f = form.borrow_mut();
                    f.busy = false;
                    f.problem = Some(t!("channel.failed").into_owned());
                    window.refresh();
                }
            });
        })
        .detach();
}

#[cfg(test)]
mod tests {
    use core::prelude::v1::test;
    use serde_json::json;

    use super::create_body;

    #[test]
    fn people_go_only_with_a_shared_channel_that_has_someone_ticked() {
        let agents = vec!["a1".to_string()];
        let picked = vec!["u2".to_string()];
        assert_eq!(
            create_body(&agents, "m", None, true, &picked),
            json!({ "projectId": null, "model": "m", "agentIds": ["a1"], "people": ["u2"] })
        );
        assert_eq!(
            create_body(&agents, "m", Some("p1"), false, &picked),
            json!({ "projectId": "p1", "model": "m", "agentIds": ["a1"] }),
            "Só eu: private, whoever was ticked is left out"
        );
        assert!(create_body(&agents, "m", None, true, &[]).get("people").is_none());
        assert_eq!(
            create_body(&[], "m", None, false, &[])["agentIds"],
            json!([]),
            "a channel may start with no agent"
        );
    }
}
