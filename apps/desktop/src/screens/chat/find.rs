// Find in files: the Files full window's sidebar switches between the tree and Search (⌘⇧F / Ctrl+Shift+F opens it
// with the field focused). Each keystroke or toggle waits 200 ms, then asks the engine (GET /api/chats/:id/find,
// apps/server/src/find.ts); a newer search drops the waiting one and aborts the one in flight. Results are grouped by
// file (icon, path, count; a click folds the group), one row per matching line with the match marked, in a LongList.
// A line opens its file's tab and selects the match in the editor once it is laid out.
use std::ops::Range;

use gpui_kit::component::input::{Input, InputEvent, InputState};

use super::*;
use crate::net::http::{HttpError, uri_encode};
use crate::net::types::{FindLine, FindResult};
use crate::ui::long_list::LongList;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// How long typing pauses before the search goes out.
const DEBOUNCE: Duration = Duration::from_millis(200);

/// The Search panel's state (in `Files`).
#[derive(Default)]
pub struct Find {
    /// The sidebar shows Search instead of the tree.
    pub(super) on: bool,
    query: Option<Entity<InputState>>,
    include: Option<Entity<InputState>>,
    exclude: Option<Entity<InputState>>,
    case: bool,
    word: bool,
    regex: bool,
    /// The include / exclude fields are shown.
    filters: bool,
    loading: bool,
    /// The last answer: the results, or what to say instead.
    result: Option<Result<Rc<FindResult>, String>>,
    /// Groups folded by the person.
    folded: HashSet<String>,
    /// The waiting (debounce) or running search; replacing it drops it.
    task: Option<Task<()>>,
    abort: Option<tokio::task::AbortHandle>,
    list: LongList,
    _subs: Vec<Subscription>,
    /// A match to select once its file's editor is laid out: path, line (1-based), byte columns in that line.
    pub(super) reveal: Option<(String, usize, Range<usize>)>,
}

/// A row of the results.
enum Row {
    File { path: String, count: usize, folded: bool },
    Line { path: String, line: FindLine },
}

/// The byte range in `text` of columns `cols` on line `line` (1-based), clamped to the line and to char boundaries.
pub(super) fn line_range(text: &str, line: usize, cols: Range<usize>) -> Range<usize> {
    let start = text
        .split_inclusive('\n')
        .take(line.saturating_sub(1))
        .map(str::len)
        .sum::<usize>();
    let end_of_line = text[start..].find('\n').map_or(text.len(), |n| start + n);
    let clamp = |c: usize| {
        let mut at = (start + c).min(end_of_line);
        while !text.is_char_boundary(at) {
            at -= 1;
        }
        at
    };
    clamp(cols.start)..clamp(cols.end)
}

/// The rows the list shows: each file's header, then its lines unless folded.
fn rows_of(result: &FindResult, folded: &HashSet<String>) -> Vec<(String, Row)> {
    let mut rows = Vec::new();
    for f in &result.files {
        let fold = folded.contains(&f.path);
        let count = f.lines.iter().map(|l| l.ranges.len()).sum();
        rows.push((
            format!("f:{}", f.path),
            Row::File {
                path: f.path.clone(),
                count,
                folded: fold,
            },
        ));
        if !fold {
            for l in &f.lines {
                rows.push((
                    format!("l:{}:{}", f.path, l.line),
                    Row::Line {
                        path: f.path.clone(),
                        line: l.clone(),
                    },
                ));
            }
        }
    }
    rows
}

impl ChatScreen {
    /// ⌘⇧F: the Files tab, full window, the sidebar on Search with its field focused.
    pub(crate) fn find_in_files(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.has_folder(cx) {
            return;
        }
        self.open_tab(side::Tab::Files, cx);
        self.files.full = true;
        self.files.tree_hidden = false;
        self.files.find.on = true;
        self.ensure_find_inputs(window, cx);
        if let Some(q) = self.files.find.query.clone() {
            q.update(cx, |q, cx| q.focus(window, cx));
        }
        cx.notify();
    }

