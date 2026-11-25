// The colour picker (owner, 2026-11-17): every place a colour is chosen for an agent or a workspace. The twelve named
// hues as round swatches that wrap, the chosen one ringed in the text colour; a colour of one's own (when chosen) next
// to them; and "+", which opens a small popover with a preview face, a hue strip and a #rrggbb field. What is typed
// is fitted into the hues' family (zorel_model::hue::fit) so the face's eyes stay readable, and the popover says so.
//
// Keyboard: the swatches are one Tab stop (a radio group); ← and → move the focus ring, Enter or Space picks the
// ringed one (on "+", it opens the popover). Escape closes the popover (the kit's). Each swatch's accessible name is
// its hue's name from the catalog.
use std::rc::Rc;

use gpui_kit::{
    assets::IconName,
    component::{
        Selectable,
        input::{Input, InputEvent, InputState},
        popover::Popover,
    },
    *,
};
use rust_i18n::t;
use zorel_model::hue::{self, Hue, KEYS};

use crate::{
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        button::{Button, Size, Variant},
        face::{self, AgentFace},
        field,
        icon::{self, icon},
        layout, motion,
        nav::focus_ring,
        space,
        type_scale::{Step, TypeStep},
    },
};

/// What a pick hands back.
pub type OnPick = Rc<dyn Fn(Hue, &mut Window, &mut App) + 'static>;

/// How many slices the custom colour's hue strip has.
const STRIP: usize = 24;

/// The colour a hue draws: a named one from the theme, one's own as it is.
pub fn color(p: &Palette, hue: Hue) -> Rgba {
    match hue {
        Hue::Named(i) => named(p)[i % KEYS.len()],
        Hue::Custom(rgb) => rgba(rgb),
    }
}

/// The named hues, in `hue::KEYS` order.
fn named(p: &Palette) -> [Rgba; 12] {
    [
        p.agent_1, p.agent_2, p.agent_3, p.agent_4, p.agent_5, p.agent_6, p.agent_7, p.agent_8, p.agent_9, p.agent_10,
        p.agent_11, p.agent_12,
    ]
}

fn rgba([r, g, b]: [u8; 3]) -> Rgba {
    Rgba {
        r: f32::from(r) / 255.,
        g: f32::from(g) / 255.,
        b: f32::from(b) / 255.,
        a: 1.,
    }
}

/// A hue's name, read aloud and shown in tooltips.
pub fn name(hue: Hue) -> String {
    match hue {
        Hue::Named(i) => t!(format!("colorPick.hues.{}", KEYS[i % KEYS.len()])).into_owned(),
        Hue::Custom(rgb) => t!("colorPick.customNamed", hex = hue::hex(rgb)).into_owned(),
    }
}

/// The swatches in order: the named hues, the chosen colour of one's own (if it is one), then "+" (None).
fn slots(chosen: Hue) -> Vec<Option<Hue>> {
    (0..KEYS.len())
        .map(|i| Some(Hue::Named(i)))
        .chain(matches!(chosen, Hue::Custom(_)).then_some(Some(chosen)))
        .chain(std::iter::once(None))
        .collect()
}

/// The picker: `chosen` is ringed; a pick hands the hue back (the owner saves it and redraws).
#[derive(IntoElement)]
pub struct ColorPick {
    id: SharedString,
    name: SharedString,
    chosen: Hue,
    on_pick: OnPick,
}

impl ColorPick {
    /// `name` labels the group for assistive tech (the field's label, "Colour").
    pub fn new(id: impl Into<SharedString>, name: impl Into<SharedString>, chosen: Hue, on_pick: OnPick) -> Self {
        Self {
            id: id.into(),
            name: name.into(),
            chosen,
            on_pick,
        }
    }
}

impl RenderOnce for ColorPick {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let key = self.id.to_string();
        let focus = window.use_keyed_state(ElementId::from(format!("{key}-focus")), cx, |_, cx| {
            cx.focus_handle().tab_stop(true)
        });
        let focus = focus.read(cx).clone();
        let focused = focus.is_focused(window);
        let slots = slots(self.chosen);
        let at_chosen = slots.iter().position(|s| *s == Some(self.chosen)).unwrap_or(0);
        let cursor = window.use_keyed_state(ElementId::from(format!("{key}-cursor")), cx, move |_, _| at_chosen);
        let open = window.use_keyed_state(ElementId::from(format!("{key}-open")), cx, |_, _| false);
        let at = (*cursor.read(cx)).min(slots.len() - 1);
        let (chosen, on_pick) = (self.chosen, self.on_pick);

