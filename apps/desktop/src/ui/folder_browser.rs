// Picking a folder inside the app (the New project dialog; the web's folder browser, the web app's src/features/project.tsx).
// The engine lists one folder's subfolders (GET /api/folders: names and paths, git repositories marked), so it works the
// same on this computer and on a team server, whose folders the system's picker can't see. An address bar: Back,
// Forward, Up, Home, the path you type, and on this computer the system's picker. What the path says after its last
// "/" is a name: the folders that start with it are the rows, live as you type. Dot-folders stay hidden until the name
// starts with a dot, and come after the others. ↑↓ select a row; Enter or Tab goes into the selected one (the first
// match when a name is typed); ← at an empty name goes up. "Use this folder" picks the selected row, or the folder
// shown when no name is typed. A row's click goes into it, and Back and Forward step through the folders visited.
use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde::Deserialize;

use crate::ui::dialog::field;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::http::Http,
    runtime, theme,
    theme::tokens,
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        space,
    },
};

#[derive(Deserialize, Clone)]
struct Listing {
    dir: String,
    home: String,
    parent: Option<String>,
    folders: Vec<Folder>,
}

#[derive(Deserialize, Clone)]
struct Folder {
    name: String,
    path: String,
    git: bool,
}

pub type OnPick = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

/// How tall the list is: about six rows, then it scrolls.
const LIST_H: f32 = 240.;
/// A row's height and the gap between rows (the list's pitch, for keeping the selected row in view).
const ROW_PITCH: f32 = tokens::CONTROL_H + space::X0_5;

/// What the path says: the folder it names (up to the last "/") and the start of the name typed inside it. A path with
/// no "/" names a folder in the home folder.
fn split(path: &str) -> (String, String) {
    match path.rfind('/') {
        None => ("~".to_string(), path.to_string()),
        Some(cut) => {
            let dir = if cut == 0 {
                "/".to_string()
            } else {
                path[..cut].to_string()
            };
            (dir, path[cut + 1..].to_string())
        }
    }
}

/// The rows for a typed name: the folders whose names start with it (any case). Dot-folders are hidden until the name
/// starts with a dot, and they come after the others.
fn rows(folders: &[Folder], name: &str) -> Vec<Folder> {
    let typed = name.to_lowercase();
    let mut out: Vec<Folder> = folders
        .iter()
        .filter(|f| {
            if typed.is_empty() {
                !f.name.starts_with('.')
            } else {
                f.name.to_lowercase().starts_with(&typed)
            }
        })
        .cloned()
        .collect();
    out.sort_by_key(|f| f.name.starts_with('.'));
    out
}

/// The folders visited, in order, and where the person is among them: Back and Forward step through it, and going
/// somewhere new from the middle drops what was ahead (as a browser's history does).
#[derive(Clone, Debug, PartialEq)]
struct History {
    stack: Vec<String>,
    at: usize,
}

impl History {
    fn new(start: &str) -> Self {
        Self {
            stack: vec![start.to_string()],
            at: 0,
        }
    }

    fn current(&self) -> &str {
        &self.stack[self.at]
    }

    fn open(&mut self, folder: &str) {
        self.stack.truncate(self.at + 1);
        self.stack.push(folder.to_string());
        self.at = self.stack.len() - 1;
    }

    fn can_back(&self) -> bool {
        self.at > 0
    }

    fn can_forward(&self) -> bool {
        self.at + 1 < self.stack.len()
    }

    /// Moves one folder back, or forward; the folder now current, when it moved.
    fn step(&mut self, forward: bool) -> Option<&str> {
        let next = if forward {
            self.can_forward().then_some(self.at + 1)?
        } else {
            self.can_back().then(|| self.at - 1)?
        };
        self.at = next;
        Some(self.current())
    }
}

pub struct FolderBrowser {
    http: Http,
    listing: Option<Listing>,
    /// The folder the last listing asked for: an answer that comes for another one is dropped.
    asked: Option<String>,
    error: Option<String>,
    /// This computer's engine: the system's picker can help.
    local: bool,
    on_pick: OnPick,
    scroll: ScrollHandle,
    /// The address bar: the folder, and the name typed in it.
    path: Entity<InputState>,
    history: History,
    /// The row the arrows selected, by its place among the rows shown.
    selected: Option<usize>,
}

