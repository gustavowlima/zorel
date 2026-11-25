// Agenda's modals: a meeting's detail, Nova reunião / Editar (one form), and "Conecte sua agenda" for a person with no
// calendar account. A save the calendar refuses keeps its modal open with the calendar's own words.
use std::{cell::RefCell, rc::Rc};

use gpui_kit::{
    assets::IconName,
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use jiff::civil::Date;
use rust_i18n::t;
use serde_json::{Value, json};
use zorel_model::{
    agenda::{self, Until},
    calendar,
};

use super::Agenda;
use crate::{
    format,
    net::{http::HttpError, types::AgendaItem},
    runtime,
    theme::{self, tokens},
    ui::{
        button::{Button, Size, Variant},
        calendar::{DatePicker, OnDay},
        dialog, field,
        icon::{self, icon},
        select::{self, Select, SelectOption},
        space,
        type_scale::{Step, TypeStep},
    },
};

// ---- Detail ----------------------------------------------------------------------------------------------------

/// A meeting's detail: when, where the call is, who is in it and what they answered, Editar and Entrar na chamada.
pub fn detail(view: &Entity<Agenda>, item: AgendaItem, window: &mut Window, cx: &mut App) {
    let (account, email) = {
        let a = view.read(cx).account();
        (a.as_ref().map(|a| a.0.clone()), a.and_then(|a| a.1))
    };
    let view = view.clone();
    window.open_dialog(cx, move |dialog, window, _| {
        let p = theme::palette(window);
        let now = format::now_ms();
        let l = format::lang();
        let mut when = format!(
            "{} · {}–{}",
            format::weekday_date(item.start, l),
            format::clock(item.start, l),
            format::clock(item.end, l)
        );
        if let Until::In(ms) = agenda::until(&item, now) {
            let time = format::duration((ms / 60_000.).ceil() * 60_000., l);
            when = format!("{when} · {}", t!("agenda.starts", time = time));
        }
        let edit = {
            let (view, item) = (view.clone(), item.clone());
            move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
                window.close_dialog(cx);
                edit(&view, Some(item.clone()), window, cx)
            }
        };
        let people = (!item.people.is_empty()).then(|| {
            let says: Vec<String> = item
                .people
                .iter()
                .map(|who| {
                    let name = if email.as_deref() == Some(who.email.as_str()) {
                        t!("agenda.you").into_owned()
                    } else {
                        who.name.clone().unwrap_or_else(|| who.email.clone())
                    };
                    match who.answer.as_deref().and_then(agenda::answer_key) {
                        Some(key) => format!("{name}: {}", t!(format!("agenda.answer.{key}"))),
                        None => name,
                    }
                })
                .collect();
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(super::people_stack(&item, p))
                .child(div().min_w_0().text_color(p.text_secondary).child(says.join(", ")))
        });
        let link = item.link.clone();
        dialog::frame(dialog, window, dialog::Width::Lg).child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .text_color(p.text)
                .child(
                    div()
                        .flex()
                        .items_start()
                        .gap(px(space::X3))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .flex_col()
                                .gap(px(space::X1))
                                .child(div().type_step(Step::Lead).child(item.title.clone()))
                                .child(div().type_step(Step::Body).text_color(p.text_muted).child(when)),
                        )
                        .child(
                            Button::new("meeting-edit", t!("common.edit").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Xs)
                                .on_click(edit),
                        )
                        .child(
                            Button::icon_only("meeting-close", IconName::X, t!("common.close").into_owned())
                                .size(Size::Sm)
                                .on_click(|_, window, cx| window.close_dialog(cx)),
                        ),
                )
                .when_some(link.clone(), |d, link| {
                    d.child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .type_step(Step::Body)
                            .child(icon(IconName::Link, icon::MD).text_color(p.text_muted))
                            .child(div().min_w_0().truncate().child(link)),
                    )
                })
                .children(people)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .pt(px(space::X4))
                        .border_t_1()
                        .border_color(p.border)
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .flex()
                                .items_center()
                                .gap(px(space::X1_5))
                                .type_step(Step::Small)
                                .text_color(p.text_muted)
                                .child(icon(IconName::Calendar, icon::SM))
                                .child(div().truncate().child(
                                    t!("agenda.source", name = account.clone().unwrap_or_default()).into_owned(),
                                )),
                        )
                        .child(
                            Button::new("meeting-done", t!("common.close").into_owned())
                                .variant(Variant::Ghost)
                                .on_click(|_, window, cx| window.close_dialog(cx)),
                        )
                        .when_some(link, |d, link| {
                            d.child(
                                Button::new("meeting-join", t!("agenda.join").into_owned())
                                    .variant(Variant::Primary)
                                    .on_click(move |_, _, cx| cx.open_url(&agenda::link_url(&link))),
                            )
                        }),
                ),
        )
    });
}

