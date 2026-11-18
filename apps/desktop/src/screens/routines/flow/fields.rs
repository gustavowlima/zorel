// A step's own settings, by kind (the web app's src/features/flow-panel.tsx), opened in place under its card: a name, then
// what the kind needs. The trigger says what starts the routine; a tool step picks a connector's tool and fills its
// inputs (a form drawn from the tool's own description; any input can take what an earlier step gave); the agent
// gets what to do; a check, a condition and an "Ask me" decide which way it goes. Test now tries a step alone.
use std::rc::Rc;

use gpui_kit::{assets::IconName, base::input::Textarea, component::input::Input, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Map, Value, json};

use zorel_model::{calendar, routines::week::once_passed};

use super::{
    editor::{CatalogTool, FlowEditor, FlowEvent, Tested},
    kinds,
    model::{Graph, Kind, Node, ref_of},
};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    route::Route,
    runtime,
    state::remote::Remote,
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        button::{Button, Size, Variant},
        calendar::{DatePicker, OnDay},
        drawer::field,
        layout,
        segmented::Segmented,
        select::{self, Select, SelectOption},
        space,
    },
};

/// The weekdays (Monday to Friday) and every day, as cron counts them (Sunday is 0): the schedule's shortcuts.
const WEEKDAYS: &[u32] = &[1, 2, 3, 4, 5];
const EVERY_DAY: &[u32] = &[0, 1, 2, 3, 4, 5, 6];

/// Where a connector's unusable state is fixed (the web's FIX): a sign-in or the switch in Settings › Connectors, and
/// what the agent may do on its Tools tab. The label is the button's words.
fn fix_route(state: &str, agent: Option<&crate::net::types::Agent>) -> Option<(String, Route)> {
    let label = t!(format!("flows.picker.fix.{state}")).into_owned();
    match state {
        "signed-out" | "off" => Some((
            label,
            Route::Settings {
                section: crate::screens::settings::Section::Connectors,
                provider: None,
                skill: None,
            },
        )),
        "read-only" | "no-access" => agent.map(|a| {
            (
                label,
                Route::AgentTab {
                    id: a.id.clone(),
                    tab: crate::screens::agent_page::Tab::Tools,
                },
            )
        }),
        _ => None,
    }
}

/// A day shortcut under the day chips ("Weekdays", "Every day"): the schedule takes those days, its time kept.
fn day_shortcut(
    node: &str,
    view: &WeakEntity<FlowEditor>,
    key: &str,
    label: String,
    days: &'static [u32],
    h: u32,
    m: u32,
) -> Button {
    let (view, node) = (view.clone(), node.to_string());
    Button::new(SharedString::from(format!("{node}-{key}")), label)
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(move |_, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.set(&node, "cron", Some(json!(kinds::weekly_cron(days, h, m))), cx)
            });
        })
}

/// A reason, and under it the one place that fixes it (the tool picker's button).
fn reason_with_fix(why: String, label: String, route: Route, p: &Palette, cx: &mut Context<FlowEditor>) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .items_start()
        .gap(px(space::X2))
        .child(hint(why, p))
        .child(
            Button::new(SharedString::from(format!("picker-fix-{label}")), label)
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(move |_, _, _, cx| cx.emit(FlowEvent::Navigate(route.clone())))),
        )
        .into_any_element()
}

/// What a watched connector's tool must do, and the likeliest names first (the web's tool-picker FITS and LIKELY).
#[derive(Clone, Copy, PartialEq)]
pub(super) enum Need {
    Watch,
    Message,
    /// A destination: a tool that writes and takes a text.
    Post,
    Any,
}

impl Need {
    fn key(self) -> &'static str {
        match self {
            Need::Watch => "watch",
            Need::Message => "message",
            Need::Post => "post",
            Need::Any => "any",
        }
    }

    fn fits(self, tool: &CatalogTool) -> bool {
        let kind = match self {
            Need::Any => true,
            Need::Post => tool.cls != "read" && text_field_of(&tool.input_schema).is_some(),
            Need::Watch | Need::Message => tool.cls == "read",
        };
        tool.state == "usable" && kind
    }

    /// Lower is likelier: the first group of words its name holds.
    fn rank(self, name: &str) -> usize {
        let groups: &[&[&str]] = match self {
            Need::Watch => &[&["list", "search"], &["get"]],
            Need::Message => &[&["message", "chat", "conversation"], &["channel"], &["list", "search"]],
            Need::Post => &[
                &["send_message", "post_message", "message"],
                &["comment", "reply"],
                &["send", "post", "create"],
            ],
            Need::Any => &[&["list", "search"]],
        };
        let name = name.to_lowercase();
        groups
            .iter()
            .position(|words| words.iter().any(|w| name.contains(w)))
            .unwrap_or(groups.len())
    }
}

/// The input of a write tool that takes a message: the one required text named like one (the contract's textFieldOf).
pub(super) fn text_field_of(schema: &Value) -> Option<String> {
    const NAMES: [&str; 4] = ["text", "content", "message", "body"];
    let hits: Vec<String> = schema["required"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|f| NAMES.contains(&f.to_lowercase().as_str()) && schema["properties"][*f]["type"] == "string")
        .map(str::to_string)
        .collect();
    (hits.len() == 1).then(|| hits[0].clone())
}

/// A watch reads at most this many other channels (the contract's RoutineWatch.more).
const MORE_MAX: usize = 9;

/// The inputs a tool's description declares, as the form reads them.
#[derive(Clone, Copy, PartialEq)]
enum Input_ {
    Text,
    Number,
    Toggle,
    Choice,
    List,
    Json,
}

fn input_kind(prop: &Value) -> Input_ {
    if prop.get("enum").is_some() {
        return Input_::Choice;
    }
    match prop.get("type").and_then(Value::as_str) {
        Some("string") | None => Input_::Text,
        Some("number" | "integer") => Input_::Number,
        Some("boolean") => Input_::Toggle,
        Some("array") if matches!(prop["items"]["type"].as_str(), Some("string" | "number" | "integer")) => {
            Input_::List
        }
        _ => Input_::Json,
    }
}

pub(super) fn hint(text: String, p: &Palette) -> AnyElement {
    crate::ui::field::hint(text, p).into_any_element()
}

/// A key's target over the JSON text, at the bounds its text was laid out in: a hit area that carries the card while the
/// pointer rests on it (the editor keeps which key that is), and an underline along its bottom when the key is wrong.
/// `key` None is the line of a parse error: only the underline, under the line.
fn key_mark(
    view: &WeakEntity<FlowEditor>,
    step: &str,
    key: Option<&str>,
    bounds: Bounds<Pixels>,
    wrong: bool,
    card: Option<AnyElement>,
    p: &Palette,
) -> Vec<AnyElement> {
    let mut out = Vec::new();
    if let Some(key) = key {
        let mut hit = div()
            .id(ElementId::from(format!("{step}-key-{key}")))
            .test_support()
            .w(bounds.size.width)
            .h(bounds.size.height)
            .when_some(card, |d, card| d.child(card));
        let (view, step, key) = (view.clone(), step.to_string(), key.to_string());
        hit = hit.on_hover(move |hovered, _, cx| {
            let next = hovered.then(|| (step.clone(), key.clone()));
            let _ = view.update(cx, |this, cx| {
                if this.args_hover != next {
                    this.args_hover = next;
                    cx.notify();
                }
            });
        });
        out.push(deferred(anchored().position(bounds.origin).child(hit)).into_any_element());
    }
    if wrong {
        // The underline (parity 5.19): a strip one ring-weight thick, along the key's foot.
        let id = key.map_or_else(|| format!("{step}-json-error"), |key| format!("{step}-key-{key}-error"));
        let at = bounds.origin + point(Pixels::ZERO, bounds.size.height - px(tokens::RING_W));
        let line = div()
            .id(ElementId::from(id))
            .test_support()
            .w(bounds.size.width)
            .h(px(tokens::RING_W))
            .bg(p.danger);
        out.push(deferred(anchored().position(at).child(line)).into_any_element());
    }
    out
}

impl FlowEditor {
    /// A Select whose pick changes this step.
    /// A one-off routine's time: an hour and a minute, each a list, so any minute can be picked (parity 5.17).
    fn hour_and_minute(&self, n: &Node, cx: &mut Context<Self>) -> AnyElement {
        let (hour_text, minute_text) = n.text("time").split_once(':').unwrap_or(("09", "00"));
        let (hour_now, minute_now) = (hour_text.to_string(), minute_text.to_string());
        let (hour_id, minute_id) = (n.id.clone(), n.id.clone());
        let hours: Vec<(String, String)> = (0..24).map(|h| (format!("{h:02}"), format!("{h:02}"))).collect();
        let minutes: Vec<(String, String)> = (0..60).map(|m| (format!("{m:02}"), format!("{m:02}"))).collect();
        let (hour_kept, minute_kept) = (hour_now.clone(), minute_now.clone());
        let hour = self.choose(
            format!("{}-hour", n.id),
            t!("flows.panel.hour").into_owned(),
            hours,
            hour_now,
            move |this, v, cx| this.set(&hour_id, "time", Some(json!(format!("{v}:{minute_kept}"))), cx),
            cx,
        );
        let minute = self.choose(
            format!("{}-minute", n.id),
            t!("flows.panel.minute").into_owned(),
            minutes,
            minute_now,
            move |this, v, cx| this.set(&minute_id, "time", Some(json!(format!("{hour_kept}:{v}"))), cx),
            cx,
        );
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(hour)
            .child(minute)
            .into_any_element()
    }