impl FolderBrowser {
    pub fn new(http: Http, local: bool, on_pick: OnPick, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let path = cx.new(|cx| InputState::new(window, cx).placeholder(t!("project.pathPlaceholder").into_owned()));
        cx.subscribe(&path, |this, _, event: &InputEvent, cx| {
            if matches!(event, InputEvent::Change) {
                this.typed(cx);
            }
        })
        .detach();
        let mut this = Self {
            http,
            listing: None,
            asked: None,
            error: None,
            local,
            on_pick,
            scroll: ScrollHandle::new(),
            path,
            history: History::new("~"),
            selected: None,
        };
        this.show("~", window, cx);
        this
    }

    /// Lists `dir` (absolute or "~/…"); a folder that can't be read says why, and the last listing stays out of the way.
    fn fetch(&mut self, dir: String, cx: &mut Context<Self>) {
        self.asked = Some(dir.clone());
        let http = self.http.clone();
        let path = format!("/api/folders?dir={}", crate::net::http::uri_encode(&dir));
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Listing>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                if this.asked.as_deref() != Some(dir.as_str()) {
                    return;
                }
                match got {
                    Ok(Ok(listing)) => {
                        this.listing = Some(listing);
                        this.error = None;
                        this.scroll.set_offset(Point::default());
                    }
                    _ => {
                        this.listing = None;
                        this.error = Some(t!("project.cantOpenFolder").into_owned());
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The person typed: a new folder in the path lists it; a name typed inside the folder only filters the rows.
    fn typed(&mut self, cx: &mut Context<Self>) {
        let value = self.path.read(cx).value();
        let (dir, _) = split(&value);
        self.selected = None;
        if self.asked.as_deref() != Some(dir.as_str()) {
            self.fetch(dir, cx);
        }
        cx.notify();
    }

    /// Shows `folder` in the path (with its "/") and lists it.
    fn show(&mut self, folder: &str, window: &mut Window, cx: &mut Context<Self>) {
        let value = if folder == "/" {
            "/".to_string()
        } else {
            format!("{folder}/")
        };
        self.path
            .update(cx, |input, cx| input.set_value(value.clone(), window, cx));
        let (dir, _) = split(&value);
        self.selected = None;
        self.fetch(dir, cx);
    }

    /// Goes into a folder: it joins the history, so Back returns here.
    fn go_into(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) {
        let folder = match &self.listing {
            Some(listing) => tilde(path, &listing.home),
            None => path.to_string(),
        };
        self.history.open(&folder);
        self.show(&folder, window, cx);
    }

    /// Back or Forward through the folders visited.
    fn step(&mut self, forward: bool, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(folder) = self.history.step(forward).map(str::to_string) {
            self.show(&folder, window, cx);
        }
    }

    fn up(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(parent) = self.listing.as_ref().and_then(|listing| listing.parent.clone()) {
            self.go_into(&parent, window, cx);
        }
    }

    /// The system's picker (this computer only): where it lands is listed here, so you can still pick from there.
    fn system(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: None,
        });
        cx.spawn_in(window, async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(dir) = paths.first() else { return };
            let dir = dir.to_string_lossy().to_string();
            let _ = this.update_in(cx, |this, window, cx| this.go_into(&dir, window, cx));
        })
        .detach();
    }

    /// The rows the name typed in the path shows, from the listing.
    fn rows_for(&self, name: &str) -> Vec<Folder> {
        self.listing
            .as_ref()
            .map(|listing| rows(&listing.folders, name))
            .unwrap_or_default()
    }

    /// The row Enter goes into: the one the arrows selected, else the first match when a name is typed.
    fn pick(&self, rows: &[Folder], name: &str) -> Option<Folder> {
        match self.selected {
            Some(i) => rows.get(i.min(rows.len().checked_sub(1)?)).cloned(),
            None if !name.is_empty() => rows.first().cloned(),
            None => None,
        }
    }

    /// The folder "Use this folder" picks: the one the arrows selected (or the first match), else the folder shown when
    /// no name is typed.
    fn target(&self, rows: &[Folder], name: &str) -> Option<String> {
        match self.pick(rows, name) {
            Some(folder) => Some(folder.path),
            None if name.is_empty() => self.listing.as_ref().map(|listing| listing.dir.clone()),
            None => None,
        }
    }

