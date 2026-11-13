// Routines › New routine: the agent that runs it, a name, what to do, and when (weekly at a time, when the day
// starts, or by hand); from an empty slot on the week, that day and time come filled in.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{
    base::input::{Textarea, TextareaState},
    component::{
        WindowExt as _,
        input::{Input, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::Routines;
use crate::{
    format,
    state::store::Method,
    theme,
    ui::{
        button::{Button, Variant},
        segmented::Segmented,
        select::{self, Select, SelectOption},
        space,
    },
};

impl Routines {
    /// New routine: the agent that runs it, its name, what to do, and when; `slot` (a weekday as cron counts it and
    /// minutes after midnight) from an empty slot on the week.
    pub fn new_dialog(page: &Entity<Self>, slot: Option<(u32, u32)>, window: &mut Window, cx: &mut App) {
        let (store, owner) = (page.read(cx).store.clone(), page.downgrade());
        let agents: Vec<(String, String, usize)> = {
            let s = store.read(cx);
            s.agents
                .iter()
                .filter(|a| a.archived_at.is_none() && a.builtin.is_none())
                .map(|a| (a.id.clone(), a.name.clone(), s.tone(Some(&a.id))))
                .collect()
        };
        let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("routines.namePlaceholder").into_owned()));
        let prompt = cx.new(|cx| {
            let mut t = TextareaState::new(window, cx).placeholder(t!("flows.missing.prompt").into_owned());
            t.set_auto_grow(3, 10, cx);
            t
        });
        let mut first = Form {
            agent: agents.first().map(|a| a.0.clone()).unwrap_or_default(),
            ..Form::default()
        };
        if let Some((day, minutes)) = slot {
            first.one = Some(day);
            first.days = 2;
            first.time = format!("{:02}:{:02}", minutes / 60, minutes % 60);
        }
        let form = Rc::new(RefCell::new(first));
        let error: Rc<RefCell<Option<String>>> = Rc::default();
        let focus = std::cell::Cell::new(true);
        window.open_dialog(cx, move |dialog, window, cx| {
            if focus.replace(false) {
                name.focus_handle(cx).focus(window, cx);
            }
            let p = theme::palette(window);
            let framed = |el: AnyElement| {
                div()
                    .px(px(space::X2_5))
                    .py(px(space::X1_5))
                    .rounded(px(theme::tokens::RADIUS_CONTROL))
                    .border_1()
                    .border_color(p.border_strong)
                    .bg(p.bg_field)
                    .child(el)
                    .into_any_element()
            };
            let f = form.borrow().clone();
            let set = |form: &Rc<RefCell<Form>>, edit: fn(&mut Form, &str)| -> select::OnPick {
                let form = form.clone();
                Rc::new(move |v, window, _| {
                    edit(&mut form.borrow_mut(), v);
                    window.refresh();
                })
            };
            let agent = Select::new(
                "routine-agent",
                t!("routines.agent").into_owned(),
                agents
                    .iter()
                    .map(|(id, name, tone)| SelectOption {
                        id: id.clone(),
                        label: name.clone().into(),
                        mark: select::Mark::Face(*tone),
                    })
                    .collect(),
                f.agent.clone(),
                set(&form, |f, v| f.agent = v.to_string()),
            )
            .filled();
            let pick_when = form.clone();
            let when = Segmented::new(
                "routine-when",
                t!("newRoutine.starts").into_owned(),
                WHEN.iter()
                    .map(|(_, key)| SharedString::from(t!(*key).into_owned()))
                    .collect(),
                f.when,
                Rc::new(move |i, window, _| {
                    pick_when.borrow_mut().when = i;
                    window.refresh();
                }),
            );
            let pick_days = form.clone();
            let days = Segmented::new(
                "routine-days",
                t!("newRoutine.days").into_owned(),
                [
                    Some(t!("newRoutine.weekdays").into_owned()),
                    Some(t!("newRoutine.everyDay").into_owned()),
                    f.one.map(format::weekday_name),
                ]
                .into_iter()
                .flatten()
                .map(SharedString::from)
                .collect(),
                f.days,
                Rc::new(move |i, window, _| {
                    pick_days.borrow_mut().days = i;
                    window.refresh();
                }),
            );
            let time = Select::new(
                "routine-time",
                t!("flows.panel.time").into_owned(),
                (0..48)
                    .map(|half| {
                        let hm = format!("{:02}:{:02}", half / 2, (half % 2) * 30);
                        SelectOption {
                            id: hm.clone(),
                            label: hm.into(),
                            mark: select::Mark::None,
                        }
                    })
                    .collect(),
                f.time.clone(),
                set(&form, |f, v| f.time = v.to_string()),
            )
            .filled();
            let summary = f.summary();
            let body = div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(crate::ui::drawer::field(
                    t!("routines.agent").into_owned(),
                    None,
                    agent.into_any_element(),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    t!("routines.name").into_owned(),
                    None,
                    framed(Input::new(&name).appearance(false).into_any_element()),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    t!("flows.panel.prompt").into_owned(),
                    None,
                    framed(Textarea::new(&prompt).into_any_element()),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    t!("newRoutine.starts").into_owned(),
                    None,
                    div()
                        .flex()
                        .flex_col()
                        .gap(px(space::X3))
                        .child(div().flex().child(when))
                        .when(WHEN[f.when].0 == "weekly", |d| {
                            d.child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap(px(space::X3))
                                    .child(days)
                                    .child(div().w(px(120.)).child(time)),
                            )
                        })
                        .child(div().text_sm().text_color(p.text_muted).child(summary))
                        .into_any_element(),
                    window,
                ))
                .when_some(error.borrow().clone(), |d, e| {
                    d.child(div().text_sm().text_color(p.danger).child(e))
                });
            let ready = !f.agent.is_empty()
                && !name.read(cx).value().trim().is_empty()
                && !prompt.read(cx).value().trim().is_empty();
            let (store, name, prompt, form, error, owner) = (
                store.clone(),
                name.clone(),
                prompt.clone(),
                form.clone(),
                error.clone(),
                owner.clone(),
            );
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Lg,
                crate::ui::dialog::Sheet {
                    title: t!("routines.new").into_owned(),
                    description: None,
                    body: Some(body.into_any_element()),
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("create", t!("routines.create").into_owned())
                            .variant(Variant::Primary)
                            .disabled(!ready)
                            .on_click(move |_, window, cx| {
                                let f = form.borrow().clone();
                                let mut body = json!({
                                    "agentId": f.agent,
                                    "name": name.read(cx).value().trim(),
                                    "prompt": prompt.read(cx).value().trim(),
                                    "cron": f.cron(),
                                    "webhook": false,
                                });
                                if WHEN[f.when].0 == "dayStart" {
                                    body["onDayStart"] = Value::Bool(true);
                                }
                                let made = store
                                    .update(cx, |s, cx| s.write(Method::Post, "/api/routines".to_string(), body, cx));
                                let (error, owner) = (error.clone(), owner.clone());
                                window
                                    .spawn(cx, async move |cx| {
                                        let made = made.await;
                                        let ok = made.is_some();
                                        let _ = cx.update(|window, cx| {
                                            if ok {
                                                window.close_dialog(cx);
                                                // Made: on to its steps, where it can grow past one instruction.
                                                let id = made
                                                    .as_ref()
                                                    .and_then(|v| v["id"].as_str())
                                                    .unwrap_or_default()
                                                    .to_string();
                                                if !id.is_empty() {
                                                    let _ = owner.update(cx, |_, cx| {
                                                        cx.emit(super::RoutinesEvent::Navigate(
                                                            crate::route::Route::RoutineFlow { id },
                                                        ))
                                                    });
                                                }
                                            } else {
                                                *error.borrow_mut() = Some(t!("routines.createFailed").into_owned());
                                                window.refresh();
                                            }
                                        });
                                    })
                                    .detach();
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }
}

/// How a new routine starts, in the dialog's order: its kind and its label.
const WHEN: [(&str, &str); 3] = [
    ("weekly", "newRoutine.repeats.weekly"),
    ("dayStart", "newRoutine.repeats.dayStart"),
    ("hand", "newRoutine.start.hand"),
];

#[derive(Clone)]
pub(super) struct Form {
    pub(super) agent: String,
    pub(super) when: usize,
    /// Mon–Fri (0), every day (1), or the one day a slot on the week gave (2).
    pub(super) days: usize,
    pub(super) one: Option<u32>,
    pub(super) time: String,
}

impl Default for Form {
    fn default() -> Self {
        Self {
            agent: String::new(),
            when: 0,
            days: 0,
            one: None,
            time: "09:00".into(),
        }
    }
}

impl Form {
    /// Weekly as cron (minute hour * * days; cron counts Sunday as 0); none for day start or by hand.
    pub(super) fn cron(&self) -> Option<String> {
        if WHEN[self.when].0 != "weekly" {
            return None;
        }
        let (h, m) = self.time.split_once(':').unwrap_or(("9", "0"));
        let days = match (self.days, self.one) {
            (1, _) => "*".to_string(),
            (2, Some(day)) => day.to_string(),
            _ => "1,2,3,4,5".to_string(),
        };
        Some(format!(
            "{} {} * * {days}",
            m.parse::<u32>().unwrap_or(0),
            h.parse::<u32>().unwrap_or(9)
        ))
    }

    fn summary(&self) -> String {
        match WHEN[self.when].0 {
            "weekly" => t!(
                "newRoutine.summary.weekly",
                days = match (self.days, self.one) {
                    (1, _) => t!("newRoutine.everyDayLower").into_owned(),
                    (2, Some(day)) => format::weekday_name(day),
                    _ => t!("newRoutine.weekdaysLower").into_owned(),
                },
                time = self.time
            )
            .into_owned(),
            "dayStart" => t!("newRoutine.summary.dayStart").into_owned(),
            _ => t!("newRoutine.summary.hand").into_owned(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Form;

    #[test]
    fn weekly_makes_cron_and_the_others_none() {
        let mut f = Form::default();
        assert_eq!(f.cron().as_deref(), Some("0 9 * * 1,2,3,4,5"));
        f.days = 1;
        f.time = "18:30".into();
        assert_eq!(f.cron().as_deref(), Some("30 18 * * *"));
        (f.days, f.one) = (2, Some(0));
        assert_eq!(f.cron().as_deref(), Some("30 18 * * 0"));
        f.when = 1;
        assert_eq!(f.cron(), None);
    }
}
