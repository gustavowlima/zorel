// A dialog's sheet (the prototype's dialog): the dialog radius, a strong border, the canvas, a float shadow, 24px padding and 16px
// between its parts; the title at 15/23 semibold, an optional muted description, the body, and the actions on the
// right. The kit's dialog host keeps the behaviour (the overlay, focus, Escape, its entrance); only the look is ours.
use std::rc::Rc;

use crate::ui::type_scale::{Step, TypeStep};
use gpui_kit::{
    component::{WindowExt as _, dialog::Dialog},
    prelude::FluentBuilder,
    *,
};

use crate::{
    theme::{self, tokens},
    ui::space,
};

/// The sizes: sm 420 (the prototype's dialog), lg 576.
#[derive(Clone, Copy)]
pub enum Width {
    Sm,
    Lg,
    /// The trace overlay (chat/trace.rs).
    Xl,
}

impl Width {
    fn px(self) -> f32 {
        match self {
            Width::Sm => 420.,
            Width::Lg => 576.,
            Width::Xl => 1120.,
        }
    }
}

pub struct Sheet {
    pub title: String,
    pub description: Option<String>,
    pub body: Option<AnyElement>,
    pub actions: Vec<AnyElement>,
}

/// The sheet's frame alone (radius, border, canvas, padding), for a dialog that lays out its own header (Usage's
/// account).
pub fn frame(dialog: Dialog, window: &Window, width: Width) -> Dialog {
    let p = theme::palette(window);
    dialog
        .close_button(false)
        .w(px(width.px()))
        .rounded(px(tokens::RADIUS_DIALOG))
        .border_color(p.border_strong)
        .bg(p.bg_canvas)
        // The dialog is the one thing allowed a shadow: 0 24px 48px -12px black at 60%.
        .shadow(vec![BoxShadow {
            color: Rgba {
                a: 0.6,
                ..Rgba::default()
            }
            .into(),
            offset: point(Pixels::ZERO, px(crate::theme::tokens::DIALOG_SHADOW_Y)),
            blur_radius: px(crate::theme::tokens::DIALOG_SHADOW_BLUR),
            spread_radius: px(-crate::theme::tokens::DIALOG_SHADOW_SPREAD),
            inset: false,
        }])
        .p(px(space::X6))
}

/// The sheet's parts laid out: the title (and description), the body, the actions on the right.
fn layout(p: &theme::tokens::Palette, sheet: Sheet) -> Div {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X4))
        .text_color(p.text)
        .child(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X1))
                .child(div().type_step(Step::Lead).child(sheet.title))
                .when_some(sheet.description, |c, d| {
                    c.child(div().type_step(Step::Body).text_color(p.text_muted).child(d))
                }),
        )
        .children(sheet.body)
        .child(
            div()
                .flex()
                .items_center()
                .justify_end()
                .gap(px(space::X2))
                .children(sheet.actions),
        )
}

/// Dresses the kit's dialog as Zorel's sheet.
pub fn sheet(dialog: Dialog, window: &Window, width: Width, sheet: Sheet) -> Dialog {
    let p = theme::palette(window);
    frame(dialog, window, width).child(layout(p, sheet))
}

/// A text field's frame (prototype `.field`): 32px, the control radius, the field wash and a strong hairline.
pub fn field(window: &Window, input: impl IntoElement) -> Div {
    crate::ui::field::frame(input, theme::palette(window))
}

/// A dialog's body that draws from an entity: `draw` runs against `source` on each frame, and a change in `source`
/// redraws it.
type Draw<T> = Rc<dyn Fn(&mut T, &mut Window, &mut Context<T>) -> AnyElement>;

struct Live<T: 'static> {
    source: WeakEntity<T>,
    draw: Draw<T>,
    _watch: Subscription,
}

impl<T: 'static> Render for Live<T> {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(source) = self.source.upgrade() else {
            return div().into_any_element();
        };
        let draw = self.draw.clone();
        source.update(cx, |this, cx| draw(this, window, cx))
    }
}

/// Opens a dialog over the window whose body `draw` draws from `source` on each frame.
pub fn open_live<T: 'static>(
    source: &Entity<T>,
    draw: impl Fn(&mut T, &mut Window, &mut Context<T>) -> AnyElement + 'static,
    window: &mut Window,
    cx: &mut App,
) {
    let draw: Draw<T> = Rc::new(draw);
    let body = cx.new(|cx| Live {
        source: source.downgrade(),
        draw,
        _watch: cx.observe(source, |_, _, cx| cx.notify()),
    });
    window.open_dialog(cx, move |dialog, window, _| {
        frame(dialog, window, Width::Lg).child(body.clone())
    });
}

/// Like `open_live`, in the sheet: `title` is kept here and `draw` gives the body and the actions on each frame.
pub fn open_live_sheet<T: 'static>(
    source: &Entity<T>,
    title: String,
    draw: impl Fn(&mut T, &mut Window, &mut Context<T>) -> (AnyElement, Vec<AnyElement>) + 'static,
    window: &mut Window,
    cx: &mut App,
) {
    open_live(
        source,
        move |this, window, cx| {
            let (body, actions) = draw(this, window, cx);
            let p = theme::palette(window);
            layout(
                p,
                Sheet {
                    title: title.clone(),
                    description: None,
                    body: Some(body),
                    actions,
                },
            )
            .into_any_element()
        },
        window,
        cx,
    );
}