        // ← → move the ring (wrapping), Enter and Space pick the ringed swatch or open "+".
        let keys = {
            let (cursor, open, slots, on_pick) = (cursor.clone(), open.clone(), slots.clone(), on_pick.clone());
            move |event: &KeyDownEvent, window: &mut Window, cx: &mut App| {
                let n = slots.len();
                let next = match event.keystroke.key.as_str() {
                    "left" => (at + n - 1) % n,
                    "right" => (at + 1) % n,
                    "enter" | "space" => {
                        cx.stop_propagation();
                        match slots[at] {
                            Some(hue) => on_pick(hue, window, cx),
                            None => open.update(cx, |o, cx| {
                                *o = true;
                                cx.notify();
                            }),
                        }
                        return;
                    }
                    _ => return,
                };
                cx.stop_propagation();
                cursor.update(cx, |c, cx| {
                    *c = next;
                    cx.notify();
                });
            }
        };

        let swatches = slots.iter().enumerate().map(|(i, slot)| {
            let ringed = focused && i == at;
            match *slot {
                Some(hue) => {
                    let (on_pick, cursor) = (on_pick.clone(), cursor.clone());
                    swatch(
                        SharedString::from(format!("{key}-{}", hue.key())),
                        hue == chosen,
                        ringed,
                        p,
                    )
                    .role(Role::RadioButton)
                    .aria_label(name(hue))
                    .aria_toggled(if hue == chosen { Toggled::True } else { Toggled::False })
                    .child(div().size_full().rounded_full().bg(color(p, hue)))
                    .on_click(move |_, window, cx| {
                        cursor.update(cx, |c, _| *c = i);
                        on_pick(hue, window, cx);
                    })
                    .test_support()
                    .into_any_element()
                }
                None => custom_popover(&key, chosen, ringed, &open, on_pick.clone(), cx).into_any_element(),
            }
        });

        div()
            .id(self.id.clone())
            .track_focus(&focus)
            .focus_visible(focus_ring(p))
            .on_key_down(keys)
            .role(Role::RadioGroup)
            .aria_label(self.name)
            .flex()
            .flex_wrap()
            .items_center()
            .gap(px(space::X2))
            .rounded(px(tokens::RADIUS_ROW))
            .children(swatches)
    }
}

/// One round swatch: ringed in the text colour when chosen, in the accent when the keyboard is on it.
fn swatch(id: SharedString, chosen: bool, ringed: bool, p: &Palette) -> Stateful<Div> {
    div()
        .id(id)
        .flex()
        .items_center()
        .justify_center()
        .flex_none()
        // A small face (18) inside its 2px ring: 22 across.
        .size(px(space::X6) - px(space::X0_5))
        .p(px(space::X0_5))
        .rounded_full()
        .border_1()
        .border_color(match (ringed, chosen) {
            (true, _) => p.accent,
            (false, true) => p.text,
            _ => gpui_kit::transparent_black().into(),
        })
        .cursor_pointer()
}

/// "+": the trigger of the popover where a colour of one's own is made.
#[derive(IntoElement)]
struct Plus {
    id: SharedString,
    ringed: bool,
    open: bool,
}

impl Selectable for Plus {
    fn selected(mut self, selected: bool) -> Self {
        self.open = selected;
        self
    }

    fn is_selected(&self) -> bool {
        self.open
    }
}

impl RenderOnce for Plus {
    fn render(self, window: &mut Window, _: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        swatch(self.id, self.open, self.ringed, p)
            .role(Role::Button)
            .aria_label(t!("colorPick.custom").into_owned())
            .child(
                div()
                    .size_full()
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded_full()
                    .border_1()
                    .border_color(p.border_strong)
                    .text_color(p.text_secondary)
                    .hover(|s| s.bg(p.bg_hover).text_color(p.text))
                    .child(icon(IconName::Plus, icon::XS)),
            )
            .test_support()
    }
}

