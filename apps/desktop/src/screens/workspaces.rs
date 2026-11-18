// Workspaces' sheets (spec 023, stage 1; the approved prototype's "Novo workspace" without its server and accounts parts,
// which are stages 2 and 3): New workspace (name, colour, from scratch or a copy of another with its checklist), and a
// workspace's edit sheet (rename, recolour, remove), opened by a right-click on its row in the switcher. Both are one
// vertical form: each field's label above its control (12px), 20px between fields; the colour is ui/color_pick. Creating makes
// the folder and the registry entry, starts its engine, waits for it, copies the checked items through the bundle API
// (GET from the source's engine, POST to the new one's), says what came over, and switches to it.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
        notification::Notification,
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::{
    i18n::tn,
    net::types::{WorkspaceBundle, WorkspaceBundleSummary},
    runtime,
    shell::workspaces::{Refusal, Workspaces},
    state::connection::ConnectionState,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        color_pick::{self, ColorPick},
        dialog,
        icon::{self, icon},
        segmented::Segmented,
        space,
        type_scale::{Step, TypeStep},
    },
};
use gpui_kit::assets::IconName;
use zorel_model::{
    hue::{Hue, KEYS},
    workspaces::Workspace,
};

/// The copy checklist, in the prototype's order: (key, bundle item, on by default). "Projects and chats" follows,
/// locked: they are what a workspace separates.
const ITEMS: [(&str, &str, bool); 6] = [
    ("agents", "agents", true),
    ("skills", "skills", true),
    ("connectors", "connectors", true),
    ("about", "about", true),
    ("settings", "settings", true),
    ("routines", "routines", false),
];

/// How long a new workspace's engine may take to answer (the engine's own start allows as long).
const READY_WITHIN: std::time::Duration = std::time::Duration::from_secs(150);

/// A workspace's colour (a named hue or one of the person's own, as an agent's).
pub fn color(w: &Workspace, p: &Palette) -> Rgba {
    crate::ui::face::hue(p, w.tone())
}

/// The query of the checked items (`?items=agents,skills,…`).
fn items_query(picks: &[bool; 6]) -> String {
    ITEMS
        .iter()
        .zip(picks)
        .filter(|(_, on)| **on)
        .map(|((_, item, _), _)| *item)
        .collect::<Vec<_>>()
        .join(",")
}

/// The receipt: what came over, in words ("Workspace "Trabalho" created from Local · 6 agents, 4 skills…").
fn receipt(name: &str, source: &str, s: &WorkspaceBundleSummary) -> String {
    let mut parts: Vec<String> = [
        ("workspaces.counts.agents", s.agents),
        ("workspaces.counts.skills", s.skills),
        ("workspaces.counts.connectors", s.connectors),
        ("workspaces.counts.facts", s.facts),
        ("workspaces.counts.routines", s.routines),
    ]
    .into_iter()
    .filter(|(_, n)| *n > 0.)
    .map(|(key, n)| tn(key, n as i64))
    .collect();
    if s.settings {
        parts.push(t!("workspaces.counts.settings").into_owned());
    }
    if !s.skipped.is_empty() {
        parts.push(tn("workspaces.counts.skipped", s.skipped.len() as i64));
    }
    let head = t!("workspaces.createdFrom", name = name, source = source).into_owned();
    if parts.is_empty() {
        head
    } else {
        format!("{head} · {}", parts.join(", "))
    }
}

/// What the New workspace sheet knows between renders.
struct Creating {
    color: Hue,
    copy: bool,
    source: String,
    picks: [bool; 6],
    /// What it is doing now (None: waiting for Create).
    busy: Option<String>,
    problem: Option<String>,
}

