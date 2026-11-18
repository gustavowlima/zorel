// Charts (`lines`): columns with axes, a legend and a readout that glides between columns (pointer or arrow keys),
// shared by every use.
use std::rc::Rc;

use crate::theme::tokens;
use crate::ui::nav::focus_ring;
use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{layout, motion, space};
use gpui_kit::{base::spring, prelude::FluentBuilder, *};

/// One series of a `lines` or `bars` chart: its name (the legend, the tooltip), its colour and one value per column.
pub struct Series {
    pub name: SharedString,
    pub color: Rgba,
    pub values: Vec<f32>,
    /// What the tooltip says per column, when the line is drawn on a scale of its own (two units in one chart);
    /// empty: `show` writes the value.
    pub tips: Vec<String>,
}

const AXIS_W: f32 = 52.;
const AXIS_H: f32 = 22.;
/// The tooltip's width: fixed, so it can glide beside the guide and swap sides without jumping.
const TIP_W: f32 = space::X14 * 3.;
/// The axis names at most this many columns.
pub const MOST_TICKS: usize = 6;

/// A chart's extras: the column the axis always names and draws stronger (today), what the tooltip calls the column's
/// sum (none: no sum), and straight segments instead of curves (a limit's history, where a reset is a drop).
#[derive(Default)]
pub struct Options {
    pub mark: Option<usize>,
    pub total: Option<SharedString>,
    pub straight: bool,
}

/// Several lines over the same columns (Usage's days by model or agent, a subscription's windows, Processes' last day):
/// dashed gridlines with their values on the left, the columns' labels below, a line and a soft area per series (smooth
/// and monotone, so it never swings past its points: never below zero), the last point marked. `show` writes a value
/// (gridlines, tooltip); `top` is what the plot's height stands for (`nice_top`). Lines on scales of their own (memory
/// and CPU) pass `show` writing nothing: no value axis, and each line's `tips` speak in its unit.
#[allow(clippy::too_many_arguments)]
pub fn lines(
    id: impl Into<SharedString>,
    labels: Vec<SharedString>,
    series: Vec<Series>,
    top: f32,
    show: Rc<dyn Fn(f32) -> String>,
    options: Options,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    plot(id.into(), labels, series, top, show, options, window, cx)
}

/// A round top for a value axis: the peak rounded up to 1, 2 or 5 times a power of ten (its half reads round too).
pub fn nice_top(peak: f32) -> f32 {
    if peak <= 0. {
        return 1.;
    }
    let unit = 10f32.powf(peak.log10().floor());
    [1., 2., 5., 10.]
        .into_iter()
        .map(|m| m * unit)
        .find(|t| *t >= peak * 0.999)
        .unwrap_or(10. * unit)
}

/// A monotone cubic through `pts` (Fritsch–Carlson): smooth, and never past its points, so a line of values at or over
/// zero never dips under the baseline. The path is at `pts[0]` already.
fn monotone(path: &mut PathBuilder, pts: &[Point<Pixels>]) {
    let n = pts.len();
    if n < 2 {
        return;
    }
    let xy = |p: &Point<Pixels>| (f32::from(p.x), f32::from(p.y));
    let dx: Vec<f32> = pts.windows(2).map(|w| xy(&w[1]).0 - xy(&w[0]).0).collect();
    let m: Vec<f32> = pts
        .windows(2)
        .zip(&dx)
        .map(|(w, d)| if *d > 0. { (xy(&w[1]).1 - xy(&w[0]).1) / d } else { 0. })
        .collect();
    let mut t = vec![0f32; n];
    t[0] = m[0];
    t[n - 1] = m[n - 2];
    for i in 1..n - 1 {
        t[i] = if m[i - 1] * m[i] <= 0. {
            0.
        } else {
            (m[i - 1] + m[i]) / 2.
        };
    }
    for k in 0..n - 1 {
        if m[k] == 0. {
            t[k] = 0.;
            t[k + 1] = 0.;
            continue;
        }
        let (a, b) = (t[k] / m[k], t[k + 1] / m[k]);
        let s = a * a + b * b;
        if s > 9. {
            let q = 3. / s.sqrt();
            t[k] = q * a * m[k];
            t[k + 1] = q * b * m[k];
        }
    }
    for k in 0..n - 1 {
        let (a, b) = (pts[k], pts[k + 1]);
        let h = (b.x - a.x) / 3.;
        path.cubic_bezier_to(b, point(a.x + h, a.y + h * t[k]), point(b.x - h, b.y - h * t[k + 1]));
    }
}