// ---- Nova reunião / Editar -------------------------------------------------------------------------------------

struct Form {
    day: Date,
    start: u32,
    end: u32,
    busy: bool,
    problem: Option<String>,
}

/// The form's first values: the meeting's own, or today at the next full hour for an hour.
fn start_form(item: Option<&AgendaItem>, now: f64) -> Form {
    match item {
        Some(m) => {
            let (start, end) = (format::minutes_of(m.start) as u32, format::minutes_of(m.end) as u32);
            // A meeting that ends on another day is cut at the end of its first.
            let same_day = calendar::today(m.start) == calendar::today(m.end);
            Form {
                day: calendar::today(m.start),
                start,
                end: if same_day && end > start {
                    end
                } else {
                    24 * 60 - agenda::STEP
                },
                busy: false,
                problem: None,
            }
        }
        None => {
            let start = ((format::minutes_of(now) as u32 / 60 + 1) * 60).min(23 * 60);
            Form {
                day: calendar::today(now),
                start,
                end: (start + 60).min(24 * 60 - agenda::STEP),
                busy: false,
                problem: None,
            }
        }
    }
}

fn text_input(window: &mut Window, cx: &mut App, value: String) -> Entity<InputState> {
    cx.new(|cx| InputState::new(window, cx).default_value(value))
}

/// Nova reunião (`item` none) or Editar.
pub fn edit(view: &Entity<Agenda>, item: Option<AgendaItem>, window: &mut Window, cx: &mut App) {
    let form = Rc::new(RefCell::new(start_form(item.as_ref(), format::now_ms())));
    let title = text_input(window, cx, item.as_ref().map(|m| m.title.clone()).unwrap_or_default());
    let people = text_input(
        window,
        cx,
        item.as_ref()
            .map(|m| m.people.iter().map(|w| w.email.clone()).collect::<Vec<_>>().join(", "))
            .unwrap_or_default(),
    );
    let link = text_input(
        window,
        cx,
        item.as_ref().and_then(|m| m.link.clone()).unwrap_or_default(),
    );
    let id = item.map(|m| m.id);
    let submit: crate::ui::Action = {
        let (view, form, id) = (view.clone(), form.clone(), id.clone());
        let (title, people, link) = (title.clone(), people.clone(), link.clone());
        Rc::new(move |window, cx| {
            save(
                &view,
                &form,
                id.clone(),
                [&title, &people, &link].map(|i| i.read(cx).value().trim().to_string()),
                window,
                cx,
            )
        })
    };
    {
        let submit = submit.clone();
        window
            .subscribe(&title, cx, move |_, e: &InputEvent, window, cx| {
                if let InputEvent::PressEnter { .. } = e {
                    submit(window, cx)
                }
            })
            .detach();
    }
    let focus = std::cell::Cell::new(true);
    window.open_dialog(cx, move |dialog, window, cx| {
        if focus.replace(false) {
            title.focus_handle(cx).focus(window, cx);
        }
        let p = theme::palette(window);
        let s = form.borrow();
        let labeled = |text: String, control: AnyElement| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(field::label(text, p))
                .child(control)
        };
        let time = |key: &'static str, name: String, current: u32, set: fn(&mut Form, u32)| {
            let form = form.clone();
            let on: select::OnPick = Rc::new(move |v, window, _| {
                if let Ok(minutes) = v.parse() {
                    set(&mut form.borrow_mut(), minutes);
                    window.refresh();
                }
            });
            let options = agenda::time_options(Some(current))
                .into_iter()
                .map(|m| SelectOption {
                    id: m.to_string(),
                    label: format::hm(m).into(),
                    ..Default::default()
                })
                .collect();
            labeled(
                name.clone(),
                Select::new(key, name, options, current.to_string(), on)
                    .shrinks()
                    .into_any_element(),
            )
        };
        let on_day: OnDay = {
            let form = form.clone();
            Rc::new(move |day, window, _| {
                form.borrow_mut().day = day;
                window.refresh();
            })
        };
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(labeled(
                t!("agenda.fieldTitle").into_owned(),
                dialog::field(window, Input::new(&title).appearance(false)).into_any_element(),
            ))
            .child(labeled(
                t!("agenda.fieldDay").into_owned(),
                DatePicker::new(
                    "meeting-day",
                    t!("agenda.fieldDay").into_owned(),
                    Some(s.day),
                    calendar::today(format::now_ms()),
                    on_day,
                )
                .into_any_element(),
            ))
            .child(
                div()
                    .flex()
                    .gap(px(space::X3))
                    .child(div().flex_1().min_w_0().child(time(
                        "meeting-start",
                        t!("agenda.fieldStart").into_owned(),
                        s.start,
                        |f, m| {
                            // The end keeps the meeting's length while the start moves.
                            let length = f.end.saturating_sub(f.start).max(agenda::STEP);
                            f.start = m;
                            f.end = (m + length).min(24 * 60 - agenda::STEP);
                        },
                    )))
                    .child(div().flex_1().min_w_0().child(time(
                        "meeting-end",
                        t!("agenda.fieldEnd").into_owned(),
                        s.end,
                        |f, m| f.end = m,
                    ))),
            )
            .child(labeled(
                t!("agenda.fieldPeople").into_owned(),
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(dialog::field(window, Input::new(&people).appearance(false)))
                    .child(field::hint(t!("agenda.peopleHint").into_owned(), p))
                    .into_any_element(),
            ))
            .child(labeled(
                t!("agenda.fieldLink").into_owned(),
                dialog::field(window, Input::new(&link).appearance(false)).into_any_element(),
            ))
            .when_some(s.problem.clone(), |b, text| {
                b.child(div().type_size(Step::Small).text_color(p.danger).child(text))
            });
        let (busy, editing, submit) = (s.busy, id.is_some(), submit.clone());
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!(if editing { "agenda.editTitle" } else { "agenda.newTitle" }).into_owned(),
                description: None,
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("meeting-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new(
                        "meeting-save",
                        t!(if editing { "common.save" } else { "common.create" }).into_owned(),
                    )
                    .variant(Variant::Primary)
                    .disabled(busy)
                    .on_click(move |_, window, cx| submit(window, cx))
                    .into_any_element(),
                ],
            },
        )
    });
}