    fn ensure_find_inputs(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.files.find.query.is_some() {
            return;
        }
        let field = |hint: String, window: &mut Window, cx: &mut Context<Self>| {
            let state = cx.new(|cx| InputState::new(window, cx).placeholder(hint));
            let sub = cx.subscribe(&state, |this, _, e: &InputEvent, cx| {
                if matches!(e, InputEvent::Change) {
                    this.schedule_find(cx);
                }
            });
            (state, sub)
        };
        let (q, a) = field(t!("explorer.findPlaceholder").into_owned(), window, cx);
        let (i, b) = field(t!("explorer.include").into_owned(), window, cx);
        let (x, c) = field(t!("explorer.exclude").into_owned(), window, cx);
        let find = &mut self.files.find;
        (find.query, find.include, find.exclude) = (Some(q), Some(i), Some(x));
        find._subs = vec![a, b, c];
    }

    /// The search after a pause; the one waiting or running is dropped first.
    fn schedule_find(&mut self, cx: &mut Context<Self>) {
        let find = &mut self.files.find;
        find.task = None;
        if let Some(abort) = find.abort.take() {
            abort.abort();
        }
        let value =
            |s: &Option<Entity<InputState>>| s.as_ref().map(|s| s.read(cx).value().to_string()).unwrap_or_default();
        let text = value(&find.query);
        if text.trim().is_empty() {
            find.loading = false;
            find.result = None;
            cx.notify();
            return;
        }
        let mut url = format!("/api/chats/{}/find?text={}", self.chat_id, uri_encode(&text));
        for (on, key) in [
            (find.case, "caseSensitive"),
            (find.word, "wholeWord"),
            (find.regex, "regex"),
        ] {
            if on {
                url.push_str(&format!("&{key}=1"));
            }
        }
        for (field, key) in [(&find.include, "include"), (&find.exclude, "exclude")] {
            let globs = value(field);
            if find.filters && !globs.trim().is_empty() {
                url.push_str(&format!("&{key}={}", uri_encode(&globs)));
            }
        }
        find.loading = true;
        let http = self.store.read(cx).http.clone();
        find.task = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(DEBOUNCE).await;
            let handle = runtime::spawn(async move { http.get::<FindResult>(&url).await });
            let abort = handle.abort_handle();
            let _ = this.update(cx, |this, _| this.files.find.abort = Some(abort));
            let Ok(got) = handle.await else { return }; // aborted by a newer search
            let _ = this.update(cx, |this, cx| {
                let find = &mut this.files.find;
                find.loading = false;
                find.abort = None;
                find.result = Some(match got {
                    Ok(r) => Ok(Rc::new(r)),
                    Err(HttpError::Status(s, _)) if s.as_u16() == 400 && find.regex => {
                        Err(t!("explorer.findBadRegex").into_owned())
                    }
                    Err(e) => {
                        eprintln!("find in files: {e}");
                        Err(t!("explorer.findFailed").into_owned())
                    }
                });
                cx.notify();
            });
        }));
        cx.notify();
    }

    /// A result line: its file's tab, and the match selected once the editor is there (see `apply_reveal`).
    fn open_match(&mut self, path: String, line: &FindLine, cx: &mut Context<Self>) {
        let cols = line.ranges.first().map_or(0..0, |r| {
            (line.offset + r.start) as usize..(line.offset + r.end) as usize
        });
        self.files.find.reveal = Some((path.clone(), line.line as usize, cols));
        self.open_file(path, cx);
    }

    /// Selects the pending match in the shown file's editor, after the frame that laid it out (the editor scrolls only
    /// once it has a layout).
    pub(super) fn apply_reveal(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) {
        if !self.files.find.reveal.as_ref().is_some_and(|(p, ..)| p == path) {
            return;
        }
        if !matches!(
            self.files.docs.get(path),
            Some(files::Doc::Ready { editor: Some(_), .. })
        ) {
            return;
        }
        let Some((path, line, cols)) = self.files.find.reveal.take() else {
            return;
        };
        cx.on_next_frame(window, move |this, window, cx| {
            let Some(files::Doc::Ready {
                editor: Some(editor), ..
            }) = this.files.docs.get(&path)
            else {
                return;
            };
            editor.update(cx, |e, cx| {
                let range = line_range(&e.value(), line, cols.clone());
                e.set_selected_range(range, cx);
                e.focus(window, cx);
            });
        });
    }

    /// The full window's sidebar head: Files | Search.
    pub(super) fn sidebar_switch(&mut self, cx: &mut Context<Self>) -> AnyElement {
        let view = cx.entity().downgrade();
        div()
            .flex_none()
            .px(px(space::X3))
            .pt(px(space::X2))
            .child(crate::ui::segmented::Segmented::new(
                "files-sidebar-switch",
                t!("explorer.label").into_owned(),
                vec![
                    t!("workspace.files").into_owned().into(),
                    t!("explorer.find").into_owned().into(),
                ],
                usize::from(self.files.find.on),
                Rc::new(move |i, window, cx| {
                    let _ = view.update(cx, |this, cx| {
                        this.files.find.on = i == 1;
                        if i == 1 {
                            this.ensure_find_inputs(window, cx);
                            if let Some(q) = this.files.find.query.clone() {
                                q.update(cx, |q, cx| q.focus(window, cx));
                            }
                        }
                        cx.notify();
                    });
                }),
            ))
            .into_any_element()
    }

    pub(super) fn find_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        self.ensure_find_inputs(window, cx);
        let find = &self.files.find;
        let (Some(query), Some(include), Some(exclude)) =
            (find.query.clone(), find.include.clone(), find.exclude.clone())
        else {
            return div().into_any_element();
        };
        let toggle = |id: &'static str, icon: IconName, name: String, on: bool, flip: fn(&mut Find)| {
            Button::icon_only(id, icon, name)
                .variant(if on { Variant::Chosen } else { Variant::Ghost })
                .size(Size::Xs)
                .on_click(cx.listener(move |this, _, _, cx| {
                    flip(&mut this.files.find);
                    this.schedule_find(cx);
                }))
        };
        let toggles = div()
            .flex()
            .items_center()
            .gap(px(space::X0_5))
            .child(toggle(
                "find-case",
                IconName::CaseSensitive,
                t!("explorer.caseSensitive").into_owned(),
                find.case,
                |f| f.case = !f.case,
            ))
            .child(toggle(
                "find-word",
                IconName::WholeWord,
                t!("explorer.wholeWord").into_owned(),
                find.word,
                |f| f.word = !f.word,
            ))
            .child(toggle(
                "find-regex",
                IconName::Regex,
                t!("explorer.regex").into_owned(),
                find.regex,
                |f| f.regex = !f.regex,
            ))
            .child(div().flex_1())
            .child(toggle(
                "find-filters",
                IconName::ListFilter,
                t!("explorer.filters").into_owned(),
                find.filters,
                |f| f.filters = !f.filters,
            ));
        let filters = find.filters.then(|| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1_5))
                .child(crate::ui::field::frame_sm(Input::new(&include).appearance(false), p))
                .child(crate::ui::field::frame_sm(Input::new(&exclude).appearance(false), p))
        });
        let note = |text: String, color| {
            div()
                .px(px(space::X3))
                .py(px(space::X1))
                .type_size(TypeScale::Small)
                .text_color(color)
                .child(text)
                .into_any_element()
        };
        let mut body: Vec<AnyElement> = Vec::new();
        match &find.result {
            Some(Err(e)) => body.push(note(e.clone(), p.danger)),
            Some(Ok(r)) if r.files.is_empty() => body.push(note(t!("explorer.findNone").into_owned(), p.text_muted)),
            Some(Ok(r)) => {
                let summary = format!(
                    "{} {}",
                    tn("explorer.findResults", r.matches),
                    tn("explorer.findInFiles", r.files.len() as i64)
                );
                body.push(note(summary, p.text_muted));
                if r.truncated {
                    body.push(note(t!("explorer.findTruncated").into_owned(), p.warning));
                }
                let rows = rows_of(r, &find.folded);
                let view = cx.entity().downgrade();
                let list = self
                    .files
                    .find
                    .list
                    .list(rows, move |row, window, cx| draw_row(row, &view, window, cx));
                body.push(div().flex_1().min_h_0().child(list.size_full()).into_any_element());
            }
            None => {}
        }
        let loading = self.files.find.loading;
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_none()
                    .gap(px(space::X1_5))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .child(
                                div()
                                    .flex_1()
                                    .child(crate::ui::field::search_sm(Input::new(&query).appearance(false), p)),
                            )
                            .when(loading, |d| d.child(Loader::new("find-loading").size(icon::XS))),
                    )
                    .child(toggles)
                    .children(filters),
            )
            .children(body)
            .into_any_element()
    }
}

