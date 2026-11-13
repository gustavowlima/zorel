// A small area chart (Settings › Processes' last 24 hours): points as fractions of the box (x 0..1 left to right, y 0..1
// bottom to top), drawn as a smooth line over a soft fill in one colour. Decoration plus a reading: no hit testing.
use gpui_kit::*;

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

/// A ring gauge (a subscription's limit window): a faint track and the used share as an arc from the top, clockwise.
pub fn ring(share: f32, color: Rgba, track: Rgba, width: f32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            let size = f32::from(bounds.size.width.min(bounds.size.height));
            let r = (size - width) / 2.;
            let c = bounds.center();
            let arc = |from: f32, to: f32| {
                let mut path = PathBuilder::stroke(px(width));
                let steps = ((to - from) * 64.).ceil().max(1.) as usize;
                for i in 0..=steps {
                    let t = from + (to - from) * i as f32 / steps as f32;
                    let a = t * std::f32::consts::TAU - std::f32::consts::FRAC_PI_2;
                    let p = point(c.x + px(r * a.cos()), c.y + px(r * a.sin()));
                    if i == 0 { path.move_to(p) } else { path.line_to(p) }
                }
                path.build()
            };
            if let Ok(path) = arc(0., 1.) {
                window.paint_path(path, track);
            }
            let share = share.clamp(0., 1.);
            if share > 0.
                && let Ok(path) = arc(0., share)
            {
                window.paint_path(path, color);
            }
        },
    )
    .size_full()
}
