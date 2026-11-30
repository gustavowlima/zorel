// The side panel's Files tab (the web app's src/features/workspace.tsx › FilesTab): the project's files as a tree, folders
// first, what the chat's turns changed marked (A/M/D, and on the folders holding it), the top folders with changes
// open at first; a search keeps what matches (and the folders on its way, open). Each row has its file's icon
// (ui/file_kind). A file opens as a tab after the tree's own, in the kit's code editor (tree-sitter highlighting as Zed,
// line numbers, folding, indent guides, search): edits mark the tab unsaved (a dot), ⌘S saves through the engine, the
// tabs row ends with the button that takes the editor full window (ui/layer, the tabs stay on top); closing an unsaved file asks first. A row's
// right-click: Open, Open in app, Show changes, Reveal, Add to chat, Copy path.
// A row's right-click also makes a file (in its folder), renames it (a dialog; its open tab follows), moves it to Zorel's
// trash with Undo under the tree, and copies its full or relative path. Each change reads the tree again.
use gpui_kit::component::{
    WindowExt as _,
    input::{Input, InputState},
};

use super::*;
use crate::net::types::{ChatsReadFileSuccess, WorkspaceFile, WorkspaceFileStatus as Status};
use crate::ui::dialog::{Sheet, Width, field, sheet};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// The full window's sidebar: dragged by its right edge between these, the editor keeping `EDITOR_MIN` beside it.
const TREE_MIN: f32 = 200.;
const TREE_MAX: f32 = 480.;
const EDITOR_MIN: f32 = 420.;
/// One step of the sidebar's width by the arrow keys on its edge (as the side panel's).
const TREE_KEY_STEP: f32 = 32.;

/// The sidebar's width within its limits for a window this wide (unset: `layout::TREE_W`).
fn tree_width_within(width: f32, window_w: f32) -> f32 {
    let width = if width > 0. { width } else { crate::ui::layout::TREE_W };
    width.clamp(TREE_MIN, tree_max(window_w))
}

/// The widest the sidebar may be: `TREE_MAX`, less when the editor would get under `EDITOR_MIN`, never under `TREE_MIN`.
fn tree_max(window_w: f32) -> f32 {
    (window_w - EDITOR_MIN).clamp(TREE_MIN, TREE_MAX)
}

/// One node of the tree.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub name: String,
    pub path: String,
    /// Its own change, or (a folder) that something inside changed.
    pub status: Option<Status>,
    pub children: Option<Vec<Node>>,
}

/// The files as a tree, folders first then by name.
fn tree_of(files: &[WorkspaceFile]) -> Vec<Node> {
    fn insert(level: &mut Vec<Node>, parts: &[&str], prefix: String, status: Option<Status>) {
        let Some((name, rest)) = parts.split_first() else {
            return;
        };
        let path = if prefix.is_empty() {
            name.to_string()
        } else {
            format!("{prefix}/{name}")
        };
        let leaf = rest.is_empty();
        let at = match level
            .iter()
            .position(|n| n.name == *name && n.children.is_some() != leaf)
        {
            Some(i) => i,
            None => {
                level.push(Node {
                    name: name.to_string(),
                    path: path.clone(),
                    status: if leaf { status } else { None },
                    children: (!leaf).then(Vec::new),
                });
                level.len() - 1
            }
        };
        if !leaf {
            let node = &mut level[at];
            if status.is_some() && node.status.is_none() {
                node.status = Some(Status::Modified);
            }
            insert(node.children.as_mut().expect("a folder"), rest, path, status);
        }
    }
    fn sort(level: &mut [Node]) {
        level.sort_by(|a, b| {
            b.children
                .is_some()
                .cmp(&a.children.is_some())
                .then_with(|| a.name.cmp(&b.name))
        });
        for n in level.iter_mut() {
            if let Some(c) = &mut n.children {
                sort(c);
            }
        }
    }
    let mut top = Vec::new();
    for f in files {
        let parts: Vec<&str> = f.path.split('/').filter(|s| !s.is_empty()).collect();
        insert(&mut top, &parts, String::new(), f.status);
    }
    sort(&mut top);
    top
}

/// What a search keeps: matching files and folders (a matching folder keeps all it holds), and the folders on the
/// way to them.
pub fn matching(nodes: &[Node], q: &str) -> Vec<Node> {
    nodes
        .iter()
        .filter_map(|n| {
            if n.name.to_lowercase().contains(q) {
                return Some(n.clone());
            }
            let kids = matching(n.children.as_deref()?, q);
            (!kids.is_empty()).then(|| Node {
                children: Some(kids),
                ..n.clone()
            })
        })
        .collect()
}

/// Moves a row sideways by `by` px (negative: forward), within its scroll range.
fn move_strip(strip: &ScrollHandle, by: f32) {
    let (offset, max) = (strip.offset(), strip.max_offset());
    let x = (f32::from(offset.x) + by).clamp(-f32::from(max.x), 0.);
    strip.set_offset(point(px(x), offset.y));
}

/// One of the open-file tabs' arrows: it moves the row by `by` px, and is dim when there is no more to show that way.
fn strip_arrow(
    id: &'static str,
    icon: IconName,
    label: String,
    enabled: bool,
    by: f32,
    cx: &mut Context<ChatScreen>,
) -> Button {
    Button::icon_only(id, icon, label)
        .variant(Variant::Ghost)
        .size(Size::Xs)
        .disabled(!enabled)
        .on_click(cx.listener(move |this, _, _, cx| {
            move_strip(&this.files.strip, by);
            cx.notify();
        }))
}

/// The Files tab's state.
#[derive(Default)]
pub struct Files {
    pub(super) list: Option<Rc<Vec<Node>>>,
    loading: bool,
    /// Open folders (None: not chosen yet, so the top folders with changes open).
    expanded: Option<HashSet<String>>,
    /// Open files, and the one shown (None: the tree).
    open: Vec<String>,
    shown: Option<String>,
    pub(super) docs: HashMap<String, Doc>,
    /// The editor fills the window: the tree is a sidebar beside the open files.
    pub(super) full: bool,
    /// The sidebar tree is hidden (full window only; kept for the session).
    pub(super) tree_hidden: bool,
    /// The open-file tabs' row scroll: the wheel and the arrows move it sideways.
    pub(super) strip: ScrollHandle,
    /// The sidebar's width as dragged (0: not yet, `layout::TREE_W`); kept for the session, not across launches.
    tree_width: f32,
    /// A drag of the sidebar's edge: where the pointer pressed and the width then.
    tree_resizing: Option<(f32, f32)>,
    /// What the last change of the tree or a save failed with: a line under the tree or the file's head.
    error: Option<String>,
    /// The last delete's trash id and how many items it moved: a bar says so, and Undo restores them.
    trashed: Option<(String, usize)>,
    /// The rows picked (Shift, Command or the keys), in the order picked; the row the keys act on; where Shift starts.
    selected: Vec<String>,
    cursor: Option<String>,
    anchor: Option<String>,
    /// The tree's focus: its keys (arrows, Enter, Delete, F2) work while it has it.
    focus: Option<FocusHandle>,
    /// Find in files: the full window's sidebar on Search (screens/chat/find.rs).
    pub(super) find: super::find::Find,
}

/// The rows dragged together, dropped on a folder (or on the tree's empty area, which is the top folder).
#[derive(Clone)]
pub struct Dragged(pub Vec<String>);

/// What a drag shows under the pointer: the name of its first row.
struct DragGhost(String);

impl Render for DragGhost {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl DragGhost {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        div()
            .px(px(space::X2))
            .py(px(space::X1))
            .rounded(px(tokens::RADIUS_ROW))
            .bg(p.bg_surface)
            .border_1()
            .border_color(p.border)
            .type_size(TypeScale::Small)
            .text_color(p.text)
            .child(self.0.clone())
    }
}

/// The folder's default open rows: the top folders that hold changes.
fn default_expanded(list: &[Node]) -> HashSet<String> {
    list.iter()
        .filter(|n| n.children.is_some() && n.status.is_some())
        .map(|n| n.path.clone())
        .collect()
}

/// The rows the tree shows, top to bottom, with whether each is a folder (a search shows every match open).
fn visible_rows(nodes: &[Node], expanded: &HashSet<String>, searching: bool, out: &mut Vec<(String, bool)>) {
    for n in nodes {
        out.push((n.path.clone(), n.children.is_some()));
        if let Some(kids) = &n.children
            && (searching || expanded.contains(&n.path))
        {
            visible_rows(kids, expanded, searching, out);
        }
    }
}

/// The paths from `from` to `to` in the order the tree shows them (either way round).
fn between(rows: &[(String, bool)], from: &str, to: &str) -> Vec<String> {
    let at = |p: &str| rows.iter().position(|(r, _)| r == p);
    match (at(from), at(to)) {
        (Some(a), Some(b)) => rows[a.min(b)..=a.max(b)].iter().map(|(p, _)| p.clone()).collect(),
        _ => vec![to.to_string()],
    }
}

/// An open file: its text as last read or saved, and the editor once it is drawn.
pub(super) enum Doc {
    Loading,
    /// Binary, too large, or unreadable: "Open in app" instead.
    CantShow,
    Ready {
        saved: String,
        editor: Option<Entity<gpui_kit::component::input::EditorState>>,
        dirty: bool,
        saving: bool,
        _changes: Option<Subscription>,
    },
}

impl Doc {
    fn dirty(&self) -> bool {
        matches!(self, Doc::Ready { dirty: true, .. })
    }
}

