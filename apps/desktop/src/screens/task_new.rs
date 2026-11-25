// Nova tarefa (spec 030 US10, FR-012): a task the person writes by hand. Título, Detalhe (optional), Agente (the lead of
// the channel it comes from, else the agent used last), Onde (a channel the person sees, or a project: a new private
// channel there) and Começar agora. ⌘/Ctrl+Enter or Criar sends POST /api/tasks; a refusal stays in the dialog. The
// rules (defaults, limits, the body) are zorel_model::tasks; this is the form.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{
    base::input::{Textarea, TextareaState},
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::{
    crew, labels,
    tasks::{self, NewTaskProblem, TaskPlace},
    types::{Chat, Task},
};

use crate::{
    runtime,
    state::store::{Store, StoreData},
    theme,
    ui::{
        button::{Button, Variant},
        dialog, field,
        select::{self, OnPick, Select, SelectOption},
        space, switch,
        type_scale::{Step, TypeStep},
    },
};

/// What the dialog is told after the engine made the task.
pub type Created = Rc<dyn Fn(Task, &mut Window, &mut App) + 'static>;

struct Form {
    place: Option<TaskPlace>,
    agent: Option<String>,
    start: bool,
    busy: bool,
    problem: Option<String>,
}

/// The project a place answers in: a channel's, or the project itself.
fn project_of(store: &StoreData, place: Option<&TaskPlace>) -> Option<String> {
    match place? {
        TaskPlace::Chat(id) => store.chats.chats.iter().find(|c| c.id == *id)?.project_id.clone(),
        TaskPlace::Project(id) => Some(id.clone()),
    }
}

/// The agents that can take a task from the place.
fn callable(store: &StoreData, place: Option<&TaskPlace>) -> Vec<String> {
    crew::callable(&store.agents, project_of(store, place).as_deref())
        .iter()
        .map(|a| a.id.clone())
        .collect()
}

/// The agent the place starts with, keeping the one chosen when it can still answer there.
fn agent_for(store: &StoreData, place: Option<&TaskPlace>, kept: Option<&str>) -> Option<String> {
    let ids = callable(store, place);
    let ids: Vec<&str> = ids.iter().map(String::as_str).collect();
    if let Some(kept) = kept.filter(|k| ids.contains(k)) {
        return Some(kept.to_string());
    }
    let channel = match place {
        Some(TaskPlace::Chat(id)) => store.chats.chats.iter().find(|c| c.id == *id),
        _ => None,
    };
    let chats: Vec<&Chat> = store.chats.chats.iter().collect();
    tasks::default_agent(channel, &chats, &ids)
}

fn place_id(place: &TaskPlace) -> String {
    match place {
        TaskPlace::Chat(id) => format!("chat:{id}"),
        TaskPlace::Project(id) => format!("project:{id}"),
    }
}

fn place_of(id: &str) -> Option<TaskPlace> {
    match id.split_once(':')? {
        ("chat", id) => Some(TaskPlace::Chat(id.to_string())),
        ("project", id) => Some(TaskPlace::Project(id.to_string())),
        _ => None,
    }
}

fn problem_text(problem: NewTaskProblem) -> String {
    let key = match problem {
        NewTaskProblem::Title => "tasks.new.titleProblem",
        NewTaskProblem::Detail => "tasks.new.detailProblem",
        NewTaskProblem::Agent => "tasks.new.agentProblem",
        NewTaskProblem::Place => "tasks.new.placeProblem",
    };
    t!(key).into_owned()
}

