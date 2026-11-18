// A routine's steps (spec 013): the graph and its rules (model), how each kind looks and reads (kinds), the editor
// page (editor: the steps as a vertical path, each opening in place with its fields) and one run step by step.
mod canvas;
mod delivery;
mod editor;
mod fields;
pub mod kinds;
pub use zorel_model::routines::flow::model;
use zorel_model::routines::flow::rules;
mod trace;

pub use canvas::view_switch;
pub use editor::{FlowEditor, FlowEvent};
pub use trace::RunTrace;
