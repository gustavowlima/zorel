// Settings › Audit log (the web app's src/features/audit.tsx): every change to providers, projects, agents, connectors and
// every approval or undo, newest first by day, with who did it and the fields before → after. Filters by kind and
// words run on the server (one page of 50 and the total); each change opens to everything recorded. The days are one
// `DateRangeField` (ui/date_range.rs), up to today.
use std::collections::HashSet;

use gpui_kit::{
    assets::IconName,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use jiff::civil::Date;
use rust_i18n::t;
use serde_json::Value;

use super::{Settings, list, note};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format, runtime,
    state::remote::Remote,
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        date_range::DateRangeField,
        icon::icon,
        layout,
        select::{self, Select, SelectOption},
        space,
    },
};

const KINDS: [&str; 5] = ["all", "providers", "projects", "tools", "approvals"];
const DAY_MS: f64 = 86_400_000.;
/// The actions with a sentence in the catalog; any other shows as recorded.
const ACTIONS: [&str; 37] = [
    "project.created",
    "project.updated",
    "project.deleted",
    "agent.created",
    "agent.updated",
    "agent.deleted",
    "team.created",
    "team.updated",
    "team.deleted",
    "routine.history_cleared",
    "account.added",
    "account.renamed",
    "account.removed",
    "account.signin_started",
    "api_key.set",
    "api_key.cleared",
    "mcp_server.added",
    "mcp_server.updated",
    "mcp_server.removed",
    "failover_terms.accepted",
    "approval.approved",
    "approval.denied",
    "turn.undone",
    "storage.cleaned",
    "chat.access_changed",
    "desktop.installed",
    "cli.installed",
    "computer.erased",
    "git.committed",
    "git.pushed",
    "git.branched",
    "git.pr_created",
    "git.merged",
    "git.discarded",
    "ssh.ran",
    "ssh.trusted",
    "project.updated",
];
const FIELDS: [&str; 13] = [
    "name",
    "brief",
    "path",
    "instructions",
    "model",
    "accountId",
    "effort",
    "failover",
    "access",
    "label",
    "mode",
    "enabled",
    "provider",
];

#[derive(Default)]
pub struct Audit {
    page: Option<Remote<Value>>,
    kind: String,
    number: i64,
    search: Option<Entity<InputState>>,
    /// The span of days asked for, its first and its last day; None is any day.
    days: Option<(Date, Date)>,
    open: HashSet<String>,
    collapse: crate::ui::collapse::Measured,
}

/// The start of a day on this computer, in epoch ms (the computer's own calendar, as the web's filter).
fn day_start(day: Date) -> Option<i64> {
    format::earliest(day.at(0, 0, 0, 0)).map(|at| at.as_millisecond())
}

/// The query's bounds for a span of days: from the start of the first day to the end of the last (both open for any day).
fn span(days: Option<(Date, Date)>) -> (Option<i64>, Option<i64>) {
    days.map_or((None, None), |(first, last)| {
        (day_start(first), day_start(last).map(|at| at + DAY_MS as i64))
    })
}

/// The icon of what was touched, and the tone of what happened to it.
fn look(e: &Value, p: &Palette) -> (IconName, Rgba, Rgba) {
    let action = e["action"].as_str().unwrap_or("");
    let (resource, verb) = action.split_once('.').unwrap_or((action, ""));
    let glyph = match resource {
        "agent" => IconName::Orbit,
        "project" => IconName::Folder,
        "mcp_server" => IconName::Plug,
        "turn" => IconName::Undo2,
        "approval" => IconName::Shield,
        _ => IconName::KeyRound,
    };
    let failed = e["outcome"].as_str() != Some("success");
    let (fg, bg) = match verb {
        _ if failed => (p.danger, p.danger_soft),
        "deleted" | "removed" | "denied" | "cleared" => (p.danger, p.danger_soft),
        "created" | "added" | "approved" | "set" => (p.success, p.success_faint),
        _ => (p.text_secondary, p.bg_control),
    };
    (glyph, fg, bg)
}