    /// The once day: a month grid that cannot pick a day before today (parity 5.17, ui/calendar.rs).
    fn pick_day(&self, n: &Node, cx: &mut Context<Self>) -> AnyElement {
        let view = cx.entity().downgrade();
        let id = n.id.clone();
        let on_pick: OnDay = Rc::new(move |day, _, cx| {
            let (id, key) = (id.clone(), calendar::key(day));
            let _ = view.update(cx, |this, cx| this.set(&id, "date", Some(json!(key)), cx));
        });
        DatePicker::new(
            format!("{}-date", n.id),
            t!("flows.panel.date").into_owned(),
            calendar::parse_key(n.text("date")),
            calendar::today(format::now_ms()),
            on_pick,
        )
        .into_any_element()
    }

    pub(super) fn choose(
        &self,
        key: String,
        label: String,
        options: Vec<(String, String)>,
        current: String,
        pick: impl Fn(&mut Self, &str, &mut Context<Self>) + 'static,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let view = cx.entity().downgrade();
        let pick = Rc::new(pick);
        let on: select::OnPick = Rc::new(move |v, _, cx| {
            let pick = pick.clone();
            let _ = view.update(cx, |this, cx| pick(this, v, cx));
        });
        Select::new(
            SharedString::from(key),
            label,
            options
                .into_iter()
                .map(|(id, label)| SelectOption {
                    id,
                    label: label.into(),
                    mark: select::Mark::None,
                    ..Default::default()
                })
                .collect(),
            current,
            on,
        )
        .filled()
        .into_any_element()
    }

