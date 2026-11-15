// Zorel's menu (apps/web/src/ui/menu.tsx): one list of actions, opened by a right-click where the pointer is or by a
// ⋯ button under it. It floats on `layout::float` (card radius, inset 6) with 32px rows at the row radius, concentric;
// a focused row speaks its own voice (accent wash, or danger for a destructive one). It enters in 140ms (fade and a
// 4px rise, Zeron's MENU_IN), and closes on a pick, a click outside or Escape.
use std::{cell::Cell, rc::Rc};

use gpui_kit::{assets::IconName, base::Popup, component::Selectable, prelude::FluentBuilder, *};

use crate::ui::Action;
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::{self, tokens},
    ui::{
        button::Button,
        icon::{self, icon},
        layout, motion,
    },
};

#[derive(Clone)]
pub enum Entry {
    Item {
        label: SharedString,
        icon: Option<IconName>,
        danger: bool,
        action: Action,
        more: More,
    },
    Separator,
}

/// What a richer row adds (the place picker's): a second line (in the danger tone when `hint_danger`), a dot on the
/// icon (whether that place answers), a check for the current one, or its shortcut on the right.
#[derive(Clone, Default)]
pub struct More {
    hint: Option<SharedString>,
    hint_danger: bool,
    online: Option<bool>,
    checked: bool,
    shortcut: Option<SharedString>,
}

/// Every common action's icon, so the same action reads the same in every menu (keys are the label's i18n key).
/// Destructive actions are all the bin.
const ACTIONS: &[(&str, IconName)] = &[
    ("common.open", IconName::ArrowRight),
    ("common.rename", IconName::Pencil),
    ("common.edit", IconName::Pencil),
    ("flows.edit", IconName::Pencil),
    ("common.delete", IconName::Trash),
    ("project.deleteAction", IconName::Trash),
    ("agent.deleteAction", IconName::Trash),
    ("knowledge.forget", IconName::Trash),
    ("connectors.disconnect", IconName::Unplug),
    ("connectors.test", IconName::Zap),
    ("connectors.reconnect", IconName::RefreshCw),
    ("project.overview", IconName::LayoutGrid),
    ("routines.runNow", IconName::Play),
    ("routines.openChat", IconName::MessageCircle),
    ("routines.history", IconName::Clock),
    ("explorer.open", IconName::File),
    ("explorer.openInApp", IconName::Maximize2),
    ("explorer.showChanges", IconName::GitBranch),
    ("explorer.reveal", IconName::Folder),
    ("explorer.copyRelative", IconName::Link),
    ("workspace.addToChat", IconName::CornerDownRight),
    ("agent.archive", IconName::Box),
    ("agent.restoreArchived", IconName::Undo2),
    ("servers.add", IconName::Plus),
];

/// The icon of a common action (None: not a common action).
fn action_icon(key: &str) -> Option<IconName> {
    ACTIONS.iter().find(|(k, _)| *k == key).map(|(_, i)| *i)
}

/// A menu's entries, built when it opens (so they read the state of that moment).
pub type Items = Rc<dyn Fn() -> Vec<Entry> + 'static>;

/// Builds a menu's entries.
#[derive(Default)]
pub struct Menu(Vec<Entry>);

impl Menu {
    pub fn item(mut self, label: impl Into<SharedString>, action: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.0.push(Entry::Item {
            label: label.into(),
            icon: None,
            danger: false,
            action: Rc::new(action),
            more: More::default(),
        });
        self
    }

    /// A common action by its i18n key: its label, and its icon from the action table.
    pub fn act(self, key: &str, action: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.item(rust_i18n::t!(key).into_owned(), action).action_icon(key)
    }

    /// A common destructive action by its i18n key (red, with its icon).
    pub fn act_danger(self, key: &str, action: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.danger(rust_i18n::t!(key).into_owned(), action).action_icon(key)
    }

    /// The last item takes its action's icon from the table, if it has one.
    fn action_icon(self, key: &str) -> Self {
        match action_icon(key) {
            Some(name) => self.icon(name),
            None => self,
        }
    }

    /// A destructive action (Delete): red, and red when focused.
    pub fn danger(mut self, label: impl Into<SharedString>, action: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.0.push(Entry::Item {
            label: label.into(),
            icon: None,
            danger: true,
            action: Rc::new(action),
            more: More::default(),
        });
        self
    }

    /// The icon before the last item's label.
    pub fn icon(mut self, name: IconName) -> Self {
        if let Some(Entry::Item { icon, .. }) = self.0.last_mut() {
            *icon = Some(name);
        }
        self
    }

    fn more(mut self, change: impl FnOnce(&mut More)) -> Self {
        if let Some(Entry::Item { more, .. }) = self.0.last_mut() {
            change(more);
        }
        self
    }

