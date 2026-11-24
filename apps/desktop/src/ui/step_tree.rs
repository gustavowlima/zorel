// The work a reply did (the prototype's steps): a head with a chevron (a turning mark while it works) and the summary
// in words; under it, open, one card holding a timeline: a status disc per step with a thin line down to the next, the
// step's title in plain words, its fact on the right (how long, that it failed or waits) and, under the title, its
// thought in muted words or its command and output in a code box.

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};

use crate::ui::Action;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::{self},
    ui::{
        icon::{self, icon},
        motion, space,
    },
};

/// The head's height, a step's disc, and where the timeline's line runs (the disc's middle).
const ROW_H: f32 = 28.;
const DISC: f32 = 20.;

/// The head: chevron (or `leading` while it works), the summary pieces; open with rows, the trunk starts under it.
pub struct Head {
    pub key: String,
    pub open: bool,
    pub leading: Option<AnyElement>,
    pub parts: Vec<AnyElement>,
    pub on_toggle: Action,
}

pub fn head(h: Head, window: &mut Window, cx: &mut App) -> AnyElement {
    let Head {
        key,
        open,
        leading,
        parts: children,
        on_toggle,
    } = h;
    let p = theme::palette(window);
    let id = ElementId::from(format!("tree-head-{key}"));
    let pointer = motion::pointer(&id, window, cx);
    let hovered = pointer.read(cx).hovered;
    let fg = motion::color(
        &id,
        "fg",
        if hovered { p.text_secondary } else { p.text_muted },
        window,
        cx,
    );
    let turn = gpui_kit::base::spring(
        SharedString::from(format!("tree-turn-{key}")),
        px(if open { 90. } else { 0. }),
        motion::settle(motion::SETTLE_MS),
        window,
        cx,
    );
    let mark = leading.unwrap_or_else(|| {
        icon(IconName::ChevronRight, icon::XS)
            .text_color(p.text_dim)
            .rotate(radians(f32::from(turn).to_radians()))
            .into_any_element()
    });
    let head = div()
        .id(id)
        .role(Role::Button)
        .aria_expanded(open)
        .relative()
        .flex()
        .items_center()
        .gap(px(space::X2))
        .h(px(ROW_H))
        .max_w_full()
        .min_w_0()
        .pr(px(space::X2_5))
        .type_size(Step::Body)
        .text_color(fg)
        .child(div().flex_none().w(px(icon::MD)).flex().justify_center().child(mark))
        .child(
            div()
                .flex()
                .items_center()
                .gap(px(space::X1_5))
                .min_w_0()
                .children(children),
        )
        .on_click(move |_, window, cx| on_toggle(window, cx));
    motion::track(head, &pointer).into_any_element()
}

/// The steps under an open head, one after another.
pub fn list(children: Vec<AnyElement>) -> Div {
    div().flex().flex_col().children(children)
}

/// What a row's glyph and title say about how it went.
#[derive(Clone, Copy, PartialEq)]
pub enum Tone {
    Default,
    Danger,
    Warning,
}

pub struct Row {
    pub key: String,
    pub icon: AnyElement,
    pub tone: Tone,
    pub title: String,
    /// After the title, quiet: how long, that it failed or waits.
    pub facts: Vec<AnyElement>,
    /// The command, path or URL, shown on hover.
    pub hint: Option<String>,
    pub last: bool,
    pub open: bool,
    /// The row opens to `body` (None: nothing to open).
    pub on_toggle: Option<Action>,
    pub body: Vec<AnyElement>,
}

impl Row {
    pub fn render(self, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let id = ElementId::from(format!("tree-row-{}", self.key));
        let pointer = motion::pointer(&id, window, cx);
        let hovered = pointer.read(cx).hovered;
        let opens = self.on_toggle.is_some();
        let lit = gpui_kit::base::transition(
            ElementId::from(format!("tree-lit-{}", self.key)),
            if hovered { 1. } else { 0. },
            gpui_kit::base::Transition::new(motion::ms(motion::HOVER_MS)),
            window,
            cx,
        );
        let title = div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .min_h(px(DISC))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_color(if self.tone == Tone::Default {
                        p.text
                    } else {
                        p.text_secondary
                    })
                    .child(self.title),
            )
            .when(!self.facts.is_empty(), |r| {
                r.child(
                    div()
                        .flex_none()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .type_size(Step::Small)
                        .text_color(p.text_dim)
                        .children(self.facts),
                )
            });
        // The command or path on hover, under the title in mono.
        let hint = self.hint.map(|hint| {
            div()
                .truncate()
                .font_family(crate::ui::code::MONO)
                .type_size(Step::Small)
                .text_color(p.text_dim)
                .opacity(lit)
                .child(hint)
        });
        let body = (self.open && !self.body.is_empty()).then(|| {
            motion::enter(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1_5))
                    .pt(px(space::X1))
                    .children(self.body),
                SharedString::from(format!("tree-body-{}", self.key)),
                motion::MENU_IN_MS,
                4.,
            )
        });
        let content = div()
            .id(id)
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .pb(px(space::X2_5))
            .when(opens, |r| {
                r.role(Role::Button).aria_expanded(self.open).cursor_pointer()
            })
            .child(title)
            .children(hint)
            .children(body)
            .when_some(self.on_toggle, |r, toggle| {
                r.on_click(move |_, window, cx| toggle(window, cx))
            });
        let content = motion::track(content, &pointer);
        // The disc, and the line that goes from it down to the next step's disc (the last has none).
        div()
            .relative()
            .flex()
            .gap(px(space::X3))
            .child(
                div()
                    .relative()
                    .flex_none()
                    .w(px(DISC))
                    .child(
                        div()
                            .size(px(DISC))
                            .flex()
                            .items_center()
                            .justify_center()
                            .child(self.icon),
                    )
                    .when(!self.last, |d| {
                        d.child(
                            div()
                                .absolute()
                                .top(px(DISC + space::X1))
                                .bottom(px(space::X1))
                                .left(px(DISC / 2.))
                                .w(px(1.))
                                .bg(p.border_strong),
                        )
                    }),
            )
            .child(content)
            .into_any_element()
    }
}