/// The body of POST /api/agenda/meetings (new) or PATCH (edit: people and link are sent even when empty, so a cleared
/// field clears).
fn body_of(title: &str, start: f64, end: f64, people: &str, link: &str, editing: bool) -> Value {
    let mut body = json!({ "title": title, "start": start, "end": end });
    let who = agenda::people_of(people);
    if editing || !who.is_empty() {
        body["people"] = json!(who);
    }
    if editing || !link.is_empty() {
        body["link"] = json!(link);
    }
    body
}

/// The words a refused save shows: the calendar's own message, else the general one.
fn refusal(e: &HttpError) -> String {
    e.message().unwrap_or_else(|| t!("agenda.failed").into_owned())
}

fn save(
    view: &Entity<Agenda>,
    form: &Rc<RefCell<Form>>,
    id: Option<String>,
    [title, people, link]: [String; 3],
    window: &mut Window,
    cx: &mut App,
) {
    let (start, end) = {
        let f = form.borrow();
        if f.busy {
            return;
        }
        (agenda::at(f.day, f.start), agenda::at(f.day, f.end))
    };
    let problem = match (title.is_empty(), start, end) {
        (true, _, _) => Some(t!("agenda.noTitle").into_owned()),
        (_, Some(s), Some(e)) if e > s => None,
        _ => Some(t!("agenda.badTime").into_owned()),
    };
    if let Some(text) = problem {
        form.borrow_mut().problem = Some(text);
        return window.refresh();
    }
    let body = body_of(
        &title,
        start.unwrap_or_default(),
        end.unwrap_or_default(),
        &people,
        &link,
        id.is_some(),
    );
    {
        let mut f = form.borrow_mut();
        f.busy = true;
        f.problem = None;
    }
    window.refresh();
    let http = view.read(cx).store.read(cx).http.clone();
    let (view, form) = (view.clone(), form.clone());
    window
        .spawn(cx, async move |cx| {
            let done = runtime::spawn(async move {
                match id {
                    Some(id) => {
                        http.patch::<_, Value>(&format!("/api/agenda/meetings/{id}"), &body)
                            .await
                    }
                    None => http.post::<_, Value>("/api/agenda/meetings", &body).await,
                }
            })
            .await;
            let _ = cx.update(|window, cx| match done {
                Ok(Ok(_)) => {
                    window.close_dialog(cx);
                    view.update(cx, |this, cx| this.load(window, cx));
                }
                other => {
                    let mut f = form.borrow_mut();
                    f.busy = false;
                    f.problem = Some(match other {
                        Ok(Err(e)) => refusal(&e),
                        _ => t!("agenda.failed").into_owned(),
                    });
                    window.refresh();
                }
            });
        })
        .detach();
}

