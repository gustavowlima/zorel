// A routine's steps (spec 013): the graph and its rules (model), how each kind looks and reads (kinds), the editor
// page (editor: the steps as a vertical path, each opening in place with its fields) and one run step by step.
mod editor;
mod fields;
pub mod kinds;
pub mod model;

pub use editor::{FlowEditor, FlowEvent};
