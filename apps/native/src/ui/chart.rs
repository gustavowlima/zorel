// A small area chart (Settings › Processes' last 24 hours): points as fractions of the box (x 0..1 left to right, y 0..1
// bottom to top), drawn as a smooth line over a soft fill in one colour. Decoration plus a reading: no hit testing.
use std::rc::Rc;

use crate::ui::type_scale::{Step, TypeStep};
use gpui_kit::{prelude::FluentBuilder, *};

/// The chart, filling its box; `points` sorted by x. Fewer than two points draw nothing.
pub fn area(points: Vec<(f32, f32)>, color: Rgba) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| paint(bounds, &points, color, window),
    )
    .size_full()
}

fn paint(bounds: Bounds<Pixels>, points: &[(f32, f32)], color: Rgba, window: &mut Window) {
    if points.len() < 2 {
        return;
    }
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    // A little room top and bottom so the line's width never clips.
    let at = |(x, y): (f32, f32)| {
        point(
            bounds.origin.x + px(x * w),
            bounds.origin.y + px(2. + (1. - y.clamp(0., 1.)) * (h - 4.)),
        )
    };
    // Smooth: each segment curves through the midpoint between samples.
    let trace = |path: &mut PathBuilder| {
        for pair in points.windows(2) {
            let (a, b) = (at(pair[0]), at(pair[1]));
            let mid = point((a.x + b.x) / 2., (a.y + b.y) / 2.);
            path.curve_to(mid, a);
        }
        path.line_to(at(points[points.len() - 1]));
    };
    let base = bounds.origin.y + bounds.size.height;
    let mut fill = PathBuilder::fill();
    fill.move_to(point(at(points[0]).x, base));
    fill.line_to(at(points[0]));
    trace(&mut fill);
    fill.line_to(point(at(points[points.len() - 1]).x, base));
    fill.close();
    if let Ok(path) = fill.build() {
        window.paint_path(path, Rgba { a: 0.14, ..color });
    }
    let mut line = PathBuilder::stroke(px(1.75));
    line.move_to(at(points[0]));
    trace(&mut line);
    if let Ok(path) = line.build() {
        window.paint_path(path, color);
    }
}

/// One line of a `lines` chart: its name (the legend, the tooltip), its colour and one value per column.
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