fn custom_popover(key: &str, chosen: Hue, ringed: bool, open: &Entity<bool>, on_pick: OnPick, cx: &App) -> Popover {
    let shown = *open.read(cx);
    let (panel_key, enter_key) = (
        SharedString::from(format!("{key}-custom")),
        SharedString::from(format!("{key}-custom-enter")),
    );
    let close = {
        let open = open.clone();
        Rc::new(move |_: &mut Window, cx: &mut App| {
            open.update(cx, |o, cx| {
                *o = false;
                cx.notify();
            })
        }) as crate::ui::Action
    };
    let toggle = open.clone();
    let id = key.to_string();
    Popover::new(SharedString::from(format!("{key}-plus-pop")))
        .anchor(Anchor::TopLeft)
        .offset(px(space::X1_5))
        .appearance(false)
        .open(shown)
        .on_open_change(move |now, _, cx| {
            toggle.update(cx, |o, cx| {
                *o = *now;
                cx.notify();
            })
        })
        .trigger(Plus {
            id: SharedString::from(format!("{key}-plus")),
            ringed,
            open: shown,
        })
        .content(move |_, window, cx| {
            let (id, on_pick, close) = (id.clone(), on_pick.clone(), close.clone());
            let panel = window.use_keyed_state(panel_key.clone(), cx, move |window, cx| {
                CustomColor::new(id, chosen, on_pick, close, window, cx)
            });
            motion::enter(div().child(panel), enter_key.clone(), motion::MENU_IN_MS, -4.)
        })
}

/// The popover's content: a colour of one's own, typed or taken from the hue strip, previewed on a face.
pub struct CustomColor {
    id: String,
    field: Entity<InputState>,
    /// The fitted colour to use, or None while what is typed isn't a colour.
    draft: Option<[u8; 3]>,
    /// What was typed, when it isn't a colour (and isn't blank).
    bad: bool,
    on_pick: OnPick,
    close: crate::ui::Action,
    _changes: Subscription,
}

impl CustomColor {
    fn new(
        id: String,
        chosen: Hue,
        on_pick: OnPick,
        close: crate::ui::Action,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let start = match chosen {
            Hue::Custom(rgb) => Some(rgb),
            Hue::Named(_) => None,
        };
        let field = cx.new(|cx| {
            InputState::new(window, cx)
                .placeholder("#rrggbb")
                .default_value(start.map(hue::hex).unwrap_or_default())
        });
        let changes = cx.subscribe_in(
            &field,
            window,
            |this, field, event: &InputEvent, window, cx| match event {
                InputEvent::Change => {
                    (this.draft, this.bad) = read(&field.read(cx).value());
                    cx.notify();
                }
                InputEvent::PressEnter { .. } => this.apply(window, cx),
                _ => {}
            },
        );
        let focus = field.focus_handle(cx);
        window.defer(cx, move |window, cx| focus.focus(window, cx));
        Self {
            id,
            field,
            draft: start,
            bad: false,
            on_pick,
            close,
            _changes: changes,
        }
    }

    fn apply(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(rgb) = self.draft {
            (self.on_pick)(Hue::Custom(rgb), window, cx);
            (self.close)(window, cx);
        }
    }

    /// A slice of the hue strip: its colour becomes the draft (and the field's text).
    fn take(&mut self, rgb: [u8; 3], window: &mut Window, cx: &mut Context<Self>) {
        self.field.update(cx, |f, cx| f.set_value(hue::hex(rgb), window, cx));
        self.draft = Some(rgb);
        self.bad = false;
        cx.notify();
    }
}

/// What the field holds: the fitted colour (None when it isn't one) and whether to say it isn't.
fn read(typed: &str) -> (Option<[u8; 3]>, bool) {
    let rgb = zorel_model::prefs::accent_rgb(typed).map(hue::fit);
    (rgb, rgb.is_none() && !typed.trim().is_empty())
}

