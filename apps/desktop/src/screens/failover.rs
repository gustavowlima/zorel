// Backup models (ARCHITECTURE §6.1): the models a turn falls back to, in order, when the one before fails before it
// acts. One editor for both lists there are (owner, 2026-11-17): an agent's own (its page) and the default one in
// Settings › General, used by every agent whose own list is empty. The list on the page is a read-only summary (place, model chip,
// "Charged by usage"); the "Manage" dialog edits it: a grip (drag, or Alt+↑/↓, ui/reorder `Sortable`), a model picker,
// remove, and Add, which starts a fresh row on the first model no row uses yet; the list holds 8 at most. Two subscriptions of one provider in the chain show the terms
// notice, and the owner's save waits until it is accepted.
use std::rc::Rc;

use gpui_kit::{assets::IconName, component::WindowExt as _, prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_model::agents::{MAX_BACKUPS, Target, fresh_target, is_per_token, terms_pending};

use crate::net::types::Preferences;
use crate::runtime;
use crate::screens::agents::request;
use crate::screens::model_picker::{ModelChoice, ModelPicker, OnChange};
use crate::state::store::{Method, Store};
use crate::theme;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::dialog;
use crate::ui::icon::{self, icon};
use crate::ui::reorder::{DragMark, SortRow, Sortable};
use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{layout, space};

pub enum FailoverEvent {
    /// The list changed (a row added, removed, moved or re-picked), or the terms were accepted.
    Changed,
    /// A row's "Set up" (its provider's id): the host opens that provider's page (parity 6.17).
    SetUp(&'static str),
    /// "Open Settings" under an agent's empty list: the host opens the default list (Settings › General).
    OpenDefaults,
}

impl EventEmitter<FailoverEvent> for FailoverEditor {}

/// One backup: a key that outlives its place (the picker's callback finds it), what it runs on, its picker.
struct Row {
    key: usize,
    target: Target,
    picker: Entity<ModelPicker>,
}

pub struct FailoverEditor {
    store: Entity<Store>,
    /// The primary model and its account: the terms look at the whole chain, primary included. None: the default
    /// list in Settings, which belongs to no model (its first row stands for the primary).
    primary: Option<Target>,
    rows: Vec<Row>,
    next: usize,
    /// Whether the terms of two subscriptions are accepted (None until read: no notice meanwhile).
    pub(crate) accepted: Option<bool>,
    /// An agent's own list: empty, it says the default list in Settings is used, with a link there.
    falls_back: bool,
    /// The Manage dialog's list: its grips always shown (owner, 2026-11-19).
    manage_sort: Sortable,
    _subs: Vec<Subscription>,
}

fn choice_of(target: &Target) -> ModelChoice {
    ModelChoice {
        model: target.model.clone(),
        account_id: target.account_id.clone(),
        effort: None,
        pinned: true,
    }
}

impl FailoverEditor {
    pub fn new(
        store: Entity<Store>,
        primary: Option<Target>,
        initial: Vec<Target>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let subs = vec![cx.observe(&store, |_, _, cx| cx.notify())];
        let mut this = Self {
            store,
            primary,
            rows: Vec::new(),
            next: 0,
            accepted: None,
            falls_back: false,
            manage_sort: Sortable::default().always_grip(true),
            _subs: subs,
        };
        for target in initial {
            this.push(target, window, cx);
        }
        this.read_terms(cx);
        this
    }

    /// An agent's own list (its page): empty, the default list in Settings answers instead.
    pub fn falls_back(mut self) -> Self {
        self.falls_back = true;
        self
    }

    /// The chain as it is now, in order.
    pub fn targets(&self) -> Vec<Target> {
        self.rows.iter().map(|r| r.target.clone()).collect()
    }

    /// The primary changed: the terms look at the chain against it.
    pub fn set_primary(&mut self, primary: Target, cx: &mut Context<Self>) {
        if self.primary.as_ref() != Some(&primary) {
            self.primary = Some(primary);
            cx.notify();
        }
    }

    /// True while the notice waits for acceptance (Save waits too).
    pub fn terms_pending(&self, cx: &App) -> bool {
        let accounts = &self.store.read(cx).accounts;
        let accepted = self.accepted.unwrap_or(true);
        let targets = self.targets();
        match &self.primary {
            Some(primary) => terms_pending(primary, &targets, accounts, accepted),
            None => targets
                .split_first()
                .is_some_and(|(first, rest)| terms_pending(first, rest, accounts, accepted)),
        }
    }

    /// The chain back to the saved one (Discard): its rows are made again.
    pub fn reset(&mut self, targets: Vec<Target>, window: &mut Window, cx: &mut Context<Self>) {
        self.rows.clear();
        for target in targets {
            self.push(target, window, cx);
        }
        cx.notify();
    }

    fn push(&mut self, target: Target, window: &mut Window, cx: &mut Context<Self>) {
        let key = self.next;
        self.next += 1;
        let view = cx.entity().downgrade();
        let set_up_view = view.clone();
        let on_change: OnChange = Rc::new(move |choice, _, cx| {
            let _ = view.update(cx, |this, cx| this.set_model(key, choice, cx));
        });
        let store = self.store.clone();
        let picker = cx.new(|cx| {
            ModelPicker::new(store, false, on_change, window, cx).on_set_up(Rc::new(move |page, _, cx| {
                let _ = set_up_view.update(cx, |_, cx| cx.emit(FailoverEvent::SetUp(page)));
            }))
        });
        let value = choice_of(&target);
        picker.update(cx, |p, cx| p.set_value(value, cx));
        self.rows.push(Row { key, target, picker });
    }

    fn set_model(&mut self, key: usize, choice: ModelChoice, cx: &mut Context<Self>) {
        if let Some(row) = self.rows.iter_mut().find(|r| r.key == key) {
            row.target = Target {
                model: choice.model,
                account_id: choice.account_id,
            };
            cx.emit(FailoverEvent::Changed);
            cx.notify();
        }
    }

    fn add(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.rows.len() >= MAX_BACKUPS {
            return;
        }
        let target = {
            let models = &self.store.read(cx).models;
            let primary = self.primary.as_ref().map_or("", |p| p.model.as_str());
            fresh_target(primary, &self.targets(), models)
        };
        self.push(target, window, cx);
        cx.emit(FailoverEvent::Changed);
        cx.notify();
    }

    fn remove(&mut self, key: usize, cx: &mut Context<Self>) {
        self.rows.retain(|r| r.key != key);
        cx.emit(FailoverEvent::Changed);
        cx.notify();
    }

    /// The rows in a new order (a drop or Alt+↑/↓): `ids` are their keys.
    fn reorder(&mut self, ids: Vec<String>, cx: &mut Context<Self>) {
        self.rows
            .sort_by_key(|r| ids.iter().position(|id| *id == r.key.to_string()).unwrap_or(usize::MAX));
        cx.emit(FailoverEvent::Changed);
    }

    /// Reads whether the terms were accepted before (the preferences; one read per editor).
    fn read_terms(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            if let Ok(Ok(prefs)) =
                runtime::spawn(async move { http.get::<Preferences>("/api/preferences").await }).await
            {
                let _ = this.update(cx, |this, cx| {
                    this.accepted = Some(prefs.failover_terms_accepted_at.is_some());
                    cx.notify();
                });
            }
        })
        .detach();
    }

    /// "I understand": the terms are accepted for this person, once.
    fn accept(&mut self, cx: &mut Context<Self>) {
        let (http, store) = (self.store.read(cx).http.clone(), self.store.clone());
        cx.spawn(async move |this, cx| {
            if request(
                http,
                Method::Post,
                "/api/preferences/failover-terms".into(),
                serde_json::json!({}),
            )
            .await
            .is_ok()
            {
                let _ = this.update(cx, |this, cx| {
                    this.accepted = Some(true);
                    cx.emit(FailoverEvent::Changed);
                    cx.notify();
                });
            }
            store.update(cx, |s, cx| s.load(cx));
        })
        .detach();
    }
}

