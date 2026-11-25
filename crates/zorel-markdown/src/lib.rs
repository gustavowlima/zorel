//! Zorel's Markdown document model for the native client (spec 022, rule 2): what a page holds, how Markdown reads into
//! it and writes out of it, the streamed reading of a growing reply, and the rules the page editor edits by.
//!
//! No GPUI here: the editor's view (apps/desktop `ui/rich_text`) maps keys, mouse and platform text input onto the
//! operations in [`edit`], and draws the blocks this model describes. Tests run without a window.
pub mod edit;
mod model;
mod parse;
mod stream;
mod write;

pub use model::{Block, Document, Item, Link, List, Marks, Run, normalize};
pub use parse::parse;
pub use stream::Stream;
pub use write::write;