    /// The step's fields: its name, then its kind's.
    pub(super) fn fields(&mut self, g: &Graph, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let label = self.text(
            &n.id,
            "label",
            n.label.as_deref().unwrap_or(""),
            &kinds::title(&Node {
                label: None,
                ..n.clone()
            }),
            false,
            window,
            cx,
        );
        let own = match n.kind {
            Kind::Trigger => self.trigger_fields(n, window, cx),
            Kind::Tool => self.tool_fields(g, n, window, cx),
            Kind::Agent => self.agent_fields(n, window, cx),
            Kind::Check => {
                let a = self.area(&n.id, "onlyWhen", n.text("onlyWhen"), window, cx);
                vec![field(
                    t!("flows.panel.onlyWhen").into_owned(),
                    Some(t!("flows.panel.onlyWhenHint").into_owned()),
                    crate::ui::field::area(Textarea::new(&a), p).into_any_element(),
                    window,
                )]
            }
            Kind::Condition => self.condition_fields(g, n, window, cx),
            Kind::Approval => self.approval_fields(n, window, cx),
            Kind::End => vec![hint(t!("flows.endHint").into_owned(), p)],
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_dim)
                    .child(t!(format!("flows.kindHint.{}", n.kind.key())).into_owned()),
            )
            .child(field(
                t!("flows.panel.label").into_owned(),
                None,
                crate::ui::field::frame(Input::new(&label).appearance(false), p).into_any_element(),
                window,
            ))
            .children(own)
            .into_any_element()
    }

    fn trigger_fields(&mut self, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let on = n.text("on").to_string();
        let id = n.id.clone();
        let mut out = vec![field(
            t!("flows.panel.when").into_owned(),
            None,
            self.choose(
                format!("{id}-on"),
                t!("flows.panel.when").into_owned(),
                kinds::ON
                    .iter()
                    .map(|o| (o.to_string(), t!(format!("flows.trigger.{o}")).into_owned()))
                    .collect(),
                on.clone(),
                move |this, v, cx| {
                    // A new start keeps nothing of the old one.
                    let id = id.clone();
                    let v = v.to_string();
                    this.inputs
                        .retain(|k, _| !k.starts_with(&format!("{id}:")) || k.ends_with(":label"));
                    this.config(
                        &id,
                        |c| {
                            c.clear();
                            c.insert("on".into(), json!(v));
                        },
                        cx,
                    );
                },
                cx,
            ),
            window,
        )];
        let time_select = |this: &Self, cx: &mut Context<Self>| {
            let id = n.id.clone();
            this.choose(
                format!("{}-time", n.id),
                t!("flows.panel.time").into_owned(),
                crate::format::day_times(15).map(|hm| (hm.clone(), hm)).collect(),
                n.text("time").to_string(),
                move |this, v, cx| this.set(&id, "time", Some(json!(v)), cx),
                cx,
            )
        };
        match on.as_str() {
            "schedule" => out.extend(self.schedule_fields(n, window, cx)),
            "once" => {
                // The day is picked on a month grid that cannot go back before today, the time is any minute of the day
                // (5.17).
                let date = self.pick_day(n, cx);
                out.push(field(t!("flows.panel.date").into_owned(), None, date, window));
                out.push(field(
                    t!("flows.panel.time").into_owned(),
                    None,
                    self.hour_and_minute(n, cx),
                    window,
                ));
                // Called out before Save: the engine would refuse a time that has gone.
                if once_passed(n.text("date"), n.text("time"), format::now_ms()) {
                    out.push(
                        div()
                            .id(ElementId::from(format!("{}-past-time", n.id)))
                            .test_support()
                            .type_size(Step::Body)
                            .text_color(p.danger)
                            .child(t!("newRoutine.past").into_owned())
                            .into_any_element(),
                    );
                }
            }
            "monthly" => {
                let id = n.id.clone();
                let day = self.choose(
                    format!("{}-day", n.id),
                    t!("flows.panel.day").into_owned(),
                    (1..=31).map(|d| (d.to_string(), d.to_string())).collect(),
                    n.config
                        .get("day")
                        .and_then(Value::as_i64)
                        .map(|d| d.to_string())
                        .unwrap_or_default(),
                    move |this, v, cx| this.set(&id, "day", v.parse::<i64>().ok().map(Value::from), cx),
                    cx,
                );
                out.push(field(
                    t!("flows.panel.day").into_owned(),
                    Some(t!("flows.panel.dayHint").into_owned()),
                    day,
                    window,
                ));
                out.push(field(
                    t!("flows.panel.time").into_owned(),
                    None,
                    time_select(self, cx),
                    window,
                ));
            }
            "watch" | "message" => {
                let need = if on == "message" { Need::Message } else { Need::Watch };
                out.extend(self.tool_picker(n, need, window, cx));
                if !n.text("tool").is_empty() {
                    // What to read: the tool's own inputs (the engine refuses a watch missing a required one).
                    out.extend(self.args_form(&Graph::default(), n, window, cx));
                    out.extend(self.other_channels(n, window, cx));
                    let filter = self.text(
                        &n.id,
                        "filter",
                        n.text("filter"),
                        &t!("flows.panel.filterPlaceholder"),
                        false,
                        window,
                        cx,
                    );
                    out.push(field(
                        t!("flows.panel.filter").into_owned(),
                        Some(t!("flows.panel.filterHint").into_owned()),
                        crate::ui::field::frame(Input::new(&filter).appearance(false), p).into_any_element(),
                        window,
                    ));
                    let id = n.id.clone();
                    out.push(field(
                        t!("flows.panel.every").into_owned(),
                        Some(t!("flows.panel.everyHint").into_owned()),
                        self.choose(
                            format!("{}-every", n.id),
                            t!("flows.panel.every").into_owned(),
                            [1, 5, 15, 60]
                                .iter()
                                .map(|m| (m.to_string(), tn("flows.every", *m)))
                                .collect(),
                            n.config.get("every").and_then(Value::as_i64).unwrap_or(5).to_string(),
                            move |this, v, cx| this.set(&id, "every", v.parse::<i64>().ok().map(Value::from), cx),
                            cx,
                        ),
                        window,
                    ));
                    let (view, id) = (cx.entity().downgrade(), n.id.clone());
                    out.push(crate::ui::switch::switch(
                        format!("{}-look", n.id),
                        t!("flows.panel.lookFirst").into_owned(),
                        n.config.get("lookFirst").and_then(Value::as_bool).unwrap_or(false),
                        Rc::new(move |on, _, cx| {
                            let _ = view.update(cx, |this, cx| this.set(&id, "lookFirst", Some(json!(on)), cx));
                        }),
                        window,
                        cx,
                    ));
                }
            }
            "webhook" => {
                out.push(hint(t!("flows.triggerHint.webhook").into_owned(), p));
                out.extend(self.hook_address(window, cx));
            }
            other => out.push(hint(t!(format!("flows.triggerHint.{other}")).into_owned(), p)),
        }
        if matches!(on.as_str(), "schedule" | "once" | "monthly" | "watch" | "message") {
            out.push(self.test_button(&n.id, true, window, cx));
        }
        out
    }

    /// The routine's webhook address, to copy into whatever calls it (the engine mints its token on Save).
    fn hook_address(&self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let s = self.store.read(cx);
        let token = s.routines.iter().find(|r| r.id == self.id)?.token.clone()?;
        let address = crate::screens::routines::hook_of(s.http.base(), &token);
        let copied = address.clone();
        Some(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .font_family(crate::ui::code::MONO)
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(format!("POST {address}")),
                )
                .child(
                    Button::new("hook-copy", t!("routines.copyHook").into_owned())
                        .icon(IconName::Copy)
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| cx.write_to_clipboard(ClipboardItem::new_string(copied.clone()))),
                )
                .into_any_element(),
        )
    }

    /// More channels read by the same tool, each with its own inputs (the engine's watch.more, 9 at most).
    fn other_channels(&mut self, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let more: Vec<Value> = n
            .config
            .get("more")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut out = Vec::new();
        for (i, args) in more.iter().enumerate() {
            // The channel as a stand-in step of the same tool: the same form, JSON mode and checks.
            let stand_in = Node {
                id: format!("{}{}{i}", n.id, super::editor::MORE),
                kind: Kind::Tool,
                x: 0.,
                y: 0.,
                label: None,
                config: json!({ "serverId": n.text("serverId"), "tool": n.text("tool"), "args": args }),
            };
            let form = self.args_form(&Graph::default(), &stand_in, window, cx);
            let id = n.id.clone();
            out.push(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X3))
                    .p(px(space::X3))
                    .rounded(px(tokens::RADIUS_CONTROL))
                    .border_1()
                    .border_color(p.border)
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .justify_between()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(t!("flows.panel.channel", n = i + 2).into_owned())
                            .child(
                                Button::icon_only(
                                    SharedString::from(format!("{}-more-{i}-remove", n.id)),
                                    IconName::Trash,
                                    t!("flows.panel.removeChannel").into_owned(),
                                )
                                .variant(Variant::Ghost)
                                .size(Size::Xs)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    // Indexes shift: forget the channels' cached inputs so each shows its own.
                                    this.inputs.retain(|k, _| !k.contains(super::editor::MORE));
                                    this.areas.retain(|k, _| !k.contains(super::editor::MORE));
                                    this.config(
                                        &id,
                                        |c| {
                                            let mut more: Vec<Value> =
                                                c.get("more").and_then(Value::as_array).cloned().unwrap_or_default();
                                            if i < more.len() {
                                                more.remove(i);
                                            }
                                            if more.is_empty() {
                                                c.remove("more");
                                            } else {
                                                c.insert("more".into(), Value::Array(more));
                                            }
                                        },
                                        cx,
                                    );
                                })),
                            ),
                    )
                    .children(form)
                    .into_any_element(),
            );
        }
        if more.len() < MORE_MAX {
            let id = n.id.clone();
            out.push(
                div()
                    .flex()
                    .child(
                        Button::new(
                            SharedString::from(format!("{}-more-add", n.id)),
                            t!("flows.panel.addChannel").into_owned(),
                        )
                        .icon(IconName::Plus)
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.config(
                                &id,
                                |c| {
                                    let mut more: Vec<Value> =
                                        c.get("more").and_then(Value::as_array).cloned().unwrap_or_default();
                                    more.push(json!({}));
                                    c.insert("more".into(), Value::Array(more));
                                },
                                cx,
                            )
                        })),
                    )
                    .into_any_element(),
            );
        }
        out
    }

    /// A weekly schedule as the days (chips, Monday first) and a time; its cron only when asked or when the days and a
    /// time can't say it.
    fn schedule_fields(&mut self, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let cron = n.text("cron").to_string();
        let parsed = if cron.trim().is_empty() {
            Some((vec![1, 2, 3, 4, 5], 9, 0))
        } else {
            kinds::weekly(&cron)
        };
        let raw = self.raw_cron.contains(&n.id);
        let (Some((days, h, m)), false) = (parsed, raw) else {
            let input = self.text(&n.id, "cron", &cron, "0 9 * * 1-5", false, window, cx);
            // A pattern the day chips draw back exactly as written gets the way back to them; any other stays raw.
            let drawable = kinds::weekly(&cron).is_some_and(|(d, h, m)| kinds::weekly_cron(&d, h, m) == cron.trim());
            let (view, id) = (cx.entity().downgrade(), n.id.clone());
            return vec![
                field(
                    t!("flows.panel.cron").into_owned(),
                    Some(t!("flows.panel.cronHint").into_owned()),
                    crate::ui::field::frame(
                        div()
                            .font_family(crate::ui::code::MONO)
                            .child(Input::new(&input).appearance(false)),
                        p,
                    )
                    .into_any_element(),
                    window,
                ),
                Button::new(
                    SharedString::from(format!("{}-weekly-back", n.id)),
                    t!("flows.panel.weeklyBack").into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .disabled(!drawable)
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| {
                        this.raw_cron.remove(&id);
                        cx.notify();
                    });
                })
                .into_any_element(),
            ];
        };
        // A schedule left empty starts on weekdays at 9:00, written down at once.
        if cron.trim().is_empty() {
            self.set(&n.id, "cron", Some(json!(kinds::weekly_cron(&days, h, m))), cx);
        }
        let view = cx.entity().downgrade();
        let chips = [1u32, 2, 3, 4, 5, 6, 0].into_iter().map(|d| {
            let on = days.contains(&d);
            let (view, id, days) = (view.clone(), n.id.clone(), days.clone());
            div()
                .id(SharedString::from(format!("{}-day-{d}", n.id)))
                .role(Role::CheckBox)
                .aria_label(crate::format::weekday_name(d))
                .aria_toggled(if on { Toggled::True } else { Toggled::False })
                .flex()
                .items_center()
                .justify_center()
                .size(px(36.))
                .rounded_full()
                .border_1()
                .border_color(if on { p.accent_line } else { p.border_strong })
                .bg(if on { p.accent_faint } else { p.bg_field })
                .type_size(Step::Body)
                .text_color(if on { p.accent_text } else { p.text_secondary })
                .cursor_pointer()
                .hover(|s| s.border_color(p.accent_line))
                .child(
                    crate::format::weekday_abbr(d)
                        .chars()
                        .next()
                        .unwrap_or(' ')
                        .to_uppercase()
                        .to_string(),
                )
                .on_click(move |_, _, cx| {
                    let mut next = days.clone();
                    if on {
                        next.retain(|x| *x != d);
                    } else {
                        next.push(d);
                    }
                    if next.is_empty() {
                        return; // at least one day
                    }
                    next.sort_unstable();
                    let id = id.clone();
                    let _ = view.update(cx, |this, cx| {
                        this.set(&id, "cron", Some(json!(kinds::weekly_cron(&next, h, m))), cx)
                    });
                })
        });
        let (id, at) = (n.id.clone(), days.clone());
        let time = self.choose(
            format!("{}-weekly-time", n.id),
            t!("flows.panel.time").into_owned(),
            crate::format::day_times(15).map(|hm| (hm.clone(), hm)).collect(),
            crate::format::hm(h * 60 + m),
            move |this, v, cx| {
                let (h, m) = v.split_once(':').unwrap_or(("9", "0"));
                let cron = kinds::weekly_cron(&at, h.parse().unwrap_or(9), m.parse().unwrap_or(0));
                this.set(&id, "cron", Some(json!(cron)), cx)
            },
            cx,
        );
        let id = n.id.clone();
        vec![
            field(
                t!("newRoutine.days").into_owned(),
                None,
                div()
                    .flex()
                    .flex_wrap()
                    .items_center()
                    .gap(px(space::X1_5))
                    .children(chips)
                    .child(day_shortcut(
                        &n.id,
                        &view,
                        "weekdays",
                        t!("newRoutine.weekdays").into_owned(),
                        WEEKDAYS,
                        h,
                        m,
                    ))
                    .child(day_shortcut(
                        &n.id,
                        &view,
                        "every-day",
                        t!("newRoutine.everyDay").into_owned(),
                        EVERY_DAY,
                        h,
                        m,
                    ))
                    .into_any_element(),
                window,
            ),
            field(
                t!("flows.panel.time").into_owned(),
                None,
                div().w(px(160.)).child(time).into_any_element(),
                window,
            ),
            div()
                .flex()
                .child(
                    Button::new(
                        SharedString::from(format!("{}-as-cron", n.id)),
                        t!("flows.panel.cron").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.raw_cron.insert(id.clone());
                        cx.notify();
                    })),
                )
                .into_any_element(),
        ]
    }

    fn agent_fields(&mut self, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let agent = self.agent(cx);
        let name = agent.as_ref().map(|a| a.name.clone()).unwrap_or_default();
        let a = self.area(&n.id, "prompt", n.text("prompt"), window, cx);
        // What the step's agent may reach: its connectors with the grant it has (the server's own rule).
        let grants = agent
            .as_ref()
            .map(|a| serde_json::to_value(&a.permissions).unwrap_or_default()["grants"].clone())
            .unwrap_or_default();
        let project = agent.as_ref().and_then(|a| a.project_id.clone());
        let reach: Vec<String> = self
            .servers
            .iter()
            .filter(|s| s.enabled && (s.project_id.is_none() || s.project_id == project))
            .filter_map(|s| {
                let fallback = if matches!(s.mode, crate::net::types::McpServerMode::Read) {
                    "read"
                } else {
                    "write"
                };
                let grant = grants[&s.id].as_str().unwrap_or(fallback);
                let key = match grant {
                    "none" => return None,
                    "read" => "flows.panel.readOnly",
                    _ => "flows.panel.readWrite",
                };
                Some(t!(key, name = s.name).into_owned())
            })
            .collect();
        let reach = if reach.is_empty() {
            t!("flows.panel.noConnectors").into_owned()
        } else {
            reach.join(", ")
        };
        vec![
            field(
                t!("flows.panel.prompt").into_owned(),
                Some(t!("flows.panel.promptHint", agent = name).into_owned()),
                crate::ui::field::area(Textarea::new(&a), p).into_any_element(),
                window,
            ),
            div()
                .flex()
                .gap(px(space::X2))
                .type_size(Step::Body)
                .child(
                    div()
                        .text_color(p.text_muted)
                        .child(t!("flows.panel.canUse").into_owned()),
                )
                .child(div().flex_1().min_w_0().child(reach))
                .into_any_element(),
        ]
    }

    fn condition_fields(
        &mut self,
        g: &Graph,
        n: &Node,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let rule = n.text("rule").to_string();
        let ask = rule == "ask";
        let id = n.id.clone();
        let mut out = vec![field(
            t!("flows.panel.rule").into_owned(),
            None,
            self.choose(
                format!("{id}-rule"),
                t!("flows.panel.rule").into_owned(),
                ["hasItems", "isEmpty", "contains", "equals", "ask"]
                    .iter()
                    .map(|r| (r.to_string(), t!(format!("flows.rule.{r}")).into_owned()))
                    .collect(),
                rule.clone(),
                move |this, v, cx| this.set(&id, "rule", Some(json!(v)), cx),
                cx,
            ),
            window,
        )];
        let sources = g.earlier_values(&n.id);
        let mut options: Vec<(String, String)> = if ask {
            vec![(String::new(), t!("flows.panel.stepBefore").into_owned())]
        } else {
            Vec::new()
        };
        options.extend(sources.iter().map(|s| (s.id.clone(), kinds::title(s))));
        let current = n
            .config
            .get("input")
            .and_then(ref_of)
            .map(|(f, _)| f.to_string())
            .unwrap_or_default();
        let id = n.id.clone();
        out.push(field(
            t!("flows.panel.input").into_owned(),
            None,
            self.choose(
                format!("{}-input", n.id),
                t!("flows.panel.input").into_owned(),
                options,
                current,
                move |this, v, cx| this.set(&id, "input", (!v.is_empty()).then(|| json!({ "$from": v })), cx),
                cx,
            ),
            window,
        ));
        if !matches!(rule.as_str(), "hasItems" | "isEmpty") {
            let label = if ask {
                t!("flows.panel.question")
            } else {
                t!("flows.panel.text")
            }
            .into_owned();
            let control = if ask {
                crate::ui::field::area(Textarea::new(&self.area(&n.id, "arg", n.text("arg"), window, cx)), p)
                    .into_any_element()
            } else {
                crate::ui::field::frame(
                    Input::new(&self.text(&n.id, "arg", n.text("arg"), "", false, window, cx)).appearance(false),
                    p,
                )
                .into_any_element()
            };
            out.push(field(label, None, control, window));
        }
        if ask {
            let (view, id) = (cx.entity().downgrade(), n.id.clone());
            let default = n.text("defaultBranch");
            out.push(field(
                t!("flows.panel.default").into_owned(),
                None,
                div()
                    .flex()
                    .child(Segmented::new(
                        SharedString::from(format!("{}-default", n.id)),
                        t!("flows.panel.default").into_owned(),
                        vec![
                            t!("flows.branch.yes").into_owned().into(),
                            t!("flows.branch.no").into_owned().into(),
                        ],
                        usize::from(default == "no"),
                        Rc::new(move |i, _, cx| {
                            let b = if i == 1 { "no" } else { "yes" };
                            let _ = view.update(cx, |this, cx| this.set(&id, "defaultBranch", Some(json!(b)), cx));
                        }),
                    ))
                    .into_any_element(),
                window,
            ));
        }
        out
    }

    fn approval_fields(&mut self, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let a = self.area(&n.id, "summary", n.text("summary"), window, cx);
        let id = n.id.clone();
        vec![
            field(
                t!("flows.panel.ask").into_owned(),
                Some(t!("flows.panel.askHint").into_owned()),
                crate::ui::field::area(Textarea::new(&a), p).into_any_element(),
                window,
            ),
            field(
                t!("flows.panel.expires").into_owned(),
                None,
                self.choose(
                    format!("{}-expires", n.id),
                    t!("flows.panel.expires").into_owned(),
                    [15, 30, 60, 240, 1440]
                        .iter()
                        .map(|m| (m.to_string(), tn("flows.panel.minutes", *m)))
                        .collect(),
                    n.config
                        .get("expiresMinutes")
                        .and_then(Value::as_i64)
                        .unwrap_or(30)
                        .to_string(),
                    move |this, v, cx| this.set(&id, "expiresMinutes", v.parse::<i64>().ok().map(Value::from), cx),
                    cx,
                ),
                window,
            ),
        ]
    }

    fn tool_fields(&mut self, g: &Graph, n: &Node, window: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let mut out = self.tool_picker(n, Need::Any, window, cx);
        if n.text("tool").is_empty() {
            return out;
        }
        out.extend(self.args_form(g, n, window, cx));
        let id = n.id.clone();
        out.push(field(
            t!("flows.panel.retries").into_owned(),
            Some(t!("flows.panel.retriesHint").into_owned()),
            self.choose(
                format!("{}-retries", n.id),
                t!("flows.panel.retries").into_owned(),
                (0..=3)
                    .map(|r| (r.to_string(), tn("flows.panel.retryCount", r)))
                    .collect(),
                n.config.get("retries").and_then(Value::as_i64).unwrap_or(1).to_string(),
                move |this, v, cx| this.set(&id, "retries", v.parse::<i64>().ok().map(Value::from), cx),
                cx,
            ),
            window,
        ));
        out.push(self.test_button(&n.id, false, window, cx));
        out
    }

    /// The connector, then its tools of the kind the place needs, the likeliest chosen; when none can be used, why.
    pub(super) fn tool_picker(
        &mut self,
        n: &Node,
        need: Need,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let project = self.agent(cx).and_then(|a| a.project_id);
        let servers: Vec<(String, String)> = self
            .servers
            .iter()
            .filter(|s| s.enabled && (s.project_id.is_none() || s.project_id == project))
            .map(|s| (s.id.clone(), s.name.clone()))
            .collect();
        if servers.is_empty() {
            let connectors = Route::Settings {
                section: crate::screens::settings::Section::Connectors,
                provider: None,
                skill: None,
            };
            return vec![reason_with_fix(
                t!("flows.picker.noConnectors").into_owned(),
                t!("flows.picker.addConnector").into_owned(),
                connectors,
                p,
                cx,
            )];
        }
        let server = n.text("serverId").to_string();
        let id = n.id.clone();
        let mut out = vec![field(
            t!("flows.picker.connector").into_owned(),
            None,
            self.choose(
                format!("{}-server", n.id),
                t!("flows.picker.connector").into_owned(),
                servers,
                server.clone(),
                move |this, v, cx| {
                    let (id, v) = (id.clone(), v.to_string());
                    this.config(
                        &id,
                        |c| {
                            c.insert("serverId".into(), json!(v));
                            c.insert("tool".into(), json!(""));
                            c.insert("args".into(), json!({}));
                        },
                        cx,
                    );
                    this.load_catalog(&v, cx);
                },
                cx,
            ),
            window,
        )];
        if server.is_empty() {
            return out;
        }
        self.load_catalog(&server, cx);
        match self.catalogs.get(&server).cloned() {
            None | Some(Remote::Loading) => {
                out.push(crate::ui::skeleton::line(format!("{}-tools-sk", n.id), 0.5, window, cx))
            }
            Some(Remote::Failed) => out.push(hint(t!("flows.panel.testFailed").into_owned(), p)),
            Some(Remote::Ready(c)) => {
                if let Some(e) = c.error {
                    out.push(hint(
                        t!(
                            "flows.picker.unreachable",
                            error = e.chars().take(160).collect::<String>()
                        )
                        .into_owned(),
                        p,
                    ));
                    return out;
                }
                let mut fit: Vec<&CatalogTool> = c.tools.iter().filter(|x| need.fits(x)).collect();
                fit.sort_by(|a, b| need.rank(&a.name).cmp(&need.rank(&b.name)).then(a.name.cmp(&b.name)));
                if fit.is_empty() {
                    // The reason is the first tool of this place's kind that isn't usable, and the place that fixes it.
                    let agent = self.agent(cx);
                    let blocked = c
                        .tools
                        .iter()
                        .find(|x| need.fits(x) && x.state != "usable")
                        .map(|x| x.state.clone());
                    let why = match &blocked {
                        Some(state) => t!(
                            format!("flows.picker.why.{state}"),
                            agent = agent.as_ref().map(|a| a.name.clone()).unwrap_or_default()
                        )
                        .into_owned(),
                        None => t!(format!("flows.picker.none.{}", need.key())).into_owned(),
                    };
                    match blocked.as_deref().and_then(|state| fix_route(state, agent.as_ref())) {
                        Some((label, route)) => out.push(reason_with_fix(why, label, route, p, cx)),
                        None => out.push(hint(why, p)),
                    }
                    return out;
                }
                let chosen = n.text("tool").to_string();
                let about = fit
                    .iter()
                    .find(|x| x.name == chosen)
                    .map(|x| {
                        x.description
                            .lines()
                            .next()
                            .unwrap_or("")
                            .chars()
                            .take(140)
                            .collect::<String>()
                    })
                    .filter(|d| !d.is_empty());
                // The tool already chosen stays shown even when it no longer fits (its agent lost access, it stopped
                // being usable): the select would go blank and the step look unset. Why goes under it.
                let kept = (!chosen.is_empty() && !fit.iter().any(|x| x.name == chosen))
                    .then(|| c.tools.iter().find(|x| x.name == chosen))
                    .flatten()
                    .cloned();
                let mut names: Vec<(String, String)> = fit.iter().map(|x| (x.name.clone(), x.name.clone())).collect();
                if let Some(k) = &kept {
                    names.insert(0, (k.name.clone(), k.name.clone()));
                }
                let id = n.id.clone();
                out.push(field(
                    t!(format!("flows.picker.tool.{}", need.key())).into_owned(),
                    about,
                    self.choose(
                        format!("{}-tool", n.id),
                        t!("flows.picker.pickTool").into_owned(),
                        names,
                        chosen,
                        move |this, v, cx| {
                            let (id, v) = (id.clone(), v.to_string());
                            this.inputs.retain(|k, _| !k.starts_with(&format!("{id}:arg:")));
                            this.config(
                                &id,
                                |c| {
                                    c.insert("tool".into(), json!(v));
                                    c.insert("args".into(), json!({}));
                                },
                                cx,
                            );
                        },
                        cx,
                    ),
                    window,
                ));
                if let Some(k) = kept.filter(|k| k.state != "usable") {
                    let agent = self.agent(cx).map(|a| a.name).unwrap_or_default();
                    out.push(hint(
                        t!(format!("flows.picker.why.{}", k.state), agent = agent).into_owned(),
                        p,
                    ));
                }
            }
        }
        out
    }

    /// A connector just chosen, its tool not yet: the likeliest one is picked as soon as its tools are read.
    pub(super) fn pick_likely_tools(&mut self, cx: &mut Context<Self>) {
        let Remote::Ready(g) = &self.graph else { return };
        let mut picks = Vec::new();
        for n in &g.nodes {
            let (server, on) = (n.text("serverId"), n.text("on"));
            if server.is_empty() || !n.text("tool").is_empty() {
                continue;
            }
            let need = match (n.kind, on) {
                (Kind::Tool, _) => Need::Any,
                (Kind::Trigger, "message") => Need::Message,
                (Kind::Trigger, _) => Need::Watch,
                _ => continue,
            };
            let Some(Remote::Ready(c)) = self.catalogs.get(server) else {
                continue;
            };
            if let Some(best) = c
                .tools
                .iter()
                .filter(|x| need.fits(x))
                .min_by(|a, b| need.rank(&a.name).cmp(&need.rank(&b.name)).then(a.name.cmp(&b.name)))
            {
                picks.push((n.id.clone(), best.name.clone()));
            }
        }
        for (id, tool) in picks {
            self.set(&id, "tool", Some(json!(tool)), cx);
        }
    }

    /// The tool's inputs as a form, from its own description; any input can take what an earlier step gave.
    pub(super) fn args_form(
        &mut self,
        g: &Graph,
        n: &Node,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let p = theme::palette(window);
        // Still reading the connector's tools (or it didn't answer): the picker above says so; "gone" only once read.
        let tool = match self.catalogs.get(n.text("serverId")) {
            Some(Remote::Ready(c)) => c.tools.iter().find(|x| x.name == n.text("tool")).cloned(),
            _ => return Vec::new(),
        };
        let Some(tool) = tool else {
            return vec![hint(t!("flows.panel.toolGone", tool = n.text("tool")).into_owned(), p)];
        };
        let props = tool
            .input_schema
            .get("properties")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();
        if props.is_empty() {
            return vec![hint(t!("flows.form.noInputs").into_owned(), p)];
        }
        let required: Vec<String> = tool.input_schema["required"]
            .as_array()
            .map(|r| r.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        let args = n.config.get("args").cloned().unwrap_or_else(|| json!({}));
        let sources = g.earlier_values(&n.id);
        // A destination's text input is the result itself: not one of the inputs set here.
        let omit = n.text("textField").to_string();
        let mut out = vec![self.args_header(&n.id, window, cx)];
        if self.args_json {
            let mut schema = tool.input_schema.clone();
            if let Some(props) = schema["properties"].as_object_mut() {
                props.remove(&omit);
            }
            out.extend(self.args_as_json(n, &schema, &args, &omit, window, cx));
            return out;
        }
        for (name, prop) in props.into_iter().filter(|(k, _)| *k != omit) {
            let value = args.get(&name).cloned();
            out.push(self.arg_field(n, &name, &prop, required.contains(&name), value, &sources, window, cx));
        }
        out
    }

    /// "Arguments" with the choice of editing them as a form or as JSON. Switching drops the other mode's inputs so
    /// each opens on what the other left.
    fn args_header(&mut self, node: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let view = cx.entity().downgrade();
        div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X3))
            .child(crate::ui::layout::heading(p, t!("flows.form.args").into_owned()))
            .child(Segmented::new(
                SharedString::from(format!("{node}-args-mode")),
                t!("flows.form.mode").into_owned(),
                vec![t!("flows.form.asForm").into_owned().into(), "JSON".into()],
                usize::from(self.args_json),
                Rc::new(move |i, _, cx| {
                    let _ = view.update(cx, |this, cx| {
                        let json = i == 1;
                        if this.args_json != json {
                            this.args_json = json;
                            // The choice is kept, so the next visit (and the next start) edits the same way.
                            this.kept.args_json = json;
                            this.persist();
                            this.inputs.retain(|k, _| !k.contains(":arg:"));
                            this.areas.retain(|k, _| !k.ends_with(":argsJson"));
                            cx.notify();
                        }
                    });
                }),
            ))
            .into_any_element()
    }

    /// The arguments as one JSON object: applied as soon as it reads as an object (the field filled elsewhere kept),
    /// with what the tool's schema finds wrong listed under it.
    fn args_as_json(
        &mut self,
        n: &Node,
        schema: &Value,
        args: &Value,
        omit: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let p = theme::palette(window);
        let key = format!("{}:argsJson", n.id);
        let area = match self.areas.get(&key) {
            Some(a) => a.clone(),
            None => {
                let mut shown = args.clone();
                if let Some(o) = shown.as_object_mut() {
                    o.remove(omit);
                }
                let text = serde_json::to_string_pretty(&shown).unwrap_or_else(|_| "{}".into());
                let area = cx.new(|cx| {
                    let mut s = gpui_kit::base::input::TextareaState::new(window, cx);
                    s.set_auto_grow(4, 16, cx);
                    s.set_value(text, window, cx);
                    s
                });
                let (id, omit) = (n.id.clone(), omit.to_string());
                cx.observe(&area, move |this, area, cx| {
                    let Ok(Value::Object(mut next)) = serde_json::from_str::<Value>(&area.read(cx).value()) else {
                        cx.notify(); // not an object yet: only the message under it changes
                        return;
                    };
                    this.config(
                        &id,
                        |c| {
                            // The destination's text field is filled by the run, not typed here: keep it.
                            if let Some(kept) = c.get("args").and_then(|a| a.get(&omit)).cloned() {
                                next.insert(omit.clone(), kept);
                            }
                            if c.get("args") != Some(&Value::Object(next.clone())) {
                                c.insert("args".into(), Value::Object(next.clone()));
                            }
                        },
                        cx,
                    );
                })
                .detach();
                self.areas.insert(key, area.clone());
                area
            }
        };
        let text = area.read(cx).value().to_string();
        let parsed = serde_json::from_str::<Value>(&text);
        let found = parsed
            .as_ref()
            .map_or_else(|_| Vec::new(), |v| super::rules::arg_problems(schema, v));
        let problems: Vec<String> = match &parsed {
            Err(_) => vec![t!("flows.form.badJson").into_owned()],
            Ok(_) => found.iter().map(super::rules::Problem::text).collect(),
        };
        let wrong: Vec<String> = found.iter().filter_map(|p| p.key().map(str::to_string)).collect();
        let broken = parsed.is_err();
        // What can be completed at the caret, and the field it is in (parity 5.19): a chip finishes what is typed.
        let caret = area.read(cx).cursor();
        let typing = match super::rules::spot_at(&text, caret) {
            super::rules::Spot::Key { typed } => Some(typed),
            super::rules::Spot::Value { key, .. } => Some(key),
            super::rules::Spot::Outside => None,
        };
        let hint = typing.and_then(|field| super::rules::field_hint(schema, &field));
        let suggestions = super::rules::completions(schema, &text, caret);
        // Each top-level key is a target over its text (parity 5.19): a wrong key is underlined, and resting on a key
        // shows its field's card. A parse error underlines its line. The bounds are the text's last layout.
        let view = cx.entity().downgrade();
        let state = area.read(cx);
        let hovered = self.args_hover.clone().filter(|(step, _)| *step == n.id);
        let mut marks: Vec<AnyElement> = Vec::new();
        for (key, span) in super::rules::key_spans(&text) {
            let Some(bounds) = state.range_to_bounds(&span) else {
                continue;
            };
            let card = hovered
                .as_ref()
                .filter(|(_, k)| *k == key)
                .and_then(|_| super::rules::field_hint(schema, &key))
                .map(|hint| {
                    layout::float(
                        div()
                            .id(ElementId::from(format!("{}-key-{key}-card", n.id)))
                            .test_support()
                            .absolute()
                            .top(bounds.size.height + px(space::X1))
                            .left(Pixels::ZERO)
                            .w(px(layout::MENU_W))
                            .flex()
                            .flex_col()
                            .gap(px(space::X0_5)),
                        p,
                    )
                    .child(div().font_weight(FontWeight::SEMIBOLD).child(key.clone()))
                    .child(div().type_size(Step::Small).text_color(p.text_muted).child(hint))
                    .into_any_element()
                });
            let wrong = wrong.contains(&key);
            marks.extend(key_mark(&view, &n.id, Some(&key), bounds, wrong, card, p));
        }
        if broken
            && let Some(line) = super::rules::parse_error_line(&text)
            && let Some(bounds) = state.range_to_bounds(&line)
        {
            marks.extend(key_mark(&view, &n.id, None, bounds, true, None, p));
        }
        let mut out = vec![
            crate::ui::field::area(div().font_family(crate::ui::code::MONO).child(Textarea::new(&area)), p)
                .into_any_element(),
        ];
        if !suggestions.is_empty() {
            let chips = suggestions.into_iter().map(|choice| {
                let (area, insert) = (area.clone(), choice.insert.clone());
                Button::new(
                    SharedString::from(format!("{}-complete-{}", n.id, choice.label)),
                    choice.label,
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(move |_, window, cx| {
                    area.update(cx, |text, cx| text.insert(insert.clone(), window, cx));
                })
                .into_any_element()
            });
            out.push(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(space::X1))
                    .children(chips)
                    .into_any_element(),
            );
        }
        if let Some(hint) = hint {
            out.push(
                div()
                    .type_size(Step::Small)
                    .text_color(p.text_muted)
                    .child(hint)
                    .into_any_element(),
            );
        }
        out.extend(marks);
        out.extend(problems.into_iter().map(|said| {
            div()
                .type_size(Step::Small)
                .text_color(p.danger)
                .child(said)
                .into_any_element()
        }));
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn arg_field(
        &mut self,
        n: &Node,
        name: &str,
        prop: &Value,
        required: bool,
        value: Option<Value>,
        sources: &[Node],
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let reference = value
            .as_ref()
            .and_then(ref_of)
            .map(|(f, path)| (f.to_string(), path.map(str::to_string)));
        let set_arg = {
            let (id, name) = (n.id.clone(), name.to_string());
            move |this: &mut Self, v: Option<Value>, cx: &mut Context<Self>| {
                let (id, name) = (id.clone(), name.clone());
                this.config(
                    &id,
                    |c| {
                        let args = c.entry("args").or_insert_with(|| json!({}));
                        if !args.is_object() {
                            *args = json!({});
                        }
                        let args: &mut Map<String, Value> = args.as_object_mut().expect("an object");
                        match v {
                            Some(v) => {
                                args.insert(name, v);
                            }
                            None => {
                                args.remove(&name);
                            }
                        }
                    },
                    cx,
                )
            }
        };
        let label = prop.get("title").and_then(Value::as_str).unwrap_or(name).to_string();
        // Typed, or from an earlier step: the link swaps between them.
        let link = (!sources.is_empty()).then(|| {
            let (view, set, last) = (
                cx.entity().downgrade(),
                set_arg.clone(),
                sources.last().map(|s| s.id.clone()),
            );
            let linked = reference.is_some();
            Button::icon_only(
                SharedString::from(format!("{}-{name}-link", n.id)),
                if linked { IconName::Unlink } else { IconName::Link },
                if linked {
                    t!("flows.form.typeValue")
                } else {
                    t!("flows.form.fromStep")
                }
                .into_owned(),
            )
            .size(Size::Xs)
            .tooltip(
                if linked {
                    t!("flows.form.typeValue")
                } else {
                    t!("flows.form.fromStep")
                }
                .into_owned(),
            )
            .on_click(move |_, _, cx| {
                let v = if linked {
                    None
                } else {
                    last.clone().map(|f| json!({ "$from": f }))
                };
                let set = set.clone();
                let _ = view.update(cx, |this, cx| set(this, v, cx));
            })
        });
        let control: AnyElement = match reference {
            Some((from, path)) => {
                let set = set_arg.clone();
                let step = self.choose(
                    format!("{}-{name}-from", n.id),
                    t!("flows.form.fromStep").into_owned(),
                    sources.iter().map(|s| (s.id.clone(), kinds::title(s))).collect(),
                    from.clone(),
                    move |this, v, cx| set(this, Some(json!({ "$from": v })), cx),
                    cx,
                );
                let field = sources
                    .iter()
                    .find(|s| s.id == from)
                    .filter(|s| matches!(s.kind, Kind::Trigger | Kind::Tool))
                    .map(|s| self.path_pick(n, name, s, &from, path, set_arg.clone(), window, cx));
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(step)
                    .children(field)
                    .into_any_element()
            }
            None => match self.lister(n, name, prop) {
                Some(tool) => self.by_name(n, name, prop, &tool, value.clone(), set_arg, window, cx),
                None => self.literal(n, name, prop, value.clone(), set_arg, window, cx),
            },
        };
        // What's wrong with it now, as the engine would say on Save: typed text that isn't its type first (a number
        // that doesn't read is dropped from the arguments, so say why), else required, whole, min and max.
        let unread = (input_kind(prop) == Input_::Number)
            .then(|| self.inputs.get(&format!("{}:arg:{name}", n.id)))
            .flatten()
            .is_some_and(|i| !i.read(cx).value().trim().is_empty() && value.is_none());
        let problem = if unread {
            Some(super::rules::Problem::WrongType(
                name.into(),
                prop["type"].as_str().unwrap_or("number").into(),
            ))
        } else {
            super::rules::field_problem_of(name, prop, required, value.as_ref())
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X1_5))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(div().flex_1().min_w_0().truncate().child(if required {
                        format!("{label} *")
                    } else {
                        label
                    }))
                    .children(link),
            )
            .child(control)
            .when_some(problem, |d, problem| {
                d.child(div().type_size(Step::Small).text_color(p.danger).child(problem.said()))
            })
            .when_some(prop.get("description").and_then(Value::as_str), |d, desc| {
                d.child(
                    div()
                        .type_size(Step::Small)
                        .text_color(p.text_dim)
                        .child(desc.chars().take(200).collect::<String>()),
                )
            })
            .into_any_element()
    }

    /// Which field of an earlier step's data: its tool's declared output and what its last test gave, or typed when
    /// neither says ("items.0.id"). "Whole value" leaves the path out.
    #[allow(clippy::too_many_arguments)]
    fn path_pick(
        &mut self,
        n: &Node,
        name: &str,
        source: &Node,
        from: &str,
        path: Option<String>,
        set: impl Fn(&mut Self, Option<Value>, &mut Context<Self>) + Clone + 'static,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let declared = match self.catalogs.get(source.text("serverId")) {
            Some(Remote::Ready(c)) => c
                .tools
                .iter()
                .find(|t| t.name == source.text("tool"))
                .map(|t| super::rules::paths_from_schema(&t.output_schema))
                .unwrap_or_default(),
            _ => Vec::new(),
        };
        let sample = match self.tests.get(&source.id) {
            Some(Tested::Step { output, .. }) => serde_json::from_str::<Value>(output).ok(),
            Some(Tested::Trigger(v)) => v["items"][0]["preview"]
                .as_str()
                .and_then(|s| serde_json::from_str(s).ok()),
            _ => None,
        };
        let mut paths = declared;
        for x in sample.as_ref().map(super::rules::paths_from_sample).unwrap_or_default() {
            if !paths.contains(&x) {
                paths.push(x);
            }
        }
        let from = from.to_string();
        let to = move |path: &str| {
            if path.is_empty() {
                json!({ "$from": from })
            } else {
                json!({ "$from": from, "path": path })
            }
        };
        let current = path.unwrap_or_default();
        let control = if paths.is_empty() {
            let key = format!("{}:arg:{name}:path", n.id);
            let input = match self.inputs.get(&key) {
                Some(i) => i.clone(),
                None => {
                    let input = cx.new(|cx| {
                        let mut s = gpui_kit::component::input::InputState::new(window, cx)
                            .placeholder(t!("flows.form.pathHint").into_owned());
                        s.set_value(current.clone(), window, cx);
                        s
                    });
                    let (set, to) = (set.clone(), to.clone());
                    cx.subscribe(
                        &input,
                        move |this, input, e: &gpui_kit::component::input::InputEvent, cx| {
                            if matches!(e, gpui_kit::component::input::InputEvent::Change) {
                                let typed = input.read(cx).value().trim().to_string();
                                set(this, Some(to(&typed)), cx);
                            }
                        },
                    )
                    .detach();
                    self.inputs.insert(key, input.clone());
                    input
                }
            };
            crate::ui::field::frame(Input::new(&input).appearance(false), p).into_any_element()
        } else {
            let mut choices = vec![(String::new(), t!("flows.form.wholeValue").into_owned())];
            if !current.is_empty() && !paths.contains(&current) {
                choices.push((current.clone(), current.clone()));
            }
            choices.extend(paths.into_iter().map(|x| (x.clone(), x)));
            self.choose(
                format!("{}-{name}-path", n.id),
                t!("flows.form.path").into_owned(),
                choices,
                current,
                move |this, v, cx| set(this, Some(to(v)), cx),
                cx,
            )
        };
        field(t!("flows.form.path").into_owned(), None, control, window)
    }

    /// The connector's read tool that lists what this text field holds the id of, if it has one.
    fn lister(&self, n: &Node, name: &str, prop: &Value) -> Option<String> {
        if input_kind(prop) != Input_::Text {
            return None;
        }
        let Some(Remote::Ready(c)) = self.catalogs.get(n.text("serverId")) else {
            return None;
        };
        super::rules::list_tool_for(name, c.tools.iter().map(|t| (t.name.as_str(), t.cls.as_str()))).map(str::to_string)
    }

    /// An id typed, or picked by name once asked: the connector's list tool runs with no inputs and its items become
    /// the choices (the current id kept when it isn't among them). Nothing to choose: say so and keep typing.
    #[allow(clippy::too_many_arguments)]
    fn by_name(
        &mut self,
        n: &Node,
        name: &str,
        prop: &Value,
        tool: &str,
        value: Option<Value>,
        set: impl Fn(&mut Self, Option<Value>, &mut Context<Self>) + Clone + 'static,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let key = format!("{}:{name}", n.id);
        let current = value.as_ref().and_then(Value::as_str).unwrap_or("").to_string();
        if let Some(Remote::Ready(found)) = self
            .options
            .get(&key)
            .filter(|o| matches!(o, Remote::Ready(l) if !l.is_empty()))
        {
            let mut choices: Vec<(String, String)> = found.clone();
            if !current.is_empty() && !choices.iter().any(|(id, _)| *id == current) {
                choices.insert(0, (current.clone(), current.clone()));
            }
            let set = set.clone();
            return self.choose(
                format!("{key}-pick"),
                name.to_string(),
                choices,
                current,
                move |this, v, cx| set(this, Some(json!(v)), cx),
                cx,
            );
        }
        let typed = self.literal(n, name, prop, value, set, window, cx);
        let state = self.options.get(&key).cloned();
        let (server, tool, asked) = (n.text("serverId").to_string(), tool.to_string(), key.clone());
        div()
            .flex()
            .flex_col()
            .gap(px(space::X1_5))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(div().flex_1().min_w_0().child(typed))
                    .child(
                        Button::new(
                            SharedString::from(format!("{key}-by-name")),
                            t!("flows.form.pick").into_owned(),
                        )
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .disabled(matches!(state, Some(Remote::Loading)))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.load_options(asked.clone(), server.clone(), tool.clone(), cx)
                        })),
                    ),
            )
            .when(matches!(state, Some(Remote::Failed) | Some(Remote::Ready(_))), |d| {
                d.child(hint(t!("flows.form.pickFailed").into_owned(), p))
            })
            .into_any_element()
    }

    /// Runs the list tool for a field's choices (POST /api/mcp/:id/options; a read tool, no inputs).
    fn load_options(&mut self, key: String, server: String, tool: String, cx: &mut Context<Self>) {
        self.options.insert(key.clone(), Remote::Loading);
        cx.notify();
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/mcp/{server}/options");
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                http.post::<Value, Vec<Value>>(&path, &json!({ "tool": tool, "args": {} }))
                    .await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                let found = match got {
                    Ok(Ok(items)) => Remote::Ready(
                        items
                            .iter()
                            .filter_map(|o| Some((o["id"].as_str()?.to_string(), o["label"].as_str()?.to_string())))
                            .collect(),
                    ),
                    _ => Remote::Failed,
                };
                this.options.insert(key, found);
                cx.notify();
            });
        })
        .detach();
    }

    #[allow(clippy::too_many_arguments)]
    fn literal(
        &mut self,
        n: &Node,
        name: &str,
        prop: &Value,
        value: Option<Value>,
        set: impl Fn(&mut Self, Option<Value>, &mut Context<Self>) + Clone + 'static,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let kind = input_kind(prop);
        match kind {
            Input_::Choice => {
                let options: Vec<(String, String)> =
                    std::iter::once((String::new(), t!("flows.form.unset").into_owned()))
                        .chain(
                            prop["enum"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .map(|x| (plain(x), plain(x))),
                        )
                        .collect();
                let choices = prop["enum"].as_array().cloned().unwrap_or_default();
                self.choose(
                    format!("{}-{name}-choice", n.id),
                    name.to_string(),
                    options,
                    value.as_ref().map(plain).unwrap_or_default(),
                    move |this, v, cx| {
                        let picked = choices.iter().find(|x| plain(x) == v).cloned();
                        set(this, picked, cx)
                    },
                    cx,
                )
            }
            Input_::Toggle => {
                let view = cx.entity().downgrade();
                crate::ui::switch::bare(
                    format!("{}-{name}-toggle", n.id),
                    name.to_string(),
                    value.and_then(|v| v.as_bool()).unwrap_or(false),
                    Rc::new(move |on, _, cx| {
                        let set = set.clone();
                        let _ = view.update(cx, |this, cx| set(this, Some(json!(on)), cx));
                    }),
                    window,
                    cx,
                )
            }
            _ => {
                // Text, numbers, lists and JSON are typed; each is read back into its type as it's written.
                let key = format!("{}:arg:{name}", n.id);
                let shown = match (&value, kind) {
                    (Some(Value::String(s)), _) => s.clone(),
                    (Some(Value::Array(a)), Input_::List) => a.iter().map(plain).collect::<Vec<_>>().join(", "),
                    (Some(v), Input_::Json) => serde_json::to_string_pretty(v).unwrap_or_default(),
                    (Some(v), _) => plain(v),
                    (None, _) => String::new(),
                };
                let input = match self.inputs.get(&key) {
                    Some(i) => i.clone(),
                    None => {
                        let placeholder = if kind == Input_::List {
                            t!("flows.form.listHint").into_owned()
                        } else {
                            String::new()
                        };
                        let input = cx.new(|cx| {
                            let mut s =
                                gpui_kit::component::input::InputState::new(window, cx).placeholder(placeholder);
                            s.set_value(shown, window, cx);
                            s
                        });
                        let item = prop["items"]["type"].as_str().unwrap_or("string").to_string();
                        cx.subscribe(
                            &input,
                            move |this, input, e: &gpui_kit::component::input::InputEvent, cx| {
                                if !matches!(e, gpui_kit::component::input::InputEvent::Change) {
                                    return;
                                }
                                let text = input.read(cx).value().to_string();
                                let v = typed(&text, kind, &item);
                                if !(kind == Input_::Json && v.is_none() && !text.trim().is_empty()) {
                                    set(this, v, cx);
                                }
                            },
                        )
                        .detach();
                        self.inputs.insert(key, input.clone());
                        input
                    }
                };
                let bad = kind == Input_::Json && {
                    let text = input.read(cx).value().to_string();
                    !text.trim().is_empty() && serde_json::from_str::<Value>(&text).is_err()
                };
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .child(
                        crate::ui::field::frame(
                            div()
                                .when(kind == Input_::Json, |d| d.font_family(crate::ui::code::MONO))
                                .child(Input::new(&input).appearance(false)),
                            p,
                        )
                        .into_any_element(),
                    )
                    .when(bad, |d| {
                        d.child(
                            div()
                                .type_size(Step::Small)
                                .text_color(p.danger)
                                .child(t!("flows.form.badJson").into_owned()),
                        )
                    })
                    .into_any_element()
            }
        }
    }

    /// Test now: a step alone with what's set now (a write is never sent), or what the trigger would find now.
    fn test_button(&mut self, node: &str, trigger: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if !trigger && self.id.is_empty() {
            return div().into_any_element(); // a step runs alone only in a routine that exists (as on the web)
        }
        let id = node.to_string();
        let running = matches!(self.tests.get(node), Some(Tested::Running));
        let result: Option<AnyElement> = self.tests.get(node).cloned().and_then(|t| tested(&id, &t, p));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div().flex().child(
                    Button::new(
                        SharedString::from(format!("{node}-test")),
                        if trigger {
                            t!("flows.panel.testTrigger")
                        } else {
                            t!("flows.panel.test")
                        }
                        .into_owned(),
                    )
                    .icon(IconName::Play)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .disabled(running)
                    .on_click(cx.listener(move |this, _, _, cx| this.test(id.clone(), trigger, cx))),
                ),
            )
            .children(result)
            .into_any_element()
    }

    fn test(&mut self, node: String, trigger: bool, cx: &mut Context<Self>) {
        let Remote::Ready(graph) = &self.graph else { return };
        self.tests.insert(node.clone(), Tested::Running);
        cx.notify();
        let http = self.store.read(cx).http.clone();
        let (path, body) = if trigger && self.id.is_empty() {
            // A routine not made yet: its trigger alone, under its agent's view of the connectors.
            let prompt = graph
                .nodes
                .iter()
                .find(|n| n.kind == Kind::Agent)
                .map(|n| n.text("prompt").trim().to_string())
                .filter(|p| !p.is_empty())
                .unwrap_or_else(|| "-".into());
            let agent = self.agent(cx).map(|a| a.id).unwrap_or_default();
            let trigger = graph.trigger().map(|t| t.config.clone()).unwrap_or_default();
            (
                "/api/routines/test-trigger".to_string(),
                json!({ "agentId": agent, "prompt": prompt, "trigger": trigger }),
            )
        } else if trigger {
            (
                format!("/api/routines/{}/flow/test-trigger", self.id),
                json!({ "graph": graph }),
            )
        } else {
            (
                format!("/api/routines/{}/flow/test-step", self.id),
                json!({ "graph": graph, "nodeId": node }),
            )
        };
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.post::<Value, Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                let result = match got {
                    Ok(Ok(v)) if trigger => Tested::Trigger(v),
                    Ok(Ok(v)) => Tested::Step {
                        output: v["output"].as_str().unwrap_or("").to_string(),
                        dry: v["dry"].as_bool().unwrap_or(false),
                        error: v["error"].as_str().map(str::to_string),
                    },
                    _ => Tested::Failed,
                };
                this.tests.insert(node, result);
                cx.notify();
            });
        })
        .detach();
    }
}