/// The New workspace sheet (the switcher's "New workspace…").
pub fn create_dialog(window: &mut Window, cx: &mut App) {
    let list = Workspaces::get(cx).clone();
    let current = crate::app::current_place(cx);
    // The open workspace is the copy's source by default; on a team server, the first workspace.
    let source = list
        .get(&current)
        .map(|w| w.id.clone())
        .unwrap_or_else(|| crate::shell::workspaces::first(cx));
    let state = Rc::new(RefCell::new(Creating {
        // The next hue round the twelve, so a new workspace stands apart from the last ones.
        color: Hue::Named(list.workspaces.len() % KEYS.len()),
        copy: true,
        source,
        picks: ITEMS.map(|(_, _, on)| on),
        busy: None,
        problem: None,
    }));
    let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("workspaces.namePlaceholder").into_owned()));
    let submit: crate::ui::Action = {
        let (state, name) = (state.clone(), name.clone());
        Rc::new(move |window, cx| create(&state, name.read(cx).value().to_string(), window, cx))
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
        let s = &*state.borrow();
        let body = form()
            .child(name_field(&name, window))
            .child(color_field("ws-color", s.color, color_picker(&state), p))
            .child(start_section(&state, s, window, cx))
            .when_some(s.busy.clone(), |b, text| b.child(note(text, p.text_muted)))
            .when_some(s.problem.clone(), |b, text| b.child(note(text, p.danger)));
        let submit = submit.clone();
        let busy = s.busy.is_some();
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Lg,
            dialog::Sheet {
                title: t!("workspaces.newTitle").into_owned(),
                description: None,
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("ws-new-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .disabled(busy)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("ws-new-create", t!("workspaces.create").into_owned())
                        .variant(Variant::Primary)
                        .disabled(busy)
                        .on_click(move |_, window, cx| submit(window, cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

fn note(text: String, color: Rgba) -> Div {
    div().type_size(Step::Small).text_color(color).child(text)
}

fn label(text: String, p: &Palette) -> Div {
    crate::ui::field::label(text, p)
}

fn color_picker(state: &Rc<RefCell<Creating>>) -> color_pick::OnPick {
    let state = state.clone();
    Rc::new(move |hue, window, _| {
        state.borrow_mut().color = hue;
        window.refresh();
    })
}

/// The sheets' form: one column, 20px between fields.
fn form() -> Div {
    div().flex().flex_col().gap(px(space::X5))
}

/// One field of the form: its label, and the control 12px under it.
fn labeled(text: String, control: impl IntoElement, p: &Palette) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X3))
        .child(label(text, p))
        .child(control)
}

/// Name: the full-width field.
fn name_field(name: &Entity<InputState>, window: &Window) -> Div {
    let p = theme::palette(window);
    labeled(
        t!("workspaces.name").into_owned(),
        dialog::field(window, Input::new(name).appearance(false)),
        p,
    )
}

/// Colour: the picker under its label, wrapping to the form's width.
fn color_field(id: &str, chosen: Hue, pick: color_pick::OnPick, p: &Palette) -> Div {
    let name = t!("workspaces.color").into_owned();
    labeled(
        name.clone(),
        ColorPick::new(SharedString::from(id.to_string()), name, chosen, pick),
        p,
    )
}

/// "Start": from scratch or a copy; with a copy, the source and the checklist.
fn start_section(state: &Rc<RefCell<Creating>>, s: &Creating, window: &Window, cx: &App) -> Div {
    let p = theme::palette(window);
    let pick_start: crate::ui::segmented::OnPick = {
        let state = state.clone();
        Rc::new(move |i, window, _| {
            state.borrow_mut().copy = i == 1;
            window.refresh();
        })
    };
    // The label above, the choice under it at its own width, left-aligned.
    let head = labeled(
        t!("workspaces.start").into_owned(),
        div().flex().child(Segmented::new(
            "ws-start",
            t!("workspaces.start").into_owned(),
            vec![
                t!("workspaces.fromScratch").into_owned().into(),
                t!("workspaces.copyFromOther").into_owned().into(),
            ],
            usize::from(s.copy),
            pick_start,
        )),
        p,
    );
    let mut section = div().flex().flex_col().gap(px(space::X3)).child(head);
    if !s.copy {
        return section;
    }
    let sources = Workspaces::get(cx).workspaces.clone();
    let chips = div()
        .flex()
        .flex_wrap()
        .items_center()
        .gap(px(space::X2))
        .child(note(t!("workspaces.copyFrom").into_owned(), p.text_muted))
        .children(sources.into_iter().map(|w| {
            let on = w.id == s.source;
            let state = state.clone();
            let id = w.id.clone();
            div()
                .id(SharedString::from(format!("ws-source-{}", w.id)))
                .role(Role::RadioButton)
                .aria_toggled(if on { Toggled::True } else { Toggled::False })
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .h(px(crate::theme::tokens::CONTROL_H_XS))
                .px(px(space::X2_5))
                .rounded_full()
                .border_1()
                .border_color(if on { p.accent_line } else { p.border_strong })
                .bg(if on { p.accent_faint } else { p.bg_field })
                .type_size(Step::Small)
                .text_color(if on { p.text } else { p.text_secondary })
                .cursor_pointer()
                .child(div().size(px(space::X2)).rounded_full().bg(color(&w, p)))
                .child(w.name.clone())
                .on_click(move |_, window, _| {
                    state.borrow_mut().source = id.clone();
                    window.refresh();
                })
        }));
    let rows = ITEMS
        .iter()
        .enumerate()
        .map(|(i, (key, _, _))| {
            let on = s.picks[i];
            let state = state.clone();
            check_row(key, on, false, p)
                .on_click(move |_, window, _| {
                    let mut s = state.borrow_mut();
                    s.picks[i] = !s.picks[i];
                    window.refresh();
                })
                .into_any_element()
        })
        .chain(std::iter::once(
            check_row("projects", false, true, p).into_any_element(),
        ));
    section = section.child(chips).child(
        div()
            .flex()
            .flex_col()
            .p(px(space::X2))
            .rounded(px(crate::theme::tokens::RADIUS_CARD))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .children(rows),
    );
    section
}

/// One item of the checklist: its box, its name and its hint (the locked one muted and never checked).
fn check_row(key: &str, on: bool, locked: bool, p: &Palette) -> Stateful<Div> {
    let title = t!(format!("workspaces.items.{key}")).into_owned();
    let hint = t!(format!("workspaces.items.{key}Hint")).into_owned();
    div()
        .id(SharedString::from(format!("ws-item-{key}")))
        .role(Role::CheckBox)
        .aria_label(title.clone())
        .aria_toggled(if on { Toggled::True } else { Toggled::False })
        .flex()
        .items_start()
        .gap(px(space::X3))
        .p(px(space::X2_5))
        .rounded(px(crate::theme::tokens::RADIUS_ROW))
        .when(!locked, |r| r.cursor_pointer().hover(|s| s.bg(p.bg_hover)))
        .child(
            div()
                .mt(px(space::X0_5))
                .flex_none()
                .size(px(space::X4))
                .rounded(px(crate::theme::tokens::RADIUS_TAG))
                .flex()
                .items_center()
                .justify_center()
                .when(on, |b| {
                    b.bg(p.accent)
                        .child(icon(IconName::Check, icon::SM).text_color(p.on_accent))
                })
                .when(!on, |b| {
                    b.border_1()
                        .border_color(if locked { p.border } else { p.border_strong })
                }),
        )
        .child(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .flex_col()
                .child(
                    div()
                        .type_size(Step::Body)
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(if locked { p.text_muted } else { p.text })
                        .child(title),
                )
                .child(note(hint, p.text_muted)),
        )
}

/// Create: the entry and its folder, its engine started and waited for, the copy, the receipt, and the switch.
fn create(state: &Rc<RefCell<Creating>>, name: String, window: &mut Window, cx: &mut App) {
    if state.borrow().busy.is_some() {
        return;
    }
    let refused = |key: &str| Some(t!(key).into_owned());
    let Some(data) = crate::shell::workspaces::data_dir() else {
        state.borrow_mut().problem = refused("workspaces.noFolder");
        return window.refresh();
    };
    let (color, copy, source, picks) = {
        let s = state.borrow();
        (s.color, s.copy, s.source.clone(), s.picks)
    };
    let made = Workspaces::update(cx, |w| w.create(&name, color, &data, crate::format::now_ms()));
    let workspace = match made {
        Ok(w) => w,
        Err(r) => {
            state.borrow_mut().problem = match r {
                Refusal::Nested => refused("workspaces.nested"),
                _ => refused("workspaces.noName"),
            };
            return window.refresh();
        }
    };
    {
        let mut s = state.borrow_mut();
        s.problem = None;
        s.busy = Some(t!("workspaces.starting").into_owned());
    }
    window.refresh();
    let connection = crate::app::start_workspace(&workspace.id, cx);
    let source_name = crate::app::place_name(&source, cx);
    let (state, handle) = (state.clone(), window.window_handle());
    cx.spawn(async move |cx| {
        // Its engine answers (or fails).
        let started = std::time::Instant::now();
        let failed = loop {
            let now = cx.update(|cx| match &connection.read(cx).state {
                ConnectionState::Ready => Some(None),
                ConnectionState::Down(reason) => Some(Some(reason.clone())),
                _ => None,
            });
            match now {
                Some(outcome) => break outcome,
                None if started.elapsed() > READY_WITHIN => break Some(String::new()),
                None => {
                    cx.background_executor()
                        .timer(std::time::Duration::from_millis(200))
                        .await
                }
            }
        };
        if let Some(reason) = failed {
            let _ = handle.update(cx, |_, window, _| {
                let mut s = state.borrow_mut();
                s.busy = None;
                s.problem = Some(t!("workspaces.startFailed", reason = reason).into_owned());
                window.refresh();
            });
            return;
        }
        // The copy: the source's engine makes the bundle, the new one imports it.
        let toast = if copy {
            let _ = handle.update(cx, |_, window, _| {
                state.borrow_mut().busy = Some(t!("workspaces.copying", name = source_name).into_owned());
                window.refresh();
            });
            let (from, to) = cx.update(|cx| {
                (
                    crate::app::workspace_connection(&source, cx).and_then(|c| c.read(cx).http.clone()),
                    connection.read(cx).http.clone(),
                )
            });
            let query = items_query(&picks);
            let copied = match (from, to) {
                (Some(from), Some(to)) => runtime::spawn(async move {
                    let bundle: WorkspaceBundle = from
                        .get(&format!("/api/workspace/bundle?items={query}"))
                        .await
                        .map_err(|e| e.to_string())?;
                    to.post::<_, WorkspaceBundleSummary>("/api/workspace/bundle", &bundle)
                        .await
                        .map_err(|e| e.to_string())
                })
                .await
                .map_err(|e| e.to_string())
                .and_then(|r| r),
                _ => Err(t!("workspaces.sourceDown", name = source_name).into_owned()),
            };
            match copied {
                Ok(summary) => Notification::success(receipt(&workspace.name, &source_name, &summary)),
                Err(reason) => {
                    eprintln!("workspace copy: {reason}");
                    Notification::error(
                        t!(
                            "workspaces.copyFailed",
                            name = workspace.name,
                            source = source_name,
                            reason = reason
                        )
                        .into_owned(),
                    )
                }
            }
        } else {
            Notification::success(t!("workspaces.created", name = workspace.name).into_owned())
        };
        let id = workspace.id.clone();
        let _ = handle.update(cx, |_, window, cx| {
            window.close_dialog(cx);
            crate::app::switch_place(id, cx);
            // The receipt in the window, once it shows the new workspace.
            let handle = window.window_handle();
            cx.defer(move |cx| {
                let _ = handle.update(cx, |_, window, cx| window.push_notification(toast, cx));
            });
        });
    })
    .detach();
}

/// A workspace's edit sheet (a right-click on its row in the switcher): its name and colour, Save, and Remove.
pub fn edit_dialog(id: String, window: &mut Window, cx: &mut App) {
    let Some(workspace) = crate::shell::workspaces::workspace(&id, cx) else {
        return;
    };
    let chosen = Rc::new(std::cell::Cell::new(workspace.hue()));
    let name = cx.new(|cx| InputState::new(window, cx).default_value(workspace.name.clone()));
    let problem: Rc<RefCell<Option<String>>> = Rc::default();
    let save: crate::ui::Action = {
        let (id, name, chosen, problem) = (id.clone(), name.clone(), chosen.clone(), problem.clone());
        Rc::new(move |window, cx| {
            let typed = name.read(cx).value().to_string();
            let color = chosen.get();
            let done = Workspaces::update(cx, |w| w.rename(&id, &typed).and_then(|_| w.recolor(&id, color)));
            match done {
                Ok(()) => {
                    crate::app::refresh_menus(cx);
                    window.close_dialog(cx);
                }
                Err(_) => {
                    *problem.borrow_mut() = Some(t!("workspaces.noName").into_owned());
                    window.refresh();
                }
            }
        })
    };
    {
        let save = save.clone();
        window
            .subscribe(&name, cx, move |_, e: &InputEvent, window, cx| {
                if let InputEvent::PressEnter { .. } = e {
                    save(window, cx)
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
        let pick: color_pick::OnPick = {
            let chosen = chosen.clone();
            Rc::new(move |hue, window, _| {
                chosen.set(hue);
                window.refresh();
            })
        };
        let last = Workspaces::get(cx).workspaces.len() < 2;
        let body = form()
            .child(name_field(&name, window))
            .child(color_field("ws-edit-color", chosen.get(), pick, p))
            .when_some(problem.borrow().clone(), |b, e| b.child(note(e, p.danger)))
            .when(last, |b| {
                b.child(note(t!("workspaces.lastOne").into_owned(), p.text_muted))
            });
        let (save, id) = (save.clone(), id.clone());
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!("workspaces.edit").into_owned(),
                description: None,
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("ws-edit-remove", t!("workspaces.remove").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .disabled(last)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            let id = id.clone();
                            // The next sheet opens once this one is gone.
                            let handle = window.window_handle();
                            cx.defer(move |cx| {
                                let _ = handle.update(cx, |_, window, cx| confirm_remove(id, window, cx));
                            });
                        })
                        .into_any_element(),
                    div().flex_1().into_any_element(),
                    Button::new("ws-edit-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("ws-edit-save", t!("workspaces.save").into_owned())
                        .variant(Variant::Primary)
                        .on_click(move |_, window, cx| save(window, cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

/// Asks before removing: what goes (the folder, or that it stays where it was), Export first, and Remove.
pub fn confirm_remove(id: String, window: &mut Window, cx: &mut App) {
    let Some(workspace) = crate::shell::workspaces::workspace(&id, cx) else {
        return;
    };
    let owned = crate::shell::workspaces::data_dir()
        .is_some_and(|data| crate::shell::workspaces::owns_folder(&workspace, &data));
    let body = if owned {
        t!("workspaces.removeBody").into_owned()
    } else {
        t!("workspaces.removeBodyKept", path = workspace.home.display().to_string()).into_owned()
    };
    let title = t!("workspaces.removeTitle", name = workspace.name).into_owned();
    window.open_dialog(cx, move |dialog, window, cx| {
        let (export_id, remove_id) = (id.clone(), id.clone());
        let running = crate::app::workspace_connection(&id, cx).and_then(|c| c.read(cx).http.clone());
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: title.clone(),
                description: Some(body.clone()),
                body: None,
                actions: vec![
                    Button::new("ws-remove-export", t!("workspaces.export").into_owned())
                        .variant(Variant::Ghost)
                        .disabled(running.is_none())
                        .on_click(move |_, _, cx| {
                            if let Some(http) =
                                crate::app::workspace_connection(&export_id, cx).and_then(|c| c.read(cx).http.clone())
                            {
                                export_to_file(http, cx).detach();
                            }
                        })
                        .into_any_element(),
                    div().flex_1().into_any_element(),
                    Button::new("ws-remove-cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("ws-remove-confirm", t!("workspaces.removeConfirm").into_owned())
                        .variant(Variant::Destructive)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            crate::app::remove_workspace(remove_id.clone(), cx);
                        })
                        .into_any_element(),
                ],
            },
        )
    });
}

/// A workspace's whole data as one file (Settings › Storage's "Move to another computer" export), saved where the
/// person picks. Resolves to false when it couldn't be saved (a cancelled pick is not a failure).
pub fn export_to_file(http: crate::net::http::Http, cx: &mut App) -> Task<bool> {
    let picked = cx.prompt_for_new_path(
        &dirs::download_dir().unwrap_or_default(),
        Some("zorel-workspace.tar.gz"),
    );
    cx.spawn(async move |_| {
        let Ok(Ok(Some(path))) = picked.await else { return true };
        let got = runtime::spawn(async move { http.bytes("/api/workspace/export").await }).await;
        let saved = matches!(got, Ok(Ok(ref b)) if std::fs::write(&path, b).is_ok());
        if !saved {
            eprintln!("export: couldn't save {}", path.display());
        }
        saved
    })
}

#[cfg(test)]
mod tests {
    use super::{ITEMS, items_query, receipt};
    use crate::{net::types::WorkspaceBundleSummary, screens::home::harness};
    use serde_json::json;

    #[test]
    fn the_checked_items_make_the_bundles_query_and_routines_start_off() {
        let defaults = ITEMS.map(|(_, _, on)| on);
        assert_eq!(items_query(&defaults), "agents,skills,connectors,about,settings");
        assert_eq!(items_query(&[false; 6]), "");
        assert_eq!(items_query(&[false, false, false, false, false, true]), "routines");
    }

    #[test]
    fn the_receipt_names_the_source_and_what_came_over() {
        let summary: WorkspaceBundleSummary = harness::wire(json!({
            "agents": 6, "skills": 1, "connectors": 3, "facts": 0, "routines": 0, "settings": true,
            "skipped": [{ "kind": "skills", "name": "x", "reason": "exists" }]
        }));
        assert_eq!(
            receipt("Work", "Personal", &summary),
            "Workspace \"Work\" created from Personal · 6 agents, 1 skill, 3 connectors (off, sign in again), settings, 1 skipped"
        );
    }
}