/// The columns whose labels the axis shows, at most `MOST_TICKS`: `keep` first (the ends, today), then every few
/// columns, each only where its label has room. `xs` are the columns' centres and `width` the plot's, in pixels;
/// `label` is the widest label. A label is centred on its column but held inside the plot (the ends sit on its edges),
/// and needs a gap of `space::X2` to the next: no two ever overlap.
pub fn ticks(xs: &[f32], width: f32, label: f32, keep: &[usize]) -> Vec<usize> {
    let columns = xs.len();
    if columns == 0 {
        return Vec::new();
    }
    let left = |i: usize| (xs[i] - label / 2.).clamp(0., (width - label).max(0.));
    let room = |taken: &[usize], i: usize| taken.iter().all(|t| (left(*t) - left(i)).abs() >= label + space::X2);
    let mut taken: Vec<usize> = Vec::new();
    for &i in keep.iter().filter(|i| **i < columns) {
        if !taken.contains(&i) && room(&taken, i) {
            taken.push(i);
        }
    }
    let step = (columns.saturating_sub(1)).div_ceil(MOST_TICKS - 1).max(1);
    for i in (0..columns).step_by(step) {
        if taken.len() >= MOST_TICKS {
            break;
        }
        if room(&taken, i) {
            taken.push(i);
        }
    }
    taken.sort_unstable();
    taken
}

/// The width of the widest label at the axis' type step. Only the longest by characters and the two ends are shaped:
/// a day's readings can hold hundreds of labels of one shape.
fn widest(labels: &[SharedString], window: &Window) -> f32 {
    let font = window.text_style().font();
    let longest = labels.iter().max_by_key(|l| l.chars().count());
    [labels.first(), longest, labels.last()]
        .into_iter()
        .flatten()
        .map(|l| {
            let run = TextRun {
                len: l.len(),
                font: font.clone(),
                color: Hsla::default(),
                background_color: None,
                underline: None,
                strikethrough: None,
            };
            f32::from(
                window
                    .text_system()
                    .shape_line(l.clone(), px(tokens::TEXT_SMALL), &[run], None)
                    .width,
            )
        })
        .fold(0., f32::max)
}

/// A value of a series at a fractional column (between two columns, the straight line between them).
fn value_between(values: &[f32], at: f32) -> f32 {
    let i = at.floor().max(0.) as usize;
    let (a, b) = (
        values.get(i).copied().unwrap_or(0.),
        values
            .get(i + 1)
            .copied()
            .unwrap_or_else(|| values.get(i).copied().unwrap_or(0.)),
    );
    a + (b - a) * (at - i as f32)
}

