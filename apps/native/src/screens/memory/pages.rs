// Memory › Pages (apps/web/src/features/pages.tsx): longer Markdown notes by owner (each a .md file in the knowledge
// folder) that agents search, read and write as versions. The list on the left (pinned first, by owner, a search),
// the page on the right: read as Markdown, edited in place, pinned (its title then goes into every turn there), and
// every save a version that can come back. New page asks for a title, an owner and the text.
use gpui_kit::{
    assets::IconName,
    base::input::{Textarea, TextareaState},
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde::Deserialize;
use serde_json::{Value, json};

use super::{MemoryScreen, facts::owner_name};
use crate::{
    format, runtime,
    screens::settings::{heading, list},
    state::{remote::Remote, store::Method},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        drawer::field,
        markdown, motion, space,
    },
};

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
pub struct PageVersion {
    pub n: f64,
    pub by: String,
    pub at: f64,
}

/// What the right side shows: nothing picked, a page (read or being edited), or a new one.
#[derive(Clone, PartialEq)]
enum Open {
    None,
    Page(String),
    New,
}

pub struct Pages {
    list: Remote<Vec<Page>>,
    open: Open,
    editing: bool,
    title: Entity<InputState>,
    body: Entity<TextareaState>,
    scope: String,
    filter: String,
    versions: Option<(String, Vec<PageVersion>)>,
}

impl Pages {
    pub fn new(window: &mut Window, cx: &mut Context<MemoryScreen>) -> Self {
        let title = cx.new(|cx| InputState::new(window, cx));
        cx.subscribe(&title, |_, _, _: &InputEvent, cx| cx.notify()).detach();
        let body = cx.new(|cx| {
            let mut s = TextareaState::new(window, cx);
            s.set_auto_grow(12, 40, cx);
            s
        });
        Self {
            list: Remote::Loading,
            open: Open::None,
            editing: false,
            title,
            body,
            scope: "user".into(),
            filter: String::new(),
            versions: None,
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
        self.pages.title.update(cx, |i, cx| i.set_value(title, window, cx));
        self.pages.body.update(cx, |i, cx| i.set_value(body, window, cx));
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
        let q = self.query.read(cx).value().trim().to_lowercase();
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
        let rows = shown.iter().map(|pg| {
            let id = pg.id.clone();
            let active = open.as_deref() == Some(pg.id.as_str());
            div()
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
                .when(active, |d| d.bg(p.bg_control))
                .hover(|d| d.bg(p.bg_control))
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
                .child(div().truncate().text_sm().text_color(p.text_muted).child(format!(
                    "{} · {}",
                    owner_name(&pg.scope, store),
                    format::age(pg.updated_at, now, format::lang())
                )))
                .on_click(cx.listener(move |this, _, _, cx| this.open_page(id.clone(), cx)))
        });
        let empty = shown.is_empty().then(|| {
            div()
                .px(px(space::X2))
                .py(px(space::X6))
                .text_sm()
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
            .overflow_y_scroll()
            .child(
                Button::new("page-new", t!("pages.new").into_owned())
                    .icon(IconName::Plus)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, window, cx| this.edit(None, window, cx))),
            )
            .children(filter)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .children(rows)
                    .children(empty),
            )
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
            .max_w(px(720.))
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
                    framed(Input::new(&self.pages.title).appearance(false), p),
                    window,
                ))
                .child(field(
                    t!("pages.body").into_owned(),
                    Some(t!("pages.bodyHint").into_owned()),
                    framed(
                        div()
                            .font_family(crate::ui::code::MONO)
                            .text_sm()
                            .child(Textarea::new(&self.pages.body)),
                        p,
                    ),
                    window,
                ))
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
                                    let body = json!({
                                        "title": this.pages.title.read(cx).value().trim(),
                                        "body": this.pages.body.read(cx).value().to_string(),
                                    });
                                    this.pages.editing = false;
                                    this.send(Method::Patch, format!("/api/pages/{save_id}"), body, cx);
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
                                    let (view, id, title) = (cx.entity().downgrade(), delete_id.clone(), title.clone());
                                    window.open_dialog(cx, move |dialog, window, _| {
                                        let (view, id) = (view.clone(), id.clone());
                                        crate::ui::dialog::sheet(
                                            dialog,
                                            window,
                                            crate::ui::dialog::Width::Sm,
                                            crate::ui::dialog::Sheet {
                                                title: t!("pages.deleteTitle", title = title).into_owned(),
                                                description: Some(t!("pages.deleteBody").into_owned()),
                                                body: None,
                                                actions: vec![
                                                    Button::new("cancel", t!("common.cancel").into_owned())
                                                        .on_click(|_, window, cx| window.close_dialog(cx))
                                                        .into_any_element(),
                                                    Button::new("delete", t!("common.delete").into_owned())
                                                        .variant(Variant::Destructive)
                                                        .on_click(move |_, window, cx| {
                                                            window.close_dialog(cx);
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
                                                        })
                                                        .into_any_element(),
                                                ],
                                            },
                                        )
                                    });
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
                            .child(
                                div()
                                    .text_size(px(20.))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(pg.title.clone()),
                            )
                            .child(div().text_sm().text_color(p.text_muted).child(where_))
                            .when_some(pg.file.clone(), |d, f| {
                                d.child(
                                    div()
                                        .truncate()
                                        .font_family(crate::ui::code::MONO)
                                        .text_xs()
                                        .text_color(p.text_dim)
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
                            .text_sm()
                            .text_color(p.text_muted)
                            .child(format!("v{n}")),
                    )
                    .child(
                        div()
                            .flex_1()
                            .text_sm()
                            .text_color(p.text_secondary)
                            .child(format!("{by} · {}", format::age(v.at, now, l))),
                    )
                    .child(if i == 0 {
                        div()
                            .text_sm()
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
            .child(heading(t!("pages.versions").into_owned(), p))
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
            .child(
                div()
                    .text_size(px(20.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(t!("pages.new").into_owned()),
            )
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .child(div().flex_1().child(field(
                        t!("pages.titleField").into_owned(),
                        None,
                        framed(Input::new(&self.pages.title).appearance(false), p),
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
                framed(
                    div()
                        .font_family(crate::ui::code::MONO)
                        .text_sm()
                        .child(Textarea::new(&self.pages.body)),
                    p,
                ),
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
                                    "body": this.pages.body.read(cx).value().to_string(),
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

fn framed(el: impl IntoElement, p: &Palette) -> AnyElement {
    div()
        .px(px(space::X2_5))
        .py(px(space::X1_5))
        .rounded(px(theme::tokens::RADIUS_CONTROL))
        .border_1()
        .border_color(p.border_strong)
        .bg(p.bg_field)
        .child(el)
        .into_any_element()
}
