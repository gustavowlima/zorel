// Memory › Pages (the web app's src/features/pages.tsx): longer Markdown notes by owner (each a .md file in the knowledge
// folder) that agents search, read and write as versions. The list on the left (pinned first, by owner, a search),
// the page on the right: read as Markdown, edited in place, pinned (its title then goes into every turn there), and
// every save a version that can come back. New page asks for a title, an owner and the text.
use gpui_kit::{
    assets::IconName,
    component::{
        input::{Input, InputEvent, InputState},
        tooltip::Tooltip,
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde::Deserialize;
use serde_json::{Value, json};

use super::{MemoryScreen, facts::owner_name};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    runtime,
    screens::settings::list,
    state::{
        remote::Remote,
        store::{Method, Store},
    },
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        drawer::field,
        long_list::{LongList, keyed},
        markdown, motion,
        rich_text::RichText,
        space,
    },
};

/// What saving a page sends: its title (trimmed) and its body as Markdown, the text the engine writes to the page's file.
pub fn page_save_body(title: &str, body: &str) -> Value {
    json!({ "title": title.trim(), "body": body })
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Page {
    pub id: String,
    pub scope: String,
    pub title: String,
    pub body: String,
    pub pinned: bool,
    #[serde(default)]
    pub file: Option<String>,
    #[serde(rename = "updatedAt")]
    pub updated_at: f64,
}

#[derive(Clone, Debug, Deserialize)]
struct PageVersion {
    pub n: f64,
    pub by: String,
    pub at: f64,
}

/// A page as a row of the list: the page, whether it is open, and whether a gap follows it (every row but the last).
#[derive(Clone)]
struct PageRow {
    page: Page,
    active: bool,
    gap: bool,
}

/// One page on the list: its title (with its pin), its owner and when it changed; a press opens it.
fn page_row(
    row: &PageRow,
    store: &Entity<Store>,
    now: f64,
    view: &WeakEntity<MemoryScreen>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let pg = &row.page;
    let owner = owner_name(&pg.scope, store.read(cx));
    let (id, view) = (pg.id.clone(), view.clone());
    let line = div()
        .id(SharedString::from(format!("page-row-{}", pg.id)))
        .role(Role::Button)
        .aria_label(pg.title.clone())
        .flex()
        .flex_col()
        .gap(px(space::X0_5))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .rounded(px(theme::tokens::RADIUS_ROW))
        .cursor_pointer()
        .map(|d| crate::ui::layout::chosen(d, row.active, p))
        .when(!row.active, |d| d.hover(|d| d.bg(p.bg_control)))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .font_weight(FontWeight::MEDIUM)
                .when(pg.pinned, |d| {
                    d.child(crate::ui::icon::icon(IconName::Pin, 11.).text_color(p.text_muted))
                })
                .child(div().truncate().child(pg.title.clone())),
        )
        .child(
            div()
                .truncate()
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(format!("{owner} · {}", format::age(pg.updated_at, now, format::lang()))),
        )
        .on_click(move |_, _, cx| {
            let _ = view.update(cx, |this, cx| this.open_page(id.clone(), cx));
        })
        .test_support();
    div()
        .when(row.gap, |d| d.pb(px(space::X0_5)))
        .child(line)
        .into_any_element()
}

/// What the right side shows: nothing picked, a page (read or being edited), or a new one.
#[derive(Clone, PartialEq)]
enum Open {
    None,
    Page(String),
    New,
}

pub struct Pages {
    pub(super) list: Remote<Vec<Page>>,
    open: Open,
    editing: bool,
    title: Entity<InputState>,
    body: Entity<RichText>,
    /// The search over titles and text: the list's own field (a query typed in Facts does not filter the pages).
    pub(super) query: Entity<InputState>,
    scope: String,
    filter: String,
    versions: Option<(String, Vec<PageVersion>)>,
    /// The last save of the page being edited was refused: the editor stays open with its words.
    save_failed: bool,
    /// The pages on the list, as a long list (ui/long_list): only the rows in view are built.
    pub(super) rows: LongList,
}