/// The chart: axes, the lines and the readout. Hovering (or the arrows, when focused) shows a guide, a dot on every line
/// and a tooltip with each value; the guide, the dots and the
/// tooltip glide between columns on a spring (`motion::GLIDE_MS`) and fade in and out (`motion::HOVER_MS`), still
/// under reduced motion. A chart nobody points at asks for no frame.
#[allow(clippy::too_many_arguments)]
fn plot(
    id: SharedString,
    labels: Vec<SharedString>,
    series: Vec<Series>,
    top: f32,
    show: Rc<dyn Fn(f32) -> String>,
    options: Options,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = crate::theme::palette(window);
    let columns = labels.len();
    let top = if top > 0. { top } else { 1. };
    let mark = options.mark.filter(|m| *m < columns);
    let straight = options.straight;
    let plot_bounds = window.use_keyed_state(ElementId::from(format!("{id}-plot")), cx, |_, _| {
        Rc::new(std::cell::Cell::new(Bounds::<Pixels>::default()))
    });
    let hovered = window.use_keyed_state(ElementId::from(format!("{id}-hover")), cx, |_, _| None::<usize>);
    // The chart is a slider (the web's usage chart): a Tab stop whose arrow keys, Home and End move the readout. Its
    // column is kept apart from the pointer's; while the chart has focus and the pointer isn't over it, the readout is
    // the arrows' column, starting at the last one.
    let keyed = window.use_keyed_state(ElementId::from(format!("{id}-keys")), cx, |_, _| None::<usize>);
    let focus = window.use_keyed_state(ElementId::from(format!("{id}-focus")), cx, |_, cx| {
        cx.focus_handle().tab_stop(true)
    });
    // The column the readout showed last: the tooltip fades out where it was.
    let shown = window.use_keyed_state(ElementId::from(format!("{id}-shown")), cx, |_, _| None::<usize>);
    let focus = focus.read(cx).clone();
    let focused = focus.is_focused(window);
    let cell = plot_bounds.read(cx).clone();
    let last = columns.saturating_sub(1);
    let at = (*hovered.read(cx))
        .or_else(|| focused.then(|| (*keyed.read(cx)).unwrap_or(last)))
        .filter(|i| *i < columns);
    if at.is_some() && *shown.read(cx) != at {
        shown.update(cx, |s, _| *s = at);
    }
    let cur = at.unwrap_or(last);
    let readout_col = at.or(*shown.read(cx)).filter(|i| *i < columns);
    let value_text = readout(&labels, &series, &*show, cur);
    // Left and Right step one column (within the ends), Home and End jump to them. A key takes the readout from the
    // pointer, so the arrows' column shows next.
    let (moves, held) = (hovered.clone(), keyed.clone());
    let keys = move |event: &KeyDownEvent, _: &mut Window, cx: &mut App| {
        let next = match event.keystroke.key.as_str() {
            "left" => cur.saturating_sub(1),
            "right" => (cur + 1).min(last),
            "home" => 0,
            "end" => last,
            _ => return,
        };
        cx.stop_propagation();
        moves.update(cx, |h, cx| {
            *h = None;
            cx.notify();
        });
        held.update(cx, |k, cx| {
            *k = Some(next);
            cx.notify();
        });
    };
    let x_of = move |i: usize| {
        if columns <= 1 {
            0.5
        } else {
            i as f32 / (columns - 1) as f32
        }
    };
    // The readout's motion: its presence fades, its place glides. Hidden, the place jumps to the column (nothing to
    // see travelling), so the first hover appears where the pointer is.
    let presence = spring(
        SharedString::from(format!("{id}-presence")),
        if at.is_some() { 1f32 } else { 0. },
        motion::settle(motion::HOVER_MS),
        window,
        cx,
    );
    let target_x = readout_col.map_or(x_of(last), x_of);
    let glide = spring(
        SharedString::from(format!("{id}-glide")),
        target_x,
        motion::settle(motion::GLIDE_MS).with_travel(presence > 0.02),
        window,
        cx,
    );
    let flip = spring(
        SharedString::from(format!("{id}-side")),
        if target_x > 0.6 { 1f32 } else { 0. },
        motion::settle(motion::GLIDE_MS).with_travel(presence > 0.02),
        window,
        cx,
    );
    // The gridlines: 0, half and the top, with their values.
    let ticks_y = [1., 0.5, 0.];
    let axis_w = if show(top).is_empty() { 0. } else { AXIS_W };
    let y_axis = div()
        .flex()
        .flex_col()
        .justify_between()
        .w(px(axis_w))
        .flex_none()
        .when(axis_w > 0., |a| a.pr(px(space::X2)))
        .type_size(Step::Small)
        .tabular_nums()
        .text_color(p.text_dim)
        .children(ticks_y.iter().map(|t| div().text_right().child(show(top * t))));
    let painted: Vec<(Rgba, Vec<f32>)> = series.iter().map(|s| (s.color, s.values.clone())).collect();
    let (grid, guide_x, guide_alpha) = (p.border, glide, presence);
    let plot = canvas(
        {
            let seen = cell.clone();
            // A new size moves the labels and the dots, which are laid out from it: draw again.
            move |b, window, cx| {
                let old = seen.replace(b);
                if old.size != b.size {
                    cx.notify(window.current_view());
                }
            }
        },
        move |b, _, window, _| {
            let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
            let at = |x: f32, y: f32| point(b.origin.x + px(x), b.origin.y + px(y));
            let y_of = |v: f32| (1. - (v / top).clamp(0., 1.)) * h;
            for t in [0., 0.5, 1.] {
                let mut dash = PathBuilder::stroke(px(layout::HAIRLINE)).dash_array(&[px(space::X1), px(space::X1)]);
                dash.move_to(at(0., t * h));
                dash.line_to(at(w, t * h));
                if let Ok(path) = dash.build() {
                    window.paint_path(path, grid);
                }
            }
            if guide_alpha > 0. {
                let x = guide_x * w;
                let mut guide = PathBuilder::stroke(px(layout::HAIRLINE)).dash_array(&[px(space::X1), px(space::X1)]);
                guide.move_to(at(x, 0.));
                guide.line_to(at(x, h));
                if let Ok(path) = guide.build() {
                    window.paint_path(
                        path,
                        Rgba {
                            a: 0.6 * guide_alpha,
                            ..grid
                        },
                    );
                }
            }
            for (color, values) in &painted {
                let pts: Vec<Point<Pixels>> = values
                    .iter()
                    .enumerate()
                    .map(|(i, v)| at(x_of(i) * w, y_of(*v)))
                    .collect();
                let Some(first) = pts.first().copied() else { continue };
                let trace = |path: &mut PathBuilder| {
                    if straight {
                        pts.iter().skip(1).for_each(|p| path.line_to(*p));
                    } else {
                        monotone(path, &pts);
                    }
                };
                let base = at(0., h).y;
                let mut fill = PathBuilder::fill();
                fill.move_to(point(first.x, base));
                fill.line_to(first);
                trace(&mut fill);
                fill.line_to(point(pts[pts.len() - 1].x, base));
                fill.close();
                if let Ok(path) = fill.build() {
                    window.paint_path(path, Rgba { a: 0.08, ..*color });
                }
                let mut line = PathBuilder::stroke(px(space::X0_5));
                line.move_to(first);
                trace(&mut line);
                if let Ok(path) = line.build() {
                    window.paint_path(path, *color);
                }
            }
        },
    )
    .size_full();
    let (w, h) = {
        let b = cell.get();
        (f32::from(b.size.width), f32::from(b.size.height))
    };
    let y_px = |v: f32| (1. - (v / top).clamp(0., 1.)) * h;
    // Lines: a dot on each line where the guide is (between columns while it glides), and the last points ringed while
    // nothing is read.
    let dot = |x: f32, y: f32, color: Rgba, halo: bool, alpha: f32| {
        let r = if halo { space::X2 } else { space::X1 };
        div()
            .absolute()
            .left(px(x - r))
            .top(px(y - r))
            .size(px(r * 2.))
            .rounded_full()
            .flex()
            .items_center()
            .justify_center()
            .opacity(alpha)
            .when(halo, |d| d.bg(Rgba { a: 0.25, ..color }))
            .child(
                div()
                    .size(px(space::X2))
                    .rounded_full()
                    .bg(color)
                    .border_2()
                    .border_color(p.bg_surface),
            )
    };
    let mut marks: Vec<AnyElement> = Vec::new();
    if w > 0. && columns > 0 {
        let between = glide * last as f32;
        for s in &series {
            if presence < 1. {
                let v = s.values.last().copied().unwrap_or(0.);
                marks.push(dot(x_of(last) * w, y_px(v), s.color, true, 1. - presence).into_any_element());
            }
            if presence > 0. {
                let v = value_between(&s.values, between);
                marks.push(dot(glide * w, y_px(v), s.color, false, presence).into_any_element());
            }
        }
    }
    let tooltip = readout_col.filter(|_| w > 0. && presence > 0.).map(|i| {
        let gap = space::X3;
        let left = (glide * w + gap - flip * (TIP_W + 2. * gap)).clamp(0., (w - TIP_W).max(0.));
        let rows: Vec<&Series> = series.iter().collect();
        let sum: f32 = series.iter().map(|s| s.values.get(i).copied().unwrap_or(0.)).sum();
        div()
            .absolute()
            .top(px(space::X2))
            .left(px(left))
            .w(px(space::X14 * 3.))
            .opacity(presence)
            .flex()
            .flex_col()
            .gap(px(space::X1_5))
            .px(px(space::X3))
            .py(px(space::X2_5))
            .rounded(px(tokens::RADIUS_CARD))
            .bg(p.bg_float)
            .border_1()
            .border_color(p.border_strong)
            .shadow_lg()
            .type_size(Step::Small)
            .tabular_nums()
            .child(div().text_color(p.text_muted).child(labels[i].clone()))
            .children(rows.into_iter().map(|s| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(div().flex_none().size(px(space::X2)).rounded_full().bg(s.color))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .text_color(p.text_secondary)
                            .child(s.name.clone()),
                    )
                    .child(
                        div()
                            .flex_none()
                            .font_weight(FontWeight::MEDIUM)
                            .child(tip_at(s, i, &*show)),
                    )
            }))
            .when_some(options.total.clone().filter(|_| series.len() > 1), |d, total| {
                d.child(
                    div()
                        .flex()
                        .pt(px(space::X1_5))
                        .border_t_1()
                        .border_color(p.border)
                        .child(div().flex_1().text_color(p.text_muted).child(total))
                        .child(div().font_weight(FontWeight::SEMIBOLD).child(show(sum))),
                )
            })
    });
    let xs: Vec<f32> = (0..columns).map(x_of).collect();
    let (track, leave, cell2) = (hovered.clone(), hovered.clone(), cell.clone());
    // The axis' labels: as many as fit their measured width (the first, the marked one and the last always).
    let label_w = widest(&labels, window);
    let keep: Vec<usize> = [Some(0), mark, Some(last)].into_iter().flatten().collect();
    let centres: Vec<f32> = xs.iter().map(|x| x * w).collect();
    let shown_ticks = if w > 0. {
        ticks(&centres, w, label_w, &keep)
    } else {
        keep.clone()
    };
    let x_labels = shown_ticks.into_iter().map(|i| {
        let strong = at == Some(i) || mark == Some(i);
        // The ends hold to the plot's edges, the others centre on their column.
        let x = x_of(i) * w;
        let left = (x - label_w / 2.).clamp(0., (w - label_w).max(0.));
        div()
            .absolute()
            .left(px(left))
            .w(px(label_w))
            .text_center()
            .type_size(Step::Small)
            .when(strong, |d| d.font_weight(FontWeight::MEDIUM))
            .text_color(if strong { p.text } else { p.text_dim })
            .child(labels[i].clone())
    });
    let legend = series.iter().map(|s| {
        div()
            .flex()
            .items_center()
            .gap(px(space::X1_5))
            .type_size(Step::Small)
            .text_color(p.text_secondary)
            .child(div().size(px(space::X2)).rounded_full().bg(s.color))
            .child(s.name.clone())
    });
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2_5))
        .size_full()
        .child(
            div().flex().flex_1().min_h_0().child(y_axis).child(
                div()
                    .id(ElementId::from(id.clone()))
                    .test_support()
                    .role(Role::Slider)
                    .aria_numeric_value(cur as f64)
                    .aria_min_numeric_value(0.)
                    .aria_max_numeric_value(last as f64)
                    .aria_value(value_text)
                    .track_focus(&focus)
                    .focus_visible(focus_ring(p))
                    .on_key_down(keys)
                    .relative()
                    .flex_1()
                    .h_full()
                    .child(plot)
                    .children(marks)
                    .children(tooltip)
                    .on_mouse_move(move |e: &MouseMoveEvent, _, cx| {
                        let b = cell2.get();
                        let w = f32::from(b.size.width).max(1.);
                        let x = (f32::from(e.position.x - b.origin.x) / w).clamp(0., 1.);
                        let nearest = xs
                            .iter()
                            .enumerate()
                            .min_by(|a, c| (a.1 - x).abs().total_cmp(&(c.1 - x).abs()))
                            .map(|(i, _)| i);
                        if *track.read(cx) != nearest {
                            track.update(cx, |h, cx| {
                                *h = nearest;
                                cx.notify();
                            });
                        }
                    })
                    .on_hover(move |inside, _, cx| {
                        if !inside {
                            leave.update(cx, |h, cx| {
                                *h = None;
                                cx.notify();
                            });
                        }
                    }),
            ),
        )
        .child(div().relative().h(px(AXIS_H)).ml(px(axis_w)).children(x_labels))
        .when(series.len() > 1, |d| {
            d.child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap_x(px(space::X4))
                    .gap_y(px(space::X1_5))
                    .ml(px(axis_w))
                    .children(legend),
            )
        })
        .into_any_element()
}