    /// Keeps the selected row in the list's view: the list scrolls the least it takes (its offset is zero or negative).
    fn reveal(&mut self, row: usize) {
        let top = row as f32 * ROW_PITCH;
        let shown = -f32::from(self.scroll.offset().y);
        let offset = if top < shown {
            -top
        } else if top + tokens::CONTROL_H > shown + LIST_H {
            -(top + tokens::CONTROL_H - LIST_H)
        } else {
            return;
        };
        self.scroll.set_offset(point(Pixels::ZERO, Pixels::from(offset)));
    }

    /// The address bar's keys: ↑↓ select a row, Enter and Tab go into the selected one, and ← at an empty name goes up.
    /// The rest is the input's.
    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let value = self.path.read(cx).value();
        let (_, name) = split(&value);
        let rows = self.rows_for(&name);
        let count = rows.len();
        let moved = match event.keystroke.key.as_str() {
            "down" if count > 0 => Some(self.selected.map_or(0, |i| (i + 1).min(count - 1))),
            "up" if count > 0 => Some(self.selected.map_or(count - 1, |i| i.saturating_sub(1))),
            _ => None,
        };
        if let Some(row) = moved {
            self.selected = Some(row);
            self.reveal(row);
            cx.stop_propagation();
            cx.notify();
            return;
        }
        match event.keystroke.key.as_str() {
            "enter" | "tab" => {
                if let Some(folder) = self.pick(&rows, &name) {
                    cx.stop_propagation();
                    self.go_into(&folder.path, window, cx);
                }
            }
            "left" if name.is_empty() && self.listing.as_ref().is_some_and(|l| l.parent.is_some()) => {
                cx.stop_propagation();
                self.up(window, cx);
            }
            _ => {}
        }
    }
}

/// The folder button beside a path field: opens the system's picker and writes the chosen folder into `target`
/// (typing the path stays possible). This computer's folders only: on a team server the field's folder is the
/// server's, which the system's picker can't see.
pub fn browse_button(id: &'static str, target: &Entity<InputState>) -> Button {
    let target = target.clone();
    Button::icon_only(id, IconName::FolderOpen, t!("paths.browse").into_owned())
        .variant(Variant::Secondary)
        .size(Size::Sm)
        .on_click(move |_, window, cx| {
            let picked = cx.prompt_for_paths(PathPromptOptions {
                files: false,
                directories: true,
                multiple: false,
                prompt: None,
            });
            let target = target.clone();
            window
                .spawn(cx, async move |cx| {
                    let Ok(Ok(Some(paths))) = picked.await else { return };
                    let Some(dir) = paths.first() else { return };
                    let dir = dir.to_string_lossy().to_string();
                    let _ = cx.update(|window, cx| {
                        target.update(cx, |input, cx| input.set_value(dir, window, cx));
                        window.refresh();
                    });
                })
                .detach();
        })
}

/// "/Users/me/dev" → "~/dev".
fn tilde(path: &str, home: &str) -> String {
    match path.strip_prefix(home) {
        Some("") => "~".into(),
        Some(rest) if rest.starts_with('/') => format!("~{rest}"),
        _ => path.to_string(),
    }
}

