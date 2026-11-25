// Where a routine's result goes (the web app's src/features/routines.tsx RoutineSettings + deliver-to.tsx), as the last
// card of its steps: when you're told (every run, when there's something, only in the brief), where (a notification,
// Telegram, a page it keeps up to date), urgent, look first; and up to three connector destinations (a write tool
// that takes text, its text input taking the result, its other inputs set like a step's). Saved with the steps.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{
    editor::FlowEditor,
    fields::{Need, text_field_of},
    model::{Graph, Kind, Node},
};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::types::Routine,
    runtime,
    screens::settings::{flat, flat_row, note},
    state::remote::Remote,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        drawer::field,
        space,
    },
};

/// The destination being added: edited through a step's picker and form under this id.
pub const DEST: &str = "dest";
const MAX_DESTINATIONS: usize = 3;
const TELLS: [&str; 3] = ["something", "every", "brief"];
/// Where a routine's runs can happen, in the picker's order.
const RUN_IN: [&str; 3] = ["own", "chat", "new"];
const CHANNELS: [&str; 3] = ["notify", "telegram", "page"];

#[derive(Clone, PartialEq, Debug, serde::Serialize, serde::Deserialize)]
pub struct Delivery {
    pub tell: String,
    pub channels: Vec<String>,
    pub page: Option<String>,
    pub urgent: bool,
    pub look_first: bool,
    pub connectors: Vec<Value>,
    /// Where the runs happen: "own" (the routine's chat), "chat" (`run_chat`), or "new" (a chat per run).
    pub run_in: String,
    pub run_chat: Option<String>,
}

