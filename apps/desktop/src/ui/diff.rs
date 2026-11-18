// One file's diff, unified (the web's DiffView, without its syntax colours): each hunk under a quiet separator, every
// line with its old and new numbers, added lines on the success tint, removed on the danger tint, context plain; long
// lines wrap. The patch is parsed once by the caller (`parse`), so drawing is cheap.
use std::rc::Rc;

use crate::ui::type_scale::{Step, TypeStep};
use gpui_kit::{prelude::FluentBuilder, *};

use crate::{
    theme::{self, tokens},
    ui::{code::MONO, layout, space},
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Context,
    Added,
    Removed,
    /// A hunk's "@@ -a,b +c,d @@" line.
    Hunk,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub kind: Kind,
    pub old: Option<u32>,
    pub new: Option<u32>,
    pub text: String,
}

/// A unified patch's lines with their numbers (file headers dropped; "\ No newline" notes dropped).
pub fn parse(patch: &str) -> Vec<Line> {
    let (mut old, mut new) = (0u32, 0u32);
    let mut out = Vec::new();
    let mut in_hunk = false;
    for raw in patch.lines() {
        if let Some(rest) = raw.strip_prefix("@@") {
            // "@@ -12,7 +12,9 @@ fn x()": where each side starts.
            let mut parts = rest.split_whitespace();
            let start = |s: Option<&str>, sign: char| {
                s.and_then(|s| s.strip_prefix(sign))
                    .and_then(|s| s.split(',').next())
                    .and_then(|n| n.parse::<u32>().ok())
                    .unwrap_or(1)
            };
            old = start(parts.next(), '-');
            new = start(parts.next(), '+');
            in_hunk = true;
            out.push(Line {
                kind: Kind::Hunk,
                old: None,
                new: None,
                text: raw.to_string(),
            });
            continue;
        }
        if !in_hunk || raw.starts_with('\\') {
            continue; // the file headers before the first hunk, and "\ No newline at end of file"
        }
        let (kind, text) = match raw.chars().next() {
            Some('+') => (Kind::Added, &raw[1..]),
            Some('-') => (Kind::Removed, &raw[1..]),
            Some(' ') => (Kind::Context, &raw[1..]),
            _ => (Kind::Context, raw),
        };
        let (o, n) = match kind {
            Kind::Added => (None, Some(new)),
            Kind::Removed => (Some(old), None),
            _ => (Some(old), Some(new)),
        };
        if kind != Kind::Added {
            old += 1;
        }
        if kind != Kind::Removed {
            new += 1;
        }
        out.push(Line {
            kind,
            old: o,
            new: n,
            text: text.to_string(),
        });
    }
    out
}

/// Draws parsed lines.
pub fn render(lines: &[Line], window: &Window) -> AnyElement {
    render_picking("", lines, window, None, None::<PickFn>, None)
}

/// What a press, a drag or a release on the diff means to a pick (lines to comment on): where it starts, where it moves,
/// and the end of the drag.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Phase {
    Start,
    Extend,
    End,
}

/// A pick's handler: the line the pointer is on (the release names none), the phase, then the window and the app.
pub type PickFn = Rc<dyn Fn(usize, Phase, &mut Window, &mut App)>;

/// `key` names the lines' element ids (one diff per key on screen).
/// Draws parsed lines, with interactive picking when `on_pick` is given: a press on a line starts a pick there, a drag
/// over the lines extends it, and the release ends it. The picked lines (inclusive, either way round) take a tint;
/// `below` is drawn under the line at its index (a pick's comment box). Hunk lines can't be picked.
pub fn render_picking(
    key: &str,
    lines: &[Line],
    window: &Window,
    picked: Option<(usize, usize)>,
    on_pick: impl Into<Option<PickFn>>,
    below: Option<(usize, AnyElement)>,
) -> AnyElement {
    let on_pick = on_pick.into();
    let p = theme::palette(window);
    let number = |n: Option<u32>| {
        div()
            .flex_none()
            .w(px(layout::DIFF_NUM_W))
            .pr(px(space::X1_5))
            .text_right()
            .text_color(p.text_dim)
            .child(n.map(|n| n.to_string()).unwrap_or_default())
    };
    let mut below = below;
    let mut rows: Vec<AnyElement> = Vec::new();
    for (i, l) in lines.iter().enumerate() {
        let on = picked.is_some_and(|(from, to)| (from..=to).contains(&i));
        let row = match l.kind {
            Kind::Hunk => div()
                .px(px(space::X3))
                .py(px(space::X0_5))
                .my(px(space::X0_5))
                .bg(p.accent_faint)
                .text_color(p.text_muted)
                .truncate()
                .child(l.text.clone())
                .into_any_element(),
            kind => {
                let (bg, mark, color) = match kind {
                    Kind::Added => (Some(p.success_faint), "+", p.success),
                    Kind::Removed => (Some(p.danger_soft), "−", p.danger),
                    _ => (None, " ", p.text_dim),
                };
                let base = div()
                    .flex()
                    .items_start()
                    .when_some(bg, |d, bg| d.bg(bg))
                    .when(on, |d| d.bg(p.accent_faint))
                    .child(number(l.old))
                    .child(number(l.new))
                    .child(
                        div()
                            .flex_none()
                            .w(px(layout::DIFF_MARK_W))
                            .text_color(color)
                            .child(mark),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .pr(px(space::X3))
                            .text_color(p.text_secondary)
                            .child(l.text.clone()),
                    );
                match &on_pick {
                    Some(on_pick) if !key.is_empty() => {
                        let (press, drag) = (on_pick.clone(), on_pick.clone());
                        base.id(SharedString::from(format!("{key}-line-{i}")))
                            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                                press(i, Phase::Start, window, cx)
                            })
                            .on_mouse_move(move |e: &MouseMoveEvent, window, cx| {
                                if e.dragging() {
                                    drag(i, Phase::Extend, window, cx);
                                }
                            })
                            .into_any_element()
                    }
                    _ => base.into_any_element(),
                }
            }
        };
        rows.push(row);
        if below.as_ref().is_some_and(|(at, _)| *at == i)
            && let Some((_, element)) = below.take()
        {
            rows.push(element);
        }
    }
    div()
        .flex()
        .flex_col()
        .py(px(space::X1))
        .bg(p.bg_code)
        .font_family(MONO)
        .type_step(Step::Small)
        .when_some(on_pick, |d, release| {
            d.on_mouse_up(MouseButton::Left, move |_, window, cx| {
                release(0, Phase::End, window, cx)
            })
        })
        .children(rows)
        .rounded(px(tokens::RADIUS_CONTROL))
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use super::{Kind, parse};

    #[test]
    fn a_patch_reads_as_numbered_lines() {
        let lines = parse(
            "--- a/x\n+++ b/x\n@@ -3,3 +3,4 @@ fn a()\n keep\n-old\n+new\n+more\n keep2\n\\ No newline at end of file\n",
        );
        let got: Vec<(Kind, Option<u32>, Option<u32>, &str)> =
            lines.iter().map(|l| (l.kind, l.old, l.new, l.text.as_str())).collect();
        assert_eq!(
            got[1..],
            [
                (Kind::Context, Some(3), Some(3), "keep"),
                (Kind::Removed, Some(4), None, "old"),
                (Kind::Added, None, Some(4), "new"),
                (Kind::Added, None, Some(5), "more"),
                (Kind::Context, Some(5), Some(6), "keep2"),
            ]
        );
        assert_eq!(got[0].0, Kind::Hunk);
    }
}
