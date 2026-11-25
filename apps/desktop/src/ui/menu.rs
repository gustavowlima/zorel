// Zorel's menu (the web app's src/ui/menu.tsx): one list of actions, opened by a right-click where the pointer is or by a
// ⋯ button under it. It floats on `layout::float` (card radius, inset 8) with 32px rows at the item radius (RADIUS_ITEM), concentric;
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
    /// A small muted title over the items that follow (a filter's "Projects", "Agents"); never highlighted or run.
    Heading(SharedString),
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
    /// A coloured tile with a letter in place of the icon (a workspace's swatch).
    swatch: Option<(Rgba, SharedString)>,
    /// The row's settings (the menu closes first): a gear at the end, named by the label, and a right-click on the
    /// row; a workspace's edit sheet.
    secondary: Option<(SharedString, Action)>,
}

/// What a key does in an open menu: the highlight moves to an entry, or the highlighted entry runs (the menu closes
/// first, as a pick does).
pub enum KeyStep {
    Highlight(usize),
    Run(Action),
}

/// The step a key takes in a menu with `entries`, `highlight` on one of them or on none. Arrows move over the items and
/// wrap (separators are skipped), Home and End go to the first and last, a letter goes to the next item whose label
/// starts with it (typing on), and Enter or Space runs the highlighted item. None for any other key, or for a letter
/// typed with Ctrl, Alt or Cmd, which is a shortcut.
pub fn step(entries: &[Entry], highlight: Option<usize>, keystroke: &Keystroke) -> Option<KeyStep> {
    let items: Vec<usize> = entries
        .iter()
        .enumerate()
        .filter(|(_, e)| matches!(e, Entry::Item { .. }))
        .map(|(i, _)| i)
        .collect();
    let last = items.len().checked_sub(1)?;
    let at = highlight.and_then(|h| items.iter().position(|&i| i == h));
    let typing = !(keystroke.modifiers.control || keystroke.modifiers.alt || keystroke.modifiers.platform);
    let moved = match keystroke.key.as_str() {
        "down" => at.map_or(0, |a| (a + 1) % items.len()),
        "up" => at.map_or(last, |a| (a + last) % items.len()),
        "home" => 0,
        "end" => last,
        "enter" | "space" => {
            return match entries.get(highlight?)? {
                Entry::Item { action, .. } => Some(KeyStep::Run(action.clone())),
                _ => None,
            };
        }
        letter if typing && letter.chars().count() == 1 && letter.chars().all(char::is_alphanumeric) => {
            let wanted = letter.to_lowercase();
            let start = at.map_or(0, |a| a + 1);
            (0..items.len()).map(|n| (start + n) % items.len()).find(|&n| {
                matches!(&entries[items[n]], Entry::Item { label, .. } if label.to_lowercase().starts_with(&wanted))
            })?
        }
        _ => return None,
    };
    Some(KeyStep::Highlight(items[moved]))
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

/// The items' labels with their secondary action's label, if any (tests read a menu through this).
#[cfg(test)]
pub fn labels(entries: &[Entry]) -> Vec<(String, Option<String>)> {
    entries
        .iter()
        .filter_map(|e| match e {
            Entry::Item { label, more, .. } => Some((
                label.to_string(),
                more.secondary.as_ref().map(|(name, _)| name.to_string()),
            )),
            _ => None,
        })
        .collect()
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

    /// A coloured tile with `initial` before the last item's label, in place of an icon.
    pub fn swatch(self, color: Rgba, initial: impl Into<SharedString>) -> Self {
        self.more(|m| m.swatch = Some((color, initial.into())))
    }

    /// The last item's settings: a gear named `label` at its end, and a right-click on it.
    pub fn secondary(self, label: impl Into<SharedString>, action: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.more(|m| m.secondary = Some((label.into(), Rc::new(action))))
    }

    pub fn separator(mut self) -> Self {
        self.0.push(Entry::Separator);
        self
    }

    /// A title over the items that follow.
    pub fn heading(mut self, label: impl Into<SharedString>) -> Self {
        self.0.push(Entry::Heading(label.into()));
        self
    }

    pub fn build(self) -> Vec<Entry> {
        self.0
    }
}

/// Where a right-click opened the menu (None: closed), the focus that takes Escape, and the entry the keys point at.
struct Open {
    at: Option<Point<Pixels>>,
    /// The openings of a placed menu so far: a new one takes focus (see `placed`).
    seq: u64,
    focus: FocusHandle,
    /// Where focus was when it opened: a close that finds focus still in the menu gives it back.
    back: Option<FocusHandle>,
    /// The entry the arrows, Home, End and letters point at; Enter runs it (`step`).
    highlight: Option<usize>,
}

fn open_at(state: &Entity<Open>, at: Point<Pixels>, window: &mut Window, cx: &mut App) {
    state.update(cx, |s, cx| {
        s.at = Some(at);
        s.back = window.focused(cx);
        s.highlight = None;
        s.focus.focus(window, cx);
        cx.notify();
    });
}

fn menu_keys<S: 'static>(
    items: Items,
    state: Entity<S>,
    get: fn(&S) -> Option<usize>,
    set: fn(&mut S, usize),
    close: Action,
) -> impl Fn(&KeyDownEvent, &mut Window, &mut App) + 'static {
    move |event, window, cx| {
        cx.stop_propagation();
        if event.keystroke.key == "escape" {
            close(window, cx);
            return;
        }
        match step(&items(), get(state.read(cx)), &event.keystroke) {
            Some(KeyStep::Highlight(entry)) => state.update(cx, |s, cx| {
                set(s, entry);
                cx.notify();
            }),
            Some(KeyStep::Run(action)) => {
                close(window, cx);
                action(window, cx);
            }
            None => {}
        }
    }
}