/// A file's git status as its mark (none for an unchanged file).
fn file_mark(status: Option<Status>, p: &Palette) -> Option<Div> {
    let (letter, color) = match status? {
        Status::Added => ("A", p.success),
        Status::Modified => ("M", p.warning),
        Status::Deleted => ("D", p.danger),
    };
    Some(super::side::status_mark(letter, color))
}

impl ChatScreen {
    fn project_id(&self, cx: &App) -> Option<String> {
        self.store
            .read(cx)
            .chat(&self.chat_id)
            .and_then(|c| c.project_id.clone())
    }

    /// The project's files for "@" are read when the chat opens, when its project has a folder (the web's FilesOf).
    pub(super) fn ensure_mention_files(&mut self, cx: &mut Context<Self>) {
        let store = self.store.read(cx);
        let folder = self
            .project_id(cx)
            .and_then(|id| store.projects.iter().find(|p| p.id == id))
            .is_some_and(|p| p.path.is_some());
        if folder {
            self.load_files(cx);
        }
    }

    /// Reads the project's file list (again).
    pub(super) fn load_files(&mut self, cx: &mut Context<Self>) {
        let Some(project) = self.project_id(cx) else { return };
        if self.files.loading {
            return;
        }
        self.files.loading = true;
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/projects/{project}/files?chatId={}", self.chat_id);
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<WorkspaceFile>>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.files.loading = false;
                match got {
                    Ok(Ok(files)) => {
                        // The "@" list reads the same files (the composer offers the ones still there).
                        *this.mention_files.borrow_mut() = files
                            .iter()
                            .filter(|f| !matches!(f.status, Some(Status::Deleted)))
                            .map(|f| f.path.clone())
                            .collect();
                        this.files.list = Some(Rc::new(tree_of(&files)));
                    }
                    Ok(Err(e)) => eprintln!("files: {e}"),
                    Err(_) => {}
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn open_file(&mut self, path: String, cx: &mut Context<Self>) {
        if !self.files.open.contains(&path) {
            self.files.open.push(path.clone());
        }
        self.files.shown = Some(path.clone());
        if !self.files.docs.contains_key(&path) {
            self.read_doc(path, cx);
        }
        cx.notify();
    }

    /// Reads a file's text into its tab (the tab shows Loading until then).
    fn read_doc(&mut self, path: String, cx: &mut Context<Self>) {
        self.files.docs.insert(path.clone(), Doc::Loading);
        let http = self.store.read(cx).http.clone();
        let url = format!(
            "/api/chats/{}/file?path={}",
            self.chat_id,
            crate::net::http::uri_encode(&path)
        );
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<ChatsReadFileSuccess>(&url).await }).await;
            let doc = match got {
                Ok(Ok(f)) => f.contents.map_or(Doc::CantShow, |saved| Doc::Ready {
                    saved,
                    editor: None,
                    dirty: false,
                    saving: false,
                    _changes: None,
                }),
                _ => Doc::CantShow,
            };
            let _ = this.update(cx, |this, cx| {
                this.files.docs.insert(path, doc);
                cx.notify();
            });
        })
        .detach();
    }

    /// After a turn or an undo changed the folder: the open files nobody edited are read again, so their tabs show
    /// what the agent wrote (an unsaved one keeps its own text).
    pub(super) fn reread_open_files(&mut self, cx: &mut Context<Self>) {
        let clean: Vec<String> = self
            .files
            .open
            .iter()
            .filter(|p| {
                matches!(
                    self.files.docs.get(*p),
                    Some(Doc::Ready { dirty: false, .. }) | Some(Doc::CantShow)
                )
            })
            .cloned()
            .collect();
        for path in clean {
            self.read_doc(path, cx);
        }
    }

    /// Closes a file's tab; an unsaved one asks first (Save, Don't save, Cancel).
    fn ask_close(&mut self, path: String, window: &mut Window, cx: &mut Context<Self>) {
        if !self.files.docs.get(&path).is_some_and(Doc::dirty) {
            return self.close_file(&path, cx);
        }
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        let answers = [
            t!("explorer.save").into_owned(),
            t!("explorer.dontSave").into_owned(),
            t!("common.cancel").into_owned(),
        ];
        let answers: Vec<&str> = answers.iter().map(String::as_str).collect();
        let answer = window.prompt(
            PromptLevel::Warning,
            &t!("explorer.unsavedTitle", name = name),
            Some(&t!("explorer.unsavedBody")),
            &answers,
            cx,
        );
        cx.spawn_in(window, async move |this, cx| {
            let Ok(choice) = answer.await else { return };
            let _ = this.update_in(cx, |this, window, cx| match choice {
                0 => this.save_file(path.clone(), true, window, cx), // closes only once the save landed
                1 => this.close_file(&path, cx),
                _ => {}
            });
        })
        .detach();
    }

    /// Saves an open file through the engine; the tab's dot goes once it is written. Before the write, the file as it
    /// is on disk is read: changed since it was read or saved, the person decides (see `ask_conflict`), so an agent's
    /// or another program's change is never overwritten without a word.
    fn save_file(&mut self, path: String, then_close: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(Doc::Ready {
            editor: Some(editor),
            saving,
            saved,
            ..
        }) = self.files.docs.get_mut(&path)
        else {
            return;
        };
        if *saving {
            return;
        }
        *saving = true;
        let text = editor.read(cx).value().to_string();
        let base = saved.clone();
        let http = self.store.read(cx).http.clone();
        let read = format!(
            "/api/chats/{}/file?path={}",
            self.chat_id,
            crate::net::http::uri_encode(&path)
        );
        cx.notify();
        cx.spawn_in(window, async move |this, cx| {
            let disk = runtime::spawn(async move { http.get::<ChatsReadFileSuccess>(&read).await }).await;
            let _ = this.update_in(cx, |this, window, cx| {
                // A file that can't be read here (binary, over 1 MB, gone) can't be compared: it is written.
                let on_disk = match disk {
                    Ok(Ok(file)) => file.contents,
                    _ => None,
                };
                match on_disk {
                    Some(now) if now != base => this.ask_conflict(path, text, then_close, window, cx),
                    _ => this.write_file(path, text, then_close, cx),
                }
            });
        })
        .detach();
    }

    /// The file changed on disk since it was read or saved: Overwrite writes the editor's text, Load from disk drops the
    /// editor's text for the disk's, and Cancel keeps the editing going (the tab stays unsaved).
    fn ask_conflict(
        &mut self,
        path: String,
        text: String,
        then_close: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Some(Doc::Ready { saving, .. }) = self.files.docs.get_mut(&path) {
            *saving = false;
        }
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        let answers = [
            t!("explorer.overwrite").into_owned(),
            t!("explorer.loadDisk").into_owned(),
            t!("common.cancel").into_owned(),
        ];
        let answers: Vec<&str> = answers.iter().map(String::as_str).collect();
        let answer = window.prompt(
            PromptLevel::Warning,
            &t!("explorer.changedTitle", name = name),
            Some(&t!("explorer.changedBody")),
            &answers,
            cx,
        );
        cx.spawn(async move |this, cx| {
            let Ok(choice) = answer.await else { return };
            let _ = this.update(cx, |this, cx| match choice {
                0 => this.write_file(path.clone(), text, then_close, cx),
                // Dropping the tab's text and reading the file again loads what is on disk now.
                1 => {
                    this.files.docs.remove(&path);
                    this.read_doc(path.clone(), cx);
                }
                _ => {}
            });
        })
        .detach();
    }

    /// Writes the editor's text to the engine; the tab's dot goes once it landed, and a refusal says so under the tree
    /// and above the file.
    fn write_file(&mut self, path: String, text: String, then_close: bool, cx: &mut Context<Self>) {
        if let Some(Doc::Ready { saving, .. }) = self.files.docs.get_mut(&path) {
            *saving = true;
        }
        let http = self.store.read(cx).http.clone();
        let url = format!("/api/chats/{}/file", self.chat_id);
        let body = json!({ "path": path, "contents": text });
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move { http.put::<_, serde_json::Value>(&url, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                let landed = matches!(done, Ok(Ok(_)));
                if let Some(Doc::Ready {
                    saved,
                    editor,
                    dirty,
                    saving,
                    ..
                }) = this.files.docs.get_mut(&path)
                {
                    *saving = false;
                    match done {
                        Ok(Ok(_)) => {
                            *saved = text;
                            *dirty = editor
                                .as_ref()
                                .is_some_and(|e| e.read(cx).value().as_ref() != saved.as_str());
                            this.files.error = None;
                        }
                        // A failed save keeps the dot (the file is still unsaved) and says so.
                        Ok(Err(e)) => {
                            eprintln!("save {path}: {e}");
                            this.files.error = Some(t!("explorer.saveFailed").into_owned());
                        }
                        Err(e) => {
                            eprintln!("save {path}: {e}");
                            this.files.error = Some(t!("explorer.saveFailed").into_owned());
                        }
                    }
                }
                if landed && then_close {
                    this.close_file(&path, cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn close_file(&mut self, path: &str, cx: &mut Context<Self>) {
        self.files.docs.remove(path);
        let at = self.files.open.iter().position(|p| p == path).unwrap_or(0);
        self.files.open.retain(|p| p != path);
        if self.files.shown.as_deref() == Some(path) {
            self.files.shown = self
                .files
                .open
                .get(at.min(self.files.open.len().saturating_sub(1)))
                .cloned();
        }
        cx.notify();
    }

    /// The engine's open / reveal on a path of the chat's folder.
    fn fs_op(&mut self, op: &'static str, path: String, cx: &mut Context<Self>) {
        self.fs_change(json!({ "op": op, "path": path }), cx);
    }

    /// One operation on the chat's folder (the engine's fs endpoint). Creating, renaming, deleting or restoring reads the
    /// tree again; a refusal shows a line under the tree. A delete keeps its trash id for Undo.
    pub(super) fn fs_change(&mut self, body: serde_json::Value, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let url = format!("/api/chats/{}/fs", self.chat_id);
        let op = body["op"].as_str().unwrap_or_default().to_string();
        cx.spawn(async move |this, cx| {
            let sent = body.clone();
            let done = runtime::spawn(async move { http.post::<_, serde_json::Value>(&url, &sent).await }).await;
            let _ = this.update(cx, |this, cx| {
                match done {
                    Ok(Ok(answer)) => {
                        this.files.error = None;
                        if op == "delete" {
                            let count = body["paths"].as_array().map_or(0, Vec::len);
                            this.files.trashed = answer["trashId"].as_str().map(|id| (id.to_string(), count));
                            // The tabs of the deleted files, and of the files inside a deleted folder, close.
                            let deleted: Vec<&str> = body["paths"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(|p| p.as_str())
                                .collect();
                            let gone: Vec<String> = this
                                .files
                                .open
                                .iter()
                                .filter(|open| {
                                    deleted.iter().any(|p| {
                                        open.as_str() == *p || open.strip_prefix(*p).is_some_and(|r| r.starts_with('/'))
                                    })
                                })
                                .cloned()
                                .collect();
                            for path in gone {
                                this.close_file(&path, cx);
                            }
                        } else if matches!(op.as_str(), "create" | "rename" | "restore") {
                            // A change of its own ends the bar that offers to undo the last delete; open and reveal don't.
                            this.files.trashed = None;
                        }
                        if op == "rename" {
                            let (from, to) = (
                                body["path"].as_str().unwrap_or_default(),
                                body["to"].as_str().unwrap_or_default(),
                            );
                            this.follow_rename(from, to, cx);
                        }
                        // A moved file's open tab follows it into the folder.
                        if op == "move" {
                            let folder = body["to"].as_str().unwrap_or_default().to_string();
                            let moved: Vec<String> = body["paths"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(|p| p.as_str().map(str::to_string))
                                .collect();
                            for from in moved {
                                let name = from.rsplit('/').next().unwrap_or(&from).to_string();
                                let to = if folder.is_empty() {
                                    name
                                } else {
                                    format!("{folder}/{name}")
                                };
                                this.follow_rename(&from, &to, cx);
                            }
                        }
                        // The paths changed: the picked rows are the old paths, so the pick goes.
                        if matches!(op.as_str(), "create" | "rename" | "delete" | "restore" | "move") {
                            this.files.selected.clear();
                            this.files.anchor = None;
                            this.load_files(cx);
                        }
                    }
                    Ok(Err(e)) => {
                        eprintln!("fs {op}: {e}");
                        this.files.error = Some(t!("explorer.failed").into_owned());
                    }
                    Err(e) => {
                        eprintln!("fs {op}: {e}");
                        this.files.error = Some(t!("explorer.failed").into_owned());
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// A file or folder was renamed: its open tab and the tab shown follow it.
    fn follow_rename(&mut self, from: &str, to: &str, cx: &mut Context<Self>) {
        let moved = |p: &String| p == from || p.strip_prefix(from).is_some_and(|rest| rest.starts_with('/'));
        let renamed = |p: &str| match p.strip_prefix(from) {
            Some(rest) if rest.is_empty() || rest.starts_with('/') => format!("{to}{rest}"),
            _ => p.to_string(),
        };
        for path in self.files.open.iter_mut().filter(|p| moved(p)) {
            *path = renamed(path);
        }
        if let Some(shown) = self.files.shown.as_mut().filter(|p| moved(p)) {
            *shown = renamed(shown);
        }
        let docs: Vec<(String, Doc)> = self.files.docs.drain().collect();
        for (path, doc) in docs {
            let key = if moved(&path) { renamed(&path) } else { path };
            self.files.docs.insert(key, doc);
        }
        cx.notify();
    }

    /// The folder a path sits in ("" is the root).
    fn parent_of(path: &str) -> String {
        path.rsplit_once('/')
            .map_or_else(String::new, |(parent, _)| parent.to_string())
    }

    /// The project's folder on this computer (the root of the chat's files), for a full path.
    fn project_folder(&self, cx: &App) -> Option<String> {
        let store = self.store.read(cx);
        let id = self.project_id(cx)?;
        store.projects.iter().find(|p| p.id == id)?.path.clone()
    }

    /// Whether the tree marks a file as changed by this chat's turns.
    fn marked_changed(&self, path: &str) -> bool {
        fn marked(nodes: &[Node], path: &str) -> bool {
            nodes.iter().any(|n| match &n.children {
                Some(kids) => marked(kids, path),
                None => n.path == path && n.status.is_some(),
            })
        }
        self.files.list.as_deref().is_some_and(|list| marked(list, path))
    }

    /// New file: a dialog takes its path under `folder` (missing folders are made).
    pub(super) fn new_file_in(&mut self, folder: String, window: &mut Window, cx: &mut Context<Self>) {
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("explorer.newFileHint").into_owned()));
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, _cx| {
            let (input_read, view, folder) = (input.clone(), view.clone(), folder.clone());
            sheet(
                dialog,
                window,
                Width::Sm,
                Sheet {
                    title: t!("explorer.newFile").into_owned(),
                    description: Some(t!("explorer.newFileHint").into_owned()),
                    body: Some(field(window, Input::new(&input).appearance(false)).into_any_element()),
                    actions: vec![
                        Button::new("file-new-cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("file-new-create", t!("explorer.create").into_owned())
                            .variant(Variant::Primary)
                            .on_click(move |_, window, cx| {
                                let typed = input_read.read(cx).value().trim().trim_matches('/').to_string();
                                if typed.is_empty() {
                                    return;
                                }
                                let path = if folder.is_empty() {
                                    typed
                                } else {
                                    format!("{folder}/{typed}")
                                };
                                let _ = view.update(cx, |this, cx| {
                                    this.fs_change(json!({ "op": "create", "path": path }), cx);
                                });
                                window.close_dialog(cx);
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }

    /// Rename: a dialog takes the new name (in the same folder); the open tab follows it.
    fn rename_in(&mut self, path: String, window: &mut Window, cx: &mut Context<Self>) {
        let name = path.rsplit('/').next().unwrap_or(&path).to_string();
        let input = cx.new(|cx| InputState::new(window, cx).placeholder(name.clone()));
        input.update(cx, |s, cx| s.set_value(name, window, cx));
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, _cx| {
            let (input_read, view, path) = (input.clone(), view.clone(), path.clone());
            sheet(
                dialog,
                window,
                Width::Sm,
                Sheet {
                    title: t!("explorer.rename").into_owned(),
                    description: None,
                    body: Some(field(window, Input::new(&input).appearance(false)).into_any_element()),
                    actions: vec![
                        Button::new("file-rename-cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("file-rename-save", t!("explorer.rename").into_owned())
                            .variant(Variant::Primary)
                            .on_click(move |_, window, cx| {
                                let typed = input_read.read(cx).value().trim().to_string();
                                let parent = ChatScreen::parent_of(&path);
                                if typed.is_empty() || typed.contains('/') {
                                    return;
                                }
                                let to = if parent.is_empty() {
                                    typed
                                } else {
                                    format!("{parent}/{typed}")
                                };
                                let _ = view.update(cx, |this, cx| {
                                    this.fs_change(json!({ "op": "rename", "path": path, "to": to }), cx);
                                });
                                window.close_dialog(cx);
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }

    /// Delete: the paths go to Zorel's trash; the bar offers Undo until the next change.
    fn trash(&mut self, paths: Vec<String>, cx: &mut Context<Self>) {
        self.fs_change(json!({ "op": "delete", "paths": paths }), cx);
    }

    /// Undo of a delete: the trash puts the items back.
    pub(super) fn undo_trash(&mut self, cx: &mut Context<Self>) {
        if let Some((id, _)) = self.files.trashed.clone() {
            self.fs_change(json!({ "op": "restore", "id": id }), cx);
        }
    }

    /// Shows the newest turn that changed a file, narrowed to it.
    fn show_changes_of(&mut self, path: String, cx: &mut Context<Self>) {
        let turn = self
            .feed
            .log
            .borrow()
            .messages
            .iter()
            .rev()
            .find(|m| m.changes.iter().any(|c| c.path == path))
            .and_then(|m| m.turn_id.clone());
        if let Some(turn) = turn {
            self.view_turn(turn.clone(), cx);
            if let Some(side) = &mut self.side {
                side.focus = Some((turn, Some(path)));
            }
        }
    }

    fn tree_width(&self, window: &Window) -> f32 {
        tree_width_within(self.files.tree_width, f32::from(window.viewport_size().width))
    }

    /// The sidebar's edge was let go (or the pointer left the window pressed): the drag ends.
    fn end_tree_resize(&mut self) {
        self.files.tree_resizing = None;
    }

    pub(super) fn files_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.files.list.is_none() {
            self.load_files(cx);
        }
        // The tree's tab, then each open file.
        let shown = self.files.shown.clone();
        let full = self.files.full;
        let mut strip: Vec<AnyElement> = Vec::new();
        // In the full window the tree is the sidebar, so its tab is not in the row.
        if !full {
            strip.push(
                div()
                    .id("files-tree-tab")
                    .role(Role::Tab)
                    .aria_label(t!("workspace.files").into_owned())
                    .aria_selected(shown.is_none())
                    .flex_none()
                    .px(px(space::X2_5))
                    .h(px(tokens::CONTROL_H_SM))
                    .flex()
                    .items_center()
                    .rounded(px(tokens::RADIUS_CONTROL_SM))
                    .type_size(TypeScale::Body)
                    .map(|d| {
                        if shown.is_none() {
                            d.bg(p.bg_control).text_color(p.text)
                        } else {
                            d.text_color(p.text_muted)
                        }
                    })
                    .hover(|s| s.bg(p.bg_control))
                    .child(t!("workspace.files").into_owned())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.files.shown = None;
                        cx.notify();
                    }))
                    .into_any_element(),
            );
        }
        for path in self.files.open.clone() {
            let name = path.rsplit('/').next().unwrap_or(&path).to_string();
            let selected = shown.as_deref() == Some(path.as_str());
            let dirty = self.files.docs.get(&path).is_some_and(Doc::dirty);
            let (show, close) = (path.clone(), path.clone());
            strip.push(
                div()
                    .id(SharedString::from(format!("files-tab-{path}")))
                    .role(Role::Tab)
                    .aria_label(name.clone())
                    .aria_selected(selected)
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(px(space::X1))
                    .pl(px(space::X2_5))
                    .pr(px(space::X1))
                    .h(px(tokens::CONTROL_H_SM))
                    .rounded(px(tokens::RADIUS_CONTROL_SM))
                    .type_size(TypeScale::Body)
                    .map(|d| {
                        if selected {
                            d.bg(p.bg_control).text_color(p.text)
                        } else {
                            d.text_color(p.text_muted)
                        }
                    })
                    .hover(|s| s.bg(p.bg_control))
                    .child(crate::ui::file_kind::element(&path, icon::XS, p.text_muted))
                    .child(div().max_w(px(160.)).truncate().child(name.clone()))
                    // Unsaved: a dot where the close button sits (closing still asks).
                    .when(dirty, |t| {
                        t.child(
                            div()
                                .flex_none()
                                .size(px(7.))
                                .mx(px(space::X1_5))
                                .rounded_full()
                                .bg(p.text_secondary),
                        )
                    })
                    .when(!dirty, |t| {
                        t.child(
                            Button::icon_only(
                                SharedString::from(format!("files-close-{path}")),
                                IconName::X,
                                t!("explorer.closeFile", name = name).into_owned(),
                            )
                            .size(Size::Xs)
                            .on_click(
                                cx.listener(move |this, _, window, cx| this.ask_close(close.clone(), window, cx)),
                            ),
                        )
                    })
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.files.shown = Some(show.clone());
                        cx.notify();
                    }))
                    .into_any_element(),
            );
        }
        let tree_shown = full && !self.files.tree_hidden;
        let body = match (&shown, full) {
            (Some(path), _) => self.file_view(path, window, cx),
            (None, false) => self.tree_view(window, cx),
            (None, true) => div()
                .flex()
                .size_full()
                .items_center()
                .justify_center()
                .px(px(space::X6))
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("explorer.noFile").into_owned())
                .into_any_element(),
        };
        // The expand button ends the tabs row, so the tabs stay where they are when the editor takes the window.
        let expand = Button::icon_only(
            "file-full",
            if full { IconName::Minimize2 } else { IconName::Maximize2 },
            if full {
                t!("explorer.exitFull")
            } else {
                t!("explorer.full")
            }
            .into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Xs)
        .on_click(cx.listener(|this, _, _, cx| {
            this.files.full = !this.files.full;
            cx.notify();
        }))
        .into_any_element();
        // Like an editor's explorer toggle: first in the row, full window only.
        let toggle = full.then(|| {
            Button::icon_only(
                "files-tree-toggle",
                if tree_shown {
                    IconName::PanelLeftClose
                } else {
                    IconName::PanelLeftOpen
                },
                if tree_shown {
                    t!("explorer.hideTree")
                } else {
                    t!("explorer.showTree")
                }
                .into_owned(),
            )
            .variant(Variant::Ghost)
            .size(Size::Xs)
            .on_click(cx.listener(|this, _, _, cx| {
                this.files.tree_hidden = !this.files.tree_hidden;
                cx.notify();
            }))
            .into_any_element()
        });
        // The tabs scroll sideways: a vertical wheel turns into sideways movement, and the arrows appear with two or
        // more files (each dims when there is no more to show that way).
        let scroll = self.files.strip.clone();
        let (offset, max) = (f32::from(scroll.offset().x), f32::from(scroll.max_offset().x));
        let (can_back, can_forward) = (offset < -0.5, -offset < max - 0.5);
        let arrows = self.files.open.len() > 1;
        let back = strip_arrow(
            "files-tabs-back",
            IconName::ChevronLeft,
            t!("explorer.tabsBack").into_owned(),
            can_back,
            space::X12,
            cx,
        );
        let forward = strip_arrow(
            "files-tabs-forward",
            IconName::ChevronRight,
            t!("explorer.tabsForward").into_owned(),
            can_forward,
            -space::X12,
            cx,
        );
        let wheel = scroll.clone();
        let tabs = div()
            .flex()
            .items_center()
            .gap(px(space::X1))
            .children(toggle)
            .children(arrows.then_some(back))
            .child(
                div()
                    .id("files-strip")
                    .flex()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X1))
                    .overflow_x_scroll()
                    .track_scroll(&scroll)
                    .on_scroll(move |event: &ScrollEvent, window, cx| {
                        let delta = event.delta.pixel_delta(window.line_height());
                        if f32::from(delta.x) == 0. && f32::from(delta.y) != 0. {
                            move_strip(&wheel, f32::from(delta.y));
                            window.refresh();
                            cx.stop_propagation();
                        }
                    })
                    .children(strip),
            )
            .children(arrows.then_some(forward))
            .child(expand);
        if full {
            let close = cx.entity().downgrade();
            // The tree is a left sidebar (search and reload on top) and the editor takes the rest. Its right edge drags
            // (or takes the arrow keys) to change its width, TREE_MIN to TREE_MAX, kept for the session.
            // The tree folds away by its width (GLIDE_MS) and fades with it; its content keeps its own width, so the
            // rows slide under the edge instead of rewrapping. Fully folded, it is not drawn at all, nor is its edge.
            let shown: f32 = gpui_kit::base::transition(
                ElementId::from("file-tree-fold"),
                if tree_shown { 1. } else { 0. },
                gpui_kit::base::Transition::new(crate::ui::motion::ms(crate::ui::motion::GLIDE_MS)),
                window,
                cx,
            );
            let width = self.tree_width(window);
            let drawn = shown > 0.001;
            let tree_w = px(width);
            let sidebar = drawn.then(|| {
                let eased = crate::ui::motion::ease_out_cubic(shown);
                // Its hairline is the edge's (drawn over the editor's first column, so the grip lies above both).
                div()
                    .flex_none()
                    .w(tree_w * eased)
                    .h_full()
                    .overflow_hidden()
                    .opacity(eased)
                    .child(
                        div()
                            .w(tree_w)
                            .h_full()
                            .flex()
                            .flex_col()
                            .child(self.sidebar_switch(cx))
                            .child(div().flex_1().min_h_0().child(if self.files.find.on {
                                self.find_view(window, cx)
                            } else {
                                self.tree_view(window, cx)
                            })),
                    )
            });
            let edge = drawn.then(|| {
                let focus = window.use_keyed_state(
                    SharedString::from(format!("file-tree-edge-{}", self.chat_id)),
                    cx,
                    |_, cx| cx.focus_handle().tab_stop(true),
                );
                let focus = focus.read(cx).clone();
                let max = tree_max(f32::from(window.viewport_size().width));
                crate::ui::splitter::edge(
                    "file-tree-edge",
                    t!("explorer.resizeTree").into_owned(),
                    (width, TREE_MIN, max),
                    &focus,
                    p,
                )
                .left(px(-space::X1))
                .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                    let step = match e.keystroke.key.as_str() {
                        "right" => TREE_KEY_STEP,
                        "left" => -TREE_KEY_STEP,
                        _ => return,
                    };
                    let max = tree_max(f32::from(window.viewport_size().width));
                    this.files.tree_width = side::keyed_width(this.tree_width(window), step, TREE_MIN, max);
                    cx.notify();
                    cx.stop_propagation();
                }))
                .on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, e: &MouseDownEvent, window, cx| {
                        this.files.tree_resizing = Some((f32::from(e.position.x), this.tree_width(window)));
                        cx.stop_propagation();
                    }),
                )
            });
            // The drag follows the pointer anywhere over the sidebar and the editor, and ends on release.
            let body = div()
                .flex()
                .flex_1()
                .min_h_0()
                .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, cx| {
                    let Some((start, from)) = this.files.tree_resizing else {
                        return;
                    };
                    if !e.dragging() {
                        return this.end_tree_resize();
                    }
                    let to = from + f32::from(e.position.x) - start;
                    this.files.tree_width =
                        tree_width_within(to.max(TREE_MIN), f32::from(window.viewport_size().width));
                    cx.notify();
                }))
                .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, _| this.end_tree_resize()))
                .on_mouse_up_out(MouseButton::Left, cx.listener(|this, _, _, _| this.end_tree_resize()))
                .children(sidebar)
                .child(div().relative().flex_1().min_w_0().h_full().child(body).children(edge))
                .into_any_element();
            return crate::ui::layer::full(
                "file-full-layer",
                Some(tabs.into_any_element()),
                Vec::new(),
                body,
                move |_, cx| {
                    let _ = close.update(cx, |this, cx| {
                        this.files.full = false;
                        cx.notify();
                    });
                },
                window,
            );
        }
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(
                tabs.flex_none()
                    .px(px(space::X3))
                    .py(px(space::X1_5))
                    .border_b_1()
                    .border_color(p.border),
            )
            .child(div().flex_1().min_h_0().child(body))
            .into_any_element()
    }

    fn tree_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(list) = self.files.list.clone() else {
            return div()
                .flex()
                .justify_center()
                .py(px(space::X10))
                .child(Loader::new("files-loading").size(icon::MD))
                .into_any_element();
        };
        let query = window.use_keyed_state(
            SharedString::from(format!("files-search-{}", self.chat_id)),
            cx,
            |window, cx| {
                gpui_kit::component::input::InputState::new(window, cx).placeholder(t!("explorer.search").into_owned())
            },
        );
        let q = query.read(cx).value().trim().to_lowercase();
        let tree_focus = self.files.focus.get_or_insert_with(|| cx.focus_handle()).clone();
        // At first, the top folders that hold changes are open.
        let expanded = self
            .files
            .expanded
            .get_or_insert_with(|| default_expanded(&list))
            .clone();
        let nodes = if q.is_empty() {
            list.as_ref().clone()
        } else {
            matching(&list, &q)
        };
        let mut rows: Vec<AnyElement> = Vec::new();
        self.tree_rows(&nodes, 0, &expanded, !q.is_empty(), &mut rows, window, cx);
        if rows.is_empty() {
            rows.push(
                div()
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(t!("explorer.noMatch").into_owned())
                    .into_any_element(),
            );
        }
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(px(space::X2))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(div().flex_1().child(crate::ui::field::search_sm(
                        gpui_kit::component::input::Input::new(&query).appearance(false),
                        p,
                    )))
                    .child(
                        Button::icon_only("files-reload", IconName::RefreshCw, t!("common.reload").into_owned())
                            .size(Size::Xs)
                            .on_click(cx.listener(|this, _, _, cx| this.load_files(cx))),
                    ),
            )
            // What the last change said: a refusal, and the bar that undoes a delete.
            .children(self.files.error.clone().map(|e| {
                div()
                    .px(px(space::X3))
                    .py(px(space::X1))
                    .type_size(TypeScale::Small)
                    .text_color(p.danger)
                    .child(e)
            }))
            .children(self.files.trashed.as_ref().map(|(_, count)| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .mx(px(space::X3))
                    .px(px(space::X2_5))
                    .py(px(space::X1))
                    .rounded(px(tokens::RADIUS_ROW))
                    .bg(p.bg_control)
                    .type_size(TypeScale::Small)
                    .text_color(p.text_secondary)
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .child(tn("explorer.deleted", *count as i64)),
                    )
                    .child(
                        Button::new("files-undo", t!("explorer.undo").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Xs)
                            .on_click(cx.listener(|this, _, _, cx| this.undo_trash(cx))),
                    )
            }))
            // The tree takes the keys (arrows, Enter, Delete, F2; see `tree_key`), and a drop on its empty area moves
            // the rows to the top.
            .child(
                div()
                    .id("files-tree")
                    .key_context("FileTree")
                    .track_focus(&tree_focus)
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .px(px(space::X1_5))
                    .pb(px(space::X3))
                    .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| {
                        if this.tree_key(e, window, cx) {
                            cx.stop_propagation();
                        }
                    }))
                    .on_drop(cx.listener(|this, dragged: &Dragged, _, cx| {
                        this.move_into(String::new(), dragged.0.clone(), cx);
                    }))
                    .children(rows),
            )
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn tree_rows(
        &mut self,
        nodes: &[Node],
        depth: usize,
        expanded: &HashSet<String>,
        searching: bool,
        out: &mut Vec<AnyElement>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let p = theme::palette(window);
        for n in nodes {
            let folder = n.children.is_some();
            let open = folder && (searching || expanded.contains(&n.path));
            let path = n.path.clone();
            let selected = self.files.selected.contains(&n.path);
            let at_cursor = self.files.cursor.as_deref() == Some(n.path.as_str());
            // A drag carries the picked rows when this one is among them, else this row alone.
            let drag = if selected {
                self.files.selected.clone()
            } else {
                vec![n.path.clone()]
            };
            let folder_path = n.path.clone();
            let id = ElementId::from(format!("file-row-{}", n.path));
            let row = div()
                .id(id.clone())
                .role(if folder { Role::TreeItem } else { Role::Button })
                .aria_label(n.name.clone())
                .when(folder, |r| r.aria_expanded(open))
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .h(px(tokens::CONTROL_H_SM))
                .pl(px(space::X2 + depth as f32 * 14.))
                .pr(px(space::X2))
                .rounded(px(tokens::RADIUS_CONTROL_SM))
                // The sidebar's one size: names Small, as the search's rows (find.rs).
                .type_size(TypeScale::Small)
                // A picked row keeps its selection's look; the keys' row shows a ring, so the focus is visible.
                .map(|d| crate::ui::layout::chosen(d, selected, p))
                .when(!selected, |d| d.hover(|s| s.bg(p.bg_control)))
                .when(at_cursor, |d| d.border_1().border_color(p.accent))
                .child(div().flex_none().w(px(icon::XS)).when(folder, |d| {
                    d.child(
                        icon(
                            if open {
                                IconName::ChevronDown
                            } else {
                                IconName::ChevronRight
                            },
                            icon::XS,
                        )
                        .text_color(p.text_muted),
                    )
                }))
                .child(match (folder, open) {
                    (true, true) => icon(IconName::FolderOpen, icon::SM)
                        .text_color(p.text_muted)
                        .into_any_element(),
                    (true, false) => icon(IconName::Folder, icon::SM)
                        .text_color(p.text_muted)
                        .into_any_element(),
                    (false, _) => crate::ui::file_kind::element(&n.path, icon::SM, p.text_muted),
                })
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_color(if n.status.is_some() { p.text } else { p.text_secondary })
                        .child(n.name.clone()),
                )
                .children(file_mark(n.status, p))
                // A click picks the row (Command toggles it, Shift picks up to the anchor): a folder opens on a plain click,
                // a file opens in its tab.
                .on_click(cx.listener(move |this, e: &ClickEvent, window, cx| {
                    this.click_row(path.clone(), folder, e.modifiers(), window, cx);
                }))
                .on_drag(Dragged(drag), |dragged: &Dragged, _, _, cx| {
                    let name = dragged.0.first().and_then(|p| p.rsplit('/').next()).unwrap_or_default();
                    cx.new(|_| DragGhost(name.to_string()))
                })
                .when(folder, |d| {
                    d.drag_over::<Dragged>(move |s, _, _, _| s.bg(p.bg_control))
                        .on_drop(cx.listener(move |this, dragged: &Dragged, _, cx| {
                            this.move_into(folder_path.clone(), dragged.0.clone(), cx);
                        }))
                });
            let items = self.file_menu(&n.path, folder, n.status.is_some(), cx);
            out.push(crate::ui::menu::on_right_click(&id, row, items, None, window, cx));
            if open && let Some(kids) = &n.children {
                self.tree_rows(kids, depth + 1, expanded, searching, out, window, cx);
            }
        }
    }

    /// The menu of several rows picked: it acts on all of them (add to the message, copy their paths, move them to the
    /// trash). A row outside the picked rows gets its own menu.
    fn selection_menu(&self, paths: Vec<String>, cx: &mut Context<Self>) -> crate::ui::menu::Items {
        let view = cx.entity().downgrade();
        let full: Vec<String> = match self.project_folder(cx) {
            Some(root) => paths.iter().map(|p| format!("{root}/{p}")).collect(),
            None => paths.clone(),
        };
        Rc::new(move || {
            let (add_view, add_paths) = (view.clone(), paths.clone());
            let (trash_view, trash_paths) = (view.clone(), paths.clone());
            let full = full.clone();
            crate::ui::menu::Menu::default()
                .act("workspace.addToChat", move |_, cx| {
                    let text = add_paths
                        .iter()
                        .map(|p| format!("`{p}`"))
                        .collect::<Vec<_>>()
                        .join("\n");
                    let _ = add_view.update(cx, |this, cx| this.add_to_chat(text, cx));
                })
                .act("explorer.copyPaths", move |_, cx| {
                    cx.write_to_clipboard(ClipboardItem::new_string(full.join("\n")));
                })
                .separator()
                .act_danger("explorer.delete", move |_, cx| {
                    let _ = trash_view.update(cx, |this, cx| this.trash(trash_paths.clone(), cx));
                })
                .build()
        })
    }

    fn file_menu(&self, path: &str, folder: bool, changed: bool, cx: &mut Context<Self>) -> crate::ui::menu::Items {
        if self.files.selected.len() > 1 && self.files.selected.iter().any(|p| p == path) {
            return self.selection_menu(self.files.selected.clone(), cx);
        }
        let (path, view) = (path.to_string(), cx.entity().downgrade());
        // Open and reveal act on this computer: on a team server the files are the server's, so they are not offered.
        let here = crate::shell::workspaces::is_local(&crate::app::current_place(cx));
        let full = self
            .project_folder(cx)
            .map_or_else(|| path.clone(), |root| format!("{root}/{path}"));
        // A new file goes into the folder itself, or beside the file.
        let new_in = if folder { path.clone() } else { Self::parent_of(&path) };
        Rc::new(move || {
            let mut m = crate::ui::menu::Menu::default();
            let act = |f: fn(&mut ChatScreen, String, &mut Context<ChatScreen>)| {
                let (view, path) = (view.clone(), path.clone());
                move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |this, cx| f(this, path.clone(), cx));
                }
            };
            if !folder {
                m = m.act("explorer.open", act(|this, p, cx| this.open_file(p, cx)));
            }
            if here {
                m = m.act("explorer.openInApp", act(|this, p, cx| this.fs_op("open", p, cx)));
            }
            if changed && !folder {
                m = m.act("explorer.showChanges", act(|this, p, cx| this.show_changes_of(p, cx)));
            }
            if here {
                m = m.act("explorer.reveal", act(|this, p, cx| this.fs_op("reveal", p, cx)));
            }
            let (new_view, rename_view, delete_view) = (view.clone(), view.clone(), view.clone());
            let (new_folder, trash_path) = (new_in.clone(), path.clone());
            m = m
                .separator()
                .act("explorer.newFileHere", move |window: &mut Window, cx: &mut App| {
                    let _ = new_view.update(cx, |this, cx| this.new_file_in(new_folder.clone(), window, cx));
                })
                .act("explorer.rename", {
                    let path = path.clone();
                    move |window: &mut Window, cx: &mut App| {
                        let _ = rename_view.update(cx, |this, cx| this.rename_in(path.clone(), window, cx));
                    }
                })
                .act("explorer.delete", move |_: &mut Window, cx: &mut App| {
                    let _ = delete_view.update(cx, |this, cx| this.trash(vec![trash_path.clone()], cx));
                })
                .separator()
                .act(
                    "workspace.addToChat",
                    act(|this, p, cx| this.add_to_chat(format!("`{p}`"), cx)),
                )
                .act("explorer.copyPath", {
                    let full = full.clone();
                    move |_: &mut Window, cx: &mut App| cx.write_to_clipboard(ClipboardItem::new_string(full.clone()))
                })
                .act(
                    "explorer.copyRelative",
                    act(|_, p, cx| cx.write_to_clipboard(ClipboardItem::new_string(p))),
                );
            m.build()
        })
    }

    /// Whether an open file has edits not yet saved: leaving the chat asks first (app.rs `navigate`).
    pub(crate) fn has_unsaved_files(&self) -> bool {
        self.files.docs.values().any(Doc::dirty)
    }

    /// Saves every unsaved file, for the leave prompt's Save: true when all of them landed. A file changed on disk since
    /// it was read or saved is not written: its conflict is asked here (`ask_conflict`) and the leave waits; a failed
    /// save says so under the tree, and the leave waits too.
    pub(crate) fn save_all(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Task<bool> {
        let mut jobs = Vec::new();
        for (path, doc) in self.files.docs.iter_mut() {
            if let Doc::Ready {
                editor: Some(editor),
                saved,
                saving,
                dirty: true,
                ..
            } = doc
                && !*saving
            {
                *saving = true;
                jobs.push((path.clone(), editor.read(cx).value().to_string(), saved.clone()));
            }
        }
        let http = self.store.read(cx).http.clone();
        let chat_id = self.chat_id.clone();
        cx.spawn_in(window, async move |this, cx| {
            let mut all = true;
            for (path, text, base) in jobs {
                let (http, chat_id, p, body_text) = (http.clone(), chat_id.clone(), path.clone(), text.clone());
                // Reads the file as it is on disk, then writes it when it still is what the tab read.
                let outcome = runtime::spawn(async move {
                    let read = format!("/api/chats/{chat_id}/file?path={}", crate::net::http::uri_encode(&p));
                    let disk = http
                        .get::<ChatsReadFileSuccess>(&read)
                        .await
                        .ok()
                        .and_then(|f| f.contents);
                    if disk.is_some_and(|now| now != base) {
                        return None;
                    }
                    let url = format!("/api/chats/{chat_id}/file");
                    let body = json!({ "path": p, "contents": body_text });
                    Some(http.put::<_, serde_json::Value>(&url, &body).await.is_ok())
                })
                .await;
                let landed = matches!(outcome, Ok(Some(true)));
                all &= landed;
                let _ = this.update_in(cx, |this, window, cx| {
                    let conflict = matches!(outcome, Ok(None));
                    if let Some(Doc::Ready {
                        saved,
                        editor,
                        dirty,
                        saving,
                        ..
                    }) = this.files.docs.get_mut(&path)
                    {
                        *saving = false;
                        if landed {
                            *saved = text.clone();
                            *dirty = editor
                                .as_ref()
                                .is_some_and(|e| e.read(cx).value().as_ref() != saved.as_str());
                        }
                    }
                    if landed {
                        this.files.error = None;
                    } else if conflict {
                        this.ask_conflict(path.clone(), text.clone(), false, window, cx);
                    } else {
                        this.files.error = Some(t!("explorer.saveFailed").into_owned());
                    }
                    cx.notify();
                });
            }
            all
        })
    }

    /// The rows the tree shows now, top to bottom (a search shows every match, with its folders open).
    fn visible(&self, window: &mut Window, cx: &mut Context<Self>) -> Vec<(String, bool)> {
        let Some(list) = self.files.list.clone() else {
            return Vec::new();
        };
        let query = self.tree_query(window, cx);
        let nodes = if query.is_empty() {
            list.as_ref().clone()
        } else {
            matching(&list, &query)
        };
        let expanded = self.files.expanded.clone().unwrap_or_else(|| default_expanded(&list));
        let mut rows = Vec::new();
        visible_rows(&nodes, &expanded, !query.is_empty(), &mut rows);
        rows
    }

    /// The search box's text, trimmed and lower-cased (the tree's query).
    fn tree_query(&self, window: &mut Window, cx: &mut Context<Self>) -> String {
        window
            .use_keyed_state(
                SharedString::from(format!("files-search-{}", self.chat_id)),
                cx,
                |window, cx| InputState::new(window, cx).placeholder(t!("explorer.search").into_owned()),
            )
            .read(cx)
            .value()
            .trim()
            .to_lowercase()
    }

    /// A row was pressed. Command or Ctrl toggles it in the picked rows, Shift picks the rows from the anchor to it, and
    /// a plain press picks it alone and acts: a folder opens or closes, a file opens in its tab.
    fn click_row(
        &mut self,
        path: String,
        folder: bool,
        modifiers: Modifiers,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if let Some(focus) = &self.files.focus {
            focus.focus(window, cx);
        }
        if modifiers.platform || modifiers.control {
            match self.files.selected.iter().position(|p| *p == path) {
                Some(at) => {
                    self.files.selected.remove(at);
                }
                None => self.files.selected.push(path.clone()),
            }
            self.files.anchor = Some(path.clone());
            self.files.cursor = Some(path);
        } else if modifiers.shift {
            let rows = self.visible(window, cx);
            let from = self
                .files
                .anchor
                .clone()
                .or_else(|| self.files.cursor.clone())
                .unwrap_or_else(|| path.clone());
            self.files.selected = between(&rows, &from, &path);
            self.files.cursor = Some(path);
        } else {
            self.files.selected = vec![path.clone()];
            self.files.anchor = Some(path.clone());
            self.files.cursor = Some(path.clone());
            if folder {
                let set = self.files.expanded.get_or_insert_with(HashSet::new);
                if !set.remove(&path) {
                    set.insert(path);
                }
            } else {
                self.open_file(path, cx);
            }
        }
        cx.notify();
    }

    /// Moves the cursor by `delta` rows (Shift picks the rows it passes over).
    fn step_cursor(&mut self, delta: isize, extend: bool, window: &mut Window, cx: &mut Context<Self>) {
        let rows = self.visible(window, cx);
        if rows.is_empty() {
            return;
        }
        let at = self
            .files
            .cursor
            .as_ref()
            .and_then(|c| rows.iter().position(|(p, _)| p == c));
        let next = match at {
            Some(i) => (i as isize + delta).clamp(0, rows.len() as isize - 1) as usize,
            None => 0,
        };
        let path = rows[next].0.clone();
        if extend {
            if self.files.anchor.is_none() {
                self.files.anchor = self.files.cursor.clone();
            }
            let from = self.files.anchor.clone().unwrap_or_else(|| path.clone());
            self.files.selected = between(&rows, &from, &path);
        } else {
            self.files.selected = vec![path.clone()];
            self.files.anchor = Some(path.clone());
        }
        self.files.cursor = Some(path);
    }

    /// The tree's keys: arrows move the row (Shift picks as it moves), Home and End jump, Enter opens (on macOS Enter
    /// renames, as F2 does), Right and Left open and close a folder, Delete moves the picked rows to the trash, Escape
    /// clears the pick. True when the key was the tree's.
    fn tree_key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) -> bool {
        let k = &e.keystroke;
        let focused = self
            .files
            .cursor
            .clone()
            .or_else(|| self.files.selected.first().cloned());
        let rename = k.key == "f2" || (cfg!(target_os = "macos") && k.key == "enter" && !k.modifiers.shift);
        if rename {
            // Renaming takes one row: the one the keys are on.
            if let Some(path) = focused.filter(|_| self.files.selected.len() <= 1) {
                self.rename_in(path, window, cx);
            }
            return true;
        }
        match k.key.as_str() {
            "down" => self.step_cursor(1, k.modifiers.shift, window, cx),
            "up" => self.step_cursor(-1, k.modifiers.shift, window, cx),
            "home" | "end" => {
                let total = self.visible(window, cx).len() as isize;
                let delta = if k.key == "home" { -total } else { total };
                self.step_cursor(delta, k.modifiers.shift, window, cx);
            }
            "enter" => {
                let Some(path) = focused else { return true };
                let folder = self.visible(window, cx).iter().any(|(p, folder)| *p == path && *folder);
                self.click_row(path, folder, Modifiers::default(), window, cx);
            }
            "right" | "left" => {
                let Some(path) = focused else { return true };
                let folder = self.visible(window, cx).iter().any(|(p, folder)| *p == path && *folder);
                if folder {
                    let set = self.files.expanded.get_or_insert_with(HashSet::new);
                    if k.key == "right" {
                        set.insert(path);
                    } else {
                        set.remove(&path);
                    }
                }
            }
            "delete" | "backspace" => {
                let paths = if self.files.selected.is_empty() {
                    focused.into_iter().collect()
                } else {
                    self.files.selected.clone()
                };
                if !paths.is_empty() {
                    self.trash(paths, cx);
                }
            }
            "escape" => self.files.selected.clear(),
            _ => return false,
        }
        cx.notify();
        true
    }

    /// Moves rows into a folder ("" is the top). A folder does not go into itself, and a row already in the folder stays;
    /// the engine moves them, and the open tabs follow (see `fs_change`).
    fn move_into(&mut self, folder: String, paths: Vec<String>, cx: &mut Context<Self>) {
        let paths: Vec<String> = paths
            .into_iter()
            .filter(|p| folder != *p && !folder.starts_with(&format!("{p}/")) && Self::parent_of(p) != folder)
            .collect();
        if !paths.is_empty() {
            self.fs_change(json!({ "op": "move", "paths": paths, "to": folder }), cx);
        }
    }

    /// Text for the message box (a path, a terminal selection), as a paragraph of its own.
    pub(super) fn add_to_chat(&mut self, text: String, cx: &mut Context<Self>) {
        self.composer.update(cx, |c, cx| c.append(text, cx));
    }

    /// The shown file: its head (where it is, unsaved, Save, Open in app, Show changes) over the editor.
    fn file_view(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        self.ensure_editor(path, window, cx);
        self.apply_reveal(path, window, cx);
        let doc = self.files.docs.get(path);
        let (dirty, saving) = match doc {
            Some(Doc::Ready { dirty, saving, .. }) => (*dirty, *saving),
            _ => (false, false),
        };
        let ready = matches!(doc, Some(Doc::Ready { .. }));
        let (open_path, save_path) = (path.to_string(), path.to_string());
        let title = div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .min_w_0()
            .child(crate::ui::file_kind::element(path, icon::MD, p.text_muted))
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .font_family(MONO)
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary)
                    .child(path.to_string()),
            )
            .when(dirty, |t| {
                t.child(
                    div()
                        .flex_none()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(t!("explorer.unsaved").into_owned()),
                )
            });
        let mut actions: Vec<AnyElement> = Vec::new();
        if ready {
            actions.push(
                Button::icon_only(
                    "file-save",
                    IconName::Save,
                    if saving {
                        t!("explorer.saving")
                    } else {
                        t!("explorer.save")
                    }
                    .into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .disabled(!dirty || saving)
                .on_click(cx.listener(move |this, _, window, cx| this.save_file(save_path.clone(), false, window, cx)))
                .into_any_element(),
            );
        }
        // Open in app acts on this computer; a team server's files are the server's (see file_menu).
        if crate::shell::workspaces::is_local(&crate::app::current_place(cx)) {
            actions.push(
                Button::icon_only(
                    "file-open-app",
                    IconName::ExternalLink,
                    t!("explorer.openInApp").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, _, cx| this.fs_op("open", open_path.clone(), cx)))
                .into_any_element(),
            );
        }
        // A file the chat's turns changed: its changes, from the head (the tree marks it, as the menu does).
        if self.marked_changed(path) {
            let changed = path.to_string();
            actions.push(
                Button::icon_only(
                    "file-show-changes",
                    IconName::Diff,
                    t!("explorer.showChanges").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, _, cx| this.show_changes_of(changed.clone(), cx)))
                .into_any_element(),
            );
        }
        let body = match self.files.docs.get(path) {
            None | Some(Doc::Loading) => div()
                .flex()
                .justify_center()
                .py(px(space::X10))
                .child(Loader::new("file-loading").size(icon::MD))
                .into_any_element(),
            Some(Doc::CantShow) => div()
                .p(px(space::X4))
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("explorer.cantShow").into_owned())
                .into_any_element(),
            Some(Doc::Ready {
                editor: Some(editor), ..
            }) => {
                let save_path = path.to_string();
                div()
                    .size_full()
                    // ⌘S (Ctrl+S elsewhere) saves the file being edited.
                    .on_key_down(cx.listener(move |this, e: &KeyDownEvent, window, cx| {
                        let k = &e.keystroke;
                        if k.key == "s" && (k.modifiers.platform || (!cfg!(target_os = "macos") && k.modifiers.control))
                        {
                            this.save_file(save_path.clone(), false, window, cx);
                            cx.stop_propagation();
                        }
                    }))
                    .child(
                        gpui_kit::component::input::Editor::new(editor)
                            .h(relative(1.))
                            .bordered(false)
                            .appearance(false),
                    )
                    .into_any_element()
            }
            Some(Doc::Ready { .. }) => div().into_any_element(),
        };
        let head = div()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X2))
            .px(px(space::X3))
            .py(px(space::X1_5))
            .border_b_1()
            .border_color(p.border)
            .child(div().flex_1().min_w_0().child(title))
            .children(actions);
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(head)
            // A failed save (or a refused change) says so here, where the person is looking.
            .children(self.files.error.clone().map(|e| {
                div()
                    .px(px(space::X3))
                    .py(px(space::X1))
                    .type_size(TypeScale::Body)
                    .text_color(p.danger)
                    .child(e)
            }))
            .child(div().flex_1().min_h_0().child(body))
            .into_any_element()
    }

    /// A file just read gets its editor (it needs the window): the language from its name, line numbers, folding,
    /// indent guides; a change compares with what was last saved to mark it unsaved.
    fn ensure_editor(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(Doc::Ready {
            saved,
            editor: editor @ None,
            _changes,
            ..
        }) = self.files.docs.get_mut(path)
        else {
            return;
        };
        let (language, _) = crate::ui::file_kind::language(path);
        let text = saved.clone();
        let state = cx.new(|cx| {
            gpui_kit::component::input::EditorState::new(window, cx)
                .language(language)
                .line_number(true)
                .folding(true)
                .indent_guides(true)
                .soft_wrap(false)
                .default_value(text)
        });
        let key = path.to_string();
        *_changes = Some(cx.subscribe(
            &state,
            move |this, state, e: &gpui_kit::component::input::InputEvent, cx| {
                if !matches!(e, gpui_kit::component::input::InputEvent::Change) {
                    return;
                }
                let now = state.read(cx).value().to_string();
                if let Some(Doc::Ready { saved, dirty, .. }) = this.files.docs.get_mut(&key) {
                    let changed = now != *saved;
                    if changed != *dirty {
                        *dirty = changed;
                        cx.notify();
                    }
                }
            },
        ));
        *editor = Some(state);
    }

    /// Opens a file whose editor holds `text` while the file on disk reads as `saved` (a test's unsaved file: what
    /// leaving the chat asks about). The tab is shown, as a file the person opened is.
    #[cfg(test)]
    pub(crate) fn open_unsaved_for_test(
        &mut self,
        path: &str,
        saved: &str,
        text: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let text = text.to_string();
        let editor = cx.new(|cx| gpui_kit::component::input::EditorState::new(window, cx).default_value(text));
        self.files.open.push(path.to_string());
        self.files.shown = Some(path.to_string());
        self.files.docs.insert(
            path.to_string(),
            Doc::Ready {
                saved: saved.to_string(),
                editor: Some(editor),
                dirty: true,
                saving: false,
                _changes: None,
            },
        );
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::{Doc, TREE_MAX, TREE_MIN, between, matching, tree_of, tree_width_within, visible_rows};
    use crate::net::types::{WorkspaceFile, WorkspaceFileStatus as S};
    use crate::screens::agents::testing::{Sent, host, recording_engine_with, store_at};
    use crate::screens::chat::ChatScreen;
    use crate::state::prefs::Prefs;
    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, component::input::EditorState};
    use rust_i18n::t;
    use serde_json::json;
    use std::collections::HashSet;
    use std::time::Duration;

    fn f(path: &str, status: Option<S>) -> WorkspaceFile {
        WorkspaceFile {
            path: path.into(),
            status,
        }
    }

    #[test]
    fn files_become_a_tree_with_folders_first_and_changes_marked_up() {
        let tree = tree_of(&[
            f("b.ts", None),
            f("src/a.ts", Some(S::Added)),
            f("src/lib/x.ts", None),
            f("a.md", None),
        ]);
        let names: Vec<&str> = tree.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, ["src", "a.md", "b.ts"]);
        assert_eq!(tree[0].status, Some(S::Modified)); // holds a change
        let src: Vec<&str> = tree[0]
            .children
            .as_ref()
            .unwrap()
            .iter()
            .map(|n| n.path.as_str())
            .collect();
        assert_eq!(src, ["src/lib", "src/a.ts"]);
        let found = matching(&tree, "x.ts");
        assert_eq!(
            found[0].children.as_ref().unwrap()[0].children.as_ref().unwrap()[0].path,
            "src/lib/x.ts"
        );
    }

    /// The sidebar's width: the default until dragged, held between its limits, narrower when the editor needs room.
    #[test]
    fn the_sidebar_width_stays_within_its_limits_and_leaves_the_editor_room() {
        assert_eq!(tree_width_within(0., 1600.), crate::ui::layout::TREE_W);
        assert_eq!(tree_width_within(120., 1600.), TREE_MIN);
        assert_eq!(tree_width_within(900., 1600.), TREE_MAX);
        assert_eq!(tree_width_within(400., 800.), 380.);
        assert_eq!(tree_width_within(400., 500.), TREE_MIN);
    }

    /// The tree as the keys walk it: the folder's rows only while it is open (a search opens every match).
    #[test]
    fn the_keys_walk_the_rows_shown_and_a_pick_spans_them() {
        let tree = tree_of(&[f("src/a.ts", None), f("src/lib/x.ts", None), f("z.md", None)]);
        let mut rows = Vec::new();
        visible_rows(&tree, &HashSet::new(), false, &mut rows);
        assert_eq!(
            rows.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(),
            ["src", "z.md"],
            "closed folders hide their rows"
        );
        let open: HashSet<String> = ["src".to_string(), "src/lib".to_string()].into_iter().collect();
        let mut rows = Vec::new();
        visible_rows(&tree, &open, false, &mut rows);
        let all: Vec<&str> = rows.iter().map(|(p, _)| p.as_str()).collect();
        assert_eq!(all, ["src", "src/lib", "src/lib/x.ts", "src/a.ts", "z.md"]);
        assert_eq!(
            between(&rows, "src/lib/x.ts", "z.md"),
            ["src/lib/x.ts", "src/a.ts", "z.md"],
            "Shift picks what lies between the anchor and the row, in the order shown"
        );
        assert_eq!(
            between(&rows, "z.md", "src"),
            ["src", "src/lib", "src/lib/x.ts", "src/a.ts", "z.md"]
        );
    }

    const PATH: &str = "notes.md";
    const SAVED: &str = "saved text";
    const EDITED: &str = "edited text";

    /// The engine as the file's first save finds it: the file on disk still reads as it was read, and the write lands.
    fn unchanged_on_disk(sent: &Sent) -> Option<String> {
        let file = sent.path.starts_with("/api/chats/chat-1/file");
        match (sent.method.as_str(), file) {
            ("GET", true) => Some(json!({ "contents": SAVED, "size": SAVED.len() }).to_string()),
            ("PUT", true) => Some("{}".to_string()),
            _ => None,
        }
    }

    /// The engine as a save finds it when someone else changed the file since it was read.
    fn changed_on_disk(sent: &Sent) -> Option<String> {
        let file = sent.path.starts_with("/api/chats/chat-1/file");
        match (sent.method.as_str(), file) {
            ("GET", true) => Some(json!({ "contents": "someone else's text", "size": 19 }).to_string()),
            _ => None,
        }
    }

    /// The chat in a window, with one unsaved file open: its editor holds `EDITED`, the file was read as `SAVED`.
    fn chat_with_unsaved_file(cx: &mut TestAppContext, base: &str) -> (WindowHandle<Root>, Entity<ChatScreen>) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store_at(cx, base, |_| {});
        let slot: std::rc::Rc<std::cell::RefCell<Option<Entity<ChatScreen>>>> = Default::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let chat = cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx));
            let editor = cx.new(|cx| EditorState::new(window, cx).default_value(EDITED));
            chat.update(cx, |c, _| {
                c.files.open = vec![PATH.to_string()];
                c.files.shown = Some(PATH.to_string());
                c.files.docs.insert(
                    PATH.to_string(),
                    Doc::Ready {
                        saved: SAVED.to_string(),
                        editor: Some(editor),
                        dirty: true,
                        saving: false,
                        _changes: None,
                    },
                );
            });
            *keep.borrow_mut() = Some(chat.clone());
            chat
        });
        let chat = slot.borrow().clone().expect("the chat is made");
        (window, chat)
    }

    /// Waits (2 s at most) until `done` holds, letting the requests and the tasks they wake run.
    fn settle(cx: &mut TestAppContext, mut done: impl FnMut(&mut TestAppContext) -> bool) {
        for _ in 0..400 {
            cx.run_until_parked();
            if done(cx) {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("the background work did not finish in 2 s");
    }

    /// Closes the file's tab, as its close button does (an unsaved file asks first).
    fn close_the_file(cx: &mut TestAppContext, window: WindowHandle<Root>, chat: &Entity<ChatScreen>) {
        let chat = chat.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            chat.update(cx, |c, cx| c.ask_close(PATH.to_string(), window, cx));
        })
        .expect("the window is open");
    }

    fn written_or_not(sent: &std::sync::Mutex<Vec<Sent>>, method: &str) -> Vec<Sent> {
        sent.lock()
            .expect("the request log")
            .iter()
            .filter(|r| r.method == method)
            .cloned()
            .collect()
    }

    // Leaving an unsaved file asks Save, Don't save or Cancel (parity 4.20). Save writes the editor's text, and the tab
    // closes once the write landed.
    fn save_writes_the_editors_text_and_closes_the_tab_checks(cx: &mut TestAppContext) {
        let (url, sent) = recording_engine_with(unchanged_on_disk);
        let (window, chat) = chat_with_unsaved_file(cx, &url);
        close_the_file(cx, window, &chat);
        assert!(cx.has_pending_prompt(), "an unsaved file asks before its tab closes");
        cx.simulate_prompt_answer(&t!("explorer.save"));
        settle(cx, |cx| !chat.read_with(cx, |c, _| c.files.docs.contains_key(PATH)));
        let writes = written_or_not(&sent, "PUT");
        assert_eq!(writes.len(), 1, "the file is written once");
        assert_eq!(
            writes[0].body,
            json!({ "path": PATH, "contents": EDITED }),
            "Save writes the editor's text"
        );
    }

    #[gpui_kit::test]
    async fn save_writes_the_editors_text_and_closes_the_tab(cx: &mut TestAppContext) {
        save_writes_the_editors_text_and_closes_the_tab_checks(cx);
    }

    // Cancel keeps the tab, and Don't save closes it without a write.
    fn cancel_keeps_the_tab_and_dont_save_drops_its_text_checks(cx: &mut TestAppContext) {
        let (url, sent) = recording_engine_with(unchanged_on_disk);
        let (window, chat) = chat_with_unsaved_file(cx, &url);
        close_the_file(cx, window, &chat);
        cx.simulate_prompt_answer(&t!("common.cancel"));
        cx.run_until_parked();
        assert!(
            chat.read_with(cx, |c, _| matches!(
                c.files.docs.get(PATH),
                Some(Doc::Ready { dirty: true, .. })
            )),
            "Cancel keeps the unsaved tab"
        );
        close_the_file(cx, window, &chat);
        cx.simulate_prompt_answer(&t!("explorer.dontSave"));
        cx.run_until_parked();
        assert!(
            !chat.read_with(cx, |c, _| c.files.docs.contains_key(PATH)),
            "Don't save closes the tab"
        );
        assert!(written_or_not(&sent, "PUT").is_empty(), "nothing is written");
    }

    #[gpui_kit::test]
    async fn cancel_keeps_the_tab_and_dont_save_drops_its_text(cx: &mut TestAppContext) {
        cancel_keeps_the_tab_and_dont_save_drops_its_text_checks(cx);
    }

    // A file changed on disk since it was read is not written over: the person decides (parity 4.20).
    fn a_file_changed_on_disk_asks_before_it_is_overwritten_checks(cx: &mut TestAppContext) {
        let (url, sent) = recording_engine_with(changed_on_disk);
        let (window, chat) = chat_with_unsaved_file(cx, &url);
        close_the_file(cx, window, &chat);
        cx.simulate_prompt_answer(&t!("explorer.save"));
        settle(cx, |cx| cx.has_pending_prompt());
        assert_eq!(
            cx.pending_prompt().map(|(title, _)| title),
            Some(t!("explorer.changedTitle", name = PATH).into_owned()),
            "the changed file asks what to do"
        );
        cx.simulate_prompt_answer(&t!("common.cancel"));
        cx.run_until_parked();
        assert!(
            chat.read_with(cx, |c, _| matches!(
                c.files.docs.get(PATH),
                Some(Doc::Ready { dirty: true, .. })
            )),
            "Cancel keeps the unsaved tab"
        );
        assert!(
            written_or_not(&sent, "PUT").is_empty(),
            "nothing is written over the change"
        );
    }

    #[gpui_kit::test]
    async fn a_file_changed_on_disk_asks_before_it_is_overwritten(cx: &mut TestAppContext) {
        a_file_changed_on_disk_asks_before_it_is_overwritten_checks(cx);
    }

    // A save that the engine refuses keeps the tab, unsaved, and says so (parity 4.20).
    fn a_failed_save_keeps_the_tab_and_says_so_checks(cx: &mut TestAppContext) {
        // Nothing listens on the discard port: the read and the write both fail at once.
        let (window, chat) = chat_with_unsaved_file(cx, "http://127.0.0.1:9");
        close_the_file(cx, window, &chat);
        cx.simulate_prompt_answer(&t!("explorer.save"));
        settle(cx, |cx| chat.read_with(cx, |c, _| c.files.error.is_some()));
        assert_eq!(
            chat.read_with(cx, |c, _| c.files.error.clone()),
            Some(t!("explorer.saveFailed").into_owned()),
            "the failed save says so"
        );
        assert!(
            chat.read_with(cx, |c, _| matches!(
                c.files.docs.get(PATH),
                Some(Doc::Ready { dirty: true, .. })
            )),
            "the file stays open and unsaved"
        );
    }

    #[gpui_kit::test]
    async fn a_failed_save_keeps_the_tab_and_says_so(cx: &mut TestAppContext) {
        a_failed_save_keeps_the_tab_and_says_so_checks(cx);
    }
}
