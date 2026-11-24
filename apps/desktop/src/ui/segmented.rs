// A segmented choice (prototype `.seg`, the web app's src/ui/segmented.tsx): a 3px track at the control radius, 24px
// options at the segment radius (control radius − track, concentric), 12.5px medium. The chosen one sits on a marker
// that slides to the next choice on a spring (measured from the options as laid out), so the row never jumps.
use std::rc::Rc;

use gpui_kit::{assets::IconName, base::spring, prelude::FluentBuilder, *};

use crate::ui::space;
use crate::ui::type_scale::TypeStep;
use crate::{
    theme::{self, tokens},
    ui::motion,
};

const TRACK: f32 = 3.;
/// An option: the small control height less the track, so the whole control is a small control plus its rim.
const OPTION_H: f32 = tokens::CONTROL_H_SM - 2.;

pub type OnPick = Rc<dyn Fn(usize, &mut Window, &mut App) + 'static>;

#[derive(IntoElement)]
pub struct Segmented {
    id: ElementId,
    /// What screen readers call the group.
    name: SharedString,
    options: Vec<SharedString>,
    selected: usize,
    on_pick: OnPick,
    /// No track: the options on the background, the chosen one on the selection's pill (a page's tabs in the window strip).
    quiet: bool,
    /// A count after each option's label, quieter than it (Memory's tabs: "All 12"); empty: none.
    counts: Vec<SharedString>,
    /// A small icon before each option's label (the agent page's tabs); empty: none.
    icons: Vec<IconName>,
    /// A big choice standing alone (the first run's trust level): full width, equal options at the large control
    /// height, the chosen one on the accent.
    large: bool,
}

impl Segmented {
    pub fn large(mut self) -> Self {
        self.large = true;
        self
    }

    pub fn quiet(mut self) -> Self {
        self.quiet = true;
        self
    }

    /// An icon before each option's label, in the option's order.
    pub fn icons(mut self, icons: Vec<IconName>) -> Self {
        self.icons = icons;
        self
    }

    /// A count after each option's label, in the option's order.
    pub fn counts(mut self, counts: Vec<SharedString>) -> Self {
        self.counts = counts;
        self
    }

    pub fn new(
        id: impl Into<ElementId>,
        name: impl Into<SharedString>,
        options: Vec<SharedString>,
        selected: usize,
        on_pick: OnPick,
    ) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            options,
            selected,
            on_pick,
            quiet: false,
            counts: Vec::new(),
            icons: Vec::new(),
            large: false,
        }
    }
}

/// Where each option was laid out last frame, relative to the track: (left, width).
#[derive(Default)]
struct Laid(Vec<(Pixels, Pixels)>);

impl RenderOnce for Segmented {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let key = self.id.to_string();
        let quiet = self.quiet;
        let large = self.large;
        // A page's tabs (quiet) are the prototype's capsule: a faint track with a hairline and 30px options.
        let option_h = if large {
            px(tokens::CONTROL_H)
        } else if quiet {
            px(tokens::CONTROL_H_SM)
        } else {
            px(OPTION_H)
        };
        let laid = window.use_keyed_state(ElementId::from(format!("{key}-laid")), cx, |_, _| Laid::default());
        let target = laid.read(cx).0.get(self.selected).copied();
        // The marker springs to the chosen option; before the first layout it is drawn on the option itself.
        let marker = target.map(|(left, width)| {
            let policy = || motion::settle(motion::SLIDE_MS);
            let left = spring(SharedString::from(format!("{key}-x")), left, policy(), window, cx);
            let width = spring(SharedString::from(format!("{key}-w")), width, policy(), window, cx);
            div()
                .absolute()
                .top(px(TRACK))
                .left(left)
                .w(width)
                .h(option_h)
                .rounded(px(tokens::RADIUS_SEG))
                // The chosen one is the selection, track or not (as the sidebar's open place); large, the accent.
                .when(large, |m| m.rounded_full().bg(p.accent))
                .when(!large, |m| m.bg(p.select).border_1().border_color(p.select_line))
        });
        let tab_pad = if quiet { px(space::X3_5) } else { px(space::X2_5) };
        let measured = marker.is_some();
        let counts = self.counts;
        let icons = self.icons;
        let options = self.options.into_iter().enumerate().map(|(i, label)| {
            let count = counts.get(i).cloned();
            let glyph = icons.get(i).copied();
            let id = ElementId::from(format!("{key}-option-{i}"));
            let pointer = motion::pointer(&id, window, cx);
            let on = i == self.selected;
            let lit = on || pointer.read(cx).hovered;
            let rest = if large { p.text_secondary } else { p.text_muted };
            let lit_fg = if large && on { p.on_accent } else { p.text };
            let fg = motion::color(&id, "fg", if lit { lit_fg } else { rest }, window, cx);
            let on_pick = self.on_pick.clone();
            let option = div()
                .id(id.clone())
                .test_support()
                .role(Role::RadioButton)
                .aria_label(match &count {
                    Some(n) => SharedString::from(format!("{label} {n}")),
                    None => label.clone(),
                })
                .aria_selected(on)
                .flex()
                .flex_none()
                .items_center()
                .h(option_h)
                .px(tab_pad)
                .rounded(px(tokens::RADIUS_SEG))
                .when(large, |o| o.flex_1().justify_center().rounded_full())
                .when(on && !measured, |o| {
                    if large {
                        o.bg(p.accent)
                    } else {
                        o.bg(p.select).border_1().border_color(p.select_line)
                    }
                })
                .type_size(if large {
                    crate::ui::type_scale::Step::Body
                } else {
                    crate::ui::type_scale::Step::Small
                })
                .font_weight(FontWeight::MEDIUM)
                .text_color(fg)
                .on_click(move |_, window, cx| on_pick(i, window, cx))
                .when_some(glyph, |o, g| {
                    o.gap(px(space::X1_5))
                        .child(crate::ui::icon::icon(g, crate::ui::icon::SM).text_color(fg))
                })
                .child(label)
                .when_some(count, |o, n| {
                    o.gap(px(space::X1_5)).child(
                        div()
                            .tabular_nums()
                            .text_color(if on { p.text_secondary } else { p.text_dim })
                            .child(n),
                    )
                });
            motion::track(option, &pointer)
        });
        div()
            .on_children_prepainted(move |bounds, _, cx| {
                // The marker (when drawn) is the first child: the options follow it.
                let options: Vec<Bounds<Pixels>> = bounds.into_iter().skip(usize::from(measured)).collect();
                let Some(first) = options.first() else { return };
                let origin = first.origin.x - px(TRACK);
                let next: Vec<(Pixels, Pixels)> = options.iter().map(|b| (b.origin.x - origin, b.size.width)).collect();
                laid.update(cx, |l, cx| {
                    if l.0 != next {
                        l.0 = next;
                        cx.notify();
                    }
                });
            })
            .id(self.id)
            .test_support()
            .role(Role::RadioGroup)
            .aria_label(self.name)
            .relative()
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X0_5))
            .p(px(TRACK))
            .rounded(px(tokens::RADIUS_CONTROL))
            .when(!quiet, |d| d.bg(p.bg_control))
            .when(quiet, |d| d.bg(p.bg_hover).border_1().border_color(p.border))
            .when(large, |d| d.w_full().rounded_full())
            .children(marker)
            .children(options)
    }
}
