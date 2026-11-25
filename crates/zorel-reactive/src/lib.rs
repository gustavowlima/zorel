//! Zorel's signals runtime (spec 022, FR-004; zgx's model, its code is not used): the values the model writes and the
//! views read. A write notifies only what read the value; an equal write does nothing; an effect collects its
//! dependencies again on each run; dropping a handle unsubscribes it.
//!
//! Single-threaded: the state lives in a thread-local runtime and the handles are not `Send`, so use them on one thread
//! (the UI thread). No GPUI here, so the tests run without a window.

mod runtime;
mod signal;

pub use signal::{Effect, Signal};
