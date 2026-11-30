// Agenda (spec 031, the Doop frames "Agenda · Semana", "Reunião" and "Sem conta"): the person's own calendar, read from
// their calendar account (GET /api/agenda), with Zorel's routines as a lighter layer. The week (or Hoje) is the
// Routines calendar's grid (ui/week_grid.rs): meetings are blue blocks that open a modal, routine runs are muted
// blocks with the agent's face that open the routine. Above the grid, the next meeting in one strip with arrows and
// Entrar. Add and edit are one modal (dialogs.rs); without an account a modal offers to connect one.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use zorel_model::agenda::{self, DAY_MS, Span, Until};
use zorel_model::prefs::Shown;

use crate::{
    format,
    net::types::{Agenda as AgendaData, AgendaItem, AgendaItemKind},
    route::Route,
    runtime,
    state::{prefs::Prefs, remote::Remote, store::Store},
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        button::{Button, Size, Variant},
        face::{self, AgentFace},
        icon::{self, icon},
        menu::{self, Menu},
        motion, person,
        segmented::{self, Segmented},
        space,
        type_scale::{Step, TypeStep},
        week_grid::{self, HOUR_PX},
    },
};

mod dialogs;
pub(crate) mod google;

/// A routine's block: one short line.
const ROUTINE_PX: f32 = 24.;
/// A meeting's block is its length, but never shorter than this.
const MEETING_MIN_PX: f32 = 24.;
/// A block with this much height says its time on a second line (and a taller one, where the call is).
const TWO_LINES_PX: f32 = 40.;
/// Room above the top hour line for its label when the agenda opens.
const LABEL_ROOM: f32 = 12.;

pub enum AgendaEvent {
    Navigate(Route),
}

impl EventEmitter<AgendaEvent> for Agenda {}

impl crate::app::Screen for Agenda {
    type Event = AgendaEvent;
    fn build(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        Self::new(store, window, cx)
    }
    fn route(AgendaEvent::Navigate(route): &AgendaEvent) -> &Route {
        route
    }
    /// The screen was opened: read the window again.
    fn refresh(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.load(window, cx);
    }
}

pub struct Agenda {
    store: Entity<Store>,
    /// Spans from now (weeks, or days on Hoje).
    offset: i64,
    data: Remote<AgendaData>,
    /// Counts the reads, so a slow answer for a window the person left does not replace the current one.
    seq: u64,
    scroll: ScrollHandle,
    /// The grid was opened on the working hours (once).
    placed: bool,
    /// Which way the last move went (-1 back, 1 forward): the new days slide in from that side.
    slide: f32,
    /// The meeting the strip shows (its id); none: the next one.
    strip: Option<String>,
    /// "Conecte sua agenda" was shown (and answered) in this session: it is not asked again.
    asked_connect: bool,
}

impl Agenda {
    pub fn new(store: Entity<Store>, _: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        Self {
            store,
            offset: 0,
            data: Remote::Loading,
            seq: 0,
            scroll: ScrollHandle::new(),
            placed: false,
            slide: 0.,
            strip: None,
            asked_connect: false,
        }
    }

    fn span(cx: &App) -> Span {
        Prefs::get(cx).agenda_span
    }