/// One row of the results: a file's header (folds its lines) or a matching line (opens it).
fn draw_row(row: &Row, view: &WeakEntity<ChatScreen>, window: &mut Window, _cx: &mut App) -> AnyElement {
    let p = theme::palette(window);
    let base = |id: String| {
        div()
            .id(ElementId::from(SharedString::from(id)))
            .flex()
            .items_center()
            .gap(px(space::X1_5))
            .h(px(tokens::CONTROL_H_SM))
            .mx(px(space::X1_5))
            .px(px(space::X2))
            .rounded(px(tokens::RADIUS_CONTROL_SM))
            // The tree's size (files.rs): names Small; paths, counts and line numbers Label.
            .type_size(TypeScale::Small)
            .hover(|s| s.bg(p.bg_control))
    };
    match row {
        Row::File { path, count, folded } => {
            let (name, dir) = match path.rsplit_once('/') {
                Some((dir, name)) => (name.to_string(), dir.to_string()),
                None => (path.clone(), String::new()),
            };
            let (view, key) = (view.clone(), path.clone());
            base(format!("find-file-{path}"))
                .role(Role::TreeItem)
                .aria_label(path.clone())
                .aria_expanded(!folded)
                .child(
                    icon(
                        if *folded {
                            IconName::ChevronRight
                        } else {
                            IconName::ChevronDown
                        },
                        icon::XS,
                    )
                    .text_color(p.text_muted),
                )
                .child(
                    div()
                        .flex_none()
                        .child(crate::ui::file_kind::element(path, icon::SM, p.text_muted)),
                )
                // One line: the name keeps its width until the folder's path has truncated away, then truncates too.
                .child(
                    div()
                        .min_w_0()
                        .truncate()
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.text)
                        .child(name),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .type_size(TypeScale::Label)
                        .text_color(p.text_dim)
                        .child(dir),
                )
                .child(
                    div()
                        .flex_none()
                        .type_size(TypeScale::Label)
                        .tabular_nums()
                        .text_color(p.text_muted)
                        .child(count.to_string()),
                )
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| {
                        let folded = &mut this.files.find.folded;
                        if !folded.remove(&key) {
                            folded.insert(key.clone());
                        }
                        cx.notify();
                    });
                })
                .into_any_element()
        }
        Row::Line { path, line } => {
            let preview = line.preview.clone();
            let marks: Vec<_> = line
                .ranges
                .iter()
                .map(|r| r.start as usize..r.end as usize)
                .filter(|r| {
                    r.start < r.end
                        && r.end <= preview.len()
                        && preview.is_char_boundary(r.start)
                        && preview.is_char_boundary(r.end)
                })
                .map(|r| (r, crate::ui::select::match_style(p)))
                .collect();
            let (view, key, hit) = (view.clone(), path.clone(), line.clone());
            base(format!("find-line-{path}:{}", line.line))
                .role(Role::Button)
                .aria_label(preview.clone())
                // Under the header's chevron, so the numbers line up with the file's icon.
                .child(div().flex_none().w(px(icon::XS)))
                .child(
                    div()
                        .flex_none()
                        .type_size(TypeScale::Label)
                        .tabular_nums()
                        .text_color(p.text_dim)
                        .child(line.line.to_string()),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        // Mono reads larger than the sans: one step under the names.
                        .font_family(MONO)
                        .type_size(TypeScale::Label)
                        .text_color(p.text_secondary)
                        .child(StyledText::new(preview).with_highlights(marks)),
                )
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.open_match(key.clone(), &hit, cx));
                })
                .into_any_element()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{DEBOUNCE, line_range};
    use crate::screens::agents::testing::{Sent, host, recording_engine_with, store_at};
    use crate::screens::chat::ChatScreen;
    use crate::state::prefs::Prefs;
    use gpui_kit::{AppContext as _, TestAppContext};
    use serde_json::json;

    fn found(sent: &Sent) -> Option<String> {
        sent.path.starts_with("/api/chats/chat-1/find").then(|| {
            json!({ "files": [{ "path": "src/a.ts", "lines": [{ "line": 3, "offset": 2, "preview": "foo()", "ranges": [{ "start": 0, "end": 3 }] }] }], "matches": 1, "truncated": false })
                .to_string()
        })
    }

    // Typing waits for a pause: two searches in a row send only the second, with its toggles, and its results land.
    #[gpui_kit::test]
    async fn a_search_waits_for_the_pause_and_only_the_last_one_goes_out(cx: &mut TestAppContext) {
        cx.update(|cx| cx.set_global(Prefs::default()));
        let (url, sent) = recording_engine_with(found);
        let store = store_at(cx, &url, |_| {});
        let slot: std::rc::Rc<std::cell::RefCell<Option<gpui_kit::Entity<ChatScreen>>>> = Default::default();
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let chat = cx.new(|cx| ChatScreen::new("chat-1".to_string(), store, window, cx));
            *keep.borrow_mut() = Some(chat.clone());
            chat
        });
        let chat = slot.borrow().clone().expect("the chat is made");
        let typed = chat.clone();
        cx.update_window(window.into(), move |_, window, cx| {
            typed.update(cx, |c, cx| {
                c.files.find.on = true;
                c.ensure_find_inputs(window, cx);
                let query = c.files.find.query.clone().expect("the field");
                query.update(cx, |q, cx| q.set_value("fo", window, cx));
                c.schedule_find(cx);
                query.update(cx, |q, cx| q.set_value("foo", window, cx));
                c.files.find.case = true;
                c.schedule_find(cx);
            });
        })
        .expect("the window is open");
        cx.executor().advance_clock(DEBOUNCE);
        for _ in 0..400 {
            cx.run_until_parked();
            if chat.read_with(cx, |c, _| c.files.find.result.is_some()) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        let finds: Vec<String> = sent
            .lock()
            .expect("the request log")
            .iter()
            .filter(|r| r.path.starts_with("/api/chats/chat-1/find"))
            .map(|r| r.path.clone())
            .collect();
        assert_eq!(
            finds,
            vec!["/api/chats/chat-1/find?text=foo&caseSensitive=1".to_string()]
        );
        chat.read_with(cx, |c, _| {
            let result = c
                .files
                .find
                .result
                .as_ref()
                .expect("an answer")
                .as_ref()
                .expect("results");
            assert_eq!(result.files[0].path, "src/a.ts");
            assert!(!c.files.find.loading);
        });
    }

    #[test]
    fn a_match_is_found_by_line_and_byte_column() {
        let text = "one\nté foo\nthree";
        assert_eq!(&text[line_range(text, 2, 4..7)], "foo");
        assert_eq!(&text[line_range(text, 1, 0..3)], "one");
        // Past the line's end, the range stops at the line; a column inside a char backs off to its start.
        assert_eq!(line_range(text, 3, 2..99), 14..17);
        assert_eq!(line_range(text, 2, 2..3), 5..7);
        // A line past the end lands at the end.
        assert_eq!(line_range(text, 9, 0..1), 17..17);
    }
}
