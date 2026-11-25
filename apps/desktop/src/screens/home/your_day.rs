// Your day (the web app's src/features/your-day.tsx, spec 012): the time zone, when the day starts (learned from the person's
// activity, or set by hand) and quiet hours, which hold pings for the morning brief. The engine holds the profile: this
// view reads it, sends one change at a time (zorel_model::home::your_day builds each body) and says when a save failed.
// Settings › General shows it (`YourDay::new(store, Some(profile))` there), drawn as that page's group: settings::group_with and
// its standard rows.
use std::rc::Rc;

use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::home::your_day::{Change, parse_hm, save_body, zone_facts, zones};
use zorel_wire::types::{QuietHours, TimeProfile};

use crate::{
    format,
    net::types::Preferences,
    screens::settings,
    state::store::{Method, Store},
    theme,
    ui::{
        field,
        segmented::{OnPick, Segmented},
        select::{self, Mark, Select, SelectOption},
        space, switch,
        type_scale::{Step, TypeStep},
    },
};

/// The quiet hours the view starts from when none are set (the web's defaults).
const QUIET_FROM: &str = "21:00";
const QUIET_TO: &str = "07:00";

/// The three time fields.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Field {
    Start,
    From,
    To,
}

/// The time fields, made once the profile is read: what the person typed stays in them.
struct Times {
    start: Entity<InputState>,
    from: Entity<InputState>,
    to: Entity<InputState>,
    _subscriptions: Vec<Subscription>,
}

pub struct YourDay {
    store: Entity<Store>,
    /// The profile the engine holds; None until the first read.
    profile: Option<TimeProfile>,
    /// The zones to offer, built when the profile arrives (not on every frame).
    zones: Vec<SelectOption>,
    times: Option<Times>,
    /// The last save failed: its reason, until the next change.
    error: Option<String>,
}

impl YourDay {
    pub fn new(store: Entity<Store>, profile: Option<&TimeProfile>) -> Self {
        let mut this = Self {
            store,
            profile: None,
            zones: Vec::new(),
            times: None,
            error: None,
        };
        if let Some(profile) = profile {
            this.set_profile(profile.clone());
        }
        this
    }

    /// The time-zone select, drawn by Settings › General in its language group: the same control and save path as the card.
    pub(crate) fn zone_select(&self, cx: &mut Context<Self>) -> Option<Select> {
        let profile = self.profile.as_ref()?;
        let view = cx.entity().downgrade();
        let on_zone: select::OnPick = Rc::new(move |zone, _, cx| {
            let zone = zone.to_string();
            let _ = view.update(cx, |this, cx| this.save(Change::Zone(&zone), cx));
        });
        Some(
            Select::new(
                "day-zone",
                t!("day.zone").into_owned(),
                self.zones.clone(),
                profile.time_zone.clone(),
                on_zone,
            )
            .search(t!("day.zoneSearch").into_owned())
            .filled(),
        )
    }

    pub(crate) fn set_profile(&mut self, profile: TimeProfile) {
        // Each zone by its city, with its full name under it and its offset now on the right; found by its region and
        // offset too ("america", "utc-03").
        let now = jiff::Timestamp::now();
        self.zones = zones(&profile.time_zone)
            .into_iter()
            .map(|zone| {
                let facts = zone_facts(&zone, now);
                SelectOption {
                    label: facts.city.into(),
                    detail: Some(zone.replace('_', " ").into()),
                    side: Some(facts.offset.clone().into()),
                    keys: vec![facts.region, facts.offset, zone.clone()],
                    id: zone,
                    mark: Mark::None,
                    ..Default::default()
                }
            })
            .collect();
        self.profile = Some(profile);
    }