// ---- Sem conta -------------------------------------------------------------------------------------------------

/// "Conecte sua agenda": the calendars that can be connected. Google's Conectar starts Zorel's own Google sign-in
/// in the browser (spec 032); Outlook is not there yet.
pub fn connect(view: &Entity<Agenda>, window: &mut Window, cx: &mut App) {
    let view = view.clone();
    window.open_dialog(cx, move |dialog, window, _| {
        let p = theme::palette(window);
        let row = |id: &'static str, name: String, hint: String, soon: bool| {
            let view = view.clone();
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X3))
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(space::X8))
                        .rounded(px(tokens::RADIUS_ROW))
                        .bg(p.bg_control)
                        .child(icon(IconName::Calendar, icon::MD).text_color(p.text_muted)),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .child(
                            div()
                                .type_size(Step::Body)
                                .font_weight(FontWeight::SEMIBOLD)
                                .child(name),
                        )
                        .child(div().type_size(Step::Small).text_color(p.text_muted).child(hint)),
                )
                .when(soon, |d| {
                    d.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(t!("agenda.soon").into_owned()),
                    )
                })
                .when(!soon, |d| {
                    d.child(
                        Button::new(id, t!("agenda.connect").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(move |_, window, cx| {
                                window.close_dialog(cx);
                                view.update(cx, |this, cx| this.connect_google(window, cx));
                            }),
                    )
                })
        };
        let bar = |w: f32, strong: bool| {
            div()
                .h(px(space::X2))
                .w(px(w))
                .rounded(px(tokens::RADIUS_TAG))
                .bg(if strong { p.accent_soft } else { p.bg_control })
        };
        // A small calendar drawn from the tokens: a card with a head line and a few blocks.
        let picture = div().flex().justify_center().child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .p(px(space::X3))
                .w(px(space::X8 * 4.))
                .rounded(px(tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border_strong)
                .bg(p.bg_surface)
                .child(bar(space::X8 * 2., false))
                .child(
                    div()
                        .flex()
                        .gap(px(space::X2))
                        .child(bar(space::X8, false))
                        .child(bar(space::X8 + space::X4, true)),
                )
                .child(bar(space::X8 * 1.5, false)),
        );
        let body = div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(picture)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .rounded(px(tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .bg(p.bg_surface)
                    .child(row(
                        "connect-google",
                        t!("agenda.google").into_owned(),
                        t!("agenda.googleHint").into_owned(),
                        false,
                    ))
                    .child(div().h(px(tokens::HAIRLINE)).mx(px(space::X3)).bg(p.border))
                    .child(row(
                        "connect-outlook",
                        t!("agenda.outlook").into_owned(),
                        t!("agenda.outlookHint").into_owned(),
                        true,
                    )),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .type_size(Step::Small)
                    .text_color(p.text_muted)
                    .child(icon(IconName::Lock, icon::SM))
                    .child(t!("agenda.onlyYours").into_owned()),
            );
        dialog::sheet(
            dialog,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title: t!("agenda.connectTitle").into_owned(),
                description: Some(t!("agenda.connectLede").into_owned()),
                body: Some(body.into_any_element()),
                actions: vec![
                    Button::new("connect-later", t!("agenda.notNow").into_owned())
                        .variant(Variant::Ghost)
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::body_of;

    #[test]
    fn a_new_meeting_sends_only_what_was_typed_and_an_edit_sends_every_field() {
        assert_eq!(
            body_of("T", 1., 2., "", "", false),
            json!({ "title": "T", "start": 1., "end": 2. })
        );
        assert_eq!(
            body_of("T", 1., 2., "a@x.com, b@x.com", "meet.x/y", false),
            json!({ "title": "T", "start": 1., "end": 2., "people": ["a@x.com", "b@x.com"], "link": "meet.x/y" })
        );
        assert_eq!(
            body_of("T", 1., 2., "", "", true),
            json!({ "title": "T", "start": 1., "end": 2., "people": [], "link": "" }),
            "a cleared field clears"
        );
    }
}
