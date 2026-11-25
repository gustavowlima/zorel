//! The screen after the first run: the new agent arriving.

use super::*;

/// The first agent is ready: its face arriving over the orbit, what to know in three lines, and the two ways on.
pub(crate) fn ready(
    store: &Entity<Store>,
    agent: &crate::net::types::Agent,
    root: WeakEntity<crate::app::Root>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let tone = store.read(cx).tone(Some(&agent.id));
    let done = |route: Route| {
        let root = root.clone();
        move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
            Prefs::update(cx, |p| p.first_agent_pending = false);
            let _ = root.update(cx, |this, cx| this.navigate(route.clone(), window, cx));
        }
    };
    let handle = agent
        .name
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join("-");
    let person = Prefs::get(cx).person_name.clone();
    let title = if person.is_empty() {
        t!("firstRun.readyHeadlineAnon", name = agent.name).into_owned()
    } else {
        t!("firstRun.readyHeadline", name = agent.name, person = person).into_owned()
    };
    // "Call with @duda in any chat": the handle is a code chip inside the sentence.
    let mention = t!("firstRun.readyTipMention", handle = handle).into_owned();
    let tag = format!("@{handle}");
    let (before, after) = mention.split_once(&tag).unwrap_or((&mention, ""));
    let chip = |text: String, mono: bool| {
        div()
            .px(px(space::X1_5))
            .rounded(px(tokens::RADIUS_TAG))
            .bg(p.bg_hover)
            .text_color(p.text)
            .map(|d| {
                if mono {
                    d.type_size(TypeScale::Small).font_family(crate::ui::code::MONO)
                } else {
                    d.type_size(TypeScale::Label)
                }
            })
            .child(text)
    };
    let line = |glyph: IconName, content: Div| {
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .min_h(px(tokens::ONB_READY_ROW_H))
            .px(px(space::X4))
            .py(px(space::X2_5))
            .child(
                div()
                    .flex_none()
                    .size(px(tokens::ONB_TILE))
                    .rounded(px(tokens::ONB_TILE_RADIUS))
                    .bg(p.bg_hover)
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(icon(glyph, 16.).text_color(p.text_secondary)),
            )
            .child(
                content
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .type_size(TypeScale::Body)
                    .text_color(p.text_secondary),
            )
            .into_any_element()
    };
    let tips = card_rows(
        vec![
            line(
                IconName::AtSign,
                div()
                    .child(before.to_string())
                    .child(chip(tag.clone(), true))
                    .child(after.to_string()),
            ),
            line(
                IconName::Inbox,
                div().child(t!("firstRun.readyTipApprovals").into_owned()),
            ),
            line(
                IconName::Search,
                div()
                    .child(chip("\u{2318}K".into(), false))
                    .child(t!("firstRun.readyTipSearch").into_owned()),
            ),
        ],
        p,
    );
    let more = Button::new("ready-more", t!("firstRun.readyMore").into_owned())
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(done(Route::Builder { project_id: None }))
        .into_any_element();
    let start = Button::new("ready-start", t!("firstRun.readyStart").into_owned())
        .variant(Variant::Primary)
        .size(Size::Sm)
        .on_click(done(Route::Home { project_id: None }))
        .into_any_element();
    div()
        .size_full()
        .relative()
        .bg(p.bg_frame)
        .child(at(tokens::ONB_HERO_TOP, tokens::ONB_COLUMN_W, hero(arrival(tone, p))))
        .child(at(
            tokens::ONB_HEAD_TOP,
            tokens::ONB_HEAD_W,
            motion::enter_after(
                head_block(title, t!("firstRun.readyLedeNamed").into_owned(), p),
                "ready-words",
                READY_WORDS_MS,
                motion::RISE_MS,
                12.,
            ),
        ))
        .child(at(
            tokens::ONB_BODY_TOP,
            tokens::ONB_COLUMN_W,
            motion::enter_after(tips, "ready-tips", READY_WORDS_MS + 160, motion::RISE_MS, 8.),
        ))
        .child(island(
            t!("firstRun.stage.ready").into_owned(),
            STEPS.len(),
            true,
            p,
            window,
            cx,
        ))
        .child(footer(Some(more), [Some(start)], p, false))
        .into_any_element()
}

/// When the ready screen's words rise in: as the face settles on its orbit.
pub(crate) const READY_WORDS_MS: u64 = 650;

/// The arrival's stage, the face on it, and how long a ripple takes to fade out.
pub(crate) const STAGE: f32 = 160.;

pub(crate) const ARRIVING: f32 = crate::ui::face::FACE_XL;

pub(crate) const RIPPLE_MS: u64 = 2400;

/// The new agent arrives (Onb4): its face drops onto an orbit and lands with a little bounce, a dot settles on the
/// orbit's top, and the orbit answers with two ripples in the agent's hue, over and over, quietly.
pub(crate) fn arrival(tone: usize, p: &Palette) -> AnyElement {
    let hue = crate::ui::face::hue(p, tone);
    let ripple = |key: &'static str, phase: f32| {
        div()
            .absolute()
            .rounded_full()
            .border_1()
            .border_color(hue)
            .with_animation(key, Animation::new(motion::ms(RIPPLE_MS)).repeat(), move |el, t| {
                let t = (t + phase).fract();
                let k = crate::ui::motion::ease_out_cubic(t);
                let side = ARRIVING + (STAGE * 1.36 - ARRIVING) * k;
                el.size(px(side))
                    .left(px((STAGE - side) / 2.))
                    .top(px((STAGE - side) / 2.))
                    .opacity(0.7 * (1. - t))
            })
    };
    let start = (STAGE - ARRIVING) / 2.;
    div()
        .relative()
        .flex_none()
        .size(px(STAGE))
        .child(ripple("ready-ripple-a", 0.))
        .child(ripple("ready-ripple-b", 0.5))
        .child(
            div()
                .absolute()
                .inset_0()
                .rounded_full()
                .border_1()
                .border_color(p.border_strong),
        )
        .child(
            div()
                .absolute()
                .left(px(start))
                .top(px(start))
                .child(AgentFace::new("ready-face", tone).size(ARRIVING))
                .with_animation("ready-land", Animation::new(motion::ms(900)), move |el, t| {
                    el.top(px(start - 120. * (1. - crate::ui::mark::pop(t))))
                        .opacity((t * 3.).min(1.))
                }),
        )
        .child(
            div()
                .absolute()
                .left(px(STAGE / 2. - 8.))
                .top(px(-8.))
                .size(px(16.))
                .rounded_full()
                .bg(p.text)
                .border_4()
                .border_color(p.bg_canvas)
                .with_animation(
                    "ready-dot",
                    Animation::new(motion::ms(900)).with_easing(|t| ((t - 0.55) / 0.45).clamp(0., 1.)),
                    |el, t| el.opacity(t),
                ),
        )
        .into_any_element()
}
