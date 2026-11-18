// Micro-interactions shared by Zorel's native controls (spec 019, "more fluid identity"): hover and press are tracked
// per element, colours ease between states and a press sinks the control by a pixel on a spring (velocity carries
// over if you let go mid-way). GPUI has no element scale transform, so the press reads as depth, not shrink.
// Everything here goes through gpui-base's transition/spring, which honour reduced motion.
use std::time::Duration;

use gpui_kit::{
    base::{Spring, Transition, spring, transition},
    *,
};

// The motion catalog: every duration in the app is one of these (Zeron's practice: one place, named by purpose), so
// controls, lists and menus move alike. `ZOREL_MOTION_SCALE=10` stretches them all for frame-by-frame checks.

/// A colour easing between states (hover, focus, selection).
pub const HOVER_MS: u64 = 150;
/// A press sinking and springing back.
const PRESS_MS: u64 = 220;
/// Something opening or closing in place (the sidebar's width, a section's chevron).
pub const SETTLE_MS: u64 = 200;
/// A chart's readout (guide, dots, tooltip) gliding to the column under the pointer.
pub const GLIDE_MS: u64 = 220;
/// A marker moving to the new choice (segmented, tabs).
pub const SLIDE_MS: u64 = 260;
/// A menu or select list entering.
pub const MENU_IN_MS: u64 = 140;
/// Rows making room for a dragged one: long enough to be seen sliding, not a jump.
pub const REORDER_MS: u64 = 320;

/// A screen (page) coming in when you go somewhere: a fade and a short rise.
pub const PAGE_MS: u64 = 180;
/// A new row joining a list (a message arriving).
pub const ENTER_MS: u64 = 220;

/// Slides `element` in from `from` px to its right (a drawer), fading in, once per `key`.
pub fn slide_in<E: IntoElement + Styled + 'static>(
    element: E,
    key: impl Into<ElementId>,
    ms_: u64,
    from: f32,
) -> AnyElement {
    element
        .with_animation(
            key,
            Animation::new(ms(ms_)).with_easing(ease_out_quint()),
            move |el, t| el.opacity(t).relative().left(px(from * (1. - t))),
        )
        .into_any_element()
}

/// A first-run step leaving (sliding out to the side it was left by, fading) and the next one coming in.
pub const STEP_OUT_MS: u64 = 220;
pub const STEP_IN_MS: u64 = 420;
/// Something carried from one place to another (the first run's agent face, a card settling into the composer).
pub const TRAVEL_MS: u64 = 520;
/// Content swapped in place (a card's text giving way to the next): out this fast, the new one cascading in.
pub const SWAP_OUT_MS: u64 = 120;

/// Slides `element` out toward `to` (negative: left), fading, once per `key`: the mirror of `slide_in`.
pub fn slide_out<E: IntoElement + Styled + 'static>(
    element: E,
    key: impl Into<ElementId>,
    ms_: u64,
    to: Pixels,
) -> AnyElement {
    element
        .with_animation(
            key,
            Animation::new(ms(ms_)).with_easing(ease_out_quint()),
            move |el, t| el.opacity(1. - t).relative().left(to * t),
        )
        .into_any_element()
}

/// Something found and shown (a setting a search opened): its wash holds, then fades out.
pub const FLASH_MS: u64 = 1600;

/// Fades `element` out over `ms_` (it holds most of the first half), once per `key`. Under reduced motion it stays
/// still: the caller drops it when the time is up.
pub fn fade_out<E: IntoElement + Styled + 'static>(
    element: E,
    key: impl Into<ElementId>,
    ms_: u64,
    still: bool,
) -> AnyElement {
    if still {
        return element.into_any_element();
    }
    element
        .with_animation(key, Animation::new(ms(ms_)), |el, t| el.opacity(1. - t.powi(3)))
        .into_any_element()
}

/// A backdrop's ambient motion (ui/orbit): one frame at most this often (~30 fps), and only while it is seen.
pub const AMBIENT_FRAME_MS: u64 = 33;

/// A drawer coming in from the side.
pub const DRAWER_MS: u64 = 240;

/// Fades `element` in while it rises `rise` px, once per `key` (a new key plays it again).
/// It positions `element` relatively: never give it an absolutely placed element (wrap that one instead).
pub fn enter<E: IntoElement + Styled + 'static>(
    element: E,
    key: impl Into<ElementId>,
    ms_: u64,
    rise: f32,
) -> AnyElement {
    element
        .with_animation(
            key,
            Animation::new(ms(ms_)).with_easing(ease_out_quint()),
            move |el, t| el.opacity(t).relative().top(px(rise * (1. - t))),
        )
        .into_any_element()
}

/// Something rising into a composed screen (the splash's and first run's words): slower than a list row.
pub const RISE_MS: u64 = 520;

/// `enter` after `delay` ms (staggered openings): invisible and low until then, once per `key`.
pub fn enter_after<E: IntoElement + Styled + 'static>(
    element: E,
    key: impl Into<ElementId>,
    delay: u64,
    ms_: u64,
    rise: f32,
) -> AnyElement {
    let wait = delay as f32 / (delay + ms_) as f32;
    let ease = ease_out_quint();
    element
        .with_animation(
            key,
            Animation::new(ms(delay + ms_)).with_easing(move |t| ease(((t - wait) / (1. - wait)).max(0.))),
            move |el, t| el.opacity(t).relative().top(px(rise * (1. - t))),
        )
        .into_any_element()
}