/// Several lines over the same columns (Usage's models by day, a subscription's windows over the day): dashed
/// gridlines with their values on the left, the columns' labels below, a smooth line and a soft area per series, the
/// last point marked; hovering shows a dashed guide, a dot on every line and a tooltip with each value. `show`
/// writes a value (gridlines, tooltip); `top` is what the plot's height stands for. Lines on scales of their own
/// (memory and CPU) pass `show` writing nothing: no value axis, and each line's `tips` speak in its unit.
pub fn lines(
    id: impl Into<SharedString>,
    labels: Vec<SharedString>,
    series: Vec<Series>,
    top: f32,
    show: Rc<dyn Fn(f32) -> String>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let id: SharedString = id.into();
    let p = crate::theme::palette(window);
    let columns = labels.len();
    let top = if top > 0. { top } else { 1. };
    let plot_bounds = window.use_keyed_state(ElementId::from(format!("{id}-plot")), cx, |_, _| {
        Rc::new(std::cell::Cell::new(Bounds::<Pixels>::default()))
    });
    let hovered = window.use_keyed_state(ElementId::from(format!("{id}-hover")), cx, |_, _| None::<usize>);
    let cell = plot_bounds.read(cx).clone();
    let at = (*hovered.read(cx)).filter(|i| *i < columns);
    let x_of = move |i: usize| {
        if columns <= 1 {
            0.5
        } else {
            i as f32 / (columns - 1) as f32
        }
    };
    // The gridlines: 0, half and the top, with their values.
    let ticks = [1., 0.5, 0.];
    let axis_w = if show(top).is_empty() { 0. } else { AXIS_W };
    let y_axis = div()
        .flex()
        .flex_col()
        .justify_between()
        .w(px(axis_w))
        .flex_none()
        .when(axis_w > 0., |a| a.pr(px(8.)))
        .type_size(Step::Small)
        .text_color(p.text_dim)
        .children(ticks.iter().map(|t| div().text_right().child(show(top * t))));
    let painted: Vec<(Rgba, Vec<f32>)> = series.iter().map(|s| (s.color, s.values.clone())).collect();
    let (grid, hover_at) = (p.border, at);
    let plot = canvas(
        {
            let seen = cell.clone();
            move |b, _, _| seen.set(b)
        },
        move |b, _, window, _| {
            let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
            let point_at = |x: f32, v: f32| {
                point(
                    b.origin.x + px(x * w),
                    b.origin.y + px((1. - (v / top).clamp(0., 1.)) * h),
                )
            };
            for t in [0., 0.5, 1.] {
                let y = b.origin.y + px(t * h);
                let mut dash = PathBuilder::stroke(px(1.)).dash_array(&[px(3.), px(4.)]);
                dash.move_to(point(b.origin.x, y));
                dash.line_to(point(b.origin.x + b.size.width, y));
                if let Ok(path) = dash.build() {
                    window.paint_path(path, grid);
                }
            }
            if let Some(i) = hover_at {
                let x = b.origin.x + px(x_of(i) * w);
                let mut guide = PathBuilder::stroke(px(1.)).dash_array(&[px(3.), px(3.)]);
                guide.move_to(point(x, b.origin.y));
                guide.line_to(point(x, b.origin.y + b.size.height));
                if let Ok(path) = guide.build() {
                    window.paint_path(path, Rgba { a: 0.6, ..grid });
                }
            }
            for (color, values) in &painted {
                let pts: Vec<Point<Pixels>> = values.iter().enumerate().map(|(i, v)| point_at(x_of(i), *v)).collect();
                let Some(first) = pts.first().copied() else { continue };
                let trace = |path: &mut PathBuilder| {
                    for pair in pts.windows(2) {
                        let mid = point((pair[0].x + pair[1].x) / 2., (pair[0].y + pair[1].y) / 2.);
                        path.curve_to(mid, pair[0]);
                    }
                    path.line_to(pts[pts.len() - 1]);
                };
                let base = b.origin.y + b.size.height;
                let mut fill = PathBuilder::fill();
                fill.move_to(point(first.x, base));
                fill.line_to(first);
                trace(&mut fill);
                fill.line_to(point(pts[pts.len() - 1].x, base));
                fill.close();
                if let Ok(path) = fill.build() {
                    window.paint_path(path, Rgba { a: 0.1, ..*color });
                }
                let mut line = PathBuilder::stroke(px(2.));
                line.move_to(first);
                trace(&mut line);
                if let Ok(path) = line.build() {
                    window.paint_path(path, *color);
                }
            }
        },
    )
    .size_full();
    // Dots: the last point of each line, and every line's point under the pointer.
    let (w, h) = {
        let b = cell.get();
        (f32::from(b.size.width), f32::from(b.size.height))
    };
    let dot = |x: f32, v: f32, color: Rgba, halo: bool| {
        let (cx_, cy_) = (x * w, (1. - (v / top).clamp(0., 1.)) * h);
        let r = if halo { 7. } else { 4.5 };
        div()
            .absolute()
            .left(px(cx_ - r))
            .top(px(cy_ - r))
            .size(px(r * 2.))
            .rounded_full()
            .flex()
            .items_center()
            .justify_center()
            .when(halo, |d| d.bg(Rgba { a: 0.25, ..color }))
            .child(
                div()
                    .size(px(9.))
                    .rounded_full()
                    .bg(color)
                    .border_2()
                    .border_color(p.bg_surface),
            )
    };
    let mut dots: Vec<AnyElement> = Vec::new();
    if w > 0. && columns > 0 {
        for s in &series {
            match at {
                Some(i) => {
                    dots.push(dot(x_of(i), s.values.get(i).copied().unwrap_or(0.), s.color, false).into_any_element())
                }
                None => dots.push(
                    dot(x_of(columns - 1), s.values.last().copied().unwrap_or(0.), s.color, true).into_any_element(),
                ),
            }
        }
    }
    let tooltip = at.filter(|_| w > 0.).map(|i| {
        let x = x_of(i) * w;
        div()
            .absolute()
            .top(px(8.))
            .when(x_of(i) <= 0.6, |t| t.left(px(x + 12.)))
            .when(x_of(i) > 0.6, |t| t.right(px(w - x + 12.)))
            .flex()
            .flex_col()
            .gap(px(6.))
            .min_w(px(160.))
            .px(px(12.))
            .py(px(10.))
            .rounded(px(crate::theme::tokens::RADIUS_CARD))
            .bg(p.bg_float)
            .border_1()
            .border_color(p.border_strong)
            .shadow_lg()
            .type_size(Step::Body)
            .child(
                div()
                    .type_size(Step::Small)
                    .text_color(p.text_muted)
                    .child(labels[i].clone()),
            )
            .children(series.iter().map(|s| {
                div()
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .child(div().size(px(8.)).rounded(px(2.)).bg(s.color))
                    .child(div().flex_1().text_color(p.text_secondary).child(s.name.clone()))
                    .child(
                        div().font_weight(FontWeight::SEMIBOLD).child(
                            s.tips
                                .get(i)
                                .cloned()
                                .unwrap_or_else(|| show(s.values.get(i).copied().unwrap_or(0.))),
                        ),
                    )
            }))
    });
    let xs: Vec<f32> = (0..columns).map(x_of).collect();
    let (track, leave, cell2) = (hovered.clone(), hovered.clone(), cell.clone());
    // A handful of column labels, evenly spread (all of them when few).
    let step = columns.div_ceil(7).max(1);
    let x_labels = labels
        .iter()
        .enumerate()
        // Every step-th label and the last one; a label too close to the last gives way to it.
        .filter(|(i, _)| *i + 1 == columns || (i % step == 0 && columns - 1 - i >= step.div_ceil(2).max(1)))
        .map(|(i, l)| {
            let highlight = at == Some(i);
            div().absolute().left(relative(x_of(i))).child(
                div()
                    .relative()
                    .left(px(-30.))
                    .w(px(60.))
                    .text_center()
                    .type_size(Step::Small)
                    .text_color(if highlight { p.text } else { p.text_dim })
                    .child(l.clone()),
            )
        });
    let legend = series.iter().map(|s| {
        div()
            .flex()
            .items_center()
            .gap(px(6.))
            .type_size(Step::Body)
            .text_color(p.text_secondary)
            .child(div().size(px(9.)).rounded(px(2.)).bg(s.color))
            .child(s.name.clone())
    });
    div()
        .flex()
        .flex_col()
        .gap(px(10.))
        .size_full()
        .child(
            div().flex().flex_1().min_h_0().child(y_axis).child(
                div()
                    .id(ElementId::from(id.clone()))
                    .relative()
                    .flex_1()
                    .h_full()
                    .child(plot)
                    .children(dots)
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
        .child(
            div()
                .flex()
                .flex_wrap()
                .gap_x(px(16.))
                .gap_y(px(6.))
                .ml(px(axis_w))
                .children(legend),
        )
        .into_any_element()
}
