// A segmented choice (prototype `.seg`, apps/web/src/ui/segmented.tsx): a 3px track at the control radius, 24px
// options at the segment radius (control radius − track, concentric), 12.5px medium. The chosen one sits on a marker
// that slides to the next choice on a spring (measured from the options as laid out), so the row never jumps.
use std::rc::Rc;

use gpui_kit::{base::spring, prelude::FluentBuilder, *};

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
}

impl Segmented {
    pub fn quiet(mut self) -> Self {
        self.quiet = true;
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
                .h(px(OPTION_H))
                .rounded(px(tokens::RADIUS_SEG))
                // The chosen one is the selection, track or not (as the sidebar's open place).
                .bg(p.select)
                .border_1()
                .border_color(p.select_line)
        });
        let measured = marker.is_some();
        let options = self.options.into_iter().enumerate().map(|(i, label)| {
            let id = ElementId::from(format!("{key}-option-{i}"));
            let pointer = motion::pointer(&id, window, cx);
            let on = i == self.selected;
            let lit = on || pointer.read(cx).hovered;
            let fg = motion::color(&id, "fg", if lit { p.text } else { p.text_muted }, window, cx);
            let on_pick = self.on_pick.clone();
            let option = div()
                .id(id.clone())
                .role(Role::RadioButton)
                .aria_label(label.clone())
                .aria_selected(on)
                .flex()
                .flex_none()
                .items_center()
                .h(px(OPTION_H))
                .px(px(space::X2_5))
                .rounded(px(tokens::RADIUS_SEG))
                .when(on && !measured, |o| {
                    o.bg(p.select).border_1().border_color(p.select_line)
                })
                .type_size(crate::ui::type_scale::Step::Small)
                .font_weight(FontWeight::MEDIUM)
                .text_color(fg)
                .on_click(move |_, window, cx| on_pick(i, window, cx))
                .child(label);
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
            .children(marker)
            .children(options)
    }
}
