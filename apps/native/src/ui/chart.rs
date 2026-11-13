// A small area chart (Settings › Processes' last 24 hours): points as fractions of the box (x 0..1 left to right, y 0..1
// bottom to top), drawn as a smooth line over a soft fill in one colour. Decoration plus a reading: no hit testing.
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

/// Stacked areas (Usage's days by provider): `series` in stack order, each a colour and one value per column, all the
/// same length; `top` the value the box's height stands for. Each band is drawn as the area under its running total,
/// the tallest first, so every band shows in its own colour.
pub fn stacked(series: Vec<(Rgba, Vec<f32>)>, top: f32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| paint_stacked(bounds, &series, top, window),
    )
    .size_full()
}

fn paint_stacked(bounds: Bounds<Pixels>, series: &[(Rgba, Vec<f32>)], top: f32, window: &mut Window) {
    let columns = series.first().map_or(0, |(_, v)| v.len());
    if columns == 0 || top <= 0. {
        return;
    }
    let mut running = vec![0f32; columns];
    let totals: Vec<(Rgba, Vec<f32>)> = series
        .iter()
        .map(|(color, values)| {
            for (r, v) in running.iter_mut().zip(values) {
                *r += v;
            }
            (*color, running.clone())
        })
        .collect();
    // One column: a bar's worth of width centred; more: the first at the left edge, the last at the right.
    let x = |i: usize| {
        if columns == 1 {
            0.5
        } else {
            i as f32 / (columns - 1) as f32
        }
    };
    for (color, line) in totals.iter().rev() {
        let points: Vec<(f32, f32)> = line.iter().enumerate().map(|(i, v)| (x(i), v / top)).collect();
        let points = if columns == 1 {
            vec![(0., points[0].1), (1., points[0].1)]
        } else {
            points
        };
        paint_band(bounds, &points, *color, window);
    }
}

fn paint_band(bounds: Bounds<Pixels>, points: &[(f32, f32)], color: Rgba, window: &mut Window) {
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    let at = |(x, y): (f32, f32)| {
        point(
            bounds.origin.x + px(x * w),
            bounds.origin.y + px((1. - y.clamp(0., 1.)) * h),
        )
    };
    let base = bounds.origin.y + bounds.size.height;
    let mut fill = PathBuilder::fill();
    fill.move_to(point(at(points[0]).x, base));
    for p in points {
        fill.line_to(at(*p));
    }
    fill.line_to(point(at(points[points.len() - 1]).x, base));
    fill.close();
    if let Ok(path) = fill.build() {
        window.paint_path(path, Rgba { a: 0.55, ..color });
    }
    let mut line = PathBuilder::stroke(px(1.5));
    line.move_to(at(points[0]));
    for p in &points[1..] {
        line.line_to(at(*p));
    }
    if let Ok(path) = line.build() {
        window.paint_path(path, color);
    }
}

/// A line over time with a tooltip (Usage's limit windows): points as (x 0..1, y 0..1, what the tooltip says).
/// Hovering shows a guide at the nearest point, a dot on the line and its words above it.
pub fn line(
    id: impl Into<SharedString>,
    points: Vec<(f32, f32, SharedString)>,
    color: Rgba,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let id: SharedString = id.into();
    let p = crate::theme::palette(window);
    // Where the box was last painted, and the hovered point (by index).
    let bounds = window.use_keyed_state(ElementId::from(format!("{id}-bounds")), cx, |_, _| {
        std::rc::Rc::new(std::cell::Cell::new(Bounds::<Pixels>::default()))
    });
    let hovered = window.use_keyed_state(ElementId::from(format!("{id}-hover")), cx, |_, _| None::<usize>);
    let cell = bounds.read(cx).clone();
    let at = *hovered.read(cx);
    let xs: Vec<f32> = points.iter().map(|(x, _, _)| *x).collect();
    let line_points: Vec<(f32, f32)> = points.iter().map(|(x, y, _)| (*x, *y)).collect();
    let seen = cell.clone();
    let (b, w, h) = {
        let b = cell.get();
        (b, f32::from(b.size.width), f32::from(b.size.height))
    };
    let pin = at
        .and_then(|i| points.get(i))
        .map(|(x, y, label)| (*x, *y, label.clone()));
    let (track, leave) = (hovered.clone(), hovered.clone());
    div()
        .id(ElementId::from(id.clone()))
        .relative()
        .size_full()
        .child(area(line_points, color))
        .child(
            canvas(move |b, _, _| seen.set(b), |_, _, _, _| {})
                .absolute()
                .size_full(),
        )
        .on_mouse_move(move |e: &MouseMoveEvent, _, cx| {
            let b = cell.get();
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
        })
        .when_some(pin.filter(|_| w > 0. && b.size.height > px(0.)), |d, (x, y, label)| {
            let (px_x, px_y) = (x * w, 2. + (1. - y.clamp(0., 1.)) * (h - 4.));
            d.child(
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(px(px_x))
                    .w(px(1.))
                    .bg(p.border_strong),
            )
            .child(
                div()
                    .absolute()
                    .left(px(px_x - 4.))
                    .top(px(px_y - 4.))
                    .size(px(8.))
                    .rounded_full()
                    .bg(color)
                    .border_2()
                    .border_color(p.bg_surface),
            )
            .child(
                div()
                    .absolute()
                    .top(px(-30.))
                    // Kept inside the box: left of the point near its right edge.
                    .when(x <= 0.6, |t| t.left(px(px_x + 8.)))
                    .when(x > 0.6, |t| t.right(px(w - px_x + 8.)))
                    .px(px(8.))
                    .py(px(4.))
                    .rounded(px(crate::theme::tokens::RADIUS_CONTROL_SM))
                    .bg(p.bg_float)
                    .border_1()
                    .border_color(p.border_strong)
                    .text_xs()
                    .whitespace_nowrap()
                    .child(label),
            )
        })
        .into_any_element()
}