impl Pages {
    pub fn new(window: &mut Window, cx: &mut Context<MemoryScreen>) -> Self {
        let title = cx.new(|cx| InputState::new(window, cx));
        cx.subscribe(&title, |_, _, _: &InputEvent, cx| cx.notify()).detach();
        let body = cx.new(|cx| RichText::new(window, cx));
        let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("common.search").into_owned()));
        cx.subscribe(&query, |_, _, _: &InputEvent, cx| cx.notify()).detach();
        Self {
            list: Remote::Loading,
            open: Open::None,
            editing: false,
            title,
            body,
            query,
            scope: "user".into(),
            filter: String::new(),
            versions: None,
            save_failed: false,
            rows: LongList::default(),
        }
    }
}

impl MemoryScreen {
    pub(super) fn load_pages(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<Page>>("/api/pages").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.pages.list = match got {
                    Ok(Ok(l)) => Remote::Ready(l),
                    _ => Remote::Failed,
                };
                cx.notify();
            });
        })
        .detach();
    }

    fn load_versions(&mut self, id: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/pages/{id}/versions");
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<PageVersion>>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.pages.versions = Some((id, got.ok().and_then(Result::ok).unwrap_or_default()));
                cx.notify();
            });
        })
        .detach();
    }

    fn open_page(&mut self, id: String, cx: &mut Context<Self>) {
        self.pages.open = Open::Page(id.clone());
        self.pages.editing = false;
        self.pages.versions = None;
        self.load_versions(id, cx);
        cx.notify();
    }

    /// Fills the editor with a page (or empty for a new one) and opens it.
    fn edit(&mut self, page: Option<&Page>, window: &mut Window, cx: &mut Context<Self>) {
        let (title, body) = page.map_or((String::new(), String::new()), |p| (p.title.clone(), p.body.clone()));
        self.pages.save_failed = false;
        self.pages.title.update(cx, |i, cx| i.set_value(title, window, cx));
        self.pages.body.update(cx, |editor, cx| editor.set_markdown(&body, cx));
        self.pages.title.focus_handle(cx).focus(window, cx);
        match page {
            Some(_) => self.pages.editing = true,
            None => {
                self.pages.open = Open::New;
                self.pages.scope = "user".into();
            }
        }
        cx.notify();
    }

    /// Writes a page and reads the list again (opening a new one once it exists).
    /// Saves an edited page. The editor closes when the engine keeps the page; a refused save keeps the words in the
    /// editor and says so (the web's page closes its editor only once its save has gone through).
    fn save_edit(&mut self, id: String, body: Value, cx: &mut Context<Self>) {
        let sent = self.write(Method::Patch, format!("/api/pages/{id}"), body, cx);
        cx.spawn(async move |this, cx| {
            let kept = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.pages.save_failed = !kept;
                if kept {
                    this.pages.editing = false;
                }
                this.load_pages(cx);
                cx.notify();
            });
        })
        .detach();
    }

    fn send(&mut self, method: Method, path: String, body: Value, cx: &mut Context<Self>) {
        let sent = self.write(method, path, body, cx);
        cx.spawn(async move |this, cx| {
            let got = sent.await;
            let _ = this.update(cx, |this, cx| {
                if let Some(id) = got.as_ref().and_then(|v| v["id"].as_str()) {
                    this.open_page(id.to_string(), cx);
                }
                this.load_pages(cx);
            });
        })
        .detach();
    }

    pub(super) fn pages_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let pages = match &self.pages.list {
            Remote::Ready(l) => l.clone(),
            Remote::Loading => {
                return div()
                    .size_full()
                    .px(px(space::X6))
                    .py(px(space::X6))
                    .child(crate::ui::skeleton::rows("pages-sk", 4, window, cx))
                    .into_any_element();
            }
            Remote::Failed => Vec::new(),
        };
        let q = self.pages.query.read(cx).value().trim().to_lowercase();
        let mut shown: Vec<Page> = pages
            .iter()
            .filter(|pg| self.pages.filter.is_empty() || pg.scope == self.pages.filter)
            .filter(|pg| q.is_empty() || format!("{} {}", pg.title, pg.body).to_lowercase().contains(&q))
            .cloned()
            .collect();
        shown.sort_by(|a, b| b.pinned.cmp(&a.pinned).then(b.updated_at.total_cmp(&a.updated_at)));
        let side = self.pages_list(&pages, &shown, p, window, cx);
        let main = match self.pages.open.clone() {
            Open::New => self.new_page(p, window, cx),
            Open::Page(id) => match pages.iter().find(|pg| pg.id == id) {
                Some(pg) => self.page_view(pg, p, window, cx),
                None => self.no_page(pages.is_empty(), window, cx),
            },
            Open::None => self.no_page(pages.is_empty(), window, cx),
        };
        let key = match &self.pages.open {
            Open::Page(id) => format!("page-{id}-{}", self.pages.editing),
            Open::New => "page-new".into(),
            Open::None => "page-none".into(),
        };
        div()
            .flex()
            .size_full()
            .child(side)
            .child(
                div()
                    .id("page-main")
                    .flex_1()
                    .min_w_0()
                    .overflow_y_scroll()
                    .child(motion::enter(
                        div().w_full().child(main),
                        SharedString::from(key),
                        motion::PAGE_MS,
                        4.,
                    )),
            )
            .into_any_element()
    }

    fn pages_list(
        &mut self,
        pages: &[Page],
        shown: &[Page],
        p: &Palette,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let store = self.store.read(cx);
        let now = format::now_ms();
        let mut scopes: Vec<String> = pages.iter().map(|pg| pg.scope.clone()).collect();
        scopes.sort();
        scopes.dedup();
        let filter = (scopes.len() > 1).then(|| {
            let options = std::iter::once((String::new(), t!("knowledge.allScopes").into_owned()))
                .chain(scopes.iter().map(|s| (s.clone(), owner_name(s, store))))
                .map(|(id, label)| crate::ui::select::SelectOption {
                    id,
                    label: label.into(),
                    mark: crate::ui::select::Mark::None,
                    ..Default::default()
                })
                .collect();
            let view = cx.entity().downgrade();
            crate::ui::select::Select::new(
                "pages-filter",
                t!("knowledge.scope").into_owned(),
                options,
                self.pages.filter.clone(),
                std::rc::Rc::new(move |v, _, cx| {
                    let v = v.to_string();
                    let _ = view.update(cx, |this, cx| {
                        this.pages.filter = v;
                        cx.notify();
                    });
                }),
            )
            .filled()
        });
        let open = match &self.pages.open {
            Open::Page(id) => Some(id.clone()),
            _ => None,
        };
        // The rows are a long list under the header (ui/long_list): only the pages in view are built.
        let last = shown.len().saturating_sub(1);
        let rows: Vec<(String, PageRow)> = shown
            .iter()
            .enumerate()
            .map(|(i, pg)| {
                let row = PageRow {
                    page: pg.clone(),
                    active: open.as_deref() == Some(pg.id.as_str()),
                    gap: i < last,
                };
                (keyed(&format!("page-{}", pg.id), row.gap), row)
            })
            .collect();
        let (store_rows, view) = (self.store.clone(), cx.entity().downgrade());
        let list = self.pages.rows.list(rows, move |row, window, cx| {
            page_row(row, &store_rows, now, &view, window, cx)
        });
        let empty = shown.is_empty().then(|| {
            div()
                .px(px(space::X2))
                .py(px(space::X6))
                .type_size(Step::Body)
                .text_color(p.text_muted)
                .child(
                    if pages.is_empty() {
                        t!("pages.empty")
                    } else {
                        t!("knowledge.noMatch")
                    }
                    .into_owned(),
                )
        });
        let body = match empty {
            Some(empty) => empty.into_any_element(),
            None => div().flex_1().min_h_0().child(list.size_full()).into_any_element(),
        };
        div()
            .id("pages-list")
            .flex()
            .flex_col()
            .flex_none()
            .w(px(300.))
            .h_full()
            .gap(px(space::X2))
            .px(px(space::X3))
            .py(px(space::X4))
            .border_r_1()
            .border_color(p.border)
            .child(
                Button::new("page-new", t!("pages.new").into_owned())
                    .icon(IconName::Plus)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.edit(None, window, cx))),
            )
            .child(crate::ui::field::search(
                Input::new(&self.pages.query).appearance(false),
                p,
            ))
            .children(filter)
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(tn("pages.count", pages.len() as i64)),
            )
            .child(body)
            .test_support()
            .into_any_element()
    }

    fn no_page(&mut self, none: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        div()
            .size_full()
            .min_h(px(420.))
            .flex()
            .items_center()
            .justify_center()
            .child(crate::ui::scene::empty(
                "pages-empty",
                crate::ui::scene::Moment::Pages,
                if none { t!("pages.empty") } else { t!("pages.select") }.into_owned(),
                none.then(|| t!("pages.emptyHint").into_owned().into()),
                window,
                cx,
            ))
            .into_any_element()
    }

    fn column() -> Div {
        div()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6))
    }

    fn page_view(&mut self, pg: &Page, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let now = format::now_ms();
        let where_ = format!(
            "{} · {}",
            owner_name(&pg.scope, store),
            t!("pages.updated", age = format::age(pg.updated_at, now, format::lang()))
        );
        let (id, pinned, page) = (pg.id.clone(), pg.pinned, pg.clone());
        if self.pages.editing {
            let (save_id, delete_id, title) = (pg.id.clone(), pg.id.clone(), pg.title.clone());
            let ready = !self.pages.title.read(cx).value().trim().is_empty();
            return Self::column()
                .child(field(
                    t!("pages.titleField").into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&self.pages.title).appearance(false), p).into_any_element(),
                    window,
                ))
                .child(field(
                    t!("pages.body").into_owned(),
                    Some(t!("pages.bodyHint").into_owned()),
                    self.pages.body.clone().into_any_element(),
                    window,
                ))
                .when(self.pages.save_failed, |column| {
                    column.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.danger)
                            .child(t!("knowledge.saveFailed").into_owned()),
                    )
                })
                .child(
                    div()
                        .flex()
                        .gap(px(space::X2))
                        .child(
                            Button::new("page-save", t!("common.save").into_owned())
                                .variant(Variant::Primary)
                                .size(Size::Sm)
                                .disabled(!ready)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    let body = page_save_body(
                                        this.pages.title.read(cx).value().trim(),
                                        &this.pages.body.read(cx).markdown(),
                                    );
                                    this.save_edit(save_id.clone(), body, cx);
                                })),
                        )
                        .child(
                            Button::new("page-cancel", t!("common.cancel").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.pages.editing = false;
                                    cx.notify();
                                })),
                        )
                        .child(div().flex_1())
                        .child(
                            Button::new("page-delete", t!("common.delete").into_owned())
                                .icon(IconName::Trash)
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(move |_, _, window, cx| {
                                    let (view, id) = (cx.entity().downgrade(), delete_id.clone());
                                    crate::screens::settings::confirm_text(
                                        window,
                                        cx,
                                        t!("pages.deleteTitle", title = title).into_owned(),
                                        t!("pages.deleteBody").into_owned(),
                                        t!("common.delete").into_owned(),
                                        move |cx| {
                                            let id = id.clone();
                                            let _ = view.update(cx, |this, cx| {
                                                this.pages.open = Open::None;
                                                this.pages.editing = false;
                                                this.send(
                                                    Method::Delete,
                                                    format!("/api/pages/{id}"),
                                                    Value::Null,
                                                    cx,
                                                );
                                            });
                                        },
                                    );
                                })),
                        ),
                )
                .into_any_element();
        }
        let blocks = markdown::parse(&pg.body);
        let versions = self
            .pages
            .versions
            .as_ref()
            .filter(|(vid, v)| *vid == pg.id && v.len() > 1)
            .map(|(_, v)| v.clone());
        Self::column()
            .child(
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .gap(px(space::X1))
                            .child(div().type_step(Step::Title).child(pg.title.clone()))
                            .child(div().type_size(Step::Body).text_color(p.text_muted).child(where_))
                            .when_some(pg.file.clone(), |d, f| {
                                let hint = SharedString::from(t!("pages.fileHint").into_owned());
                                d.child(
                                    div()
                                        .id(SharedString::from(format!("page-file-{}", pg.id)))
                                        .truncate()
                                        .font_family(crate::ui::code::MONO)
                                        .type_size(Step::Small)
                                        .text_color(p.text_dim)
                                        .tooltip(move |window, cx| Tooltip::new(hint.clone()).build(window, cx))
                                        .child(format!("knowledge/{f}")),
                                )
                            }),
                    )
                    .child(
                        Button::new(
                            "page-pin",
                            if pinned { t!("pages.unpin") } else { t!("pages.pin") }.into_owned(),
                        )
                        .icon(if pinned { IconName::PinOff } else { IconName::Pin })
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.send(
                                Method::Patch,
                                format!("/api/pages/{id}"),
                                json!({ "pinned": !pinned }),
                                cx,
                            )
                        })),
                    )
                    .child(
                        Button::new("page-edit", t!("common.edit").into_owned())
                            .icon(IconName::Pencil)
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, window, cx| this.edit(Some(&page), window, cx))),
                    ),
            )
            .child(markdown::render(&format!("page-body-{}", pg.id), &blocks, window))
            .when_some(versions, |d, v| d.child(self.versions_list(&pg.id, &v, p, cx)))
            .into_any_element()
    }

    /// Every saved state, newest first; an older one can come back (as a new version).
    fn versions_list(&self, id: &str, versions: &[PageVersion], p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let (now, l) = (format::now_ms(), format::lang());
        let rows: Vec<AnyElement> = versions
            .iter()
            .enumerate()
            .map(|(i, v)| {
                let (id, n) = (id.to_string(), v.n as i64);
                let by = if v.by == "you" {
                    t!("agent.byYou").into_owned()
                } else {
                    v.by.clone()
                };
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(
                        div()
                            .w(px(32.))
                            .font_family(crate::ui::code::MONO)
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(format!("v{n}")),
                    )
                    .child(
                        div()
                            .flex_1()
                            .type_size(Step::Body)
                            .text_color(p.text_secondary)
                            .child(format!("{by} · {}", format::age(v.at, now, l))),
                    )
                    .child(if i == 0 {
                        div()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("agent.current").into_owned())
                            .into_any_element()
                    } else {
                        Button::new(
                            SharedString::from(format!("page-restore-{n}")),
                            t!("agent.restore").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Xs)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.send(
                                Method::Post,
                                format!("/api/pages/{id}/versions/{n}/restore"),
                                json!({}),
                                cx,
                            )
                        }))
                        .into_any_element()
                    })
                    .into_any_element()
            })
            .collect();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .pt(px(space::X5))
            .border_t_1()
            .border_color(p.border)
            .child(crate::ui::layout::heading(p, t!("pages.versions").into_owned()))
            .child(list(String::new(), rows, space::X3, p))
            .into_any_element()
    }

    fn new_page(&mut self, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let scopes: Vec<(String, String)> = std::iter::once(("user".to_string(), t!("scope.user").into_owned()))
            .chain(store.projects.iter().map(|pr| {
                (
                    format!("project:{}", pr.id),
                    t!("scope.project", name = pr.name).into_owned(),
                )
            }))
            .chain(
                store
                    .agents
                    .iter()
                    .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
                    .map(|a| (format!("agent:{}", a.id), t!("scope.agent", name = a.name).into_owned())),
            )
            .collect();
        let view = cx.entity().downgrade();
        let scope = crate::ui::select::Select::new(
            "page-scope",
            t!("knowledge.scope").into_owned(),
            scopes
                .into_iter()
                .map(|(id, label)| crate::ui::select::SelectOption {
                    id,
                    label: label.into(),
                    mark: crate::ui::select::Mark::None,
                    ..Default::default()
                })
                .collect(),
            self.pages.scope.clone(),
            std::rc::Rc::new(move |v, _, cx| {
                let v = v.to_string();
                let _ = view.update(cx, |this, cx| {
                    this.pages.scope = v;
                    cx.notify();
                });
            }),
        )
        .filled();
        let ready = !self.pages.title.read(cx).value().trim().is_empty();
        Self::column()
            .child(div().type_step(Step::Title).child(t!("pages.new").into_owned()))
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .child(div().flex_1().child(field(
                        t!("pages.titleField").into_owned(),
                        None,
                        crate::ui::field::frame(Input::new(&self.pages.title).appearance(false), p).into_any_element(),
                        window,
                    )))
                    .child(div().w(px(240.)).child(field(
                        t!("knowledge.scope").into_owned(),
                        None,
                        scope.into_any_element(),
                        window,
                    ))),
            )
            .child(field(
                t!("pages.body").into_owned(),
                Some(t!("pages.bodyHint").into_owned()),
                self.pages.body.clone().into_any_element(),
                window,
            ))
            .child(
                div()
                    .flex()
                    .gap(px(space::X2))
                    .child(
                        Button::new("page-create", t!("common.create").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(!ready)
                            .on_click(cx.listener(|this, _, _, cx| {
                                let body = json!({
                                    "scope": this.pages.scope,
                                    "title": this.pages.title.read(cx).value().trim(),
                                    "body": this.pages.body.read(cx).markdown(),
                                });
                                this.send(Method::Post, "/api/pages".into(), body, cx);
                            })),
                    )
                    .child(
                        Button::new("page-new-cancel", t!("common.cancel").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.pages.open = Open::None;
                                cx.notify();
                            })),
                    ),
            )
            .into_any_element()
    }
}