impl Render for FolderBrowser {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl FolderBrowser {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let value = self.path.read(cx).value();
        let (_, name) = split(&value);
        let rows = self.rows_for(&name);
        let target = self.target(&rows, &name);
        let parent = self.listing.as_ref().and_then(|l| l.parent.clone());
        let head = div()
            .flex()
            .items_center()
            .gap(px(space::X1))
            .child(
                Button::icon_only("folders-back", IconName::ArrowLeft, t!("project.back").into_owned())
                    .size(Size::Sm)
                    .disabled(!self.history.can_back())
                    .on_click(cx.listener(|this, _, window, cx| this.step(false, window, cx))),
            )
            .child(
                Button::icon_only(
                    "folders-forward",
                    IconName::ArrowRight,
                    t!("project.forward").into_owned(),
                )
                .size(Size::Sm)
                .disabled(!self.history.can_forward())
                .on_click(cx.listener(|this, _, window, cx| this.step(true, window, cx))),
            )
            .child(
                Button::icon_only("folders-up", IconName::ArrowUp, t!("project.up").into_owned())
                    .size(Size::Sm)
                    .disabled(parent.is_none())
                    .on_click(cx.listener(|this, _, window, cx| this.up(window, cx))),
            )
            .child(
                Button::icon_only("folders-home", IconName::House, t!("project.home").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.go_into("~", window, cx))),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .capture_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| this.key(event, window, cx)))
                    .child(field(window, Input::new(&self.path).appearance(false))),
            )
            .when(self.local, |h| {
                h.child(
                    Button::icon_only(
                        "folders-system",
                        IconName::Monitor,
                        t!("project.systemPicker").into_owned(),
                    )
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.system(window, cx))),
                )
            })
            .child({
                let pick = self.on_pick.clone();
                Button::new("folders-use", t!("project.useFolder").into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .disabled(target.is_none())
                    .on_click(move |_, window, cx| {
                        if let Some(d) = target.clone() {
                            pick(d, window, cx)
                        }
                    })
            });
        let empty = rows.is_empty();
        let selected = self.selected;
        let list = rows.into_iter().enumerate().map(|(i, f)| {
            let path = f.path.clone();
            let label = t!("project.open", name = f.name.clone()).into_owned();
            div()
                .id(ElementId::from(format!("folder-{}", f.path)))
                .test_support()
                .role(Role::Button)
                .aria_label(label)
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X2_5))
                .h(px(tokens::CONTROL_H))
                .px(px(space::X2_5))
                .rounded(px(tokens::RADIUS_ITEM))
                .cursor_pointer()
                .type_size(Step::Body)
                .when(selected == Some(i), |r| r.bg(p.bg_control))
                .hover(|d| d.bg(p.bg_control))
                .child(
                    icon(if f.git { IconName::GitBranch } else { IconName::Folder }, icon::MD).text_color(p.text_muted),
                )
                .child(div().flex_1().min_w_0().truncate().child(f.name))
                .when(f.git, |r| {
                    r.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_dim)
                            .child(t!("project.gitRepo").into_owned()),
                    )
                })
                .child(icon(IconName::ChevronRight, icon::SM).text_color(p.text_dim))
                .on_click(cx.listener(move |this, _, window, cx| this.go_into(&path, window, cx)))
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(head)
            .child(
                div()
                    .id("folders-list")
                    .h(px(LIST_H))
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .p(px(tokens::INSET_CARD))
                    .rounded(px(tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .bg(p.bg_surface)
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .when(empty, |l| {
                        l.child(
                            div()
                                .px(px(space::X2_5))
                                .py(px(space::X2))
                                .type_size(Step::Body)
                                .text_color(p.text_dim)
                                .child(t!("project.noFolders").into_owned()),
                        )
                    })
                    .children(list),
            )
            .when_some(self.error.clone(), |c, e| {
                c.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
    }
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use gpui_kit::{
        AppContext as _, Bounds, Entity, Focusable as _, TestAppContext, Window, WindowBounds, WindowHandle,
        WindowOptions, base::Root, px, size, test::TestWindowExt,
    };
    use serde_json::json;

    use super::{FolderBrowser, History, rows, split, tilde};
    use crate::net::http::{Credential, Http};
    use crate::ui::layout;

    /// Nothing listens on the discard port: the listings fail at once.
    const NO_ENGINE: &str = "http://127.0.0.1:9";

    fn folder(name: &str) -> super::Folder {
        serde_json::from_value(json!({ "name": name, "path": format!("/home/me/dev/{name}"), "git": false }))
            .expect("a folder")
    }

    #[test]
    fn paths_read_from_home() {
        assert_eq!(tilde("/Users/me", "/Users/me"), "~");
        assert_eq!(tilde("/Users/me/dev", "/Users/me"), "~/dev");
        assert_eq!(tilde("/Users/meow", "/Users/me"), "/Users/meow");
    }

    #[test]
    fn the_path_names_a_folder_and_the_name_typed_in_it() {
        assert_eq!(split("~/dev/ap"), ("~/dev".to_string(), "ap".to_string()));
        assert_eq!(split("~/dev/"), ("~/dev".to_string(), String::new()));
        assert_eq!(split("/ap"), ("/".to_string(), "ap".to_string()), "a name in the root");
        assert_eq!(
            split("ap"),
            ("~".to_string(), "ap".to_string()),
            "no slash: a name in the home folder"
        );
    }

    #[test]
    fn the_rows_start_with_the_name_typed_and_dot_folders_show_only_for_a_dot() {
        let folders = [
            folder("app"),
            folder("api"),
            folder(".cache"),
            folder("Bloom"),
            folder(".apps"),
        ];
        let names = |name: &str| rows(&folders, name).into_iter().map(|f| f.name).collect::<Vec<_>>();
        assert_eq!(
            names(""),
            ["app", "api", "Bloom"],
            "no name: the visible folders, no dot-folders"
        );
        assert_eq!(
            names("a"),
            ["app", "api"],
            "a name filters live, without regard to case"
        );
        assert_eq!(names("ap"), ["app", "api"]);
        assert_eq!(names("app"), ["app"], "a longer name narrows the rows");
        assert_eq!(names("B"), ["Bloom"]);
        assert_eq!(
            names("."),
            [".cache", ".apps"],
            "a dot shows the dot-folders, after none others"
        );
        assert_eq!(names("zz"), Vec::<String>::new());
    }

    #[test]
    fn back_and_forward_step_through_the_folders_visited_and_going_somewhere_new_drops_the_ahead() {
        let mut history = History::new("~");
        assert!(!history.can_back() && !history.can_forward());
        history.open("~/dev");
        history.open("~/dev/app");
        assert_eq!(history.step(false), Some("~/dev"), "Back goes to the folder before");
        assert_eq!(history.step(false), Some("~"));
        assert_eq!(history.step(false), None, "nothing before the first");
        assert_eq!(history.step(true), Some("~/dev"));
        history.open("~/docs");
        assert!(!history.can_forward(), "a new folder drops what was ahead");
        assert_eq!(history.current(), "~/docs");
        assert_eq!(history.step(false), Some("~/dev"));
    }

    fn globals(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        cx.update(|cx| {
            gpui_kit::init(cx);
            cx.set_global(crate::state::prefs::Prefs::default());
            crate::theme::install(cx);
        });
    }

    struct Open {
        window: WindowHandle<Root>,
        browser: Entity<FolderBrowser>,
    }

    fn open(cx: &mut TestAppContext) -> Open {
        globals(cx);
        let (window, browser) = cx.update(|cx| {
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Default::default(),
                    size: size(px(layout::PAGE_W), px(layout::PANEL_W)),
                })),
                ..Default::default()
            };
            let (window, browser): (_, Entity<FolderBrowser>) =
                gpui_kit::open_window(options, cx, |window: &mut Window, cx: &mut gpui_kit::App| {
                    let http = Http::new(NO_ENGINE, Credential::secret("test".to_string()));
                    cx.new(|cx| FolderBrowser::new(http, true, Rc::new(|_, _, _| {}), window, cx))
                })
                .expect("the folder browser's window opens");
            (window, browser)
        });
        Open {
            window: window.downcast::<Root>().expect("the window's root"),
            browser,
        }
    }

    /// Draws a frame and reads it.
    fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
        cx.run_until_parked();
        cx.update_window(window.into(), move |_, window, cx| {
            window.render_frame(cx);
            read(window)
        })
        .expect("the test window is open")
    }

    /// The names of the rows drawn, of those `names` (folders under /home/me/dev).
    fn drawn(cx: &mut TestAppContext, window: WindowHandle<Root>, names: &[&str]) -> Vec<String> {
        let names: Vec<String> = names.iter().map(|n| n.to_string()).collect();
        frame(cx, window, move |window| {
            names
                .into_iter()
                .filter(|name| window.try_find(format!("folder-/home/me/dev/{name}")).is_some())
                .collect()
        })
    }

    /// Sets the path the address bar shows (the browser reads it on each frame, as it does while the person types).
    fn set_path(cx: &mut TestAppContext, window: WindowHandle<Root>, browser: &Entity<FolderBrowser>, text: &str) {
        let (browser, text) = (browser.clone(), text.to_string());
        cx.update_window(window.into(), move |_, window, cx| {
            browser.update(cx, |browser, cx| {
                browser.path.update(cx, |input, cx| input.set_value(text, window, cx));
            });
        })
        .expect("the test window is open");
    }

    /// Back or Forward, as the button does.
    fn step(cx: &mut TestAppContext, window: WindowHandle<Root>, browser: &Entity<FolderBrowser>, forward: bool) {
        let browser = browser.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            browser.update(cx, |browser, cx| browser.step(forward, window, cx));
        })
        .expect("the test window is open");
    }

    #[gpui_kit::test]
    async fn the_folders_filter_live_as_the_name_is_typed_and_back_and_forward_step_through_them(
        cx: &mut TestAppContext,
    ) {
        let open = open(cx);
        let (window, browser) = (open.window, open.browser.clone());
        // The engine's listing of the folder shown. The browser asks for /home/me/dev now, so the start's answer (the
        // engine refuses it here) is dropped.
        browser.update(cx, |browser, _| {
            browser.listing = serde_json::from_value(json!({
                "dir": "/home/me/dev", "home": "/home/me", "parent": "/home/me",
                "folders": [
                    { "name": "api", "path": "/home/me/dev/api", "git": true },
                    { "name": "app", "path": "/home/me/dev/app", "git": false },
                    { "name": "bloom", "path": "/home/me/dev/bloom", "git": false },
                    { "name": ".cache", "path": "/home/me/dev/.cache", "git": false }
                ]
            }))
            .ok();
            browser.asked = Some("/home/me/dev".to_string());
        });
        let every = ["api", "app", "bloom", ".cache"];
        assert_eq!(
            drawn(cx, window, &every),
            ["api", "app", "bloom"],
            "no name typed: no dot-folders"
        );
        set_path(cx, window, &browser, "/home/me/dev/ap");
        assert_eq!(
            drawn(cx, window, &every),
            ["api", "app"],
            "the rows follow the name as it is typed"
        );
        set_path(cx, window, &browser, "/home/me/dev/.");
        assert_eq!(drawn(cx, window, &every), [".cache"], "a dot shows the dot-folders");

        // Back and Forward move through the folders visited, and the path shows the folder they reach.
        browser.update(cx, |browser, _| {
            browser.history = History::new("~");
            browser.history.open("~/dev");
            browser.history.open("~/dev/app");
        });
        step(cx, window, &browser, false);
        assert_eq!(
            browser.read_with(cx, |browser, cx| browser.path.read(cx).value().to_string()),
            "~/dev/"
        );
        step(cx, window, &browser, true);
        assert_eq!(
            browser.read_with(cx, |browser, cx| browser.path.read(cx).value().to_string()),
            "~/dev/app/"
        );
    }

    /// Presses one key in the window (the address bar, when it has focus).
    fn press_key(cx: &mut TestAppContext, window: WindowHandle<Root>, key: &str) {
        let key = key.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.press(&key, cx))
            .expect("the test window is open");
    }

    #[gpui_kit::test]
    async fn the_arrows_select_a_row_and_enter_goes_into_it(cx: &mut TestAppContext) {
        let open = open(cx);
        let (window, browser) = (open.window, open.browser.clone());
        browser.update(cx, |browser, _| {
            browser.listing = serde_json::from_value(json!({
                "dir": "/home/me/dev", "home": "/home/me", "parent": "/home/me",
                "folders": [
                    { "name": "api", "path": "/home/me/dev/api", "git": false },
                    { "name": "app", "path": "/home/me/dev/app", "git": false }
                ]
            }))
            .ok();
            browser.asked = Some("/home/me/dev".to_string());
        });
        set_path(cx, window, &browser, "/home/me/dev/a");
        // The address bar takes the keys while it has focus: ↓ selects the first row, ↓ the second, Enter goes into it.
        cx.update_window(window.into(), {
            let browser = browser.clone();
            move |_, window, cx| {
                let focus = browser.read(cx).path.focus_handle(cx);
                focus.focus(window, cx);
            }
        })
        .expect("the test window is open");
        press_key(cx, window, "down");
        assert_eq!(browser.read_with(cx, |browser, _| browser.selected), Some(0));
        press_key(cx, window, "down");
        assert_eq!(browser.read_with(cx, |browser, _| browser.selected), Some(1));
        press_key(cx, window, "enter");
        assert_eq!(
            browser.read_with(cx, |browser, cx| browser.path.read(cx).value().to_string()),
            "~/dev/app/",
            "Enter goes into the selected folder"
        );
    }
}