impl Render for CustomColor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl CustomColor {
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let typed = self.field.read(cx).value().to_string();
        let typed_rgb = zorel_model::prefs::accent_rgb(&typed);
        // The preview: the draft on a face, and what happened to the colour.
        let note = match (self.draft, self.bad) {
            (_, true) => (t!("colorPick.hexInvalid").into_owned(), p.danger),
            (Some(rgb), _) if typed_rgb.is_some_and(|t| t != rgb) => {
                (t!("colorPick.fitted", hex = hue::hex(rgb)).into_owned(), p.text_muted)
            }
            (Some(rgb), _) => (hue::hex(rgb), p.text_muted),
            (None, _) => (String::new(), p.text_muted),
        };
        let preview = div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .child(
                AgentFace::new(
                    SharedString::from(format!("{}-preview", self.id)),
                    self.draft.map_or(Hue::Named(0), Hue::Custom).tone(),
                )
                .size(face::FACE_L),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .type_size(Step::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(t!("colorPick.custom").into_owned()),
                    )
                    .child(div().type_size(Step::Small).text_color(note.1).child(note.0)),
            );
        let view = cx.entity().downgrade();
        let strip = div()
            .id(SharedString::from(format!("{}-strip", self.id)))
            .role(Role::Group)
            .aria_label(t!("colorPick.hue").into_owned())
            .flex()
            .h(px(space::X5))
            .rounded(px(tokens::RADIUS_TAG))
            .overflow_hidden()
            .children(hue::strip(STRIP).into_iter().enumerate().map(|(i, rgb)| {
                let view = view.clone();
                div()
                    .id(SharedString::from(format!("{}-strip-{i}", self.id)))
                    .test_support()
                    .flex_1()
                    .h_full()
                    .bg(rgba(rgb))
                    .cursor_pointer()
                    .on_click(move |_, window, cx| {
                        let _ = view.update(cx, |this, cx| this.take(rgb, window, cx));
                    })
            }));
        let use_it = {
            let view = view.clone();
            Button::new(
                SharedString::from(format!("{}-use", self.id)),
                t!("colorPick.use").into_owned(),
            )
            .variant(Variant::Primary)
            .size(Size::Sm)
            .disabled(self.draft.is_none())
            .on_click(move |_, window, cx| {
                let _ = view.update(cx, |this, cx| this.apply(window, cx));
            })
        };
        layout::panel(SharedString::from(format!("{}-panel", self.id)), p)
            .w(px(space::X12 * 6.))
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .p(px(space::X3))
            .child(preview)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1_5))
                    .child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_secondary)
                            .child(t!("colorPick.hue").into_owned()),
                    )
                    .child(strip),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        field::frame_sm(
                            Input::new(&self.field)
                                .appearance(false)
                                .font_family(crate::ui::code::MONO),
                            p,
                        )
                        .flex_1()
                        .min_w_0(),
                    )
                    .child(use_it),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::{Hue, KEYS, color, hue, name, named, read, slots};
    use crate::theme::tokens::DARK;
    use gpui_kit::Rgba;

    fn bytes(c: Rgba) -> [u8; 3] {
        [c.r, c.g, c.b].map(|v| (v * 255.).round() as u8)
    }

    #[test]
    fn every_named_hue_keeps_the_eyes_readable_and_shares_one_lightness() {
        for (i, c) in named(&DARK).into_iter().enumerate() {
            let rgb = bytes(c);
            assert!(
                zorel_model::prefs::contrast_with_white(rgb) >= hue::MIN_EYE_CONTRAST,
                "{}: the eyes read on it",
                KEYS[i]
            );
            let (l, chroma, _) = hue::oklch(rgb);
            // The prototype fixes the first four hues (lavender, teal, rose, olive) by identity, not by lightness.
            assert!(i < 4 || (0.75..0.77).contains(&l), "{}: lightness {l}", KEYS[i]);
            assert!(i < 4 || chroma <= 0.115, "{}: chroma {chroma}", KEYS[i]);
            // The dark ink (a workspace swatch's letter) reads on it too: contrast(a, b) = white's on b / white's on a.
            let ink = zorel_model::prefs::contrast_with_white(bytes(DARK.bg_frame));
            assert!(
                ink / zorel_model::prefs::contrast_with_white(rgb) >= 4.5,
                "{}: the letter reads",
                KEYS[i]
            );
        }
    }

    #[test]
    fn the_six_first_hues_stay_where_they_were() {
        let p = &DARK;
        assert_eq!(color(p, Hue::Named(0)), p.agent_1);
        assert_eq!(color(p, Hue::Named(5)), p.agent_6);
        assert_eq!(color(p, Hue::Named(11)), p.agent_12);
        assert_eq!(
            crate::ui::face::hue(p, 7),
            p.agent_2,
            "a place past six cycles over the first six"
        );
        assert_eq!(bytes(color(p, Hue::Custom([1, 2, 3]))), [1, 2, 3]);
    }

    #[test]
    fn the_swatches_are_the_named_hues_then_ones_own_then_plus() {
        assert_eq!(slots(Hue::Named(3)).len(), KEYS.len() + 1);
        let own = Hue::Custom([10, 20, 30]);
        let s = slots(own);
        assert_eq!(s.len(), KEYS.len() + 2);
        assert_eq!(s[KEYS.len()], Some(own));
        assert_eq!(s.last(), Some(&None));
    }

    #[test]
    fn a_typed_colour_is_fitted_and_a_wrong_one_is_said() {
        assert_eq!(read(""), (None, false), "blank: nothing to say");
        assert_eq!(read("#zzz"), (None, true));
        let (rgb, bad) = read("#ffff00");
        assert!(!bad);
        assert_ne!(rgb, Some([255, 255, 0]), "too light for the eyes: fitted");
        assert_eq!(read("b6a3f0").0.map(|_| ()), Some(()), "the # is optional");
    }

    #[test]
    fn every_hue_has_a_name_in_the_catalog() {
        for (i, key) in KEYS.iter().enumerate() {
            let n = name(Hue::Named(i));
            assert!(!n.contains("colorPick"), "{key}: {n}");
        }
        assert!(name(Hue::Custom([0x3a, 0x7b, 0xd5])).contains("#3a7bd5"));
    }

    /// A picker whose picks are kept, so a test reads what was chosen.
    mod ui {
        use std::{cell::RefCell, rc::Rc};

        use gpui_kit::{
            AppContext as _, Context, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt,
        };
        use zorel_model::hue::Hue;

        use super::super::{ColorPick, OnPick};
        use crate::screens::home::harness;

        struct Field(Rc<RefCell<Vec<Hue>>>);

        impl Render for Field {
            fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
                let picked = self.0.clone();
                let on_pick: OnPick = Rc::new(move |hue, _, _| picked.borrow_mut().push(hue));
                ColorPick::new("pick", "Colour", Hue::Named(2), on_pick)
            }
        }

        type Win = gpui_kit::WindowHandle<Root>;

        fn open(cx: &mut TestAppContext) -> (Win, Rc<RefCell<Vec<Hue>>>) {
            harness::globals(cx);
            let picked = Rc::new(RefCell::new(Vec::new()));
            let window = cx.update(|cx| {
                let (window, _) = gpui_kit::open_window(harness::options(), cx, {
                    let picked = picked.clone();
                    move |_, cx| cx.new(move |_| Field(picked))
                })
                .expect("the window opens");
                window.downcast::<Root>().expect("the root")
            });
            (window, picked)
        }

        fn click(cx: &mut TestAppContext, window: Win, id: &str) {
            cx.update_window(window.into(), |_, window, cx| {
                window.render_frame(cx);
                window.click(id.to_string(), cx)
            })
            .expect("the window is open");
            cx.run_until_parked();
        }

        fn drawn(cx: &mut TestAppContext, window: Win, id: &str) -> bool {
            cx.update_window(window.into(), |_, window, cx| {
                window.render_frame(cx);
                window.try_find(id.to_string()).is_some()
            })
            .expect("the window is open")
        }

        /// A swatch picks its hue; the keys move from the chosen one and Enter picks; "+" opens the custom colour,
        /// whose hue strip and Use hand back a colour of one's own.
        #[gpui_kit::test]
        async fn a_swatch_the_keys_and_the_custom_popover_pick_a_colour(cx: &mut TestAppContext) {
            let (window, picked) = open(cx);
            click(cx, window, "pick-slate");
            assert_eq!(*picked.borrow(), vec![Hue::Named(11)], "a click picks its hue");

            click(cx, window, "pick-rose");
            cx.update_window(window.into(), |_, window, cx| {
                window.press("right", cx);
                window.press("enter", cx);
            })
            .expect("the window is open");
            cx.run_until_parked();
            assert_eq!(
                picked.borrow().last(),
                Some(&Hue::Named(3)),
                "→ then Enter picks the next hue"
            );

            assert!(!drawn(cx, window, "pick-use"), "the custom colour is shut at first");
            click(cx, window, "pick-plus");
            assert!(drawn(cx, window, "pick-use"), "+ opens it");
            click(cx, window, "pick-strip-8");
            click(cx, window, "pick-use");
            assert!(
                matches!(picked.borrow().last(), Some(Hue::Custom(_))),
                "a slice of the strip, then Use, picks a colour of one's own"
            );
            assert!(!drawn(cx, window, "pick-use"), "Use shuts it");
        }
    }
}
