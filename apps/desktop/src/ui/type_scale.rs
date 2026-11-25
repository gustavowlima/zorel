// The six type steps (DESIGN.md › The Six Steps Rule; styles.css --z-text-* and --z-leading-*): each step's size,
// line height and default weight, applied together, so a screen never pairs a size with a hand-picked line height.
// One scale for the web and this client. A block that needs another weight sets it after `type_step`.
use gpui_kit::*;

use crate::theme::tokens;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// Labels and counts in a pill (11.5 / 16, medium).
    Label,
    /// Metadata and hints (12.5 / 18).
    Small,
    /// Reading and controls (14 / 21).
    Body,
    /// Home's section titles, a card's title (15 / 23, semibold).
    Lead,
    /// A page's or a dialog's title (17 / 24, semibold).
    Title,
    /// The first run's step headline (30 / 35, bold).
    Headline,
    /// Home's headline (36 / 40, bold; the prototype's display).
    Display,
}

impl Step {
    pub fn size(self) -> f32 {
        match self {
            Step::Label => tokens::TEXT_LABEL,
            Step::Small => tokens::TEXT_SMALL,
            Step::Body => tokens::TEXT_BODY,
            Step::Lead => tokens::TEXT_LEAD,
            Step::Title => tokens::TEXT_TITLE,
            Step::Headline => tokens::TEXT_HEADLINE,
            Step::Display => tokens::TEXT_DISPLAY,
        }
    }

    pub fn leading(self) -> f32 {
        match self {
            Step::Label => tokens::LEADING_LABEL,
            Step::Small => tokens::LEADING_SMALL,
            Step::Body => tokens::LEADING_BODY,
            Step::Lead => tokens::LEADING_LEAD,
            Step::Title => tokens::LEADING_TITLE,
            Step::Headline => tokens::LEADING_HEADLINE,
            Step::Display => tokens::LEADING_DISPLAY,
        }
    }

    pub fn weight(self) -> FontWeight {
        match self {
            Step::Label => FontWeight::MEDIUM,
            Step::Small | Step::Body => FontWeight::NORMAL,
            Step::Lead | Step::Title => FontWeight::SEMIBOLD,
            Step::Headline | Step::Display => FontWeight::BOLD,
        }
    }
}

/// `.type_step(Step::Display)`: size, line height and the step's weight at once.
pub trait TypeStep: Styled + Sized {
    fn type_step(self, step: Step) -> Self {
        self.text_size(px(step.size()))
            .line_height(px(step.leading()))
            .font_weight(step.weight())
    }

    /// The step's size and line height, keeping the weight the element already sets (the GPUI utilities it replaced,
    /// `text_xs()` and `text_sm()`, set only a size; design spec phase 3 §4).
    fn type_size(self, step: Step) -> Self {
        self.text_size(px(step.size())).line_height(px(step.leading()))
    }

    /// The step through a canvas's zoom (`zoom` turns a token into rems: a routine's steps), so the text scales with
    /// it and keeps the step's size and line height together.
    fn type_size_zoomed(self, step: Step, zoom: impl Fn(f32) -> Rems) -> Self {
        self.text_size(zoom(step.size())).line_height(zoom(step.leading()))
    }

    /// Tabular figures (OpenType `tnum`) for a number that changes in place (a total, a count, a size), so it doesn't
    /// shift as it ticks. Core Text applies the tag on macOS; a font without it just keeps its own figures.
    fn tabular_nums(self) -> Self {
        self.font_features(FontFeatures(std::sync::Arc::new(vec![("tnum".into(), 1)])))
    }
}

impl<T: Styled> TypeStep for T {}

#[cfg(test)]
mod tests {
    use super::Step;

    #[test]
    fn every_line_is_taller_than_its_text_and_grows_with_it() {
        let steps = [
            Step::Label,
            Step::Small,
            Step::Body,
            Step::Lead,
            Step::Title,
            Step::Headline,
            Step::Display,
        ];
        for s in steps {
            assert!(s.leading() > s.size(), "{s:?}");
        }
        for pair in steps.windows(2) {
            assert!(pair[1].size() > pair[0].size() && pair[1].leading() > pair[0].leading());
        }
    }
}