/// Opens the dialog. `channel`: where it comes from by default (the Canal filter); `start`: Começar agora. Returns
/// the title field (a test types into it).
pub fn open(
    store: Entity<Store>,
    channel: Option<String>,
    start: bool,
    created: Created,
    window: &mut Window,
    cx: &mut App,
) -> Entity<InputState> {
    let place = channel.map(TaskPlace::Chat);
    let agent = agent_for(store.read(cx), place.as_ref(), None);
    let form = Rc::new(RefCell::new(Form {
        place,
        agent,
        start,
        busy: false,
        problem: None,
    }));
    let title = cx.new(|cx| InputState::new(window, cx).placeholder(t!("tasks.new.titlePlaceholder").into_owned()));
    let detail = cx.new(|cx| {
        let mut d = TextareaState::new(window, cx);
        d.set_auto_grow(3, 8, cx);
        d
    });
    let submit: crate::ui::Action = {
        let (form, store, title, detail) = (form.clone(), store.clone(), title.clone(), detail.clone());
        Rc::new(move |window, cx| {
            let (t, d) = (title.read(cx).value().to_string(), detail.read(cx).value().to_string());
            send(&form, &store, &t, &d, &created, window, cx)
        })
    };
    {
        let submit = submit.clone();
        window
            .subscribe(&title, cx, move |_, e: &InputEvent, window, cx| {
                if let InputEvent::PressEnter { .. } = e {
                    submit(window, cx)
                }
            })
            .detach();
    }
    let focus = std::cell::Cell::new(true);
    let field_title = title.clone();
    window.open_dialog(cx, move |dialog, window, cx| {
        if focus.replace(false) {
            field_title.focus_handle(cx).focus(window, cx);
        }
        let p = theme::palette(window);
        let s = form.borrow();
        let st = store.read(cx);
        let mut places: Vec<SelectOption> = st
            .chats
            .chats
            .iter()
            .filter(|c| c.parent_id.is_none())
            .map(|c| SelectOption {
                id: place_id(&TaskPlace::Chat(c.id.clone())),
                label: format!("# {}", labels::chat_title(c)).into(),
                group: Some(t!("tasks.new.whereChannels").into_owned().into()),
                ..Default::default()
            })
            .collect();
        places.extend(st.projects.iter().map(|pr| SelectOption {
            id: place_id(&TaskPlace::Project(pr.id.clone())),
            label: pr.name.clone().into(),
            group: Some(t!("tasks.new.whereProjects").into_owned().into()),
            ..Default::default()
        }));
        let agents: Vec<SelectOption> = callable(st, s.place.as_ref())
            .into_iter()
            .map(|id| SelectOption {
                label: st.agent_name(Some(&id)).into(),
                mark: select::Mark::Face(st.tone(Some(&id))),
                id,
                ..Default::default()
            })
            .collect();
        let no_agent = agents.is_empty();
        let pick_place: OnPick = {
            let (form, store) = (form.clone(), store.clone());
            Rc::new(move |id, window, cx| {
                let mut f = form.borrow_mut();
                f.place = place_of(id);
                f.agent = agent_for(store.read(cx), f.place.as_ref(), f.agent.as_deref());
                window.refresh();
            })
        };
        let pick_agent: OnPick = {
            let form = form.clone();
            Rc::new(move |id, window, _| {
                form.borrow_mut().agent = Some(id.to_string());
                window.refresh();
            })
        };
        let toggle: switch::OnToggle = {
            let form = form.clone();
            Rc::new(move |on, window, _| {
                form.borrow_mut().start = on;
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
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(labeled(
                t!("tasks.new.titleField").into_owned(),
                dialog::field(window, Input::new(&field_title).appearance(false)).into_any_element(),
            ))
            .child(labeled(
                t!("tasks.new.detail").into_owned(),
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(field::area(Textarea::new(&detail), p))
                    .child(field::hint(t!("tasks.new.detailHint").into_owned(), p))
                    .into_any_element(),
            ))
            .child(labeled(
                t!("tasks.new.where").into_owned(),
                Select::new(
                    "task-new-where",
                    t!("tasks.new.where").into_owned(),
                    places,
                    s.place.as_ref().map(place_id).unwrap_or_default(),
                    pick_place,
                )
                .filled()
                .into_any_element(),
            ))
            .child(labeled(
                t!("tasks.new.agent").into_owned(),
                Select::new(
                    "task-new-agent",
                    t!("tasks.new.agent").into_owned(),
                    agents,
                    s.agent.clone().unwrap_or_default(),
                    pick_agent,
                )
                .filled()
                .into_any_element(),
            ))
            .when(no_agent && s.place.is_some(), |b| {
                b.child(field::hint(t!("tasks.new.noAgent").into_owned(), p))
            })
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(switch::switch(
                        "task-new-start",
                        t!("tasks.new.startNow").into_owned(),
                        s.start,
                        toggle,
                        window,
                        cx,
                    ))
                    .when(!s.start, |d| {
                        d.child(field::hint(t!("tasks.new.startNowHint").into_owned(), p))
                    }),
            )
            .when_some(s.problem.clone(), |b, text| {
                b.child(div().type_size(Step::Small).text_color(p.danger).child(text))
            });
        // ⌘/Ctrl+Enter sends from any field (the detail keeps a plain Enter for its new line).
        let keys = submit.clone();
        let body = body.capture_key_down(move |e: &KeyDownEvent, window, cx| {
            if e.keystroke.key == "enter" && e.keystroke.modifiers.secondary(cx) {
                cx.stop_propagation();
                keys(window, cx);
            }
        });
        let (busy, submit) = (s.busy, submit.clone());
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!("tasks.new.button").into_owned(),
                description: None,
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("task-new-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("task-new-create", t!("tasks.new.create").into_owned())
                        .variant(Variant::Primary)
                        .disabled(busy)
                        .on_click(move |_, window, cx| submit(window, cx))
                        .into_any_element(),
                ],
            },
        )
    });
    title
}