impl Delivery {
    pub fn of(r: &Routine) -> Self {
        let d = serde_json::to_value(&r.delivery).unwrap_or_default();
        Self {
            tell: serde_json::to_value(r.tell)
                .ok()
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap_or_else(|| "something".into()),
            channels: d["channels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|c| c.as_str().map(str::to_string))
                .collect(),
            page: d["pageId"].as_str().map(str::to_string),
            urgent: r.urgent,
            look_first: r.look_first,
            connectors: d["connectors"].as_array().cloned().unwrap_or_default(),
            run_in: r
                .run_in
                .as_ref()
                .and_then(|v| serde_json::to_value(v).ok())
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap_or_else(|| "own".into()),
            run_chat: r.run_chat_id.clone(),
        }
    }

    /// A new routine's: tell me when there's something, here (the engine's default).
    pub fn fresh() -> Self {
        Self {
            tell: "something".into(),
            channels: vec!["notify".into()],
            page: None,
            urgent: false,
            look_first: false,
            connectors: Vec::new(),
            run_in: "own".into(),
            run_chat: None,
        }
    }

    /// The routine's patch; `outside`: it runs on what a connector or a script sends (look first only then).
    pub fn patch(&self, outside: bool) -> Value {
        let channels: Vec<&str> = CHANNELS
            .iter()
            .copied()
            .filter(|c| self.channels.iter().any(|x| x == c))
            .collect();
        let mut delivery = json!({ "channels": channels });
        if channels.contains(&"page")
            && let Some(page) = &self.page
        {
            delivery["pageId"] = json!(page);
        }
        if !self.connectors.is_empty() {
            delivery["connectors"] = json!(self.connectors);
        }
        let run_chat = (self.run_in == "chat").then_some(self.run_chat.as_deref()).flatten();
        json!({
            "tell": self.tell,
            "delivery": delivery,
            "urgent": self.urgent,
            "lookFirst": outside && self.look_first,
            "runIn": self.run_in,
            "runChatId": run_chat,
        })
    }

    /// Picks "page" without a page, or "a chat" without the chat: Save waits for one.
    pub fn needs_page(&self) -> bool {
        (self.channels.iter().any(|c| c == "page") && self.page.is_none())
            || (self.run_in == "chat" && self.run_chat.is_none())
    }
}

/// A page a routine can keep up to date: the person's, its project's or its agent's.
#[derive(Clone, Debug, serde::Deserialize)]
pub struct PageRef {
    pub id: String,
    pub scope: String,
    pub title: String,
}

impl FlowEditor {
    /// The pages this routine's agent may keep, read with the steps.
    pub(super) fn load_pages(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<PageRef>>("/api/pages").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.pages = got.ok().and_then(Result::ok).unwrap_or_default();
                cx.notify();
            });
        })
        .detach();
    }

    /// Whether the routine runs on what comes from outside (a watched connector or a script's webhook).
    pub(super) fn outside(g: &Graph) -> bool {
        g.trigger()
            .is_some_and(|t| matches!(t.text("on"), "watch" | "message" | "webhook"))
    }

    fn change(&mut self, edit: impl FnOnce(&mut Delivery), cx: &mut Context<Self>) {
        if let Some(d) = self.delivery.as_mut() {
            edit(d);
            self.keep_draft(cx);
            cx.notify();
        }
    }

    /// Where the runs happen: the routine's own chat, a chat the person picks (its agent joins it), or a new one each
    /// run (the engine's runIn).
    fn run_in_fields(&self, d: &Delivery, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let mut out = vec![field(
            t!("runIn.title").into_owned(),
            Some(
                t!(format!(
                    "runIn.{}Hint",
                    if d.run_in == "chat" { "pick" } else { d.run_in.as_str() }
                ))
                .into_owned(),
            ),
            self.choose(
                "delivery-run-in".into(),
                t!("runIn.title").into_owned(),
                RUN_IN
                    .iter()
                    .map(|k| (k.to_string(), t!(format!("runIn.{k}")).into_owned()))
                    .collect(),
                d.run_in.clone(),
                |this, v, cx| {
                    let v = v.to_string();
                    this.change(|d| d.run_in = v, cx)
                },
                cx,
            ),
            window,
        )];
        if d.run_in == "chat" {
            // The person's chats, newest first (not the routines' own: those belong to their routines).
            let chats: Vec<(String, String)> = {
                let s = self.store.read(cx);
                let own: Vec<&str> = s.routines.iter().map(|r| r.chat_id.as_str()).collect();
                let mut list: Vec<_> = s.chats.chats.iter().filter(|c| !own.contains(&c.id.as_str())).collect();
                list.sort_by(|a, b| {
                    b.last_at
                        .unwrap_or(b.created_at)
                        .total_cmp(&a.last_at.unwrap_or(a.created_at))
                });
                list.into_iter().map(|c| (c.id.clone(), c.title.clone())).collect()
            };
            out.push(if chats.is_empty() {
                super::fields::hint(t!("runIn.none").into_owned(), p)
            } else {
                field(
                    t!("runIn.pick").into_owned(),
                    None,
                    self.choose(
                        "delivery-run-chat".into(),
                        t!("runIn.pick").into_owned(),
                        chats,
                        d.run_chat.clone().unwrap_or_default(),
                        |this, v, cx| {
                            let v = v.to_string();
                            this.change(|d| d.run_chat = Some(v), cx)
                        },
                        cx,
                    ),
                    window,
                )
            });
            if d.run_chat.is_none() {
                out.push(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(t!("runIn.pickMissing").into_owned())
                        .into_any_element(),
                );
            }
        }
        out
    }

    /// The last card: where the result goes.
    pub(super) fn delivery_card(
        &mut self,
        g: &Graph,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        let p = theme::palette(window);
        let d = self.delivery.clone()?;
        let view = cx.entity().downgrade();
        let run_in = self.run_in_fields(&d, window, cx);
        let tell = field(
            t!("routines.when").into_owned(),
            None,
            self.choose(
                "delivery-tell".into(),
                t!("routines.when").into_owned(),
                TELLS
                    .iter()
                    .map(|k| (k.to_string(), t!(format!("routines.tell.{k}")).into_owned()))
                    .collect(),
                d.tell.clone(),
                |this, v, cx| {
                    let v = v.to_string();
                    this.change(|d| d.tell = v, cx)
                },
                cx,
            ),
            window,
        );
        // Where: the channels side by side, several at once.
        let chips = CHANNELS.iter().map(|c| {
            let on = d.channels.iter().any(|x| x == c);
            let view = view.clone();
            let c = c.to_string();
            div()
                .id(SharedString::from(format!("channel-{c}")))
                .role(Role::CheckBox)
                .aria_label(t!(format!("routines.channels.{c}")).into_owned())
                .aria_toggled(if on { Toggled::True } else { Toggled::False })
                .px(px(space::X3))
                .h(px(theme::tokens::CONTROL_H_SM))
                .flex()
                .items_center()
                .rounded_full()
                .border_1()
                .border_color(if on { p.accent_line } else { p.border_strong })
                .bg(if on { p.accent_faint } else { p.bg_field })
                .type_size(Step::Body)
                // the label stays in the text's own colours; the accent is only the outline and the wash
                .text_color(if on { p.text } else { p.text_secondary })
                .cursor_pointer()
                .hover(|s| s.border_color(p.accent_line))
                .child(t!(format!("routines.channels.{c}")).into_owned())
                .on_click(move |_, _, cx| {
                    let c = c.clone();
                    let _ = view.update(cx, |this, cx| {
                        this.change(
                            |d| {
                                if d.channels.contains(&c) {
                                    d.channels.retain(|x| *x != c);
                                } else {
                                    d.channels.push(c);
                                }
                            },
                            cx,
                        )
                    });
                })
        });
        let page_pick = d.channels.iter().any(|c| c == "page").then(|| {
            let agent = self.agent(cx);
            let fits = |scope: &str| {
                scope == "user"
                    || agent.as_ref().is_some_and(|a| {
                        scope == format!("agent:{}", a.id)
                            || a.project_id
                                .as_ref()
                                .is_some_and(|pid| scope == format!("project:{pid}"))
                    })
            };
            let pages: Vec<(String, String)> = self
                .pages
                .iter()
                .filter(|pg| fits(&pg.scope))
                .map(|pg| (pg.id.clone(), pg.title.clone()))
                .collect();
            let picker = field(
                t!("routines.page").into_owned(),
                None,
                self.choose(
                    "delivery-page".into(),
                    t!("routines.pagePick").into_owned(),
                    pages,
                    d.page.clone().unwrap_or_default(),
                    |this, v, cx| {
                        let v = v.to_string();
                        this.change(|d| d.page = Some(v), cx)
                    },
                    cx,
                ),
                window,
            );
            // What Save waits for, said under the picker (the card's border says it too).
            div()
                .flex()
                .flex_col()
                .child(picker)
                .when(d.page.is_none(), |c| {
                    c.child(
                        div()
                            .type_size(Step::Body)
                            .text_color(p.danger)
                            .child(t!("routines.pagePick").into_owned()),
                    )
                })
                .into_any_element()
        });
        let mut toggle = |key: &'static str, on: bool, set: fn(&mut Delivery, bool)| -> AnyElement {
            let view = view.clone();
            crate::ui::switch::bare(
                format!("delivery-{key}"),
                t!(format!("routines.{key}")).into_owned(),
                on,
                Rc::new(move |v, _, cx| {
                    let _ = view.update(cx, |this, cx| this.change(|d| set(d, v), cx));
                }),
                window,
                cx,
            )
        };
        let mut rows = vec![flat_row(
            t!("routines.urgent").into_owned(),
            t!("routines.urgentHint").into_owned(),
            toggle("urgent", d.urgent, |d, v| d.urgent = v),
            p,
        )];
        let outside = Self::outside(g);
        if outside {
            rows.push(flat_row(
                t!("routines.lookFirst").into_owned(),
                t!("routines.lookFirstHint").into_owned(),
                toggle("lookFirst", d.look_first, |d, v| d.look_first = v),
                p,
            ));
        }
        let destinations = self.destinations(&d, window, cx);
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .pt(px(space::X4))
            .mt(px(space::X3))
            .border_t_1()
            .border_color(crate::screens::settings::divider(p))
            .children(run_in)
            .child(tell)
            .child(field(
                t!("routines.where").into_owned(),
                None,
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(space::X2))
                    .children(chips)
                    .into_any_element(),
                window,
            ))
            .children(page_pick)
            .child(flat(String::new(), rows, 0., p))
            .child(destinations)
            .when(outside, |b| {
                b.child(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.text_dim)
                        .child(t!("routines.outsideNote").into_owned()),
                )
            });
        // In the list it hangs from the last step by a line; in the flow view's panel it stands alone.
        let in_list = !crate::state::prefs::Prefs::get(cx).steps_flow;
        Some(
            div()
                .flex()
                .flex_col()
                .when(in_list, |d| {
                    d.child(
                        div()
                            .ml(px(14. + 18.))
                            .w(px(2.))
                            .h(px(18.))
                            .rounded_full()
                            .bg(p.border_strong),
                    )
                })
                .child(
                    div()
                        .px(px(space::X4))
                        .py(px(space::X3))
                        .rounded(px(crate::theme::tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(if d.needs_page() { p.warning } else { p.border })
                        .bg(p.bg_surface)
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X3))
                                .child(send_tile(p))
                                .child(
                                    div()
                                        .flex()
                                        .flex_col()
                                        .flex_1()
                                        .min_w_0()
                                        .child(
                                            div()
                                                .font_weight(FontWeight::MEDIUM)
                                                .child(t!("newRoutine.resultTitle").into_owned()),
                                        )
                                        .child(
                                            div()
                                                .truncate()
                                                .type_size(Step::Body)
                                                .text_color(p.text_muted)
                                                .child(summary(&d)),
                                        ),
                                ),
                        )
                        .child(body),
                )
                .into_any_element(),
        )
    }

    /// The connector destinations: each with "in the thread" and remove; Add opens the picker in place.
    fn destinations(&mut self, d: &Delivery, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        if let Some(draft) = self.adding.clone() {
            return self.adding_view(&draft, window, cx);
        }
        let mut rows: Vec<AnyElement> =
            d.connectors
                .iter()
                .enumerate()
                .map(|(i, c)| {
                    let server = self
                        .servers
                        .iter()
                        .find(|s| Some(s.id.as_str()) == c["serverId"].as_str())
                        .map_or_else(|| t!("flows.noConnector").into_owned(), |s| s.name.clone());
                    let tool = c["tool"].as_str().unwrap_or("").to_string();
                    let (v1, v2) = (view.clone(), view.clone());
                    let thread = crate::ui::switch::switch(
                        format!("dest-thread-{i}"),
                        t!("deliver.inThread").into_owned(),
                        c["inThread"].as_bool().unwrap_or(false),
                        Rc::new(move |on, _, cx| {
                            let _ = v1.update(cx, |this, cx| {
                                this.change(|d| d.connectors[i]["inThread"] = json!(on), cx)
                            });
                        }),
                        window,
                        cx,
                    );
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .py(px(space::X2_5))
                        .child(crate::ui::icon::icon(IconName::Send, 15.).text_color(p.text_muted))
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .flex_1()
                                .min_w_0()
                                .child(
                                    div()
                                        .truncate()
                                        .font_weight(FontWeight::MEDIUM)
                                        .child(format!("{server} · {tool}")),
                                )
                                .child(div().truncate().type_size(Step::Small).text_color(p.text_muted).child(
                                    t!("deliver.into", field = c["textField"].as_str().unwrap_or("")).into_owned(),
                                )),
                        )
                        .child(thread)
                        .child(
                            Button::icon_only(
                                SharedString::from(format!("dest-remove-{i}")),
                                IconName::Trash,
                                t!("deliver.remove", tool = tool).into_owned(),
                            )
                            .size(Size::Sm)
                            .on_click(move |_, _, cx| {
                                let _ = v2.update(cx, |this, cx| {
                                    this.change(
                                        |d| {
                                            d.connectors.remove(i);
                                        },
                                        cx,
                                    )
                                });
                            }),
                        )
                        .into_any_element()
                })
                .collect();
        if d.connectors.len() < MAX_DESTINATIONS {
            rows.push(flat_row(
                t!("deliver.add").into_owned(),
                t!("deliver.addHint").into_owned(),
                Button::new("dest-add", t!("deliver.choose").into_owned())
                    .icon(IconName::Plus)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.adding = Some(Node {
                            id: DEST.into(),
                            kind: Kind::Tool,
                            x: 0.,
                            y: 0.,
                            label: None,
                            config: json!({ "serverId": "", "tool": "", "args": {}, "textField": "" }),
                        });
                        this.inputs.retain(|k, _| !k.starts_with("dest:"));
                        cx.notify();
                    }))
                    .into_any_element(),
                p,
            ));
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(flat(t!("deliver.section").into_owned(), rows, 15. + space::X3, p))
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_dim)
                    .child(t!("deliver.hint").into_owned()),
            )
            .into_any_element()
    }

    /// Adding a destination, in place: the connector and its posting tool, the input that takes the result, the
    /// other inputs, a test that sends nothing, Add.
    fn adding_view(&mut self, draft: &Node, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let mut parts = self.tool_picker(draft, Need::Post, window, cx);
        let tool = self.catalogs.get(draft.text("serverId")).and_then(|c| match c {
            Remote::Ready(c) => c.tools.iter().find(|x| x.name == draft.text("tool")).cloned(),
            _ => None,
        });
        let mut ready = false;
        if let Some(tool) = tool {
            let texts: Vec<String> = tool.input_schema["properties"]
                .as_object()
                .map(|o| {
                    o.iter()
                        .filter(|(_, v)| v["type"] == "string")
                        .map(|(k, _)| k.clone())
                        .collect()
                })
                .unwrap_or_default();
            // The text input found from the tool's description; chosen when there are several.
            if draft.text("textField").is_empty()
                && let Some(f) = text_field_of(&tool.input_schema)
            {
                self.config(
                    DEST,
                    |c| {
                        c.insert("textField".into(), json!(f));
                    },
                    cx,
                );
            }
            let chosen = self
                .adding
                .as_ref()
                .map(|a| a.text("textField").to_string())
                .unwrap_or_default();
            if texts.is_empty() {
                parts.push(
                    div()
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(t!("deliver.noText").into_owned())
                        .into_any_element(),
                );
            } else {
                parts.push(field(
                    t!("deliver.field").into_owned(),
                    Some(t!("deliver.fieldHint").into_owned()),
                    self.choose(
                        "dest-field".into(),
                        t!("deliver.fieldPick").into_owned(),
                        texts.iter().map(|f| (f.clone(), f.clone())).collect(),
                        chosen.clone(),
                        |this, v, cx| {
                            let v = v.to_string();
                            this.config(
                                DEST,
                                |c| {
                                    c.insert("textField".into(), json!(v));
                                },
                                cx,
                            )
                        },
                        cx,
                    ),
                    window,
                ));
            }
            if !chosen.is_empty() {
                let current = self.adding.clone().unwrap_or_else(|| draft.clone());
                parts.extend(self.args_form(&Graph::default(), &current, window, cx));
                parts.push(note(
                    t!("deliver.preview", tool = tool.name, field = chosen).into_owned(),
                    p,
                ));
                let required: Vec<String> = tool.input_schema["required"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|x| x.as_str().map(str::to_string))
                    .collect();
                let args = &current.config["args"];
                ready = required
                    .iter()
                    .all(|f| *f == chosen || !matches!(args.get(f), None | Some(Value::Null)) && args[f] != json!(""));
            }
        }
        if let Some(t) = self.tests.get(DEST).cloned() {
            parts.extend(super::fields::tested("deliver-test", &t, p));
        }
        let routine = self.id.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .px(px(space::X4))
            .py(px(space::X4))
            .rounded(px(theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(p.accent_line)
            .bg(p.bg_surface)
            .child(crate::ui::layout::heading(p, t!("deliver.add").into_owned()))
            .children(parts)
            .child(
                div()
                    .flex()
                    .justify_end()
                    .gap(px(space::X2))
                    .child(
                        Button::new("dest-back", t!("deliver.back").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.adding = None;
                                this.tests.remove(DEST);
                                cx.notify();
                            })),
                    )
                    .child(
                        Button::new("dest-test", t!("deliver.test").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .disabled(!ready || routine.is_empty()) // a new routine tests its destinations once made
                            .on_click(cx.listener(move |this, _, _, cx| this.test_destination(routine.clone(), cx))),
                    )
                    .child(
                        Button::new("dest-add-this", t!("deliver.addThis").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(!ready)
                            .on_click(cx.listener(|this, _, _, cx| {
                                let Some(a) = this.adding.take() else { return };
                                let c = &a.config;
                                let dest = json!({ "serverId": c["serverId"], "tool": c["tool"], "args": c["args"], "textField": c["textField"] });
                                this.tests.remove(DEST);
                                this.change(|d| d.connectors.push(dest), cx);
                            })),
                    ),
            )
            .into_any_element()
    }

    fn test_destination(&mut self, routine: String, cx: &mut Context<Self>) {
        let Some(a) = &self.adding else { return };
        let c = &a.config;
        let body =
            json!({ "serverId": c["serverId"], "tool": c["tool"], "args": c["args"], "textField": c["textField"] });
        self.tests.insert(DEST.into(), super::editor::Tested::Running);
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/routines/{routine}/delivery/test");
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.post::<Value, Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                let t = match got {
                    Ok(Ok(v)) => super::editor::Tested::Step {
                        output: v["output"].as_str().unwrap_or("").to_string(),
                        dry: v["dry"].as_bool().unwrap_or(false),
                        error: v["error"].as_str().map(str::to_string),
                    },
                    _ => super::editor::Tested::Failed,
                };
                this.tests.insert(DEST.into(), t);
                cx.notify();
            });
        })
        .detach();
    }
}

