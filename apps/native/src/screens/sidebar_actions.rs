// The sidebar's row actions (parity/sidebar.md › Context menu): a chat can be opened, renamed (≤80 characters,
// trimmed, not empty) or deleted; a project can be opened, get a new chat, or be deleted; "+" on Projects adds one.
// Each mutation goes to the engine and the Store reloads; deleting what is open goes home. The right-click menu and
// the ⋯ button share one builder.
// ponytail: a new project is created without a folder until the folder picker lands (T045).
use std::rc::Rc;

use gpui_kit::{
    component::{
        WindowExt as _,
        input::{Input, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::ui::button::{Button, Variant};
use crate::ui::dialog::{Sheet, Width, field, sheet};
use serde_json::json;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    route::Route,
    screens::{
        chat_actions,
        sidebar::{Sidebar, SidebarEvent},
    },
    ui::menu::{Items, Menu},
};

impl Sidebar {
    pub(super) fn chat_menu(view: &Entity<Self>, id: String, title: String) -> Items {
        let view = view.clone();
        Rc::new(move || {
            let (open, rename, delete) = (view.clone(), view.clone(), view.clone());
            let (id1, id2, id3, title) = (id.clone(), id.clone(), id.clone(), title.clone());
            Menu::default()
                .act("common.open", move |_, cx| {
                    open.update(cx, |_, cx| {
                        cx.emit(SidebarEvent::Navigate(Route::Chat { id: id1.clone() }))
                    })
                })
                .act("common.rename", move |window, cx| {
                    let store = rename.read(cx).store.clone();
                    chat_actions::rename(store, id2.clone(), title.clone(), window, cx)
                })
                .separator()
                .act_danger("common.delete", move |window, cx| {
                    // Deleting the open chat goes home.
                    let (store, view, id) = (delete.read(cx).store.clone(), delete.clone(), id3.clone());
                    let gone = id.clone();
                    let after: crate::ui::Action = Rc::new(move |_, cx| {
                        if view.read(cx).route == (Route::Chat { id: gone.clone() }) {
                            view.update(cx, |_, cx| cx.emit(SidebarEvent::Navigate(Route::default())));
                        }
                    });
                    chat_actions::delete(store, id, after, window, cx)
                })
                .build()
        })
    }

    pub(super) fn project_menu(view: &Entity<Self>, id: String, name: String) -> Items {
        let view = view.clone();
        Rc::new(move || {
            let (overview, open, delete) = (view.clone(), view.clone(), view.clone());
            let (id0, id1, id2, name1, name2) = (id.clone(), id.clone(), id.clone(), name.clone(), name.clone());
            Menu::default()
                .act("project.overview", move |_, cx| {
                    overview.update(cx, |_, cx| {
                        cx.emit(SidebarEvent::Navigate(Route::Project { id: id0.clone() }))
                    })
                })
                .item(t!("nav.newChatIn", name = name1).into_owned(), move |_, cx| {
                    open.update(cx, |_, cx| {
                        cx.emit(SidebarEvent::Navigate(Route::Home {
                            project_id: Some(id1.clone()),
                        }))
                    })
                })
                .icon(gpui_kit::assets::IconName::SquarePen)
                .separator()
                .act_danger("project.deleteAction", move |window, cx| {
                    Self::delete_project(&delete, id2.clone(), name2.clone(), window, cx)
                })
                .build()
        })
    }

    fn delete_project(view: &Entity<Self>, id: String, name: String, window: &mut Window, cx: &mut App) {
        let view = view.clone();
        window.open_dialog(cx, move |dialog, window, _| {
            let (view, id) = (view.clone(), id.clone());
            sheet(
                dialog,
                window,
                Width::Sm,
                Sheet {
                    title: t!("project.deleteTitle", name = name).into_owned(),
                    description: Some(t!("project.deleteBody").into_owned()),
                    body: None,
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("delete", t!("project.deleteAction").into_owned())
                            .variant(Variant::Destructive)
                            .on_click(move |_, window, cx| {
                                window.close_dialog(cx);
                                let inside = view.read(cx).route
                                    == (Route::Home {
                                        project_id: Some(id.clone()),
                                    });
                                if inside {
                                    view.update(cx, |_, cx| cx.emit(SidebarEvent::Navigate(Route::default())));
                                }
                                // Gone at once with its chats and agents; the reload brings it back if the delete failed.
                                let store = view.read(cx).store.clone();
                                store.update(cx, |s, cx| {
                                    s.projects.retain(|p| p.id != id);
                                    s.chats.chats.retain(|c| c.project_id.as_deref() != Some(&id));
                                    s.agents.retain(|a| a.project_id.as_deref() != Some(&id));
                                    cx.notify();
                                });
                                Self::engine_then_reload(&view, format!("/api/projects/{id}"), cx);
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }

    /// Add project (a dialog): its name, and where its files live: nowhere yet (a folder of Zorel's own), a folder, or
    /// a git repository the engine clones (into the folder given, else ~/<repository name>). On a team server the
    /// folder is the server's (typed; this computer's picker would name a folder here), and only https clones.
    pub(super) fn new_project(view: &Entity<Self>, window: &mut Window, cx: &mut App) {
        let input = |placeholder: String, window: &mut Window, cx: &mut App| {
            cx.new(|cx| InputState::new(window, cx).placeholder(placeholder))
        };
        let name = input(t!("project.name").into_owned(), window, cx);
        let remote = crate::app::current_place(cx) != crate::shell::servers::LOCAL;
        let folder_hint = if remote {
            t!("project.folderOnServer")
        } else {
            t!("project.pathPlaceholder")
        };
        let path = input(folder_hint.into_owned(), window, cx);
        let repo = input(t!("project.repositoryPlaceholder").into_owned(), window, cx);
        let clone_into = input(
            t!("project.cloneIntoPlaceholder", name = "app").into_owned(),
            window,
            cx,
        );
        let form = Rc::new(std::cell::RefCell::new(NewProjectForm::default()));
        // The folder list (this computer's or the team server's folders): a pick fills the field of the mode open,
        // a clone's folder gets the repository's name.
        let browser = {
            let (form, path, clone_into, repo) = (form.clone(), path.clone(), clone_into.clone(), repo.clone());
            let on_pick: crate::ui::folder_browser::OnPick = Rc::new(move |dir, window, cx| {
                let cloning = form.borrow().mode == 2;
                let target = if cloning { &clone_into } else { &path };
                let mut chosen = std::path::PathBuf::from(dir);
                if cloning && let Some(name) = repo_name(&repo.read(cx).value()) {
                    chosen = chosen.join(name);
                }
                target.update(cx, |i, cx| {
                    i.set_value(chosen.to_string_lossy().to_string(), window, cx)
                });
                form.borrow_mut().browsing = false;
                window.refresh();
            });
            let http = view.read(cx).store.read(cx).http.clone();
            cx.new(|cx| crate::ui::folder_browser::FolderBrowser::new(http, !remote, on_pick, cx))
        };
        let focus = std::cell::Cell::new(true);
        let view = view.clone();
        window.open_dialog(cx, move |dialog, window, cx| {
            if focus.replace(false) {
                name.focus_handle(cx).focus(window, cx);
            }
            let p = crate::theme::palette(window);
            let state = form.borrow().clone();
            let pick: crate::ui::segmented::OnPick = {
                let form = form.clone();
                Rc::new(move |i, window, _| {
                    let mut f = form.borrow_mut();
                    f.mode = i;
                    f.browsing = false;
                    f.error = None;
                    window.refresh();
                })
            };
            let where_ = crate::ui::segmented::Segmented::new(
                "new-project-where",
                t!("project.where").into_owned(),
                vec![
                    t!("project.whereNone").into_owned().into(),
                    t!("project.whereFolder").into_owned().into(),
                    t!("project.whereRepo").into_owned().into(),
                ],
                state.mode,
                pick,
            );
            let label = |text: String| {
                div()
                    .type_size(Step::Body)
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(p.text_secondary)
                    .child(text)
            };
            let hint = |text: String| div().type_size(Step::Body).text_color(p.text_muted).child(text);
            // "Choose folder…" opens the in-app folder list under the field (and closes it again).
            let browse = |id: &'static str| {
                let form = form.clone();
                Some(
                    Button::new(id, t!("project.browse").into_owned()).on_click(move |_, window, _| {
                        let mut f = form.borrow_mut();
                        f.browsing = !f.browsing;
                        window.refresh();
                    }),
                )
            };
            let row = |input: &Entity<InputState>, button: Option<Button>| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(crate::ui::space::X2))
                    .child(div().flex_1().child(field(window, Input::new(input).appearance(false))))
                    .children(button)
            };
            let mut body = div()
                .flex()
                .flex_col()
                .gap(px(crate::ui::space::X3))
                .child(field(window, Input::new(&name).appearance(false)))
                .child(label(t!("project.where").into_owned()))
                .child(where_);
            body = match state.mode {
                1 => body
                    .child(row(&path, browse("new-project-browse")))
                    .when(state.browsing, |b| b.child(browser.clone())),
                2 => body
                    .child(label(t!("project.repository").into_owned()))
                    .child(field(window, Input::new(&repo).appearance(false)))
                    .child(label(t!("project.cloneInto").into_owned()))
                    .child(row(&clone_into, browse("new-project-browse-clone")))
                    .when(state.browsing, |b| b.child(browser.clone()))
                    .when(remote, |b| b.child(hint(t!("project.cloneHintServer").into_owned()))),
                _ => body.child(hint(t!("project.whereNoneHint").into_owned())),
            };
            body = body.when_some(state.error.clone(), |b, e| b.child(div().type_size(Step::Body).text_color(p.danger).child(e)));

            let (name, path, repo, clone_into, form, view) =
                (name.clone(), path.clone(), repo.clone(), clone_into.clone(), form.clone(), view.clone());
            let add = Button::new(
                "add",
                if state.busy && state.mode == 2 { t!("project.cloning") } else { t!("project.add") }.into_owned(),
            )
            .variant(Variant::Primary)
            .disabled(state.busy)
            .on_click(move |_, window, cx| {
                let value = |i: &Entity<InputState>| i.read(cx).value().trim().to_string();
                let (title, folder, url, into) = (value(&name), value(&path), value(&repo), value(&clone_into));
                let mode = form.borrow().mode;
                let fail = |why: String, window: &mut Window| {
                    form.borrow_mut().error = Some(why);
                    window.refresh();
                };
                if title.is_empty() {
                    return name.focus_handle(cx).focus(window, cx);
                }
                let body = match mode {
                    1 if folder.is_empty() => return fail(t!("project.needsFolder").into_owned(), window),
                    1 => json!({ "name": title, "brief": "", "path": folder }),
                    2 if url.is_empty() => return fail(t!("project.needsRepository").into_owned(), window),
                    2 => json!({ "name": title, "brief": "", "path": (!into.is_empty()).then_some(into), "repository": url }),
                    _ => json!({ "name": title, "brief": "", "path": null }),
                };
                {
                    let mut f = form.borrow_mut();
                    f.busy = true;
                    f.error = None;
                }
                window.refresh();
                // Straight to the engine (not the Store's write): a refusal (a folder, a clone) is said here.
                let store = view.read(cx).store.clone();
                let http = store.read(cx).http.clone();
                let (form, nav, handle) = (form.clone(), view.downgrade(), window.window_handle());
                cx.spawn(async move |cx| {
                    let made = crate::runtime::spawn(async move { http.post::<_, serde_json::Value>("/api/projects", &body).await }).await;
                    let _ = handle.update(cx, |_, window, cx| match made {
                        Ok(Ok(project)) => {
                            window.close_dialog(cx);
                            store.update(cx, |s, cx| s.load(cx));
                            let id = project["id"].as_str().map(str::to_string);
                            let _ = nav.update(cx, |_, cx| cx.emit(SidebarEvent::Navigate(Route::Home { project_id: id })));
                        }
                        Ok(Err(e)) => {
                            let mut f = form.borrow_mut();
                            f.busy = false;
                            f.error = Some(refusal(&e));
                            window.refresh();
                        }
                        Err(e) => {
                            let mut f = form.borrow_mut();
                            f.busy = false;
                            f.error = Some(e.to_string());
                            window.refresh();
                        }
                    });
                })
                .detach();
            });
            sheet(
                dialog,
                window,
                Width::Lg,
                Sheet {
                    title: t!("project.addTitle").into_owned(),
                    description: None,
                    body: Some(body.into_any_element()),
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .disabled(state.busy)
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        add.into_any_element(),
                    ],
                },
            )
        });
    }

    // A DELETE to the engine, then the Store reloads everything (a project takes its chats, agents and memories).
    fn engine_then_reload(view: &Entity<Self>, path: String, cx: &mut App) {
        view.read(cx).store.clone().update(cx, |s, cx| {
            s.write(crate::state::store::Method::Delete, path, serde_json::Value::Null, cx)
                .detach()
        });
    }
}

/// The add-project dialog's state between frames.
#[derive(Clone, Default)]
struct NewProjectForm {
    /// 0 nowhere yet, 1 a folder, 2 a git repository.
    mode: usize,
    /// The in-app folder list is open under the path field.
    browsing: bool,
    busy: bool,
    error: Option<String>,
}

/// The folder a repository suggests ("app" from https://github.com/me/app.git), as the engine names it (clone.ts).
fn repo_name(url: &str) -> Option<String> {
    let last = url
        .trim()
        .split(['?', '#'])
        .next()?
        .trim_end_matches('/')
        .rsplit(['/', ':'])
        .next()?;
    let name = last.strip_suffix(".git").unwrap_or(last).trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// The engine's refusal in words: a folder it won't use (WorkspaceInvalid), or git's own message (GitFailed).
fn refusal(e: &crate::net::http::HttpError) -> String {
    let v = e.body_json().unwrap_or_default();
    match (v["message"].as_str(), v["reason"].as_str()) {
        (Some(m), _) => m.to_string(),
        (_, Some(reason)) => t!(format!("workspace.invalid.{reason}")).into_owned(),
        _ => e.to_string(),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_repository_names_its_folder() {
        assert_eq!(
            super::repo_name("https://github.com/me/app.git").as_deref(),
            Some("app")
        );
        assert_eq!(
            super::repo_name("git@github.com:me/zorel.git").as_deref(),
            Some("zorel")
        );
        assert_eq!(
            super::repo_name("https://gitlab.com/team/site/").as_deref(),
            Some("site")
        );
        assert_eq!(super::repo_name("  ").as_deref(), None);
    }
}
