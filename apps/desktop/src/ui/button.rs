// Zorel's button (the web app's src/ui/button.tsx) on gpui-base's unstyled Button, which owns the behaviour: pointer,
// Enter/Space activation, focus, disabled, accessibility role. Every button in the app is this one, so heights and
// radii come from one scale (styles.css --z-control-h*, --z-radius-control*): Xs 24, Sm 26 (radius 8), Md 32 and
// Lg 36 (radius 10). Variants: Primary (the solid accent, the one main action), Secondary (a control wash, the
// default), Ghost (quiet: muted until hovered), Destructive, DangerGhost (a quiet destructive one), Chosen (a filter that is set: accent-soft), Link (inline in a line of text: the secondary tone, no
// wash or padding, brighter and underlined on hover; it takes the size of the text around it). An icon-only button is square; `round` makes it a
// circle (Send). It can be a popover's trigger (`Selectable`: open = the hovered wash stays), or a menu's (`menu`: the
// same, and screen readers hear that it opens a menu and whether it's open).
use gpui_kit::{
    assets::IconName,
    base::Button as BaseButton,
    component::{Selectable, tooltip::Tooltip},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;

use crate::ui::icon::{self, icon};
use crate::ui::space;
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme::{self, tokens},
    ui::motion,
};

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Variant {
    Primary,
    #[default]
    Secondary,
    Ghost,
    Destructive,
    Link,
    /// A control holding a choice that narrows the page (a filter that is set): the accent's soft wash, its text tone.
    Chosen,
    /// A quiet destructive action beside others (Review's Forget): the danger text, its soft wash only on hover.
    DangerGhost,
    /// A picker's pill (the model trigger): the control fill at rest, the secondary tone, the control radius.
    Pill,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Size {
    Xs,
    Sm,
    #[default]
    Md,
    Lg,
}

impl Size {
    /// (height, horizontal padding, radius, icon size).
    fn metrics(self) -> (f32, f32, f32, f32) {
        match self {
            Size::Xs => (tokens::CONTROL_H_XS, 8., tokens::RADIUS_CONTROL_SM, icon::SM),
            Size::Sm => (tokens::CONTROL_H_SM, 10., tokens::RADIUS_CONTROL_SM, icon::MD),
            Size::Md => (tokens::CONTROL_H, 12., tokens::RADIUS_CONTROL, icon::MD),
            Size::Lg => (tokens::CONTROL_H_LG, 16., tokens::RADIUS_CONTROL, icon::MD),
        }
    }
}

type OnClick = Box<dyn Fn(&ClickEvent, &mut Window, &mut App) + 'static>;

#[derive(IntoElement)]
pub struct Button {
    id: ElementId,
    label: Option<SharedString>,
    icon: Option<IconName>,
    /// Any mark before the label (a provider's logo), instead of an icon.
    leading: Option<AnyElement>,
    /// An icon after the label (a picker's chevron), in the muted tone.
    trailing: Option<IconName>,
    /// Draws the stop glyph (a filled square in the text colour) instead of an icon.
    stop: bool,
    /// What the button is called when it shows only an icon (also its tooltip).
    name: Option<SharedString>,
    tooltip: Option<SharedString>,
    variant: Variant,
    size: Size,
    round: bool,
    open: bool,
    /// It opens a menu (`open`: the menu is showing).
    menu: bool,
    disabled: bool,
    /// Whether Tab stops on it (false inside a tree, which has one Tab stop: its rows' own buttons are reached by
    /// the row's menu, and by the pointer).
    tab_stop: bool,
    on_click: Option<OnClick>,
    /// The focus handle the button tracks (a dialog's confirm action, focused when it opens).
    focus: Option<FocusHandle>,
}

impl Button {
    pub fn new(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Self {
        Self::bare(id).label(label)
    }

    /// An icon-only button, square at its height; `name` is what screen readers hear and the tooltip shows.
    pub fn icon_only(id: impl Into<ElementId>, icon: IconName, name: impl Into<SharedString>) -> Self {
        let name = name.into();
        let mut b = Self::bare(id);
        b.icon = Some(icon);
        b.tooltip = Some(name.clone());
        b.name = Some(name);
        b.variant = Variant::Ghost;
        b
    }

    /// An icon-only button whose mark is any element (a ring, a face): square at its height, named for readers.
    pub fn mark(id: impl Into<ElementId>, mark: impl IntoElement, name: impl Into<SharedString>) -> Self {
        let name = name.into();
        let mut b = Self::bare(id);
        b.leading = Some(mark.into_any_element());
        b.tooltip = Some(name.clone());
        b.name = Some(name);
        b.variant = Variant::Ghost;
        b
    }

    /// Stop: a filled square, round, icon-only (a reply's Stop, the composer's while a reply runs).
    pub fn stop(id: impl Into<ElementId>, name: impl Into<SharedString>) -> Self {
        let name = name.into();
        let mut b = Self::bare(id);
        b.stop = true;
        b.round = true;
        b.tooltip = Some(name.clone());
        b.name = Some(name);
        b.variant = Variant::Ghost;
        b
    }

    fn bare(id: impl Into<ElementId>) -> Self {
        Self {
            id: id.into(),
            label: None,
            icon: None,
            leading: None,
            trailing: None,
            stop: false,
            name: None,
            tooltip: None,
            variant: Variant::default(),
            size: Size::default(),
            round: false,
            open: false,
            menu: false,
            disabled: false,
            tab_stop: true,
            on_click: None,
            focus: None,
        }
    }

    pub fn label(mut self, label: impl Into<SharedString>) -> Self {
        self.label = Some(label.into());
        self
    }

    /// A leading icon beside the label.
    pub fn icon(mut self, icon: IconName) -> Self {
        self.icon = Some(icon);
        self
    }

    pub fn trailing(mut self, icon: IconName) -> Self {
        self.trailing = Some(icon);
        self
    }

    pub fn leading(mut self, element: impl IntoElement) -> Self {
        self.leading = Some(element.into_any_element());
        self
    }

    /// Screen readers' name when it differs from the label.
    pub fn name(mut self, name: impl Into<SharedString>) -> Self {
        self.name = Some(name.into());
        self
    }

    pub fn tooltip(mut self, tooltip: impl Into<SharedString>) -> Self {
        self.tooltip = Some(tooltip.into());
        self
    }

    /// No tooltip, still named for screen readers (the name is its accessibility label).
    pub fn without_tooltip(mut self) -> Self {
        self.tooltip = None;
        self
    }

    pub fn variant(mut self, variant: Variant) -> Self {
        self.variant = variant;
        self
    }

    pub fn size(mut self, size: Size) -> Self {
        self.size = size;
        self
    }

    /// A circle (icon-only) or a pill.
    pub fn round(mut self) -> Self {
        self.round = true;
        self
    }

    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Whether Tab stops on it (true by default). A button inside a tree's row passes false: the tree is one Tab stop.
    pub fn tab_stop(mut self, tab_stop: bool) -> Self {
        self.tab_stop = tab_stop;
        self
    }

    /// It opens a menu, showing now when `open` (the hovered wash stays, as a popover's trigger). GPUI has no
    /// aria-haspopup, so "Opens a menu" is its description; the expanded state is set too, which Windows and Linux
    /// read, and the description says "Menu open" while it shows, for VoiceOver (AccessKit's macOS adapter doesn't read
    /// expanded yet).
    pub fn menu(mut self, open: bool) -> Self {
        self.menu = true;
        self.open = open;
        self
    }

    /// The button tracks this focus handle, so a caller can focus it (a dialog's confirm action when it opens).
    pub fn focus_handle(mut self, handle: &FocusHandle) -> Self {
        self.focus = Some(handle.clone());
        self
    }

    pub fn on_click(mut self, handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Self {
        self.on_click = Some(Box::new(handler));
        self
    }
}

impl Selectable for Button {
    fn selected(mut self, selected: bool) -> Self {
        self.open = selected;
        self
    }

    fn is_selected(&self) -> bool {
        self.open
    }
}

impl RenderOnce for Button {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        // (background, text, hovered background, hovered text) per variant.
        let (bg, fg, hover_bg, hover_fg) = match self.variant {
            Variant::Primary => (p.accent, p.on_accent, p.accent_hover, p.on_accent),
            Variant::Secondary => (p.bg_control, p.text, p.bg_control_hover, p.text),
            Variant::Ghost => (
                Rgba { a: 0., ..p.bg_control },
                p.text_secondary,
                p.bg_control_hover,
                p.text,
            ),
            Variant::Destructive => (Rgba { a: 0., ..p.danger_soft }, p.danger, p.danger_soft, p.danger),
            Variant::Link => (
                Rgba { a: 0., ..p.bg_control },
                p.text_secondary,
                Rgba { a: 0., ..p.bg_control },
                p.text,
            ),
            Variant::Pill => (p.bg_control, p.text_secondary, p.bg_control_hover, p.text),
            Variant::Chosen => (p.accent_soft, p.accent_text, p.accent_soft, p.text),
            Variant::DangerGhost => (Rgba { a: 0., ..p.danger_soft }, p.danger, p.danger_soft, p.danger),
        };
        let link = self.variant == Variant::Link;
        let (height, pad, radius, icon_size) = self.size.metrics();
        let radius = if self.variant == Variant::Pill {
            tokens::RADIUS_CONTROL
        } else {
            radius
        };
        let icon_only = self.label.is_none();
        // Hover and press ease the colours; a press sinks the button a pixel on a spring.
        let pointer = motion::pointer(&self.id, window, cx);
        let state = *pointer.read(cx);
        let live = !self.disabled;
        let (bg_target, fg_target) = if live && (state.hovered || self.open) {
            (hover_bg, hover_fg)
        } else {
            (bg, fg)
        };
        let bg_now = motion::color(&self.id, "bg", bg_target, window, cx);
        let fg_now = motion::color(&self.id, "fg", fg_target, window, cx);
        let sink = motion::sink(&self.id, live && state.pressed, window, cx);
        let name = self.name.clone().or(self.label.clone()).unwrap_or_default();
        let menu = self.menu.then(|| {
            let says = if self.open {
                t!("common.menuOpen")
            } else {
                t!("common.opensMenu")
            };
            (self.open, says.into_owned())
        });
        // A small ghost button and an icon-only one keep their drawn size but reach 44px: the button itself is the
        // 44px box (so the click, focus and keys stay on it), pulled back by a negative margin so the layout is
        // unchanged, and the visible box is a child inside it.
        let reach = match self.size {
            Size::Xs => px(tokens::HIT_REACH_XS),
            Size::Sm => px(tokens::HIT_REACH_SM),
            Size::Md => px(tokens::HIT_REACH_MD),
            Size::Lg => Pixels::ZERO,
        };
        let extended =
            !link && f32::from(reach) > 0. && (icon_only || (self.variant == Variant::Ghost && self.size == Size::Xs));
        let visual = div()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .gap(px(space::X1_5))
            .when(!link, |b| b.h(px(height)))
            .map(|b| match (link, icon_only) {
                (true, _) => b.gap(px(space::X1)),
                (false, true) => b.w(px(height)),
                (false, false) => b.px(px(pad)),
            })
            .rounded(px(if self.round { height / 2. } else { radius }))
            .bg(bg_now)
            .text_color(fg_now)
            .when(!link && (self.size == Size::Sm || self.size == Size::Xs), |b| {
                b.type_size(Step::Body)
            })
            .when(link && live && state.hovered, |b| b.underline())
            .font_weight(FontWeight::MEDIUM)
            .when(self.disabled, |b| b.opacity(0.5))
            .when_some(self.icon, |b, name| {
                let size = if link { icon::XS } else { icon_size };
                b.child(icon(name, size).text_color(fg_now))
            })
            .when(self.stop, |b| {
                b.child(div().size(px(icon_size * 0.7)).rounded(px(2.)).bg(fg_now))
            })
            .children(self.leading)
            .when_some(self.label, |b, label| b.child(div().min_w_0().truncate().child(label)))
            .when_some(self.trailing, |b, name| {
                b.child(icon(name, icon::SM).flex_none().text_color(p.text_muted))
            });
        let button = BaseButton::new(self.id)
            .tab_stop(self.tab_stop)
            .disabled(self.disabled)
            .accessibility_label(name)
            .when_some(self.focus, |b, handle| b.track_focus(&handle))
            .when_some(menu, |b, (open, says)| b.aria_expanded(open).aria_description(says))
            .relative()
            .top(sink)
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .when(extended, |b| b.p(reach).m(-reach))
            // A button's press is its own: the row or card around it doesn't act too.
            .when_some(self.on_click, |b, handler| {
                b.on_click(move |e, window, cx| {
                    cx.stop_propagation();
                    handler(e, window, cx)
                })
            })
            .child(visual);
        let button = motion::track(button, &pointer);
        match self.tooltip {
            // An open one (its menu or popover is showing) has no tooltip: it would sit over what it opened.
            Some(tip) if !self.open => button
                .tooltip(move |window, cx| Tooltip::new(tip.clone()).build(window, cx))
                .into_any_element(),
            _ => button.into_any_element(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use gpui_kit::assets::IconName;

    use super::Button;

    /// The constructors whose name is what a screen reader hears and the tooltip shows, with the position of that name
    /// among their arguments (`new`'s second argument is the label: an empty one leaves an icon-only button unnamed).
    const NAMED: &[(&str, usize)] = &[
        ("Button::icon_only(", 2),
        ("Button::mark(", 2),
        ("Button::stop(", 1),
        ("Button::new(", 1),
    ];

    /// The `.rs` files under `dir`, recursively.
    fn sources(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).expect("the source folder") {
            let path = entry.expect("a directory entry").path();
            if path.is_dir() {
                sources(&path, out);
            } else if path.extension().is_some_and(|e| e == "rs") {
                out.push(path);
            }
        }
    }

    /// The arguments of the call whose `(` is at byte `open` of `text`: top-level commas split them, a string literal
    /// stays whole, and the call's closing bracket ends them. Trimmed; an empty argument (a trailing comma) is dropped.
    fn arguments(text: &str, open: usize) -> Vec<String> {
        let mut args = vec![String::new()];
        let (mut depth, mut quoted, mut escaped) = (0usize, false, false);
        for c in text[open + 1..].chars() {
            if quoted {
                if escaped {
                    escaped = false;
                } else if c == '\\' {
                    escaped = true;
                } else if c == '"' {
                    quoted = false;
                }
                args.last_mut().expect("an argument").push(c);
                continue;
            }
            match c {
                ')' | ']' | '}' if depth == 0 => break,
                ',' if depth == 0 => {
                    args.push(String::new());
                    continue;
                }
                '(' | '[' | '{' => depth += 1,
                ')' | ']' | '}' => depth -= 1,
                '"' => quoted = true,
                _ => {}
            }
            args.last_mut().expect("an argument").push(c);
        }
        args.iter()
            .map(|a| a.trim().to_string())
            .filter(|a| !a.is_empty())
            .collect()
    }

    /// Every icon-only button in the app is named, so its tooltip (and its name for a screen reader) says what it does.
    /// The scan reads the sources: a call whose name is missing or empty is listed by file and line.
    #[test]
    fn every_icon_only_button_is_named_for_its_tooltip() {
        let mut files = Vec::new();
        sources(&Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut files);
        let (mut found, mut unnamed) = (0usize, Vec::new());
        for file in &files {
            // This file's own table spells the constructors out: it is not a call.
            if file.ends_with("ui/button.rs") {
                continue;
            }
            let text = std::fs::read_to_string(file).expect("a source file");
            for (constructor, name_at) in NAMED {
                for (open, _) in text.match_indices(constructor) {
                    // `BaseButton::new(` is another type's constructor.
                    if text[..open]
                        .chars()
                        .last()
                        .is_some_and(|c| c.is_alphanumeric() || c == '_')
                    {
                        continue;
                    }
                    let line_start = text[..open].rfind('\n').map_or(0, |i| i + 1);
                    if text[line_start..].trim_start().starts_with("//") {
                        continue;
                    }
                    found += 1;
                    let args = arguments(&text, open + constructor.len() - 1);
                    // A gpui-kit button takes its name on its chain (`.accessibility_label(…)`), not as an argument.
                    let named_on_chain = text[open..]
                        .split(';')
                        .next()
                        .is_some_and(|stmt| stmt.contains(".accessibility_label("));
                    if !named_on_chain && args.get(*name_at).is_none_or(|name| name.is_empty() || name == "\"\"") {
                        let line = text[..open].matches('\n').count() + 1;
                        let at = file.strip_prefix(env!("CARGO_MANIFEST_DIR")).unwrap_or(file);
                        unnamed.push(format!("{}:{line} {constructor}", at.display()));
                    }
                }
            }
        }
        assert!(found > 50, "the scan read the sources' buttons (it found {found})");
        assert!(
            unnamed.is_empty(),
            "buttons without a name (no tooltip): {}",
            unnamed.join(", ")
        );
    }

    #[test]
    fn an_icon_only_button_shows_its_name_as_its_tooltip() {
        let button = Button::icon_only("close", IconName::Close, "Close");
        assert_eq!(button.tooltip.as_deref(), Some("Close"));
        assert_eq!(button.name.as_deref(), Some("Close"));
    }
}