/// Checks the form and sends it; the engine's answer closes the dialog and goes to `created`, a refusal stays here.
fn send(
    form: &Rc<RefCell<Form>>,
    store: &Entity<Store>,
    title: &str,
    detail: &str,
    created: &Created,
    window: &mut Window,
    cx: &mut App,
) {
    let body = {
        let mut f = form.borrow_mut();
        if f.busy {
            return;
        }
        match tasks::new_task(title, detail, f.agent.as_deref(), f.place.as_ref(), f.start) {
            Ok(body) => {
                f.busy = true;
                f.problem = None;
                body
            }
            Err(problem) => {
                f.problem = Some(problem_text(problem));
                drop(f);
                return window.refresh();
            }
        }
    };
    window.refresh();
    let http = store.read(cx).http.clone();
    let (form, created) = (form.clone(), created.clone());
    window
        .spawn(cx, async move |cx| {
            let made = runtime::spawn(async move { http.post::<_, Task>("/api/tasks", &body).await }).await;
            let _ = cx.update(|window, cx| match made {
                Ok(Ok(task)) => {
                    window.close_dialog(cx);
                    created(task, window, cx);
                }
                _ => {
                    let mut f = form.borrow_mut();
                    f.busy = false;
                    f.problem = Some(t!("tasks.new.failed").into_owned());
                    drop(f);
                    window.refresh();
                }
            });
        })
        .detach();
}

#[cfg(test)]
mod tests {
    use core::prelude::v1::test;
    use std::time::Duration;

    use gpui_kit::{AppContext as _, TestAppContext, test::TestWindowExt as _};
    use serde_json::json;

    use crate::screens::agents::testing::{frame, host, recording_engine, store_at};
    use crate::screens::home::harness;

    #[gpui_kit::test]
    async fn the_dialog_posts_the_task_from_the_channel_filter_with_its_lead(cx: &mut TestAppContext) {
        let (url, sent) = recording_engine();
        let store = store_at(cx, &url, |s| {
            s.loaded = true;
            let agent = |id: &str| {
                harness::wire(json!({
                    "id": id, "projectId": null, "name": id, "title": "", "description": "", "instructions": "",
                    "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
                    "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                    "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
                }))
            };
            s.agents = vec![agent("a1"), agent("a2")];
            s.chats.chats = vec![harness::wire(json!({
                "id": "c1", "projectId": null, "agentIds": ["a2", "a1"], "title": "launch", "parentId": null,
                "accountId": null, "effort": null, "access": null, "model": "m", "modelPinned": false,
                "visibility": "private", "people": [], "summary": "", "summaryUntil": 0, "learnedUntil": 0,
                "failover": null, "position": null, "worktree": null, "agentWorktrees": {}, "resumeAt": null,
                "preview": null, "lastAt": 0, "createdAt": 0
            }))];
        });
        let window = host(cx, |_, cx| cx.new(|_| gpui_kit::Empty));
        frame(cx, window);
        let title = cx
            .update_window(window.into(), |_, window, cx| {
                super::open(
                    store,
                    Some("c1".into()),
                    false,
                    std::rc::Rc::new(|_, _, _| {}),
                    window,
                    cx,
                )
            })
            .expect("the window is open");
        frame(cx, window);
        cx.update_window(window.into(), |_, window, cx| {
            title.update(cx, |t, cx| t.set_value("  Ship the release ", window, cx));
        })
        .expect("the window is open");
        cx.update_window(window.into(), |_, window, cx| window.click("task-new-create", cx))
            .expect("the window is open");
        let mut body = None;
        for _ in 0..400 {
            cx.run_until_parked();
            body = sent
                .lock()
                .expect("the request log")
                .iter()
                .find(|s| s.method == "POST" && s.path == "/api/tasks")
                .map(|s| s.body.clone());
            if body.is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(
            body,
            Some(json!({ "agentId": "a2", "chatId": "c1", "start": false, "title": "Ship the release" })),
            "the channel's lead takes it, planned, the title trimmed"
        );
    }
}