/// A test's answer, under its button. `id` is the test's domain id (the node or the destination), so its code block keeps
/// its elements apart from the other tests on the screen.
pub(super) fn tested(id: &str, t: &Tested, p: &Palette) -> Option<AnyElement> {
    let line = |text: String, color: Rgba| {
        div()
            .type_size(Step::Body)
            .text_color(color)
            .child(text)
            .into_any_element()
    };
    match t {
        Tested::Running => None,
        Tested::Failed => Some(line(t!("flows.panel.testFailed").into_owned(), p.danger)),
        Tested::Step { output, dry, error } => Some(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1_5))
                .children(error.clone().map(|e| line(e, p.danger)))
                .when(*dry, |d| {
                    d.child(line(t!("flows.panel.dry").into_owned(), p.text_muted))
                })
                .when(!output.is_empty(), |d| {
                    d.child(crate::ui::code::code_block(
                        &format!("{id}-output"),
                        p,
                        "",
                        output.chars().take(4000).collect(),
                    ))
                })
                .into_any_element(),
        ),
        Tested::Trigger(v) => {
            let now = format::now_ms();
            let times: Vec<AnyElement> = v["times"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_f64)
                .map(|at| line(format::time(at, now, format::lang()), p.text))
                .collect();
            let items: Vec<AnyElement> = v["items"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|item| {
                    div()
                        .flex()
                        .items_start()
                        .gap(px(space::X2))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .font_family(crate::ui::code::MONO)
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(item["preview"].as_str().unwrap_or("").to_string()),
                        )
                        .child(div().type_size(Step::Small).text_color(p.text_secondary).child(
                            t!(format!("flows.verdict.{}", item["verdict"].as_str().unwrap_or("seen"))).into_owned(),
                        ))
                        .into_any_element()
                })
                .collect();
            let empty = times.is_empty() && items.is_empty() && v["note"].is_null();
            Some(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1))
                    .children(v["note"].as_str().map(|n| line(n.to_string(), p.text_muted)))
                    .when(v["first"].as_bool() == Some(true), |d| {
                        d.child(line(t!("flows.panel.firstLook").into_owned(), p.text_muted))
                    })
                    .children(times)
                    .children(items)
                    .when(empty, |d| {
                        d.child(line(t!("flows.panel.nothingFound").into_owned(), p.text_muted))
                    })
                    .into_any_element(),
            )
        }
    }
}