    /// Reads the shown days from the engine; with no calendar account the first answer opens "Conecte sua agenda".
    fn load(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let span = Self::span(cx);
        let from = agenda::window_start(span, self.offset, format::now_ms());
        let path = format!(
            "/api/agenda?from={}&to={}",
            from as i64,
            (from + span.days() as f64 * DAY_MS) as i64
        );
        let http = self.store.read(cx).http.clone();
        self.seq += 1;
        let seq = self.seq;
        cx.spawn_in(window, async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<AgendaData>(&path).await }).await;
            let _ = this.update_in(cx, |this, window, cx| {
                if this.seq != seq {
                    return;
                }
                this.data = match got {
                    Ok(Ok(data)) => Remote::Ready(data),
                    _ => Remote::Failed,
                };
                if matches!(&this.data, Remote::Ready(d) if d.account.is_none()) && !this.asked_connect {
                    this.asked_connect = true;
                    dialogs::connect(&cx.entity(), window, cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Spec 032: Zorel's own Google sign-in (google.rs); once connected the agenda reads again.
    pub(crate) fn connect_google(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let view = cx.entity().downgrade();
        google::connect(
            http,
            window,
            cx,
            Rc::new(move |window, cx| {
                let _ = view.update(cx, |this, cx| this.load(window, cx));
            }),
        );
    }

    fn move_by(&mut self, delta: i64, window: &mut Window, cx: &mut Context<Self>) {
        self.slide = delta.signum() as f32;
        self.offset = if delta == 0 { 0 } else { self.offset + delta };
        self.strip = None;
        self.data = Remote::Loading;
        self.load(window, cx);
        cx.notify();
    }

    fn items(&self) -> Vec<AgendaItem> {
        match &self.data {
            Remote::Ready(d) => d.items.clone(),
            _ => Vec::new(),
        }
    }

    /// The calendar account's name and address (none: no account, or not read yet).
    fn account(&self) -> Option<(String, Option<String>, Option<String>)> {
        match &self.data {
            Remote::Ready(d) => d
                .account
                .as_ref()
                .map(|a| (a.connector.clone(), a.email.clone(), a.error.clone())),
            _ => None,
        }
    }

    /// Hoje / Semana, for the window's strip.
    pub fn tabs(page: &Entity<Self>, cx: &App) -> Segmented {
        let view = page.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, window, cx| {
            Prefs::update(cx, |p| p.agenda_span = if ix == 0 { Span::Day } else { Span::Week });
            let _ = view.update(cx, |this, cx| this.move_by(0, window, cx));
        });
        Segmented::new(
            "agenda-view",
            t!("agenda.view").into_owned(),
            vec![
                t!("agenda.today").into_owned().into(),
                t!("agenda.week").into_owned().into(),
            ],
            usize::from(Self::span(cx) == Span::Week),
            pick,
        )
        .quiet()
    }

    /// Nova reunião, for the window's strip.
    pub fn actions(page: &Entity<Self>) -> Button {
        let view = page.clone();
        Button::new("agenda-new", t!("agenda.newMeeting").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Primary)
            .size(Size::Sm)
            .on_click(move |_, window, cx| dialogs::edit(&view, None, window, cx))
    }

    fn toolbar(&self, from: f64, span: Span, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let l = format::lang();
        let range = match span {
            Span::Week => format!(
                "{} – {}",
                format::day_month(from, l),
                format::day_month(from + 6. * DAY_MS, l)
            ),
            Span::Day => format::weekday_date(from, l),
        };
        let (prev, next) = match span {
            Span::Week => ("agenda.prevWeek", "agenda.nextWeek"),
            Span::Day => ("agenda.prevDay", "agenda.nextDay"),
        };
        let hide = Prefs::get(cx).agenda_routines == Shown::Hidden;
        let account = self.account();
        let view = cx.entity().downgrade();
        let line = match &account {
            Some((_, _, Some(error))) => Some((t!("agenda.accountError", error = error).into_owned(), true)),
            Some((name, _, None)) => Some((t!("agenda.account", name = name).into_owned(), false)),
            None => None,
        };
        let items: menu::Items = {
            let heading = account.as_ref().map(|(name, email, _)| match email {
                Some(e) => format!("{name} · {e}"),
                None => name.clone(),
            });
            Rc::new(move || {
                let view = view.clone();
                let mut m = Menu::default()
                    .item(t!("agenda.showRoutines").into_owned(), move |_, cx| {
                        Prefs::update(cx, |p| {
                            p.agenda_routines = if hide { Shown::Shown } else { Shown::Hidden }
                        });
                        let _ = view.update(cx, |_, cx| cx.notify());
                    })
                    .checked(!hide);
                if let Some(h) = &heading {
                    m = m.separator().heading(h.clone());
                }
                m.build()
            })
        };
        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X4))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1))
                    .child(
                        Button::icon_only("agenda-prev", IconName::ChevronLeft, t!(prev).into_owned())
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, window, cx| this.move_by(-1, window, cx))),
                    )
                    .child(
                        Button::icon_only("agenda-next", IconName::ChevronRight, t!(next).into_owned())
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, window, cx| this.move_by(1, window, cx))),
                    )
                    .child(
                        Button::new("agenda-now", t!("agenda.today").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Xs)
                            .on_click(cx.listener(|this, _, window, cx| this.move_by(0, window, cx))),
                    )
                    .child(motion::enter(
                        div().ml(px(space::X1)).font_weight(FontWeight::MEDIUM).child(range),
                        SharedString::from(format!("agenda-range-{}", self.offset)),
                        motion::PAGE_MS,
                        4.,
                    )),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .ml_auto()
                    .type_size(Step::Body)
                    .when_some(line, |d, (text, bad)| {
                        d.child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X1_5))
                                .text_color(if bad { p.danger } else { p.text_muted })
                                .child(icon(IconName::Calendar, icon::SM))
                                .child(text),
                        )
                    })
                    .child(
                        menu::dropdown(
                            "agenda-routines-menu",
                            Button::new(
                                "agenda-routines",
                                t!(if hide {
                                    "agenda.routinesHidden"
                                } else {
                                    "agenda.routinesShown"
                                })
                                .into_owned(),
                            )
                            .icon(IconName::AlarmClock)
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .menu(false),
                            items,
                        )
                        .anchor(Anchor::TopRight),
                    ),
            )
            .into_any_element()
    }

    /// The next meeting in one strip: arrows to the one before and after, when it is, its title, where the call is,
    /// who is in it, and Entrar.
    fn strip(&self, meetings: &[AgendaItem], p: &Palette, cx: &mut Context<Self>) -> Option<AnyElement> {
        let now = format::now_ms();
        let at = self
            .strip
            .as_ref()
            .and_then(|id| meetings.iter().position(|m| &m.id == id))
            .or_else(|| agenda::current(meetings, now))?;
        let m = meetings[at].clone();
        let l = format::lang();
        let when = match agenda::until(&m, now) {
            Until::Now => t!("agenda.now").into_owned(),
            Until::In(ms) => t!("agenda.in", time = format::duration((ms / 60_000.).ceil() * 60_000., l)).into_owned(),
            Until::On => format::day_month(m.start, l),
        };
        let times = format!("{}–{}", format::clock(m.start, l), format::clock(m.end, l));
        let (len, ids) = (
            meetings.len(),
            (
                meetings[agenda::step(at, meetings.len(), -1)].id.clone(),
                meetings[agenda::step(at, meetings.len(), 1)].id.clone(),
            ),
        );
        let arrow = |id: &'static str, glyph: IconName, name: String, target: String, off: bool| {
            Button::icon_only(id, glyph, name)
                .size(Size::Sm)
                .disabled(off)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.strip = Some(target.clone());
                    cx.notify();
                }))
        };
        let open = {
            let (view, m) = (cx.entity(), m.clone());
            move |_: &ClickEvent, window: &mut Window, cx: &mut App| dialogs::detail(&view, m.clone(), window, cx)
        };
        Some(
            div()
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X2))
                .rounded(px(tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border)
                .bg(p.bg_surface)
                .type_size(Step::Body)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .child(arrow(
                            "agenda-meeting-prev",
                            IconName::ChevronUp,
                            t!("agenda.prevMeeting").into_owned(),
                            ids.0,
                            at == 0,
                        ))
                        .child(arrow(
                            "agenda-meeting-next",
                            IconName::ChevronDown,
                            t!("agenda.nextMeeting").into_owned(),
                            ids.1,
                            at + 1 >= len,
                        )),
                )
                .child(
                    div()
                        .flex_none()
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.accent_text)
                        .child(format!("{when} · {times}")),
                )
                .child(
                    div()
                        .id("agenda-strip-title")
                        .role(Role::Button)
                        .min_w_0()
                        .truncate()
                        .font_weight(FontWeight::MEDIUM)
                        .cursor_pointer()
                        .child(m.title.clone())
                        .on_click(open),
                )
                .when_some(m.link.clone(), |d, link| {
                    d.child(
                        div()
                            .flex()
                            .flex_none()
                            .items_center()
                            .gap(px(space::X1_5))
                            .text_color(p.text_muted)
                            .child(icon(IconName::Link, icon::SM))
                            .child(agenda::link_name(&link)),
                    )
                })
                .child(people_stack(&m, p))
                .when_some(m.link.clone(), |d, link| {
                    d.child(
                        div().ml_auto().child(
                            Button::new("agenda-join", t!("agenda.joinShort").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(move |_, _, cx| cx.open_url(&agenda::link_url(&link))),
                        ),
                    )
                })
                .into_any_element(),
        )
    }

    fn sliding(&self, key: &str, days: impl IntoIterator<Item = impl IntoElement>, span: Span) -> AnyElement {
        week_grid::slide(format!("{key}-{}-{}", span.days(), self.offset), self.slide, days)
    }

    /// The blocks of one day column.
    #[allow(clippy::too_many_arguments)]
    fn blocks(
        &self,
        items: &[(AgendaItem, agenda::Placed)],
        day: i64,
        p: &Palette,
        cx: &mut Context<Self>,
    ) -> Vec<AnyElement> {
        let mine: Vec<&(AgendaItem, agenda::Placed)> = items.iter().filter(|(_, pl)| pl.day == day).collect();
        let lanes = agenda::lanes(
            &mine
                .iter()
                .map(|(_, pl)| (pl.minutes, pl.minutes + pl.span))
                .collect::<Vec<_>>(),
        );
        let l = format::lang();
        mine.into_iter()
            .zip(lanes)
            .map(|((item, pl), lane)| {
                let is_meeting = item.kind == AgendaItemKind::Meeting;
                let height = if is_meeting {
                    (pl.span as f32 / 60. * HOUR_PX - 2.).max(MEETING_MIN_PX)
                } else {
                    ROUTINE_PX
                };
                let top = week_grid::top_of(pl.minutes, height);
                let times = format!("{} – {}", format::clock(item.start, l), format::clock(item.end, l));
                let key = SharedString::from(format!("agenda-block-{}", item.id));
                let (border, bg, text) = if is_meeting {
                    (p.accent_line, p.accent_soft, p.accent_text)
                } else {
                    (p.border, p.bg_surface, p.text_muted)
                };
                let tone = item
                    .routine_id
                    .as_ref()
                    .and_then(|id| self.store.read(cx).routines.iter().find(|r| &r.id == id))
                    .map(|r| self.store.read(cx).tone(Some(&r.agent_id)));
                let lead = if is_meeting {
                    // One line when short (the Doop frame's "Daily · 09:30"), the time under the title when it fits.
                    if height < TWO_LINES_PX {
                        format!("{} · {}", item.title, format::clock(item.start, l))
                    } else {
                        item.title.clone()
                    }
                } else {
                    item.title.clone()
                };
                let (view, picked) = (cx.entity(), item.clone());
                let aria = format!("{}: {times}", item.title);
                let tip = aria.clone();
                div()
                    .id(ElementId::from(key.clone()))
                    .role(Role::Button)
                    .aria_label(aria)
                    .absolute()
                    .top(px(top))
                    .h(px(height))
                    .left(px(4. + lane as f32 * week_grid::CASCADE_PX))
                    .right(px(4.))
                    .flex()
                    .flex_col()
                    .px(px(space::X1_5))
                    .py(px(space::X0_5))
                    .rounded(px(tokens::RADIUS_TAG))
                    .border_1()
                    .border_color(border)
                    .bg(bg)
                    .type_size(Step::Small)
                    .text_color(text)
                    .overflow_hidden()
                    .cursor_pointer()
                    .hover(|s| s.border_color(p.text_muted))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1_5))
                            .font_weight(FontWeight::MEDIUM)
                            .when_some(tone, |d, tone| {
                                d.child(
                                    AgentFace::new(SharedString::from(format!("agenda-face-{}", item.id)), tone)
                                        .size(14.),
                                )
                            })
                            .child(div().truncate().child(lead)),
                    )
                    .when(is_meeting && height >= TWO_LINES_PX, |d| {
                        d.child(div().truncate().opacity(0.8).child(times.clone()))
                    })
                    .when(is_meeting && height >= TWO_LINES_PX + 18., |d| {
                        d.when_some(picked.link.clone(), |d, link| {
                            d.child(div().truncate().opacity(0.8).child(agenda::link_name(&link)))
                        })
                    })
                    .on_click(move |_, window, cx| {
                        if let Some(id) = &picked.routine_id {
                            let id = id.clone();
                            view.update(cx, |_, cx| cx.emit(AgendaEvent::Navigate(Route::RoutineFlow { id })));
                        } else {
                            dialogs::detail(&view, picked.clone(), window, cx)
                        }
                    })
                    .tooltip(move |window, cx| {
                        gpui_kit::component::tooltip::Tooltip::new(tip.clone()).build(window, cx)
                    })
                    .into_any_element()
            })
            .collect()
    }

    /// What the colours mean, under the grid.
    fn legend(&self, routines: bool, p: &Palette) -> AnyElement {
        let entry = |swatch: Div, label: String| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .child(swatch)
                .child(label)
        };
        let block = |bg: Rgba, border: Rgba| {
            div()
                .w(px(space::X3))
                .h(px(8.))
                .rounded(px(2.))
                .border_1()
                .border_color(border)
                .bg(bg)
        };
        div()
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X4))
            .type_size(Step::Body)
            .text_color(p.text_muted)
            .child(entry(
                block(p.accent_soft, p.accent_line),
                t!("agenda.legend.meeting").into_owned(),
            ))
            .when(routines, |d| {
                d.child(entry(
                    block(p.bg_surface, p.border),
                    t!("agenda.legend.routine").into_owned(),
                ))
            })
            .child(entry(
                div().w(px(space::X3)).h(px(space::X0_5)).bg(p.accent),
                t!("agenda.legend.now").into_owned(),
            ))
            .into_any_element()
    }
}

