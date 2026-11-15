// A step's own settings, by kind (apps/web/src/features/flow-panel.tsx), opened in place under its card: a name, then
// what the kind needs. The trigger says what starts the routine; a tool step picks a connector's tool and fills its
// inputs (a form drawn from the tool's own description; any input can take what an earlier step gave); the agent
// gets what to do; a check, a condition and an "Ask me" decide which way it goes. Test now tries a step alone.
use std::rc::Rc;

use gpui_kit::{assets::IconName, base::input::Textarea, component::input::Input, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::{Map, Value, json};

use super::{
    editor::{CatalogTool, FlowEditor, Tested},
    kinds,
    model::{Graph, Kind, Node, ref_of},
};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    runtime,
    state::remote::Remote,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        drawer::field,
        segmented::Segmented,
        select::{self, Select, SelectOption},
        space,
    },
};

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

fn hint(text: String, p: &Palette) -> AnyElement {
    div()
        .type_size(Step::Body)
        .text_color(p.text_muted)
        .child(text)
        .into_any_element()
}

impl FlowEditor {
    /// A Select whose pick changes this step.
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
                let date = self.text(&n.id, "date", n.text("date"), "2026-12-24", false, window, cx);
                out.push(field(
                    t!("flows.panel.date").into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&date).appearance(false), p).into_any_element(),
                    window,
                ));
                out.push(field(
                    t!("flows.panel.time").into_owned(),
                    None,
                    time_select(self, cx),
                    window,
                ));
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
            other => out.push(hint(t!(format!("flows.triggerHint.{other}")).into_owned(), p)),
        }
        if matches!(on.as_str(), "schedule" | "once" | "monthly" | "watch" | "message") {
            out.push(self.test_button(&n.id, true, window, cx));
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
            return vec![field(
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
            )];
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
                    .gap(px(space::X1_5))
                    .children(chips)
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
            return vec![hint(t!("flows.picker.noConnectors").into_owned(), p)];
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
                    let why = c
                        .tools
                        .iter()
                        .find(|x| x.state != "usable")
                        .map(|x| {
                            t!(
                                format!("flows.picker.why.{}", x.state),
                                agent = self.agent(cx).map(|a| a.name).unwrap_or_default()
                            )
                            .into_owned()
                        })
                        .unwrap_or_else(|| t!(format!("flows.picker.none.{}", need.key())).into_owned());
                    out.push(hint(why, p));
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
                let id = n.id.clone();
                out.push(field(
                    t!(format!("flows.picker.tool.{}", need.key())).into_owned(),
                    about,
                    self.choose(
                        format!("{}-tool", n.id),
                        t!("flows.picker.pickTool").into_owned(),
                        fit.iter().map(|x| (x.name.clone(), x.name.clone())).collect(),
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
        let tool = self.catalogs.get(n.text("serverId")).and_then(|c| match c {
            Remote::Ready(c) => c.tools.iter().find(|x| x.name == n.text("tool")).cloned(),
            _ => None,
        });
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
        let mut out = vec![crate::ui::layout::heading(p, t!("flows.form.args").into_owned()).into_any_element()];
        // A destination's text input is the result itself: not one of the inputs set here.
        let omit = n.text("textField").to_string();
        for (name, prop) in props.into_iter().filter(|(k, _)| *k != omit) {
            let value = args.get(&name).cloned();
            out.push(self.arg_field(n, &name, &prop, required.contains(&name), value, &sources, window, cx));
        }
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
            Some((from, _)) => {
                let set = set_arg.clone();
                self.choose(
                    format!("{}-{name}-from", n.id),
                    t!("flows.form.fromStep").into_owned(),
                    sources.iter().map(|s| (s.id.clone(), kinds::title(s))).collect(),
                    from,
                    move |this, v, cx| set(this, Some(json!({ "$from": v })), cx),
                    cx,
                )
            }
            None => self.literal(n, name, prop, value, set_arg, window, cx),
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
        let id = node.to_string();
        let running = matches!(self.tests.get(node), Some(Tested::Running));
        let result: Option<AnyElement> = self.tests.get(node).cloned().and_then(|t| tested(&t, p));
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
        let (path, body) = if trigger {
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

/// A test's answer, under its button.
pub(super) fn tested(t: &Tested, p: &Palette) -> Option<AnyElement> {
    let line = |text: String, color: Rgba| {
        div()
            .type_size(Step::Body)
            .text_color(color)
            .child(text)
            .into_any_element()
    };
    let code = |text: String| {
        div()
            .px(px(space::X3))
            .py(px(space::X2))
            .rounded(px(theme::tokens::RADIUS_CONTROL))
            .bg(p.bg_code)
            .font_family(crate::ui::code::MONO)
            .type_size(Step::Small)
            .text_color(p.text_secondary)
            .child(text.chars().take(4000).collect::<String>())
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
                .when(!output.is_empty(), |d| d.child(code(output.clone())))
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
    use super::{Input_, Need, input_kind, typed};
    use serde_json::json;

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
