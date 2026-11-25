// The one spacing scale (the web's 4px grid: Tailwind's steps, so `gap-1.5` there is `X1_5` here). Every gap, padding
// and margin in the app is one of these; sizes of things (heights, radii) come from theme/tokens.rs.
pub const X0_5: f32 = 2.;
pub const X1: f32 = 4.;
pub const X1_5: f32 = 6.;
pub const X2: f32 = 8.;
/// The prototype's icon-to-label gap in a nav item.
pub const X2_25: f32 = 9.;
pub const X2_5: f32 = 10.;
pub const X3: f32 = 12.;
// Compensation: completes a scale value when the element already brings its own space (e.g. 14 + the row's 10 = X6).
pub const X3_5: f32 = 14.;
pub const X4: f32 = 16.;
pub const X5: f32 = 20.;
pub const X6: f32 = 24.;
pub const X7: f32 = 28.;
pub const X8: f32 = 32.;
pub const X10: f32 = 40.;
pub const X12: f32 = 48.;
pub const X14: f32 = 56.;
