// Agent page › Activity: every saved version of the profile, newest first, what each one changed (the fields by name, or
// "No visible change"; the first one is "Created"), and any older one restorable (restoring is itself a new version).
// Hidden until there are two versions, as the web's. Below it, the agent's routines (the web's AgentRoutines): one row
// each, and New routine, which starts one with this agent fixed.
use super::*;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// The profile fields a version keeps, in the order the history names them.
const VERSION_FIELDS: [&str; 10] = [
    "name",
    "title",
    "description",
    "instructions",
    "model",
    "accountId",
    "effort",
    "failover",
    "access",
    "permissions",
];

impl AgentPage {
    pub(super) fn activity(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let history = self.history(window, cx);
        let routine_list = self.routines_section(window, cx);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .when_some(history, |d, h| d.child(h))
            .child(routine_list)
            .into_any_element()
    }

    /// The version history: a skeleton while it is read, nothing until there are two versions.
    fn history(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let Some(versions) = self.versions.clone() else {
            return Some(crate::ui::skeleton::rows("agent-activity-sk", 3, window, cx));
        };
        if versions.len() < 2 {
            return None;
        }
        let (now, l) = (format::now_ms(), format::lang());
        let profiles: Vec<Value> = versions
            .iter()
            .map(|v| serde_json::to_value(&v.profile).unwrap_or_default())
            .collect();
        let rows: Vec<AnyElement> = versions
            .iter()
            .enumerate()
            .map(|(i, v)| {
                let who = if v.by == "you" {
                    t!("agent.byYou").into_owned()
                } else {
                    self.store.read(cx).agent_name(Some(&v.by))
                };
                let n = v.n as i64;
                let what = match profiles.get(i + 1) {
                    Some(before) => {
                        let fields = zorel_model::agents::changed_fields(&profiles[i], before, &VERSION_FIELDS);
                        if fields.is_empty() {
                            t!("agent.noFieldChange").into_owned()
                        } else {
                            fields
                                .iter()
                                .map(|f| t!(format!("agent.field.{f}")).into_owned())
                                .collect::<Vec<_>>()
                                .join(", ")
                        }
                    }
                    None => t!("agent.created").into_owned(),
                };
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3_5))
                    .px(px(space::X6))
                    .py(px(space::X3))
                    .child(
                        div()
                            .flex_none()
                            .size(px(space::X6 + space::X0_5 * 4.))
                            .rounded_full()
                            .flex()
                            .items_center()
                            .justify_center()
                            .type_size(TypeScale::Small)
                            .font_weight(FontWeight::MEDIUM)
                            .bg(if i == 0 { p.select } else { p.bg_control })
                            .text_color(if i == 0 { p.accent_text } else { p.text_secondary })
                            .child(n.to_string()),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(div().font_weight(FontWeight::MEDIUM).truncate().child(what))
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(format!("{who} · {}", format::age(v.at, now, l))),
                            ),
                    )
                    .child(if i == 0 {
                        div()
                            .px(px(space::X2))
                            .h(px(space::X5))
                            .flex()
                            .items_center()
                            .rounded_full()
                            .type_size(TypeScale::Label)
                            .bg(p.select)
                            .text_color(p.accent_text)
                            .child(t!("agent.current").into_owned())
                            .into_any_element()
                    } else {
                        Button::new(
                            SharedString::from(format!("restore-{n}")),
                            t!("agent.restore").into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, window, cx| this.ask_restore(n, window, cx)))
                        .into_any_element()
                    })
                    .into_any_element()
            })
            .collect();
        Some(
            layout::section_note(
                p,
                t!("agent.history").into_owned(),
                t!("agent.historyNote").into_owned(),
                None,
                power_card(rows, p),
            )
            .into_any_element(),
        )
    }

    /// The agent's routines: one row each (when, last run, call address, Run now, on or off, ⋯), under a heading with
    /// New routine, which starts one with this agent fixed (no Agent field).
    fn routines_section(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(id) = self.id.clone() else {
            return div().into_any_element();
        };
        let now = format::now_ms();
        let name = self.store.read(cx).agent_name(Some(&id));
        let mine: Vec<Routine> = zorel_model::routines::of_agent(&self.store.read(cx).routines, &id)
            .into_iter()
            .cloned()
            .collect();
        let new = Button::new("agent-routine-new", t!("routines.new").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(cx.listener(move |_, _, _, cx| {
                cx.emit(AgentPageEvent::Navigate(Route::RoutineNew {
                    slot: None,
                    agent: Some(id.clone()),
                }))
            }))
            .into_any_element();
        let body = if mine.is_empty() {
            div()
                .py(px(space::X3))
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("routines.none").into_owned())
                .into_any_element()
        } else {
            let rows: Vec<AnyElement> = mine.iter().map(|r| self.routine_item(r, now, window, cx)).collect();
            list(String::new(), rows, space::X3, p).into_any_element()
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(layout::section_note(
                p,
                t!("agent.routinesOf", name = name).into_owned(),
                mine.len().to_string(),
                Some(new),
                body,
            ))
            .when_some(self.routine_error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .into_any_element()
    }

    /// One of the agent's routines: the shared row (this page has no time and no face) and, under it, its call address
    /// (`POST <address>`) when it has a webhook. Its controls act on this page's state.
    fn routine_item(&self, r: &Routine, now: f64, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        let hint = [
            Some(routines::when_of(r, now, &self.servers)),
            routines::last_of(r, now),
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" · ");
        let id = r.id.clone();
        let acts = RowActs {
            run: {
                let (view, id) = (view.clone(), id.clone());
                Rc::new(move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |this, cx| this.run_routine(id.clone(), cx));
                })
            },
            edit: {
                let (view, id) = (view.clone(), id.clone());
                Rc::new(move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |_, cx| {
                        cx.emit(AgentPageEvent::Navigate(Route::RoutineFlow { id: id.clone() }))
                    });
                })
            },
            chat: {
                let (view, chat) = (view.clone(), r.chat_id.clone());
                Rc::new(move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |_, cx| {
                        cx.emit(AgentPageEvent::Navigate(Route::Chat {
                            id: chat.clone(),
                            at: None,
                        }))
                    });
                })
            },
            history: {
                let (view, id) = (view.clone(), id.clone());
                Rc::new(move |window: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |this, cx| this.open_history(id.clone(), window, cx));
                })
            },
            toggle: {
                let (view, id) = (view.clone(), id.clone());
                Rc::new(move |on: bool, _: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |this, cx| {
                        routines::patch_routine(&this.store, &id, json!({ "enabled": on }), cx)
                    });
                })
            },
            agent: None,
        };
        let address = r
            .token
            .as_ref()
            .map(|token| routines::hook_of(self.store.read(cx).http.base(), token));
        let row = routines::routine_row(r, hint, Vec::new(), acts, &self.store, window, cx);
        let mut item = div()
            .id(ElementId::from(SharedString::from(format!("agent-routine-{id}"))))
            .test_support()
            .flex()
            .flex_col()
            .child(row);
        if let Some(address) = address {
            item = item.child(
                div()
                    .px(px(space::X3))
                    .pb(px(space::X2))
                    .font_family(crate::ui::code::MONO)
                    .type_size(TypeScale::Body)
                    .text_color(p.text_dim)
                    .truncate()
                    .child(format!("POST {address}")),
            );
        }
        item.into_any_element()
    }

    /// Run now for one of the agent's routines: the engine starts the run, or refuses and the list says so.
    fn run_routine(&mut self, id: String, cx: &mut Context<Self>) {
        self.routine_error = None;
        let ran = routines::start_run(&self.store, &id, cx);
        cx.spawn(async move |this, cx| {
            let ok = ran.await;
            let _ = this.update(cx, |this, cx| {
                this.routine_error = (!ok).then(|| t!("routines.runFailed").into_owned());
                cx.notify();
            });
        })
        .detach();
    }

    /// A routine's history: its sheet, opened on the Routines page that holds this agent's sheets.
    fn open_history(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        let host = self.routine_host(cx);
        Routines::sheet_dialog(&host, id, None, window, cx);
    }

    /// The Routines page that holds the sheets, made on the first one. Its navigation (a sheet's chat, its steps) is
    /// this page's navigation, so the app shows it.
    fn routine_host(&mut self, cx: &mut Context<Self>) -> Entity<Routines> {
        if let Some(host) = &self.routines {
            return host.clone();
        }
        let store = self.store.clone();
        let host = cx.new(|cx| Routines::new(store, cx));
        cx.subscribe(&host, |_, _, event: &RoutinesEvent, cx| match event {
            RoutinesEvent::Navigate(route) => cx.emit(AgentPageEvent::Navigate(route.clone())),
        })
        .detach();
        self.routines = Some(host.clone());
        host
    }

    pub(super) fn ask_restore(&mut self, n: i64, window: &mut Window, cx: &mut Context<Self>) {
        use gpui_kit::component::WindowExt as _;
        let Some(id) = self.id.clone() else { return };
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, _| {
            let (view, id) = (view.clone(), id.clone());
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Sm,
                crate::ui::dialog::Sheet {
                    title: t!("agent.restoreTitle", n = n).into_owned(),
                    description: Some(t!("agent.restoreBody").into_owned()),
                    body: None,
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("restore", t!("agent.restore").into_owned())
                            .variant(Variant::Primary)
                            .on_click(move |_, window, cx| {
                                window.close_dialog(cx);
                                let id = id.clone();
                                let _ = view.update(cx, |this, cx| {
                                    let path = format!("/api/agents/{id}/versions/{n}/restore");
                                    let restored = this
                                        .store
                                        .update(cx, |s, cx| s.write(Method::Post, path, json!({}), cx));
                                    cx.spawn_in(window, async move |this, cx| {
                                        restored.await;
                                        let _ = this.update_in(cx, |this, window, cx| {
                                            this.versions = None;
                                            this.load(cx);
                                            this.discard(window, cx);
                                        });
                                    })
                                    .detach();
                                });
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }
}