    /// A second line under the last item's label (in the danger tone when `danger`).
    pub fn hint(self, text: impl Into<SharedString>, danger: bool) -> Self {
        self.more(|m| {
            m.hint = Some(text.into());
            m.hint_danger = danger;
        })
    }

    /// A dot on the last item's icon: whether what it opens answers now.
    pub fn online(self, online: bool) -> Self {
        self.more(|m| m.online = Some(online))
    }

    /// A check on the last item (the current choice).
    pub fn checked(self, checked: bool) -> Self {
        self.more(|m| m.checked = checked)
    }

    /// The last item's keyboard shortcut, on the right.
    pub fn shortcut(self, keys: impl Into<SharedString>) -> Self {
        self.more(|m| m.shortcut = Some(keys.into()))
    }

    pub fn separator(mut self) -> Self {
        self.0.push(Entry::Separator);
        self
    }

    pub fn build(self) -> Vec<Entry> {
        self.0
    }
}

/// Where a right-click opened the menu (None: closed), and the focus that takes Escape.
struct Open {
    at: Option<Point<Pixels>>,
    focus: FocusHandle,
}

/// Gives `element` a menu on right-click, at the pointer.
pub fn on_right_click<E>(key: &ElementId, element: E, items: Items, window: &mut Window, cx: &mut App) -> AnyElement
where
    E: InteractiveElement + ParentElement + IntoElement + FluentBuilder + 'static,
{
    let state = window.use_keyed_state(ElementId::from(format!("{key}-menu")), cx, |_, cx| Open {
        at: None,
        focus: cx.focus_handle(),
    });
    let (at, focus) = {
        let s = state.read(cx);
        (s.at, s.focus.clone())
    };
    let opener = state.clone();
    let element = element.on_mouse_down(MouseButton::Right, move |event, window, cx| {
        cx.stop_propagation();
        opener.update(cx, |s, cx| {
            s.at = Some(event.position);
            s.focus.focus(window, cx);
            cx.notify();
        });
    });
    let Some(at) = at else {
        return element.into_any_element();
    };
    let close = {
        let state = state.clone();
        Rc::new(move |_: &mut Window, cx: &mut App| {
            state.update(cx, |s, cx| {
                s.at = None;
                cx.notify();
            })
        })
    };
    let (outside, escape) = (close.clone(), close.clone());
    let list = surface(key, items(), close, window, cx)
        .track_focus(&focus)
        .on_mouse_down_out(move |_, window, cx| outside(window, cx))
        .on_key_down(move |event, window, cx| {
            if event.keystroke.key == "escape" {
                escape(window, cx);
            }
        });
    let list = enter(list, key);
    element
        .child(deferred(anchored().position(at).snap_to_window_with_margin(px(8.)).child(list)).with_priority(1))
        .into_any_element()
}

/// A ⋯ button (or any `Button`) that opens the menu under it. Opening is the button's own click, so it is what
/// Enter, Space and assistive technology activate; a press elsewhere, Escape or a pick closes it.
pub fn dropdown(key: impl Into<ElementId>, trigger: Button, items: Items) -> Dropdown {
    Dropdown {
        key: key.into(),
        trigger,
        items,
        anchor: Anchor::TopRight,
    }
}

#[derive(IntoElement)]
pub struct Dropdown {
    key: ElementId,
    trigger: Button,
    items: Items,
    anchor: Anchor,
}

impl Dropdown {
    /// Which corner of the trigger the menu hangs from (a ⋯'s menu from its right, a picker's from its left).
    pub fn anchor(mut self, anchor: Anchor) -> Self {
        self.anchor = anchor;
        self
    }
}

/// A dropdown's open state: where focus was (to give it back), and the trigger's box while open (a press on the
/// trigger is its click, which closes the menu; it is not an outside press, which would close it first and the click
/// would open it again).
struct DropdownState {
    open: bool,
    focus: FocusHandle,
    back: Option<FocusHandle>,
    trigger: Rc<Cell<Bounds<Pixels>>>,
}

impl DropdownState {
    fn toggle(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.open {
            self.close(window, cx);
            return;
        }
        self.back = window.focused(cx);
        self.open = true;
        self.focus.focus(window, cx);
        cx.notify();
    }

    /// Closes it; focus goes back to where it was only if it is still in the menu (a press that landed on
    /// something else has already moved it there).
    fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.open {
            return;
        }
        self.open = false;
        let back = self.back.take();
        if self.focus.contains_focused(window, cx) {
            match back {
                Some(back) => back.focus(window, cx),
                None => window.blur(cx),
            }
        }
        cx.notify();
    }
}