    /// Saves one change (PUT /api/preferences/time, the whole profile with that field changed). The engine's answer
    /// is the new profile; a failed save keeps the old one and says so.
    fn save(&mut self, change: Change, cx: &mut Context<Self>) {
        let Some(profile) = self.profile.as_ref() else { return };
        let Ok(body) = serde_json::to_value(save_body(profile, change)) else {
            return;
        };
        self.error = None;
        let saving = self
            .store
            .update(cx, |s, cx| s.write(Method::Put, "/api/preferences/time", body, cx));
        cx.spawn(async move |this, cx| {
            let answer = saving.await;
            let _ = this.update(cx, |this, cx| {
                match answer.and_then(|v| serde_json::from_value::<Preferences>(v).ok()) {
                    Some(prefs) => this.set_profile(prefs.time_profile),
                    None => this.error = Some(t!("day.saveFailed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    /// A time field was left or Enter was pressed: a time of day is saved (as the web does); anything else waits.
    fn commit(&mut self, field: Field, cx: &mut Context<Self>) {
        let Some(profile) = self.profile.clone() else { return };
        let Some(times) = self.times.as_ref() else { return };
        let (start, from, to) = (times.start.clone(), times.from.clone(), times.to.clone());
        let value = |e: &Entity<InputState>| e.read(cx).value().trim().to_string();
        let change = match field {
            Field::Start => parse_hm(&value(&start)).map(|m| Change::DayStart(Some(m))),
            Field::From | Field::To => {
                let (from_text, to_text) = (value(&from), value(&to));
                // The other end is what the profile holds, when it holds quiet hours (as the web).
                let (from_text, to_text) = match (field, profile.quiet_hours.as_ref()) {
                    (Field::From, quiet) => (from_text, quiet.map_or(to_text, |q| q.to.clone())),
                    (_, quiet) => (quiet.map_or(from_text, |q| q.from.clone()), to_text),
                };
                let valid = parse_hm(&from_text).is_some() && parse_hm(&to_text).is_some();
                valid.then_some(Change::Quiet(Some(QuietHours {
                    from: from_text,
                    to: to_text,
                })))
            }
        };
        if let Some(change) = change {
            self.save(change, cx);
        }
    }

    /// The three fields, holding the profile's values now.
    fn new_times(&self, profile: &TimeProfile, window: &mut Window, cx: &mut Context<Self>) -> Times {
        let hm = |m: f64| format::hm(m as u32);
        let quiet = profile.quiet_hours.clone();
        let field = |text: String, which: Field, window: &mut Window, cx: &mut Context<Self>| {
            let input = cx.new(|cx| InputState::new(window, cx).default_value(text));
            let subscription = cx.subscribe_in(&input, window, move |this, _, event: &InputEvent, _, cx| {
                if matches!(event, InputEvent::Blur | InputEvent::PressEnter { .. }) {
                    this.commit(which, cx);
                }
            });
            (input, subscription)
        };
        let (start, s_start) = field(hm(profile.day_start_minutes), Field::Start, window, cx);
        let (from, s_from) = field(
            quiet.as_ref().map_or(QUIET_FROM.to_string(), |q| q.from.clone()),
            Field::From,
            window,
            cx,
        );
        let (to, s_to) = field(
            quiet.as_ref().map_or(QUIET_TO.to_string(), |q| q.to.clone()),
            Field::To,
            window,
            cx,
        );
        Times {
            start,
            from,
            to,
            _subscriptions: vec![s_start, s_from, s_to],
        }
    }

    /// The quiet hours as the two fields hold them now (what a switch on starts from).
    fn quiet_now(&self, cx: &App) -> QuietHours {
        let read = |e: &Entity<InputState>| e.read(cx).value().trim().to_string();
        match self.times.as_ref() {
            Some(times) => {
                let (from, to) = (read(&times.from), read(&times.to));
                let valid = parse_hm(&from).is_some() && parse_hm(&to).is_some();
                if valid {
                    QuietHours { from, to }
                } else {
                    QuietHours {
                        from: QUIET_FROM.into(),
                        to: QUIET_TO.into(),
                    }
                }
            }
            None => QuietHours {
                from: QUIET_FROM.into(),
                to: QUIET_TO.into(),
            },
        }
    }
}

impl Render for YourDay {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl YourDay {
    // The render body, behind Subsecond's reload point (crate::hot). It draws as a Settings group (DESIGN.md › Pages):
    // the title with what it is for under it, then one card of three standard setting rows.
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(profile) = self.profile.clone() else {
            return div().into_any_element();
        };
        if self.times.is_none() {
            self.times = Some(self.new_times(&profile, window, cx));
        }
        let Some(times) = self.times.as_ref() else {
            return div().into_any_element();
        };
        let (start, from, to) = (times.start.clone(), times.from.clone(), times.to.clone());
        let view = cx.entity().downgrade();
        let time =
            |input: &Entity<InputState>| field::frame_sm(Input::new(input).appearance(false), p).w(px(space::X14));

        // The day start: learned, or fixed by hand (its time field on the row's action line).
        let learned = profile.day_start_set.is_none();
        let by_hand = profile.day_start_minutes as u32;
        let on_mode: OnPick = Rc::new({
            let view = view.clone();
            move |i, _, cx| {
                let start = (i == 1).then_some(by_hand);
                let _ = view.update(cx, |this, cx| this.save(Change::DayStart(start), cx));
            }
        });
        let mode = Segmented::new(
            "day-start-mode",
            t!("day.start").into_owned(),
            vec![t!("day.auto").into_owned().into(), t!("day.fixed").into_owned().into()],
            usize::from(!learned),
            on_mode,
        );
        // Learned: how many days it came from; before the first day, the usual start so far.
        let usual = format::hm(profile.day_start_minutes as u32);
        let start_hint = if !learned {
            t!("day.fixedHint").into_owned()
        } else if profile.learned > 0. {
            let key = if profile.learned == 1. {
                "day.learned.one"
            } else {
                "day.learned.other"
            };
            t!(key, count = profile.learned as i64, time = usual).into_owned()
        } else {
            t!("day.notLearned", time = usual).into_owned()
        };
        let start_actions = if learned {
            Vec::new()
        } else {
            vec![time(&start).into_any_element()]
        };

        // Quiet hours: the switch alone on the right; its two ends on the action line while they are on.
        let quiet_on = profile.quiet_hours.is_some();
        let on_quiet: crate::ui::switch::OnToggle = Rc::new({
            let view = view.clone();
            move |on, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    let change = if on {
                        Change::Quiet(Some(this.quiet_now(cx)))
                    } else {
                        Change::Quiet(None)
                    };
                    this.save(change, cx);
                });
            }
        });
        let quiet = switch::bare(
            "day-quiet",
            t!("day.quiet").into_owned(),
            quiet_on,
            on_quiet,
            window,
            cx,
        );
        let end = |label: String, input: &Entity<InputState>| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(div().type_size(Step::Body).text_color(p.text_muted).child(label))
                .child(time(input))
                .into_any_element()
        };
        let quiet_actions = if quiet_on {
            vec![
                end(t!("day.from").into_owned(), &from),
                end(t!("day.to").into_owned(), &to),
            ]
        } else {
            Vec::new()
        };

        let rows = vec![
            settings::row_actions(
                t!("day.start").into_owned(),
                start_hint,
                mode.into_any_element(),
                start_actions,
                p,
            ),
            settings::row_actions(
                t!("day.quiet").into_owned(),
                t!("day.quietHint").into_owned(),
                quiet,
                quiet_actions,
                p,
            ),
        ];
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(settings::group_with(
                t!("day.title").into_owned(),
                Some(t!("day.hint").into_owned()),
                None,
                rows,
                p,
            ))
            .when_some(self.error.clone(), |d, e| {
                d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{AppContext as _, TestAppContext, test::TestWindowExt as _};

    use super::TimeProfile;
    use crate::{
        format,
        screens::home::{Home, harness},
    };

    fn profile() -> TimeProfile {
        harness::wire(serde_json::json!({
            "timeZone": "Europe/Lisbon", "quietHours": null, "dayStartMinutes": 540.0, "dayStartSet": null,
            "learned": 0.0
        }))
    }

    /// Your day draws once the engine's profile has come: before that, nothing (never a zone it doesn't have).
    #[gpui_kit::test]
    async fn your_day_draws_the_profile_once_it_is_read(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let (window, view) = cx.update(|cx| {
            let for_view = store.clone();
            let (window, view) = gpui_kit::open_window(harness::options(), cx, move |_, cx| {
                cx.new(|_| super::YourDay::new(for_view, None))
            })
            .expect("the window opens");
            (window.downcast::<gpui_kit::base::Root>().expect("the root"), view)
        });
        // The time zone is drawn by Settings › General (its language group), so the card's test is the zone select
        // the page asks for: none until the profile is read, then there.
        assert!(view.update(cx, |v, cx| v.zone_select(cx).is_none()));
        view.update(cx, |v, cx| {
            v.set_profile(profile());
            cx.notify();
        });
        assert!(view.update(cx, |v, cx| v.zone_select(cx).is_some()));
    }

    /// The person is pinged on the first focus and not again for ten minutes (the engine learns the day from it).
    #[gpui_kit::test]
    async fn the_activity_ping_waits_ten_minutes_between_pings(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let home = cx.update(|cx| {
            let for_view = store.clone();
            gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Home::new(for_view, window, cx))
            })
            .expect("the window opens")
            .1
        });
        home.update(cx, |h, cx| h.ping_activity(cx));
        let at = format::now_ms();
        assert!(
            !home.read_with(cx, |h, _| h.activity.due(at)),
            "the first ping was sent"
        );
        home.update(cx, |h, cx| h.ping_activity(cx));
        assert!(
            !home.read_with(cx, |h, _| h.activity.due(at)),
            "a second one within ten minutes is not"
        );
        assert!(home.read_with(cx, |h, _| h.activity.due(at + zorel_model::home::activity::EVERY_MS)));
    }
}