/// A JSON value as plain text ("a" → a, 3 → 3).
fn plain(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// What was typed, in the input's type (none when empty or not one).
fn typed(text: &str, kind: Input_, item: &str) -> Option<Value> {
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    match kind {
        Input_::Number => text.parse::<f64>().ok().map(|n| json!(n)),
        Input_::List => Some(Value::Array(
            text.split(',')
                .map(str::trim)
                .filter(|x| !x.is_empty())
                .map(|x| {
                    if item == "string" {
                        json!(x)
                    } else {
                        x.parse::<f64>().map_or(json!(x), |n| json!(n))
                    }
                })
                .collect(),
        )),
        Input_::Json => serde_json::from_str(text).ok(),
        _ => Some(json!(text)),
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt,
    };
    use serde_json::json;

    use super::{Input_, Need, Tested, input_kind, tested, typed};
    use crate::{screens::home::harness, theme};

    /// One test's answer on its own in a window (the harness's window, as the screens draw in the app).
    struct Answer {
        output: &'static str,
    }

    impl Render for Answer {
        fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let answer = Tested::Step {
                output: self.output.to_string(),
                dry: false,
                error: None,
            };
            tested("node-1", &answer, theme::palette(window)).expect("a step's answer draws")
        }
    }

    /// A step's test output draws as a code block: its Copy button puts the whole output on the clipboard (the flow
    /// panel's and the delivery's test answer draw it the same way).
    #[gpui_kit::test]
    async fn a_step_test_output_is_a_code_block_that_copies(cx: &mut TestAppContext) {
        harness::globals(cx);
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, |_, cx| {
                cx.new(|_| Answer { output: "fn main() {}" })
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        let copyable = harness::frame(cx, window, |w| {
            w.try_find("node-1-output-copy-slot".to_string()).is_some()
        });
        assert!(copyable, "the output has a Copy button");

        cx.update_window(window.into(), |_, window, cx| {
            window.click("node-1-output-copy-slot", cx)
        })
        .expect("the window is open");
        cx.run_until_parked();
        let copied = cx.update(|cx| cx.read_from_clipboard().and_then(|item| item.text()));
        assert_eq!(
            copied.as_deref(),
            Some("fn main() {}"),
            "Copy takes the output as it is"
        );
    }

    #[test]
    fn inputs_read_their_type_from_the_description_and_back() {
        assert!(matches!(input_kind(&json!({ "type": "integer" })), Input_::Number));
        assert!(matches!(
            input_kind(&json!({ "type": "string", "enum": ["a"] })),
            Input_::Choice
        ));
        assert!(matches!(
            input_kind(&json!({ "type": "array", "items": { "type": "string" } })),
            Input_::List
        ));
        assert!(matches!(input_kind(&json!({ "type": "object" })), Input_::Json));
        assert_eq!(typed("a, b", Input_::List, "string"), Some(json!(["a", "b"])));
        assert_eq!(typed("4", Input_::Number, ""), Some(json!(4.0)));
        assert_eq!(typed("  ", Input_::Text, ""), None);
    }

    #[test]
    fn the_likeliest_tool_comes_first() {
        assert!(Need::Watch.rank("list_issues") < Need::Watch.rank("get_issue"));
        assert!(Need::Message.rank("read_messages") < Need::Message.rank("list_channels"));
    }
}