impl RenderOnce for Dropdown {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.key.clone(), cx, |_, cx| DropdownState {
            open: false,
            focus: cx.focus_handle(),
            back: None,
            trigger: Rc::new(Cell::new(Bounds::default())),
        });
        let (open, focus, trigger_box) = {
            let s = state.read(cx);
            (s.open, s.focus.clone(), s.trigger.clone())
        };
        let toggle = state.clone();
        let trigger = self.trigger.selected(open).on_click(move |_, window, cx| {
            toggle.update(cx, |s, cx| s.toggle(window, cx));
        });
        let popup = Popup::new(self.key.clone(), trigger).anchor(self.anchor).offset(px(4.));
        if !open {
            return popup.into_any_element();
        }
        let pick: Action = {
            let state = state.clone();
            Rc::new(move |window, cx| state.update(cx, |s, cx| s.close(window, cx)))
        };
        let (outside, escape) = (state.clone(), state.clone());
        let on_trigger = trigger_box.clone();
        let list = surface(&self.key, (self.items)(), pick, window, cx)
            .track_focus(&focus)
            .on_mouse_down_out(move |event, window, cx| {
                if !on_trigger.get().contains(&event.position) {
                    outside.update(cx, |s, cx| s.close(window, cx));
                }
            })
            .on_key_down(move |event, window, cx| {
                if event.keystroke.key == "escape" {
                    escape.update(cx, |s, cx| s.close(window, cx));
                }
            })
            .test_support();
        popup
            .on_position(move |_, trigger| trigger_box.set(trigger))
            .content(enter(list, &self.key))
            .into_any_element()
    }
}

/// The floating list itself.
fn surface(key: &ElementId, entries: Vec<Entry>, close: Action, window: &mut Window, cx: &mut App) -> Stateful<Div> {
    let p = theme::palette(window);
    // When some rows have an icon, the others keep its room, so every label starts on one line.
    let iconed = entries
        .iter()
        .any(|e| matches!(e, Entry::Item { icon: Some(_), more, .. } if more.hint.is_none()));
    let rows = entries.into_iter().enumerate().map(|(i, entry)| match entry {
        Entry::Separator => div()
            .my(px(space::X1_5))
            .mx(px(space::X2_5))
            .h(px(1.))
            .bg(p.border)
            .into_any_element(),
        Entry::Item {
            label,
            icon: mark,
            danger,
            action,
            more,
        } => {
            let id = ElementId::from(format!("{key}-item-{i}"));
            let bare = mark.is_none();
            let pointer = motion::pointer(&id, window, cx);
            let hovered = pointer.read(cx).hovered;
            let (wash, fg) = match danger {
                true => (p.danger_soft, p.danger),
                false => (p.bg_control, if hovered { p.text } else { p.text_secondary }),
            };
            let bg = motion::color(
                &id,
                "bg",
                if hovered { wash } else { Rgba { a: 0., ..wash } },
                window,
                cx,
            );
            let close = close.clone();
            let row = div()
                .id(id.clone())
                .role(Role::MenuItem)
                .aria_label(label.clone())
                .flex()
                .items_center()
                .gap(px(space::X2))
                .min_h(px(tokens::CONTROL_H)) // a comfortable row: the sidebar's height
                .when(more.hint.is_some(), |r| r.gap(px(space::X3)).py(px(space::X2)))
                .px(px(space::X2_5))
                .rounded(px(tokens::RADIUS_ROW))
                .bg(bg)
                .text_color(fg)
                .when_some(mark, |r, name| {
                    let tone = if hovered && !danger { p.accent_text } else { fg };
                    match (more.hint.is_some(), more.online) {
                        // A two-line row: the icon on a small tile, with its dot.
                        (true, online) => r.child(
                            div()
                                .relative()
                                .flex_none()
                                .flex()
                                .items_center()
                                .justify_center()
                                .size(px(28.))
                                .rounded(px(tokens::RADIUS_ROW))
                                .bg(p.bg_control)
                                .child(icon(name, icon::MD).text_color(tone))
                                .when_some(online, |t, on| {
                                    t.child(
                                        div()
                                            .absolute()
                                            .right(px(-2.))
                                            .bottom(px(-2.))
                                            .size(px(8.))
                                            .rounded_full()
                                            .border_2()
                                            .border_color(p.bg_surface)
                                            .bg(if on { p.success } else { p.danger }),
                                    )
                                }),
                        ),
                        (false, _) => r.child(icon(name, icon::MD).text_color(tone)),
                    }
                })
                .when(bare && iconed, |r| r.child(div().flex_none().size(px(icon::MD))))
                .child(match more.hint {
                    Some(hint) => div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .child(div().truncate().text_color(p.text).child(label))
                        .child(
                            div()
                                .truncate()
                                .type_size(Step::Small)
                                .text_color(if more.hint_danger { p.danger } else { p.text_muted })
                                .child(hint),
                        ),
                    None => div().flex_1().min_w_0().truncate().child(label),
                })
                .when(more.checked, |r| {
                    r.child(icon(IconName::Check, icon::MD).flex_none().text_color(p.accent_text))
                })
                .when_some(more.shortcut.filter(|_| !more.checked), |r, keys| {
                    r.child(
                        div()
                            .flex_none()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(keys),
                    )
                })
                .on_click(move |_, window, cx| {
                    close(window, cx);
                    action(window, cx);
                });
            motion::track(row, &pointer).into_any_element()
        }
    });
    let id = ElementId::from(format!("{key}-surface"));
    layout::panel(id, p)
        .role(Role::Menu)
        .min_w(px(192.))
        .flex()
        .flex_col()
        .children(rows)
}