/// A catalog duration, scaled by `ZOREL_MOTION_SCALE` (development) when set.
pub fn ms(ms: u64) -> Duration {
    static SCALE: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    let scale = *SCALE.get_or_init(|| {
        std::env::var("ZOREL_MOTION_SCALE")
            .ok()
            .and_then(|v| v.parse().ok())
            .filter(|s: &f64| *s > 0.)
            .unwrap_or(1.)
    });
    Duration::from_secs_f64(ms as f64 / 1000. * scale)
}

/// Settling without overshoot (open/close, slides).
pub fn settle(ms_: u64) -> Spring {
    Spring::new(ms(ms_)).with_damping(1.)
}

/// A gentle ease-out (cubic): the motion spreads over the whole duration, so a slide reads as a slide.
pub fn ease_out_cubic(t: f32) -> f32 {
    1. - (1. - t).powi(3)
}

/// A control's live pointer state, kept across renders under its element id.
#[derive(Default, Clone, Copy)]
pub struct Pointer {
    pub hovered: bool,
    pub pressed: bool,
}

pub fn pointer(id: &ElementId, window: &mut Window, cx: &mut App) -> Entity<Pointer> {
    window.use_keyed_state(ElementId::from(format!("{id}-pointer")), cx, |_, _| Pointer::default())
}

/// Wires hover and press tracking onto a stateful element.
pub fn track<E: StatefulInteractiveElement + InteractiveElement>(element: E, state: &Entity<Pointer>) -> E {
    let (hover, down, up, out) = (state.clone(), state.clone(), state.clone(), state.clone());
    element
        .on_hover(move |hovered, _, cx| {
            hover.update(cx, |p, cx| {
                p.hovered = *hovered;
                if !*hovered {
                    p.pressed = false;
                }
                cx.notify();
            })
        })
        .on_mouse_down(MouseButton::Left, move |_, _, cx| {
            down.update(cx, |p, cx| set_pressed(p, true, cx))
        })
        .on_mouse_up(MouseButton::Left, move |_, _, cx| {
            up.update(cx, |p, cx| set_pressed(p, false, cx))
        })
        .on_mouse_up_out(MouseButton::Left, move |_, _, cx| {
            out.update(cx, |p, cx| set_pressed(p, false, cx))
        })
}

fn set_pressed(p: &mut Pointer, pressed: bool, cx: &mut Context<Pointer>) {
    p.pressed = pressed;
    cx.notify();
}

/// A colour that eases to `target` (HOVER_MS), mixed with premultiplied alpha: a fade from transparent, or between
/// washes of different tones, never passes through a darker or brighter colour (HSLA mixing does, and it flashes).
pub fn color(id: &ElementId, channel: &str, target: Rgba, window: &mut Window, cx: &mut App) -> Hsla {
    Hsla::from(color_over(id, channel, target, HOVER_MS, window, cx))
}

/// `color`, easing over `ms_` (a hue changing with what it stands for, slower than a hover).
pub fn color_over(id: &ElementId, channel: &str, target: Rgba, ms_: u64, window: &mut Window, cx: &mut App) -> Rgba {
    let key = ElementId::from(format!("{id}-{channel}"));
    Rgba::from(transition(
        key,
        Paint::from(target),
        Transition::new(ms(ms_)),
        window,
        cx,
    ))
}

/// A colour with premultiplied alpha, the space colours mix in without fringes.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Paint([f32; 4]);

impl From<Rgba> for Paint {
    fn from(c: Rgba) -> Self {
        Self([c.r * c.a, c.g * c.a, c.b * c.a, c.a])
    }
}

impl From<Paint> for Rgba {
    fn from(Paint([r, g, b, a]): Paint) -> Self {
        if a <= f32::EPSILON {
            return Rgba {
                r: 0.,
                g: 0.,
                b: 0.,
                a: 0.,
            };
        }
        Rgba {
            r: r / a,
            g: g / a,
            b: b / a,
            a,
        }
    }
}

impl gpui_kit::base::Interpolate for Paint {
    fn interpolate(&self, target: &Self, progress: f32) -> Self {
        let mix = |i: usize| self.0[i] + (target.0[i] - self.0[i]) * progress;
        Self([mix(0), mix(1), mix(2), mix(3)])
    }
}

/// `color` at `share` of its alpha (a lighter wash of the same tone).
pub fn fade(color: Rgba, share: f32) -> Rgba {
    Rgba {
        a: color.a * share,
        ..color
    }
}

/// How far the control sinks: 1 px while pressed, back up on a quick, slightly bouncy spring.
pub fn sink(id: &ElementId, pressed: bool, window: &mut Window, cx: &mut App) -> Pixels {
    let key = ElementId::from(format!("{id}-sink"));
    spring(
        key,
        px(if pressed { 1. } else { 0. }),
        Spring::new(ms(PRESS_MS)).with_damping(0.7),
        window,
        cx,
    )
}

#[cfg(test)]
mod tests {
    use gpui_kit::{Rgba, base::Interpolate as _};

    use super::Paint;

    #[test]
    fn a_fade_from_transparent_keeps_its_tone() {
        let white = Rgba {
            r: 1.,
            g: 1.,
            b: 1.,
            a: 0.1,
        };
        let clear = Rgba {
            r: 0.,
            g: 0.,
            b: 0.,
            a: 0.,
        };
        let mid = Rgba::from(Paint::from(clear).interpolate(&Paint::from(white), 0.5));
        assert!((mid.r - 1.).abs() < 1e-5 && (mid.a - 0.05).abs() < 1e-5);
    }
}