/// The first three people as overlapping initials, and +n for the rest.
fn people_stack(m: &AgendaItem, p: &Palette) -> Div {
    let size = px(face::FACE_S);
    div()
        .flex()
        .flex_none()
        .items_center()
        .children(m.people.iter().take(3).enumerate().map(|(i, who)| {
            let name = who.name.clone().unwrap_or_else(|| who.email.clone());
            person::avatar(p, &name, size)
                .border_1()
                .border_color(p.bg_surface)
                .when(i > 0, |d| d.ml(px(-space::X1_5)))
        }))
        .when(m.people.len() > 3, |d| {
            d.child(
                div()
                    .ml(px(space::X1_5))
                    .type_size(Step::Small)
                    .text_color(p.text_muted)
                    .child(format!("+{}", m.people.len() - 3)),
            )
        })
}

impl Render for Agenda {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Agenda {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let now = format::now_ms();
        let span = Self::span(cx);
        let from = agenda::window_start(span, self.offset, now);
        let days = span.days();
        let (day_start, quiet) = {
            let s = self.store.read(cx);
            (s.day_start, s.quiet)
        };
        // Open on the working hours once, an hour before the day starts, once the grid is laid out (the offset is
        // clamped to the scroll's end, which isn't on an hour line): the top line sits just under the day heads, with
        // its label whole.
        if !self.placed {
            if self.scroll.bounds().size.height > Pixels::ZERO {
                self.placed = true;
                let want = (day_start / 60. - 1.).max(0.) as f32 * HOUR_PX;
                let at = want.min(f32::from(self.scroll.max_offset().y));
                let at = ((at + LABEL_ROOM) / HOUR_PX).floor() * HOUR_PX - LABEL_ROOM;
                self.scroll.set_offset(point(Pixels::ZERO, -px(at.max(0.))));
            } else {
                // The first frame lays the grid out; place it on the next.
                cx.notify();
            }
        }
        let routines = Prefs::get(cx).agenda_routines == Shown::Shown;
        let all = self.items();
        let placed: Vec<(AgendaItem, agenda::Placed)> = all
            .iter()
            .filter(|i| routines || i.kind == AgendaItemKind::Meeting)
            .filter_map(|i| agenda::place(i, from, days).map(|pl| (i.clone(), pl)))
            .collect();
        let today = ((now - from) / DAY_MS).floor() as i64;
        let now_minutes = format::minutes_of(now);
        let toolbar = self.toolbar(from, span, p, cx);
        let meetings = agenda::meetings(&all);
        let strip = self.strip(&meetings, p, cx);
        let head = week_grid::head(
            self.sliding("agenda-head", week_grid::head_cells(from, days, today, p), span),
            p,
        );
        let hours = week_grid::hours((0..days as i64).contains(&today), now_minutes, p);
        let columns: Vec<AnyElement> = (0..days as i64)
            .map(|d| {
                let weekday = format::weekday_index(from + d as f64 * DAY_MS + DAY_MS / 2.);
                let blocks = self.blocks(&placed, d, p, cx);
                week_grid::column(weekday, d == 0, day_start, quiet, None, p)
                    .children(blocks)
                    .when(d == today, |c| c.child(week_grid::now_line(now_minutes, p)))
                    .into_any_element()
            })
            .collect();
        let grid = div()
            .id("agenda-scroll")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .track_scroll(&self.scroll)
            .child(
                div()
                    .flex()
                    .child(hours)
                    .child(self.sliding("agenda-cols", columns, span)),
            );
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .size_full()
            .px(px(space::X6))
            .py(px(space::X5))
            .child(toolbar)
            .children(strip)
            .child(week_grid::card(p).child(head).child(grid))
            .child(self.legend(routines, p))
            .when(matches!(self.data, Remote::Failed), |d| {
                d.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .type_size(Step::Body)
                        .text_color(p.danger)
                        .child(t!("agenda.loadFailed").into_owned())
                        .child(
                            Button::new("agenda-retry", t!("common.retry").into_owned())
                                .variant(Variant::Secondary)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, window, cx| this.load(window, cx))),
                        ),
                )
            })
    }
}