/// Gives `element` a menu on right-click, at the pointer. With `painted` (where the element was last drawn), the Menu
/// key and Shift+F10 open it under the element too: the keyboard's way to the same menu.
pub fn on_right_click<E>(
    key: &ElementId,
    element: E,
    items: Items,
    painted: Option<Rc<Cell<Bounds<Pixels>>>>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement
where
    E: InteractiveElement + ParentElement + IntoElement + FluentBuilder + 'static,
{
    let state = window.use_keyed_state(ElementId::from(format!("{key}-menu")), cx, |_, cx| Open {
        at: None,
        seq: 0,
        focus: cx.focus_handle(),
        back: None,
        highlight: None,
    });
    let (at, focus) = {
        let s = state.read(cx);
        (s.at, s.focus.clone())
    };
    let opener = state.clone();
    let element = element.on_mouse_down(MouseButton::Right, move |event, window, cx| {
        cx.stop_propagation();
        open_at(&opener, event.position, window, cx);
    });
    // The state is read at render time: a key listener can't reach keyed state (it is scoped to the element path).
    let element = match painted {
        Some(painted) => {
            let opener = state.clone();
            element.on_key_down(move |event, window, cx| {
                let key = event.keystroke.key.as_str();
                if key != "menu" && !(key == "f10" && event.keystroke.modifiers.shift) {
                    return;
                }
                cx.stop_propagation();
                open_at(&opener, painted.get().bottom_left(), window, cx);
            })
        }
        None => element,
    };
    let Some(at) = at else {
        return element.into_any_element();
    };
    let close: Action = {
        let state = state.clone();
        Rc::new(move |window: &mut Window, cx: &mut App| {
            state.update(cx, |s, cx| {
                s.at = None;
                // Focus goes back to the row it opened from, if the menu still holds it (a press elsewhere moved it).
                if let Some(back) = s.back.take()
                    && s.focus.contains_focused(window, cx)
                {
                    back.focus(window, cx);
                }
                cx.notify();
            })
        })
    };
    let list = menu_list(key, items, close, state, &focus, window, cx);
    element
        .child(
            deferred(
                anchored()
                    .position(at)
                    .snap_to_window_with_margin(px(space::X2))
                    .child(list),
            )
            .with_priority(1),
        )
        .into_any_element()
}

/// The menu's list: its entries, its keys, and a press outside, which runs `close`. The right-click menu and a placed
/// menu share it.
fn menu_list(
    key: &ElementId,
    items: Items,
    close: Action,
    state: Entity<Open>,
    focus: &FocusHandle,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let highlight = state.read(cx).highlight;
    let outside = close.clone();
    let list = surface(key, items(), close.clone(), highlight, window, cx)
        .test_support()
        .track_focus(focus)
        .on_mouse_down_out(move |_, window, cx| outside(window, cx))
        .on_key_down(menu_keys(
            items,
            state,
            |s| s.highlight,
            |s, i| s.highlight = Some(i),
            close,
        ))
        .on_click(|_, _, cx| cx.stop_propagation());
    motion::enter(
        list,
        ElementId::from(format!("{key}-enter")),
        motion::MENU_IN_MS,
        space::X1,
    )
    .into_any_element()
}

/// A menu at a point of the window (its owner's, from its own events), kept inside the window as the right-click one is.
/// The owner decides when it is open, and `close` closes it. A new opening (a new `seq`) takes focus, so Escape and the
/// arrows reach it.
pub fn placed(
    key: &ElementId,
    point: Point<Pixels>,
    seq: u64,
    items: Items,
    close: Action,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let state = window.use_keyed_state(ElementId::from(format!("{key}-menu")), cx, |_, cx| Open {
        at: None,
        seq: 0,
        focus: cx.focus_handle(),
        back: None,
        highlight: None,
    });
    let focus = state.read(cx).focus.clone();
    if state.read(cx).seq != seq {
        // Drawing, not a change anyone else reads: the opening is recorded without a redraw, then focused.
        state.update(cx, |s, _| s.seq = seq);
        focus.focus(window, cx);
    }
    let list = menu_list(key, items, close, state, &focus, window, cx);
    deferred(
        anchored()
            .position(point)
            .snap_to_window_with_margin(px(space::X2))
            .child(list),
    )
    .with_priority(1)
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

/// A dropdown's open state: where focus was (to give it back), the trigger's box while open (a press on the trigger is
/// its click, which closes the menu; it is not an outside press, which would close it first and the click would open
/// it again), and the entry the keys point at.
struct DropdownState {
    open: bool,
    focus: FocusHandle,
    back: Option<FocusHandle>,
    trigger: Rc<Cell<Bounds<Pixels>>>,
    highlight: Option<usize>,
}

impl DropdownState {
    fn toggle(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.open {
            self.close(window, cx);
            return;
        }
        self.back = window.focused(cx);
        self.open = true;
        self.highlight = None;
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
            highlight: None,
        });
        let (open, focus, trigger_box, highlight) = {
            let s = state.read(cx);
            (s.open, s.focus.clone(), s.trigger.clone(), s.highlight)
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
        let outside = state.clone();
        let on_trigger = trigger_box.clone();
        let list = surface(&self.key, (self.items)(), pick.clone(), highlight, window, cx)
            .track_focus(&focus)
            .on_mouse_down_out(move |event, window, cx| {
                if !on_trigger.get().contains(&event.position) {
                    outside.update(cx, |s, cx| s.close(window, cx));
                }
            })
            .on_key_down(menu_keys(
                self.items,
                state,
                |s| s.highlight,
                |s, i| s.highlight = Some(i),
                pick,
            ))
            .test_support();
        popup
            .on_position(move |_, trigger| trigger_box.set(trigger))
            .content(motion::enter(
                list,
                ElementId::from(format!("{}-enter", self.key)),
                motion::MENU_IN_MS,
                space::X1,
            ))
            .into_any_element()
    }
}

/// The floating list itself.
fn surface(
    key: &ElementId,
    entries: Vec<Entry>,
    close: Action,
    highlight: Option<usize>,
    window: &mut Window,
    cx: &mut App,
) -> Stateful<Div> {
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
        Entry::Heading(label) => div()
            .px(px(space::X2_5))
            .pt(px(space::X2))
            .pb(px(space::X0_5))
            .type_step(Step::Label)
            .text_color(p.text_muted)
            .child(label)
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
            // The entry the keys point at is lit like a hovered one: a focused row speaks the same voice.
            let lit = hovered || highlight == Some(i);
            // The current entry is selected the way the sidebar selects its open row: the select wash, lit text.
            let selected = more.checked && !danger;
            let (wash, fg) = match danger {
                true => (p.danger_soft, p.danger),
                false if selected => (p.select, p.text),
                false => (p.bg_control, if lit { p.text } else { p.text_secondary }),
            };
            let bg = motion::color(
                &id,
                "bg",
                if lit || selected { wash } else { Rgba { a: 0., ..wash } },
                window,
                cx,
            );
            let close = close.clone();
            let row = div()
                .id(id.clone())
                .test_support()
                .role(Role::MenuItem)
                .aria_label(label.clone())
                // The menu keeps keyboard focus; the entry the keys point at is its active descendant (AccessKit).
                .when(highlight == Some(i), |r| r.aria_active_descendant())
                .flex()
                .items_center()
                .gap(px(space::X2))
                .min_h(px(tokens::CONTROL_H)) // a comfortable row: the sidebar's height
                .when(more.hint.is_some(), |r| r.gap(px(space::X3)).py(px(space::X2)))
                .px(px(space::X2_5))
                .rounded(px(tokens::RADIUS_ITEM))
                .bg(bg)
                .text_color(fg)
                .when_some(mark, |r, name| {
                    let tone = if lit && !danger { p.accent_text } else { fg };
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
                                            .size(px(space::X2))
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
                // A swatch already fills the icon's place: no spacer beside it (it pushed the label away).
                .when(bare && iconed && more.swatch.is_none(), |r| {
                    r.child(div().flex_none().size(px(icon::MD)))
                })
                .when_some(more.swatch, |r, (color, initial)| {
                    r.child(swatch(color, initial, px(space::X7), p))
                })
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
                .when_some(more.shortcut.filter(|_| !more.checked), |r, keys| {
                    r.child(
                        div()
                            .flex_none()
                            .type_size(Step::Small)
                            .text_color(p.text_muted)
                            .child(keys),
                    )
                })
                .when_some(more.secondary, |r, (name, secondary)| {
                    let (gear_close, gear) = (close.clone(), secondary.clone());
                    let close = close.clone();
                    r.child(
                        Button::icon_only(format!("{key}-item-{i}-settings"), IconName::Settings, name)
                            .variant(crate::ui::button::Variant::Ghost)
                            .size(crate::ui::button::Size::Sm)
                            .on_click(move |_, window, cx| {
                                cx.stop_propagation();
                                gear_close(window, cx);
                                gear(window, cx);
                            }),
                    )
                    .on_mouse_down(MouseButton::Right, move |_, window, cx| {
                        cx.stop_propagation();
                        close(window, cx);
                        secondary(window, cx);
                    })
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

/// A workspace's swatch: its hue as a tile with its initial in the agents' ink (`on-agent`).
pub fn swatch(color: Rgba, initial: SharedString, size: Pixels, p: &tokens::Palette) -> Div {
    let large = size >= px(space::X7);
    div()
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .size(size)
        .rounded(px(tokens::RADIUS_TAG))
        .bg(color)
        .text_color(p.bg_frame)
        .font_weight(FontWeight::SEMIBOLD)
        .type_size(if large { Step::Body } else { Step::Label })
        .child(initial)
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

    use std::cell::RefCell;

    use super::{Items, KeyStep, Menu, dropdown, step};
    use crate::ui::button::Button;

    /// A ⋯ button at the top and a spot well away from its menu at the bottom; the menu's entries are the test's.
    struct Harness {
        items: Items,
    }

    impl Render for Harness {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div()
                .size_full()
                .flex()
                .flex_col()
                .justify_between()
                .child(div().p_4().child(dropdown(
                    "more",
                    Button::icon_only("more-btn", IconName::Ellipsis, "More"),
                    self.items.clone(),
                )))
                .child(div().id("elsewhere").test_support().size(px(40.)))
        }
    }

    /// The size of the test windows: a menu needs room to open below its button.
    fn window_size() -> Size<Pixels> {
        size(px(640.), px(480.))
    }

    fn open_window(cx: &mut TestAppContext, size: Size<Pixels>, items: Items) -> WindowHandle<Root> {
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
                gpui_kit::open_window(options, cx, move |_: &mut Window, cx: &mut App| {
                    cx.new(|_| Harness { items })
                })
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
        let items: Items = Rc::new(|| Menu::default().item("Run", |_, _| {}).build());
        let window = open_window(cx, window_size(), items);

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

    /// Three items and a separator between two of them: the keys move over the items, Enter runs the one they point at.
    fn open_picks(cx: &mut TestAppContext, log: Rc<RefCell<Vec<&'static str>>>) -> WindowHandle<Root> {
        let items: Items = Rc::new(move || {
            let (open, rename, delete) = (log.clone(), log.clone(), log.clone());
            Menu::default()
                .item("Open", move |_, _| open.borrow_mut().push("open"))
                .item("Rename", move |_, _| rename.borrow_mut().push("rename"))
                .separator()
                .danger("Delete", move |_, _| delete.borrow_mut().push("delete"))
                .build()
        });
        open_window(cx, window_size(), items)
    }

    /// The keys over a menu without a window: arrows wrap and skip the separator, Home and End jump, a letter goes to
    /// the next item that starts with it, Enter runs the highlighted item, and a shortcut (Cmd+R) is not typing.
    #[test]
    fn the_keys_move_over_the_items_and_type_to_one() {
        let entries = Menu::default()
            .item("Open", |_, _| {})
            .item("Rename", |_, _| {})
            .separator()
            .danger("Delete", |_, _| {})
            .build();
        let key = |k: &'static str| gpui_kit::Keystroke::parse(k).expect("a keystroke");
        let moved = |highlight: Option<usize>, k: &'static str| match step(&entries, highlight, &key(k)) {
            Some(KeyStep::Highlight(i)) => Some(i),
            _ => None,
        };
        assert_eq!(moved(None, "down"), Some(0), "Down from nothing takes the first item");
        assert_eq!(moved(Some(1), "down"), Some(3), "the separator is skipped");
        assert_eq!(moved(Some(3), "down"), Some(0), "Down past the last wraps");
        assert_eq!(moved(None, "up"), Some(3), "Up from nothing takes the last item");
        assert_eq!(moved(Some(0), "up"), Some(3), "Up past the first wraps");
        assert_eq!(moved(Some(0), "end"), Some(3));
        assert_eq!(moved(Some(3), "home"), Some(0));
        assert_eq!(
            moved(Some(0), "r"),
            Some(1),
            "a letter takes the next item that starts with it"
        );
        assert_eq!(moved(None, "d"), Some(3));
        assert_eq!(moved(Some(0), "x"), None, "no item starts with it");
        assert_eq!(moved(Some(0), "cmd-r"), None, "a shortcut is not typing");
        assert!(matches!(step(&entries, Some(0), &key("enter")), Some(KeyStep::Run(_))));
        assert!(matches!(step(&entries, Some(3), &key("space")), Some(KeyStep::Run(_))));
        assert!(
            step(&entries, None, &key("enter")).is_none(),
            "nothing highlighted, nothing runs"
        );
        assert!(
            step(&entries, Some(2), &key("enter")).is_none(),
            "a separator does not run"
        );
    }

    /// Down and Up move the highlight over a dropdown's items, Home and End jump to the ends, a letter types to an item,
    /// Enter runs the one highlighted and closes the menu, and Escape closes it without running anything.
    #[gpui_kit::test]
    async fn the_keys_move_the_highlight_and_enter_runs_the_item_it_points_at(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let log = Rc::new(RefCell::new(Vec::new()));
        let window = open_picks(cx, log.clone());
        let press = |cx: &mut TestAppContext, key: &'static str| {
            cx.update_window(window.into(), |_, window, cx| window.press(key, cx))
                .expect("the window is open");
        };
        let open = |cx: &mut TestAppContext| {
            cx.update_window(window.into(), |_, window, cx| window.click("more-btn", cx))
                .expect("the window is open");
        };

        open(cx);
        menu_is(cx, window, true).await;
        press(cx, "down");
        press(cx, "enter");
        menu_is(cx, window, false).await;
        assert_eq!(*log.borrow(), ["open"], "Down then Enter runs the first item");

        open(cx);
        menu_is(cx, window, true).await;
        press(cx, "end");
        press(cx, "up");
        press(cx, "enter");
        menu_is(cx, window, false).await;
        assert_eq!(
            *log.borrow(),
            ["open", "rename"],
            "End then Up runs the item before the last"
        );

        open(cx);
        menu_is(cx, window, true).await;
        press(cx, "d");
        press(cx, "enter");
        menu_is(cx, window, false).await;
        assert_eq!(
            *log.borrow(),
            ["open", "rename", "delete"],
            "a letter types to the item that starts with it"
        );

        open(cx);
        menu_is(cx, window, true).await;
        press(cx, "down");
        press(cx, "escape");
        menu_is(cx, window, false).await;
        assert_eq!(
            log.borrow().len(),
            3,
            "Escape closes without running the highlighted item"
        );
    }
}