/// The readout at column `i`: its label, then each line's value there (its tip where it has one).
fn readout(labels: &[SharedString], series: &[Series], show: &dyn Fn(f32) -> String, i: usize) -> String {
    let values: Vec<String> = series
        .iter()
        .map(|s| format!("{} {}", s.name, tip_at(s, i, show)))
        .collect();
    format!("{}: {}", labels.get(i).map_or("", |l| l.as_ref()), values.join(", "))
}

/// What a line says at column `i`: its tip there, else `show` of its value.
fn tip_at(s: &Series, i: usize, show: &dyn Fn(f32) -> String) -> String {
    s.tips
        .get(i)
        .cloned()
        .unwrap_or_else(|| show(s.values.get(i).copied().unwrap_or(0.)))
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use gpui_kit::{
        AnyWindowHandle, App, AppContext as _, Bounds, Context, Entity, Render, Rgba, SharedString, TestAppContext,
        Window, WindowBounds, WindowHandle, WindowOptions,
        base::Root,
        div,
        prelude::*,
        px, size,
        test::{TestSupportExt, TestWindowExt},
    };

    use super::{MOST_TICKS, Series, lines, nice_top, ticks};
    use crate::ui::{layout, space};

    /// One line over five days: Mon 1 … Fri 5.
    struct Chart;

    impl Render for Chart {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let labels: Vec<SharedString> = ["Mon", "Tue", "Wed", "Thu", "Fri"]
                .into_iter()
                .map(SharedString::from)
                .collect();
            let series = vec![Series {
                name: "Claude".into(),
                color: Rgba {
                    r: 0.2,
                    g: 0.4,
                    b: 0.9,
                    a: 1.,
                },
                values: vec![1., 2., 3., 4., 5.],
                tips: Vec::new(),
            }];
            let show: Rc<dyn Fn(f32) -> String> = Rc::new(|v| format!("{v:.0}"));
            // A strip above the chart: the pointer moves there to leave the chart, so its readout is the keyboard's.
            div()
                .size_full()
                .flex()
                .flex_col()
                .child(div().id("elsewhere").h(px(space::X6)).test_support())
                .child(div().flex_1().min_h_0().child(lines(
                    "chart",
                    labels,
                    series,
                    6.,
                    show,
                    Default::default(),
                    window,
                    cx,
                )))
        }
    }

    fn open(cx: &mut TestAppContext) -> WindowHandle<Root> {
        cx.update(|cx| {
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(Bounds {
                    origin: Default::default(),
                    size: size(px(layout::PAGE_W), px(layout::PANEL_W)),
                })),
                ..Default::default()
            };
            let (window, _): (AnyWindowHandle, Entity<Chart>) =
                gpui_kit::open_window(options, cx, |_: &mut Window, cx: &mut App| cx.new(|_| Chart))
                    .expect("open test window");
            window.downcast::<Root>().expect("Base Root")
        })
    }

    /// Whether the chart has focus, and its readout (what its accessible value says).
    fn state(cx: &mut TestAppContext, window: WindowHandle<Root>) -> (bool, String) {
        cx.update_window(window.into(), |_, window, cx| {
            window.render_frame(cx);
            let chart = window.find("chart");
            (
                chart.focused().unwrap_or(false),
                chart.value().unwrap_or_default().to_string(),
            )
        })
        .expect("the test window is open")
    }

    /// Presses one key, then reads the chart.
    fn press(cx: &mut TestAppContext, window: WindowHandle<Root>, key: &str) -> (bool, String) {
        let key = key.to_string();
        cx.update_window(window.into(), move |_, window, cx| window.press(&key, cx))
            .expect("the test window is open");
        state(cx, window)
    }

    #[gpui_kit::test]
    async fn the_arrow_keys_move_the_readout_and_home_and_end_jump_to_the_ends(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let window = open(cx);
        // A click focuses the chart, as a press does; the pointer then moves off it, so the readout is the keyboard's.
        // It starts at the last day, as the web's chart does on focus.
        cx.update_window(window.into(), |_, window, cx| {
            window.click("chart", cx);
            window.hover("elsewhere", cx);
        })
        .expect("the test window is open");
        let (focused, readout) = state(cx, window);
        assert!(focused, "the click focuses the chart");
        assert_eq!(readout, "Fri: Claude 5");
        assert_eq!(press(cx, window, "left").1, "Thu: Claude 4", "Left steps back a day");
        assert_eq!(press(cx, window, "left").1, "Wed: Claude 3");
        assert_eq!(
            press(cx, window, "home").1,
            "Mon: Claude 1",
            "Home jumps to the first day"
        );
        assert_eq!(
            press(cx, window, "left").1,
            "Mon: Claude 1",
            "Left stops at the first day"
        );
        assert_eq!(
            press(cx, window, "right").1,
            "Tue: Claude 2",
            "Right steps forward a day"
        );
        assert_eq!(press(cx, window, "end").1, "Fri: Claude 5", "End jumps to the last day");
        assert_eq!(
            press(cx, window, "right").1,
            "Fri: Claude 5",
            "Right stops at the last day"
        );
    }

    /// The labels' boxes as the plot lays them out: centred on their column, held inside the plot.
    fn boxes(shown: &[usize], xs: &[f32], width: f32, label: f32) -> Vec<f32> {
        shown
            .iter()
            .map(|i| (xs[*i] - label / 2.).clamp(0., (width - label).max(0.)))
            .collect()
    }

    #[test]
    fn the_axis_keeps_its_ends_and_today_names_six_at_most_and_never_overlaps() {
        // Every month length and plot width: at most six labels, the first and the last (today) always, and no two
        // labels' boxes closer than a label and its gap, the ends included (they are held inside the plot).
        for columns in 2..=31usize {
            for width in [180f32, 320., 560., 900.] {
                for label in [28f32, 44., 64.] {
                    let xs: Vec<f32> = (0..columns).map(|i| i as f32 / (columns - 1) as f32 * width).collect();
                    let shown = ticks(&xs, width, label, &[0, columns - 1]);
                    assert!(shown.len() <= MOST_TICKS, "{columns} columns, {width} px: {shown:?}");
                    assert_eq!(shown.first(), Some(&0));
                    if width >= 2. * label + space::X2 {
                        assert_eq!(shown.last(), Some(&(columns - 1)), "today is named: {shown:?}");
                    }
                    let b = boxes(&shown, &xs, width, label);
                    assert!(
                        b.windows(2).all(|p| p[1] - p[0] >= label + space::X2),
                        "{columns} columns, {width} px, {label} px labels overlap: {shown:?}"
                    );
                }
            }
        }
        // A marked column beats the regular one beside it.
        let xs: Vec<f32> = (0..10).map(|i| i as f32 * 20.).collect();
        let marked = ticks(&xs, 180., 44., &[0, 9, 5]);
        assert!(
            marked.contains(&5) && !marked.contains(&4) && !marked.contains(&6),
            "{marked:?}"
        );
        assert!(ticks(&[], 10., 10., &[0]).is_empty());
    }

    #[test]
    fn a_round_top_holds_the_peak() {
        assert_eq!(nice_top(0.), 1.);
        assert_eq!(nice_top(17.9), 20.);
        assert_eq!(nice_top(3.2), 5.);
        assert_eq!(nice_top(0.4), 0.5);
        assert_eq!(nice_top(100.), 100.);
    }
}