impl Settings {
    fn load_audit(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let q = self
            .audit
            .search
            .as_ref()
            .map(|s| s.read(cx).value().trim().to_string())
            .unwrap_or_default();
        let mut query = vec![];
        if !self.audit.kind.is_empty() && self.audit.kind != "all" {
            query.push(format!("kind={}", self.audit.kind));
        }
        if !q.is_empty() {
            query.push(format!("q={}", crate::net::http::uri_encode(&q)));
        }
        let (from, to) = span(self.audit.days);
        if let Some(from) = from {
            query.push(format!("from={from}"));
        }
        if let Some(to) = to {
            query.push(format!("to={to}"));
        }
        if self.audit.number > 0 {
            query.push(format!("page={}", self.audit.number));
        }
        let path = format!("/api/audit?{}", query.join("&"));
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Value>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.audit.page = Some(match got {
                    Ok(Ok(v)) => Remote::Ready(v),
                    _ => Remote::Failed,
                });
                cx.notify();
            });
        })
        .detach();
    }

    /// Clear filters: every kind, words and day back to nothing, and the first page.
    fn clear_audit_filters(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.audit.kind = "all".into();
        self.audit.number = 0;
        self.audit.days = None;
        if let Some(search) = self.audit.search.clone() {
            search.update(cx, |s, cx| s.set_value("", window, cx));
        }
        self.load_audit(cx);
    }

    pub(super) fn audit_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.audit.search.is_none() {
            let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("audit.search").into_owned()));
            cx.subscribe(&input, |this, _, e: &InputEvent, cx| {
                if matches!(e, InputEvent::Change) {
                    this.audit.number = 0;
                    this.load_audit(cx);
                }
            })
            .detach();
            self.audit.search = Some(input);
            self.audit.kind = "all".into();
        }
        if self.audit.page.is_none() {
            self.audit.page = Some(Remote::Loading);
            self.load_audit(cx);
        }
        let view = cx.entity().downgrade();
        let kind = Select::new(
            "audit-kind",
            t!("audit.kind").into_owned(),
            KINDS
                .iter()
                .map(|k| SelectOption {
                    id: k.to_string(),
                    label: t!(format!("audit.kinds.{k}")).into_owned().into(),
                    mark: select::Mark::None,
                    ..Default::default()
                })
                .collect(),
            self.audit.kind.clone(),
            std::rc::Rc::new(move |v, _, cx| {
                let v = v.to_string();
                let _ = view.update(cx, |this, cx| {
                    this.audit.kind = v;
                    this.audit.number = 0;
                    this.load_audit(cx);
                });
            }),
        )
        .filled();
        let search = self.audit.search.clone().expect("made above");
        let filtered =
            self.audit.kind != "all" || !search.read(cx).value().trim().is_empty() || self.audit.days.is_some();
        // Changes are never in the future: the last day that can be picked is today.
        let today = zorel_model::calendar::today(format::now_ms());
        let view = cx.entity().downgrade();
        let days = div().w(px(layout::PILL_W)).child(
            DateRangeField::new(
                "audit-days",
                t!("audit.days").into_owned(),
                self.audit.days,
                today,
                std::rc::Rc::new(move |days, _, cx| {
                    let _ = view.update(cx, |this, cx| {
                        this.audit.days = days;
                        this.audit.number = 0;
                        this.load_audit(cx);
                        cx.notify();
                    });
                }),
            )
            .max(today),
        );
        let clear = filtered.then(|| {
            Button::new("audit-clear-filters", t!("audit.clearFilters").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, window, cx| this.clear_audit_filters(window, cx)))
        });
        let filters = div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X2))
            .child(div().w(px(220.)).child(kind))
            .child(
                div()
                    .flex_1()
                    .min_w(px(space::X8 * 4.))
                    .child(crate::ui::field::search(Input::new(&search).appearance(false), p)),
            )
            .child(days)
            .children(clear);
        let data = match self.audit.page.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => {
                let view = cx.entity().downgrade();
                return div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(filters)
                    .child(crate::ui::layout::retry_row(
                        p,
                        "audit-retry",
                        t!("common.loadFailed").into_owned(),
                        move |_, _, cx| {
                            let _ = view.update(cx, |this, cx| {
                                this.audit.page = Some(Remote::Loading);
                                this.load_audit(cx);
                            });
                        },
                    ))
                    .into_any_element();
            }
            _ => {
                return div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(filters)
                    .child(crate::ui::skeleton::rows("audit-sk", 5, window, cx))
                    .into_any_element();
            }
        };
        let entries: Vec<Value> = data["entries"].as_array().cloned().unwrap_or_default();
        // By day: Today, Yesterday, a date.
        let today = format::today_at(format::now_ms(), 0.);
        let day_of = |at: f64| match () {
            _ if at >= today => t!("audit.today").into_owned(),
            _ if at >= today - DAY_MS => t!("audit.yesterday").into_owned(),
            _ => format::date(at, format::lang()),
        };
        let mut days: Vec<(String, Vec<Value>)> = Vec::new();
        for e in entries {
            let day = day_of(e["at"].as_f64().unwrap_or(0.));
            match days.last_mut() {
                Some((d, list)) if *d == day => list.push(e),
                _ => days.push((day, vec![e])),
            }
        }
        let blocks: Vec<AnyElement> = days
            .into_iter()
            .map(|(day, list_)| {
                let rows: Vec<AnyElement> = list_.iter().map(|e| self.audit_row(e, p, window, cx)).collect();
                list(day, rows, space::X3 + 24. + space::X3, p).into_any_element()
            })
            .collect();
        let (total, size, page) = (
            data["total"].as_i64().unwrap_or(0),
            data["pageSize"].as_i64().unwrap_or(50).max(1),
            data["page"].as_i64().unwrap_or(0),
        );
        let shown = data["entries"].as_array().map_or(0, Vec::len) as i64;
        let pages = ((total + size - 1) / size).max(1);
        let pager = (total > size).then(|| {
            div()
                .flex()
                .items_center()
                .justify_between()
                .child(
                    div().type_size(Step::Body).text_color(p.text_muted).child(
                        t!(
                            "audit.range",
                            first = page * size + 1,
                            last = page * size + shown,
                            total = total
                        )
                        .into_owned(),
                    ),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1))
                        .child(
                            Button::new("audit-newer", t!("audit.newer").into_owned())
                                .icon(IconName::ChevronLeft)
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .disabled(page == 0)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.audit.number = (this.audit.number - 1).max(0);
                                    this.load_audit(cx);
                                })),
                        )
                        .child(
                            div()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(t!("audit.pageOf", page = page + 1, pages = pages).into_owned()),
                        )
                        .child(
                            Button::new("audit-older", t!("audit.older").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .disabled(page + 1 >= pages)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.audit.number += 1;
                                    this.load_audit(cx);
                                })),
                        ),
                )
        });
        let empty = blocks.is_empty().then(|| {
            list(
                String::new(),
                vec![note(
                    if filtered {
                        t!("audit.noMatch")
                    } else {
                        t!("audit.empty")
                    }
                    .into_owned(),
                    p,
                )],
                space::X3,
                p,
            )
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .child(filters)
            .children(empty)
            .children(blocks)
            .children(pager)
            .into_any_element()
    }

    /// One change: what happened (the fields of an update inline), who and when; Details opens all of it.
    fn audit_row(&self, e: &Value, p: &Palette, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let id = e["id"].as_str().unwrap_or("").to_string();
        let open = self.audit.open.contains(&id);
        let (glyph, fg, bg) = look(e, p);
        let action = e["action"].as_str().unwrap_or("");
        let name = e["target"]["name"].as_str().unwrap_or("").to_string();
        let sentence = if ACTIONS.contains(&action) {
            t!(format!("audit.actions.{}", action.replacen('.', "_", 1)), name = name).into_owned()
        } else {
            action.to_string()
        };
        let field_name = |f: &str| {
            if FIELDS.contains(&f) {
                t!(format!("audit.fields.{f}")).into_owned()
            } else {
                f.to_string()
            }
        };
        let shown = |v: &Value| match v.as_str() {
            None | Some("") => "—".to_string(),
            Some(s) => s.to_string(),
        };
        let changes: Vec<Value> = e["changes"].as_array().cloned().unwrap_or_default();
        let inline = !changes.is_empty() && (action.ends_with("updated") || action.ends_with("renamed"));
        let store = self.store.read(cx);
        let who = match e["actor"]["type"].as_str() {
            Some("user") => t!("audit.byYou").into_owned(),
            Some("agent") => {
                let name = store
                    .agents
                    .iter()
                    .find(|a| Some(a.id.as_str()) == e["actor"]["id"].as_str())
                    .map_or_else(|| t!("audit.removedAgent").into_owned(), |a| a.name.clone());
                t!("audit.by", name = name).into_owned()
            }
            _ => t!("audit.by", name = t!("app.name")).into_owned(),
        };
        let at = e["at"].as_f64().unwrap_or(0.);
        let toggle = id.clone();
        div()
            .flex()
            .items_start()
            .gap(px(space::X3))
            .px(px(space::X3))
            .py(px(space::X3))
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .size(px(24.))
                    .rounded(px(crate::theme::tokens::RADIUS_TAG))
                    .bg(bg)
                    .child(icon(glyph, 13.).text_color(fg)),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X1))
                    .child(div().text_color(p.text_secondary).child(sentence))
                    .when(inline, |d| {
                        d.children(changes.iter().map(|c| {
                            div()
                                .flex()
                                .flex_wrap()
                                .items_center()
                                .gap_x(px(space::X1_5))
                                .type_size(Step::Body)
                                .child(
                                    div()
                                        .text_color(p.text_muted)
                                        .child(format!("{}:", field_name(c["field"].as_str().unwrap_or("")))),
                                )
                                .child(
                                    div()
                                        .max_w(px(240.))
                                        .truncate()
                                        .text_color(p.text_muted)
                                        .line_through()
                                        .child(shown(&c["before"])),
                                )
                                .child(icon(IconName::ArrowRight, 12.).text_color(p.text_muted))
                                .child(
                                    div()
                                        .max_w(px(240.))
                                        .truncate()
                                        .font_weight(FontWeight::MEDIUM)
                                        .child(shown(&c["after"])),
                                )
                        }))
                    })
                    .when_some(e["reason"].as_str(), |d, r| {
                        d.child(
                            div()
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .child(r.to_string()),
                        )
                    })
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(who)
                            .child(
                                Button::new(
                                    SharedString::from(format!("audit-details-{id}")),
                                    t!("audit.details").into_owned(),
                                )
                                .icon(if open {
                                    IconName::ChevronUp
                                } else {
                                    IconName::ChevronDown
                                })
                                .variant(Variant::Ghost)
                                .size(Size::Xs)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    if !this.audit.open.remove(&toggle) {
                                        this.audit.open.insert(toggle.clone());
                                    }
                                    cx.notify();
                                })),
                            ),
                    )
                    .child({
                        let detail = |label: String, value: String| {
                            div()
                                .flex()
                                .gap(px(space::X4))
                                .child(div().w(px(112.)).flex_none().text_color(p.text_muted).child(label))
                                .child(div().flex_1().min_w_0().text_color(p.text_secondary).child(value))
                        };
                        let details = div()
                            .pt(px(space::X1))
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .gap(px(space::X2))
                                    .p(px(space::X3))
                                    .rounded(px(theme::tokens::RADIUS_CONTROL))
                                    .bg(p.bg_control)
                                    .type_size(Step::Body)
                                    .children(changes.iter().map(|c| {
                                        let before = shown(&c["before"]);
                                        let value = if before == "—" {
                                            shown(&c["after"])
                                        } else {
                                            format!("{before} → {}", shown(&c["after"]))
                                        };
                                        detail(field_name(c["field"].as_str().unwrap_or("")), value)
                                    }))
                                    .when_some(e["reason"].as_str(), |d, r| {
                                        d.child(detail(t!("audit.reason").into_owned(), r.to_string()))
                                    })
                                    .child(detail(
                                        t!("audit.outcome").into_owned(),
                                        t!(format!("audit.outcomes.{}", e["outcome"].as_str().unwrap_or("success")))
                                            .into_owned(),
                                    ))
                                    .child(detail(
                                        t!("audit.target").into_owned(),
                                        format!(
                                            "{} · {}",
                                            e["target"]["type"].as_str().unwrap_or(""),
                                            e["target"]["id"].as_str().unwrap_or("")
                                        ),
                                    ))
                                    .child(detail(
                                        t!("audit.when").into_owned(),
                                        format::time(at, format::now_ms(), format::lang()),
                                    )),
                            )
                            .into_any_element();
                        // Opens and closes in place: the height springs, the details fade with it.
                        let key = format!("audit-{id}");
                        let height = self.audit.collapse.height(&key, open, window, cx);
                        let view = cx.entity().downgrade();
                        self.audit.collapse.wrap(&key, height, vec![details], move |cx| {
                            let _ = view.update(cx, |_, cx| cx.notify());
                        })
                    }),
            )
            .child(
                div()
                    .flex_none()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(format::clock(at, format::lang())),
            )
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use jiff::civil::date;

    use super::{DAY_MS, day_start, span};

    #[test]
    fn a_span_of_days_starts_at_the_first_day_and_ends_with_the_last() {
        let (a, b) = (date(2026, 11, 16), date(2026, 11, 18));
        let first = day_start(a).expect("a day");
        assert_eq!(span(Some((a, a))), (Some(first), Some(first + DAY_MS as i64)));
        assert_eq!(span(Some((a, b))).1, day_start(b).map(|at| at + DAY_MS as i64));
        assert_eq!(span(None), (None, None), "any day: no bounds");
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use crate::screens::settings::{Section, harness};

    #[gpui_kit::test]
    async fn clear_filters_shows_only_while_something_is_filtered(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Audit);
        open.edit(cx, |s, _| {
            s.audit.page = Some(crate::state::remote::Remote::Ready(json!({
                "entries": [], "total": 0, "page": 0, "pageSize": 50
            })));
        });
        assert!(
            !open.shows(cx, "audit-clear-filters"),
            "nothing filtered: nothing to clear"
        );
        open.edit(cx, |s, _| s.audit.kind = "tools".to_string());
        assert!(
            open.shows(cx, "audit-clear-filters"),
            "a kind filter can be cleared at once"
        );
        open.click(cx, "audit-clear-filters");
        assert!(!open.shows(cx, "audit-clear-filters"), "cleared: back to every change");
    }

    /// The days are one range field, up to today: a future day picks nothing, and a span applied filters the log.
    #[gpui_kit::test]
    async fn the_days_are_a_range_up_to_today(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Audit);
        open.edit(cx, |s, _| {
            s.audit.page = Some(crate::state::remote::Remote::Ready(json!({
                "entries": [], "total": 0, "page": 0, "pageSize": 50
            })));
        });
        open.click(cx, "audit-days-trigger");
        let today = zorel_model::calendar::today(crate::format::now_ms());
        let tomorrow = today.tomorrow().expect("a day");
        // The grid has the keys: tomorrow is one step right, and Enter there picks nothing.
        open.press(cx, "right");
        open.press(cx, "enter");
        open.press(cx, "enter");
        assert_eq!(
            open.disabled(cx, "audit-days-apply"),
            Some(true),
            "no future day was taken, so there is no span to apply"
        );
        assert!(
            open.shows(
                cx,
                &format!("audit-days-grid-day-{}", zorel_model::calendar::key(tomorrow))
            ),
            "tomorrow is drawn, muted"
        );
        open.click(cx, "audit-days-preset-today");
        open.click(cx, "audit-days-apply");
        open.edit(cx, |s, _| {
            assert_eq!(s.audit.days, Some((today, today)), "the span applied is held")
        });
        assert!(open.shows(cx, "audit-clear-filters"), "a span of days is a filter");
    }
}