fn send_tile(p: &Palette) -> Div {
    div()
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .size(px(36.))
        .rounded(px(theme::tokens::RADIUS_CONTROL))
        .bg(crate::ui::motion::fade(p.series_1, 0.16))
        .child(crate::ui::icon::icon(IconName::Bell, 18.).text_color(p.series_1))
}

/// The card's line: when and where, in a few words.
fn summary(d: &Delivery) -> String {
    let when = t!(format!("routines.tell.{}", d.tell)).into_owned();
    let mut destinations: Vec<String> = CHANNELS
        .iter()
        .filter(|c| d.channels.iter().any(|x| x == *c))
        .map(|c| t!(format!("routines.channels.{c}")).into_owned())
        .collect();
    destinations.extend(
        d.connectors
            .iter()
            .filter_map(|c| c["tool"].as_str().map(str::to_string)),
    );
    if destinations.is_empty() {
        when
    } else {
        format!("{when} · {}", destinations.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::Delivery;

    #[test]
    fn the_patch_keeps_the_channels_order_and_looks_first_only_from_outside() {
        let d = Delivery {
            tell: "every".into(),
            channels: vec!["page".into(), "notify".into()],
            page: Some("p1".into()),
            urgent: true,
            look_first: true,
            connectors: Vec::new(),
            run_in: "own".into(),
            run_chat: Some("left-over".into()),
        };
        let v = d.patch(false);
        assert_eq!(v["delivery"]["channels"], serde_json::json!(["notify", "page"]));
        assert_eq!(v["delivery"]["pageId"], "p1");
        assert_eq!(v["lookFirst"], false);
        assert_eq!((v["runIn"].as_str(), v["runChatId"].is_null()), (Some("own"), true)); // a chat only for "chat"
        assert!(!d.needs_page());
        assert!(
            Delivery {
                page: None,
                ..d.clone()
            }
            .needs_page()
        );
        // Runs in a chat: that chat is sent, and Save waits until one is picked.
        let in_chat = Delivery {
            run_in: "chat".into(),
            run_chat: Some("c1".into()),
            ..d.clone()
        };
        assert_eq!(in_chat.patch(false)["runChatId"], "c1");
        assert!(
            Delivery {
                run_chat: None,
                ..in_chat
            }
            .needs_page()
        );
    }
}
