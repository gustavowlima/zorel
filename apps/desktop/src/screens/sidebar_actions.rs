// The sidebar's row actions (parity/sidebar.md › Context menu): a chat can be opened, renamed (≤80 characters,
// trimmed, not empty) or deleted; a project can be opened, get a new chat, or be deleted; "+" on Projects adds one.
// Each mutation goes to the engine and the Store reloads; deleting what is open goes home. The right-click menu and
// the ⋯ button share one builder.
// ponytail: a new project is created without a folder until the folder picker lands (T045).
use std::rc::Rc;

use gpui_kit::{
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::ui::button::{Button, Size, Variant};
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
                        cx.emit(SidebarEvent::Navigate(Route::Chat {
                            id: id1.clone(),
                            at: None,
                        }))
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
                        if view.read(cx).route.chat_id() == Some(gone.as_str()) {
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

    /// A section's menu, the Menu key's way to its "+" (which is not a Tab stop): a new project under Projects, a new
    /// chat under Chats (the loose ones).
    pub(super) fn section_menu(view: &Entity<Self>, key: &'static str) -> Items {
        let view = view.clone();
        Rc::new(move || {
            let view = view.clone();
            if key == crate::screens::sidebar::LOOSE {
                Menu::default()
                    .item(t!("nav.newChat").into_owned(), move |_, cx| {
                        view.update(cx, |_, cx| {
                            cx.emit(SidebarEvent::Navigate(Route::Home { project_id: None }))
                        })
                    })
                    .build()
            } else {
                Menu::default()
                    .item(t!("nav.newProject").into_owned(), move |window, cx| {
                        Self::new_project(&view, window, cx)
                    })
                    .build()
            }
        })
    }

    fn delete_project(view: &Entity<Self>, id: String, name: String, window: &mut Window, cx: &mut App) {
        let view = view.clone();
        crate::screens::settings::confirm_text(
            window,
            cx,
            t!("project.deleteTitle", name = name).into_owned(),
            t!("project.deleteBody").into_owned(),
            t!("project.deleteAction").into_owned(),
            move |cx| {
                // Anywhere inside it (its home, its page, one of its chats): those go with it.
                let inside = match &view.read(cx).route {
                    Route::Home { project_id } | Route::Builder { project_id } => {
                        project_id.as_deref() == Some(id.as_str())
                    }
                    Route::Project { id: p } => *p == id,
                    Route::Chat { id: chat, .. } => view
                        .read(cx)
                        .store
                        .read(cx)
                        .chats
                        .chats
                        .iter()
                        .any(|c| c.id == *chat && c.project_id.as_deref() == Some(id.as_str())),
                    _ => false,
                };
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
            },
        );
    }

    /// Add project (a dialog): its name, and where its files live: nowhere yet (a folder of Zorel's own), a folder, or
    /// a git repository the engine clones (into the folder given, else ~/<repository name>). On a team server the
    /// folder is the server's (typed; this computer's picker would name a folder here), and only https clones.
    pub(super) fn new_project(view: &Entity<Self>, window: &mut Window, cx: &mut App) {
        let input = |placeholder: String, window: &mut Window, cx: &mut App| {
            cx.new(|cx| InputState::new(window, cx).placeholder(placeholder))
        };
        let name = input(t!("project.name").into_owned(), window, cx);
        let remote = !crate::shell::workspaces::is_local(&crate::app::current_place(cx));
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
        // The name follows the folder or repository until the person types one. The subscriptions hold the fields
        // weakly (a strong handle in a field's own subscription would keep the fields alive for good).
        let follow: Follow = {
            let (form, name, path, repo) = (form.clone(), name.downgrade(), path.downgrade(), repo.downgrade());
            Rc::new(move |window: &mut Window, cx: &mut App| {
                let (Some(name), Some(path), Some(repo)) = (name.upgrade(), path.upgrade(), repo.upgrade()) else {
                    return;
                };
                let suggested = suggested_name(form.borrow().mode, &path.read(cx).value(), &repo.read(cx).value());
                if !follows(&form.borrow(), &suggested) {
                    return;
                }
                form.borrow_mut().applied = suggested.clone();
                name.update(cx, |i, cx| i.set_value(suggested, window, cx));
            })
        };
        {
            let form = form.clone();
            window
                .subscribe(&name, cx, move |_, event: &InputEvent, _, _| {
                    if matches!(event, InputEvent::Change) {
                        form.borrow_mut().named = true;
                    }
                })
                .detach();
        }
        for field in [&path, &repo] {
            let follow = follow.clone();
            window
                .subscribe(field, cx, move |_, event: &InputEvent, window, cx| {
                    if matches!(event, InputEvent::Change) {
                        follow(window, cx);
                    }
                })
                .detach();
        }
        // The folder list (this computer's or the team server's folders): a pick fills the field of the mode open,
        // a clone's folder gets the repository's name.
        let browser = {
            let (form, path, clone_into, repo, follow) = (
                form.clone(),
                path.clone(),
                clone_into.clone(),
                repo.clone(),
                follow.clone(),
            );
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
                // A value set in code emits no change, so the name is followed here, not by the subscription.
                follow(window, cx);
                form.borrow_mut().browsing = false;
                window.refresh();
            });
            let http = view.read(cx).store.read(cx).http.clone();
            cx.new(|cx| crate::ui::folder_browser::FolderBrowser::new(http, !remote, on_pick, window, cx))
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
                let (form, follow) = (form.clone(), follow.clone());
                Rc::new(move |i, window, cx| {
                    {
                        let mut f = form.borrow_mut();
                        f.mode = i;
                        f.browsing = false;
                        f.error = None;
                    }
                    follow(window, cx);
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
            let label = |text: String| crate::ui::field::label(text, p);
            let hint = |text: String| crate::ui::field::hint(text, p);
            // "Choose folder…" opens the in-app folder list under the field (and closes it again).
            let browse = |id: &'static str| {
                let form = form.clone();
                Some(
                    Button::icon_only(id, gpui_kit::assets::IconName::FolderOpen, t!("project.browse").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(move |_, window, _| {
                        let mut f = form.borrow_mut();
                        f.browsing = !f.browsing;
                        window.refresh();
                    }),
                )
            };
            let row = |id: &'static str, input: &Entity<InputState>, button: Option<Button>| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(crate::ui::space::X2))
                    .child(div().flex_1().child(field(window, Input::new(input).id(id).appearance(false))))
                    .children(button)
            };
            let mut body = div()
                .flex()
                .flex_col()
                .gap(px(crate::ui::space::X3))
                .child(field(window, Input::new(&name).id("new-project-name").appearance(false)))
                .child(label(t!("project.where").into_owned()))
                .child(where_);
            body = match state.mode {
                1 => body
                    .child(row("new-project-path", &path, browse("new-project-browse")))
                    .when(state.browsing, |b| b.child(browser.clone())),
                2 => body
                    .child(label(t!("project.repository").into_owned()))
                    .child(field(window, Input::new(&repo).id("new-project-repo").appearance(false)))
                    .child(label(t!("project.cloneInto").into_owned()))
                    .child(row("new-project-clone-into", &clone_into, browse("new-project-browse-clone")))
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
                            // Lands on the project's overview, to write its brief (the web does the same).
                            let route = project["id"].as_str().map_or_else(Route::default, |id| Route::Project { id: id.to_string() });
                            let _ = nav.update(cx, |_, cx| cx.emit(SidebarEvent::Navigate(route)));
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
    /// The person typed a name: it no longer follows the folder or repository.
    named: bool,
    /// The name the folder or repository last suggested (what the name field holds while it follows).
    applied: String,
}

/// Sets the new project's name from its folder or repository, unless the person has typed one.
type Follow = Rc<dyn Fn(&mut Window, &mut App)>;

/// What the name follows: the folder's name for a folder, the repository's for a clone, nothing without a folder
/// (the web's project name, the web app's src/features/project.tsx).
fn suggested_name(mode: usize, folder: &str, repo: &str) -> String {
    match mode {
        1 => std::path::Path::new(folder.trim())
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string(),
        2 => repo_name(repo).unwrap_or_default(),
        _ => String::new(),
    }
}

/// Whether the name takes `suggested` now: not once the person typed one, and not when it already shows it.
fn follows(form: &NewProjectForm, suggested: &str) -> bool {
    !form.named && form.applied != suggested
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
    // The built-in #[test] (the module imports no glob, so nothing shadows it).
    use std::time::Duration;

    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::json;

    use crate::screens::agents::testing::{Sent, frame, recording_engine, store_at};
    use crate::screens::sidebar::Sidebar;
    use crate::shell::servers::Servers;
    use crate::state::prefs::Prefs;
    use crate::ui::layout;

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

    #[test]
    fn the_name_follows_the_folder_or_the_repository_until_it_is_typed() {
        use super::{NewProjectForm, follows, suggested_name};
        assert_eq!(suggested_name(1, "/Users/me/dev/app/", ""), "app");
        assert_eq!(suggested_name(1, "/", ""), "");
        assert_eq!(suggested_name(2, "", "https://github.com/me/zorel.git"), "zorel");
        assert_eq!(suggested_name(0, "/x/app", "https://github.com/me/app.git"), "");

        let mut form = NewProjectForm::default();
        assert!(follows(&form, "app"), "a fresh form follows");
        form.applied = "app".into();
        assert!(!follows(&form, "app"), "a name that shows the suggestion is left alone");
        assert!(follows(&form, "other"), "a new folder changes it");
        form.named = true;
        assert!(!follows(&form, "other"), "a typed name stays");
    }

    /// The globals a sidebar window reads, with this computer as the place.
    fn globals(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        cx.update(|cx| {
            gpui_kit::init(cx);
            cx.set_global(Prefs::default());
            cx.set_global(Servers::default());
            crate::theme::install(cx);
            crate::app::install_test_shell(cx);
        });
    }

    /// A sidebar window over an engine that records what it is sent (the dialog's Add goes there).
    fn sidebar_window(cx: &mut TestAppContext, base: &str) -> (WindowHandle<Root>, Entity<Sidebar>) {
        globals(cx);
        let store = store_at(cx, base, |s| s.loaded = true);
        let (window, sidebar) = cx.update(|cx| {
            let options = gpui_kit::WindowOptions {
                window_bounds: Some(gpui_kit::WindowBounds::Windowed(gpui_kit::Bounds {
                    origin: Default::default(),
                    size: gpui_kit::size(gpui_kit::px(layout::PANEL_W), gpui_kit::px(layout::PANEL_W)),
                })),
                ..Default::default()
            };
            gpui_kit::open_window(options, cx, move |_, cx| cx.new(|cx| Sidebar::new(store.clone(), cx)))
                .expect("the sidebar's window opens")
        });
        (window.downcast::<Root>().expect("the window's root"), sidebar)
    }

    /// Draws a frame (the motion settles first), then the value of the field with this id.
    fn value(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> Option<String> {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window
                .try_find(id.to_string())
                .and_then(|e| e.value().map(str::to_string))
        })
        .expect("the window is open")
    }

    /// A click on an element of the current frame: it takes focus, as a press does.
    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) {
        frame(cx, window);
        let id = id.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the window is open");
    }

    /// Presses a key, or types text into the focused field, one key per character.
    fn press(cx: &mut TestAppContext, window: WindowHandle<Root>, key: &str) {
        let key = key.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.press(&key, cx))
            .expect("the window is open");
    }

    fn type_text(cx: &mut TestAppContext, window: WindowHandle<Root>, text: &str) {
        let text = text.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.input(&text, cx))
            .expect("the window is open");
    }

    /// The first request the engine read with this method and path, once it has arrived (2 s at most).
    fn request_to(cx: &mut TestAppContext, sent: &std::sync::Mutex<Vec<Sent>>, method: &str, path: &str) -> Sent {
        for _ in 0..400 {
            cx.run_until_parked();
            let found = sent
                .lock()
                .expect("the request log")
                .iter()
                .find(|r| r.method == method && r.path == path)
                .cloned();
            if let Some(found) = found {
                return found;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("{method} {path} did not reach the engine in 2 s");
    }

    // The name follows the repository or the folder until the person types one (parity 1.14), on the dialog itself:
    // what the fields hold is what Add sends.
    fn name_follows_the_source(cx: &mut TestAppContext) {
        let (url, sent) = recording_engine();
        let (window, sidebar) = sidebar_window(cx, &url);
        cx.update_window(window.into(), |_, window, cx| {
            Sidebar::new_project(&sidebar, window, cx)
        })
        .expect("the window is open");

        click(cx, window, "new-project-where-option-2");
        click(cx, window, "new-project-repo");
        type_text(cx, window, "https://github.com/me/zorel.git");
        assert_eq!(
            value(cx, window, "new-project-name").as_deref(),
            Some("zorel"),
            "a repository names the project"
        );

        click(cx, window, "new-project-where-option-1");
        click(cx, window, "new-project-path");
        type_text(cx, window, "/Users/me/dev/first");
        assert_eq!(
            value(cx, window, "new-project-name").as_deref(),
            Some("first"),
            "a folder names it, as typed"
        );
        press(cx, window, "secondary-a");
        type_text(cx, window, "/Users/me/dev/second");
        assert_eq!(
            value(cx, window, "new-project-name").as_deref(),
            Some("second"),
            "and goes on following the folder"
        );

        click(cx, window, "new-project-name");
        press(cx, window, "secondary-a");
        type_text(cx, window, "Atlas");
        click(cx, window, "new-project-path");
        press(cx, window, "secondary-a");
        type_text(cx, window, "/Users/me/dev/third");
        assert_eq!(
            value(cx, window, "new-project-name").as_deref(),
            Some("Atlas"),
            "a typed name stays"
        );

        click(cx, window, "add");
        let made = request_to(cx, &sent, "POST", "/api/projects");
        assert_eq!(
            made.body,
            json!({ "name": "Atlas", "brief": "", "path": "/Users/me/dev/third" }),
            "Add sends the name as typed and the folder as it is"
        );
    }

    #[gpui_kit::test]
    async fn the_name_follows_the_source_until_it_is_typed_and_add_sends_it(cx: &mut TestAppContext) {
        name_follows_the_source(cx);
    }
}