impl Render for FailoverEditor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl FailoverEditor {
    /// The Manage dialog's content, drawn from the editor's rows: its title and intro, each backup (a grip, its number,
    /// its model picker, Remove), Add, and Close.
    fn manage_body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let (per_token, names): (Vec<bool>, Vec<String>) = {
            let models = &self.store.read(cx).models;
            self.rows
                .iter()
                .map(|r| {
                    (
                        is_per_token(&r.target.model, models),
                        zorel_model::labels::model_name(&r.target.model, models),
                    )
                })
                .unzip()
        };
        let rows: Vec<SortRow> = self
            .rows
            .iter()
            .enumerate()
            .map(|(i, row)| {
                let key = row.key;
                let remove_view = view.clone();
                let number = i + 1;
                let element = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .py(px(space::X1))
                    .child(
                        div()
                            .w(px(space::X4))
                            .text_right()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(format!("{number}")),
                    )
                    .child(div().flex_1().min_w_0().child(row.picker.clone()))
                    .when(per_token[i], |d| {
                        d.child(
                            div()
                                .id(SharedString::from(format!("failover-per-token-{key}")))
                                .test_support()
                                .flex_none()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(t!("failover.perToken").into_owned()),
                        )
                    })
                    .child(
                        Button::icon_only(
                            SharedString::from(format!("failover-manage-remove-{key}")),
                            IconName::X,
                            t!("failover.remove").into_owned(),
                        )
                        .size(Size::Xs)
                        .on_click(move |_, _, cx| {
                            let _ = remove_view.update(cx, |this, cx| this.remove(key, cx));
                        }),
                    )
                    .into_any_element();
                SortRow {
                    id: key.to_string(),
                    label: format!("{number}. {}", names[i]).into(),
                    mark: DragMark::None,
                    row: element,
                }
            })
            .collect();
        let list = self.manage_sort.list(
            "failover-manage",
            rows,
            0.,
            |this: &mut Self| &mut this.manage_sort,
            Self::reorder,
            window,
            cx,
        );
        let add_view = view;
        let full = self.rows.len() >= MAX_BACKUPS;
        let add = Button::new("failover-manage-add", t!("failover.addModel").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .disabled(full)
            .on_click(move |_, window, cx| {
                let _ = add_view.update(cx, |this, cx| this.add(window, cx));
            });
        let close = Button::new("failover-manage-done", t!("common.close").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(|_, window, cx| window.close_dialog(cx));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .text_color(p.text)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(div().type_step(Step::Lead).child(t!("failover.title").into_owned()))
                    .child(
                        div()
                            .type_step(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("failover.intro").into_owned()),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .children((!self.rows.is_empty()).then_some(list))
                    .child(div().flex().child(add)),
            )
            .child(div().flex().items_center().justify_end().child(close))
            .into_any_element()
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let pending = self.terms_pending(cx);
        let full = self.rows.len() >= MAX_BACKUPS;
        // The models are not listed here: the Manage button opens them, in order, in its dialog.
        let manage_view = view.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .when(self.rows.is_empty(), |d| {
                let open_view = view.clone();
                d.child(
                    div()
                        .flex()
                        .flex_wrap()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(
                            t!(if self.falls_back {
                                "failover.usesDefaultShort"
                            } else {
                                "failover.emptyDefault"
                            })
                            .into_owned(),
                        )
                        .when(self.falls_back, |d| {
                            // An inline text link: the accent text at the small step, underlined on hover.
                            d.child(
                                div()
                                    .id("failover-open-defaults")
                                    .test_support()
                                    .type_size(Step::Small)
                                    .text_color(p.accent_text)
                                    .cursor_pointer()
                                    .hover(|s| s.underline())
                                    .role(Role::Link)
                                    .on_click(move |_, _, cx| {
                                        let _ = open_view.update(cx, |_, cx| cx.emit(FailoverEvent::OpenDefaults));
                                    })
                                    .child(t!("failover.openDefaults").into_owned()),
                            )
                        }),
                )
            })
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(
                        Button::new("failover-manage", t!("failover.manage").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(move |_, window, cx| {
                                if let Some(editor) = manage_view.upgrade() {
                                    dialog::open_live(
                                        &editor,
                                        |this, window, cx| this.manage_body(window, cx),
                                        window,
                                        cx,
                                    );
                                }
                            }),
                    )
                    .when(full, |d| {
                        d.child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_dim)
                                .child(t!("failover.max", max = MAX_BACKUPS).into_owned()),
                        )
                    }),
            )
            .when(pending, |d| {
                let accept_view = view.clone();
                d.child(
                    layout::card(p)
                        .flex()
                        .flex_col()
                        .gap(px(space::X2))
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X2))
                                .child(icon(IconName::CircleAlert, icon::MD).text_color(p.warning))
                                .child(
                                    div()
                                        .font_weight(FontWeight::MEDIUM)
                                        .child(t!("failover.termsTitle").into_owned()),
                                ),
                        )
                        .child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(t!("failover.termsBody").into_owned()),
                        )
                        .child(
                            div().flex().child(
                                Button::new("failover-terms-accept", t!("failover.termsAccept").into_owned())
                                    .variant(Variant::Secondary)
                                    .size(Size::Sm)
                                    .on_click(move |_, _, cx| {
                                        let _ = accept_view.update(cx, |this, cx| this.accept(cx));
                                    }),
                            ),
                        ),
                )
            })
    }
}