/// Enters on Zeron's MENU_IN: 140ms, a fade and a 4px rise.
fn enter<E: IntoElement + Styled + 'static>(surface: E, key: &ElementId) -> AnyElement {
    surface
        .with_animation(
            ElementId::from(format!("{key}-enter")),
            Animation::new(motion::ms(motion::MENU_IN_MS)).with_easing(ease_out_quint()),
            |el, t| el.opacity(t).mt(px(space::X1 * (1. - t))),
        )
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use std::{rc::Rc, time::Duration};

    use gpui_kit::{
        AnyWindowHandle, App, AppContext as _, Bounds, Context, Entity, Pixels, Render, Size, TestAppContext, Window,
        WindowBounds, WindowHandle, WindowOptions,
        assets::IconName,
        base::Root,
        div,
        prelude::*,
        px, size,
        test::{TestAppContextExt, TestSupportExt, TestWindowExt},
    };

    use super::{Items, Menu, dropdown};
    use crate::ui::button::Button;

    /// A ⋯ button at the top and a spot well away from its menu at the bottom.
    struct Harness;

    impl Render for Harness {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let items: Items = Rc::new(|| Menu::default().item("Run", |_, _| {}).build());
            div()
                .size_full()
                .flex()
                .flex_col()
                .justify_between()
                .child(div().p_4().child(dropdown(
                    "more",
                    Button::icon_only("more-btn", IconName::Ellipsis, "More"),
                    items,
                )))
                .child(div().id("elsewhere").test_support().size(px(40.)))
        }
    }

    fn open_window(cx: &mut TestAppContext, size: Size<Pixels>) -> WindowHandle<Root> {
        cx.update(|cx| {
            let bounds = Bounds {
                origin: Default::default(),
                size,
            };
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..Default::default()
            };
            let (window, _): (AnyWindowHandle, Entity<Harness>) =
                gpui_kit::open_window(options, cx, |_: &mut Window, cx: &mut App| cx.new(|_| Harness))
                    .expect("open test window");
            window.downcast::<Root>().expect("Base Root")
        })
    }

    async fn menu_is(cx: &mut TestAppContext, window: WindowHandle<Root>, shown: bool) {
        cx.wait_for(window.into(), Duration::from_secs(1), move |window, _| {
            window.try_find("more-surface").is_some() == shown
        })
        .await;
    }

    #[gpui_kit::test]
    async fn the_button_opens_the_menu_and_a_press_elsewhere_escape_or_the_button_closes_it(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let window = open_window(cx, size(px(640.), px(480.)));

        cx.update_window(window.into(), |_, window, cx| {
            window.render_frame(cx);
            assert!(window.try_find("more-surface").is_none(), "closed to begin with");
            window.click("more-btn", cx);
        })
        .unwrap();
        menu_is(cx, window, true).await;

        // A press elsewhere closes it.
        cx.update_window(window.into(), |_, window, cx| window.click("elsewhere", cx))
            .unwrap();
        menu_is(cx, window, false).await;

        // The button opens it and closes it again: the press on the button is its click, not an outside press.
        cx.update_window(window.into(), |_, window, cx| window.click("more-btn", cx))
            .unwrap();
        menu_is(cx, window, true).await;
        cx.update_window(window.into(), |_, window, cx| window.click("more-btn", cx))
            .unwrap();
        menu_is(cx, window, false).await;

        // Escape closes it.
        cx.update_window(window.into(), |_, window, cx| window.click("more-btn", cx))
            .unwrap();
        menu_is(cx, window, true).await;
        cx.update_window(window.into(), |_, window, cx| window.press("escape", cx))
            .unwrap();
        menu_is(cx, window, false).await;
    }
}
