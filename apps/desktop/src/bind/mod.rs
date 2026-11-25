// The bridge from zorel-reactive to GPUI (spec 022, rule 3): a reactive effect that notifies exactly one entity. The
// effect runs where its signals are written, which has no App to notify with, so it wakes a task on the entity's own
// executor, and that task notifies once for however many writes came before it ran.
use gpui_kit::{Context, Task};
use zorel_reactive::Effect;

/// The subscription an entity keeps. While it lives, a change of what `watch` read notifies the entity. Dropping it
/// unsubscribes and cancels the task, so an entity that owns its binding loses both with it.
pub struct Binding {
    _effect: Effect,
    _wake: Task<()>,
}

/// Notes that the view `view` drew. Test builds count the draws, so a UI test can assert which views a change redraws;
/// other builds do nothing.
#[cfg(test)]
pub fn rendered(view: &'static str) {
    counts::count(view);
}

#[cfg(not(test))]
pub fn rendered(_view: &'static str) {}

/// Notes that the row `key` (a domain id) of the view `view` drew, for the views that draw many rows (a chat's finished
/// messages). Test builds count it; other builds do nothing.
#[cfg(test)]
pub fn rendered_row(view: &'static str, key: &str) {
    counts::count_row(view, key);
}

#[cfg(not(test))]
pub fn rendered_row(_view: &'static str, _key: &str) {}

/// Draws per view, counted by `rendered` in test builds.
#[cfg(test)]
pub mod counts {
    use std::{cell::RefCell, collections::HashMap};

    thread_local! {
        static DRAWS: RefCell<HashMap<&'static str, u32>> = RefCell::new(HashMap::new());
        static ROWS: RefCell<HashMap<(&'static str, String), u32>> = RefCell::new(HashMap::new());
    }

    pub fn count(view: &'static str) {
        DRAWS.with(|draws| *draws.borrow_mut().entry(view).or_default() += 1);
    }

    /// How many times `view` drew so far on this thread (a test runs on its own thread).
    pub fn of(view: &'static str) -> u32 {
        DRAWS.with(|draws| draws.borrow().get(view).copied().unwrap_or(0))
    }

    pub fn count_row(view: &'static str, key: &str) {
        ROWS.with(|rows| *rows.borrow_mut().entry((view, key.to_string())).or_default() += 1);
    }

    /// The rows of `view` that drew since `forget_rows`, with how many times each drew.
    pub fn rows(view: &'static str) -> HashMap<String, u32> {
        ROWS.with(|rows| {
            rows.borrow()
                .iter()
                .filter(|((v, _), _)| *v == view)
                .map(|((_, key), n)| (key.clone(), *n))
                .collect()
        })
    }

    /// Starts the row counts afresh.
    pub fn forget_rows() {
        ROWS.with(|rows| rows.borrow_mut().clear());
    }
}

/// Reads what `read` reads now, and notifies the entity whenever one of those reads changes. `read` should only read:
/// what it reads is what the entity's render depends on.
pub fn watch<V: 'static>(cx: &mut Context<V>, mut read: impl FnMut() + 'static) -> Binding {
    let (wake, mut woken) = tokio::sync::mpsc::unbounded_channel::<()>();
    let mut first = true;
    let effect = Effect::new(move || {
        read();
        // The first run is the read that subscribes; the entity was just built, so it needs no wake-up.
        if !std::mem::replace(&mut first, false) {
            let _ = wake.send(());
        }
    });
    let task = cx.spawn(async move |this, cx| {
        while woken.recv().await.is_some() {
            // Changes that came together are one notify.
            while woken.try_recv().is_ok() {}
            if this.update(cx, |_, cx| cx.notify()).is_err() {
                return;
            }
        }
    });
    Binding {
        _effect: effect,
        _wake: task,
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::Cell, rc::Rc};

    use gpui_kit::{AnyWindowHandle, AppContext as _, Context, Render, TestAppContext, Window, div, prelude::*};
    use zorel_reactive::Signal;

    use super::{Binding, watch};

    /// Shows a signal and counts its renders. Its binding is what wakes it when the signal changes.
    struct Probe {
        value: Signal<u32>,
        renders: Rc<Cell<u32>>,
        _binding: Binding,
    }

    impl Probe {
        fn new(value: Signal<u32>, renders: Rc<Cell<u32>>, cx: &mut Context<Self>) -> Self {
            let read = value.clone();
            let _binding = watch(cx, move || {
                read.get();
            });
            Self {
                value,
                renders,
                _binding,
            }
        }
    }

    impl Render for Probe {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            self.renders.set(self.renders.get() + 1);
            div().child(self.value.get().to_string())
        }
    }

    /// One frame. `Window::draw` is the real frame: what changed is drawn again and the rest is reused. (`render_frame`
    /// refreshes the whole window first, so it would count every view's render.)
    fn frame(cx: &mut TestAppContext, window: AnyWindowHandle) {
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the test window is open");
    }

    #[gpui_kit::test]
    async fn a_write_notifies_the_entity_that_read_the_signal_and_an_equal_write_nothing(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let value = Signal::new(1);
        let renders = Rc::new(Cell::new(0));
        let (v, r) = (value.clone(), renders.clone());
        let window: AnyWindowHandle = cx.add_window(move |_, cx| Probe::new(v, r, cx)).into();
        frame(cx, window);
        assert_eq!(renders.get(), 1);

        value.set(2);
        cx.run_until_parked();
        frame(cx, window);
        assert_eq!(renders.get(), 2, "the write notified the entity once");

        value.set(2);
        cx.run_until_parked();
        frame(cx, window);
        assert_eq!(renders.get(), 2, "an equal write notifies nobody");
    }

    /// An entity whose binding captures `held`: releasing the entity releases the binding and what it captured.
    struct Holder {
        _binding: Binding,
    }

    impl Render for Holder {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div()
        }
    }

    #[gpui_kit::test]
    async fn dropping_the_entity_drops_its_subscription(cx: &mut TestAppContext) {
        cx.update(gpui_kit::init);
        let value = Signal::new(1);
        let held = Rc::new(());
        let (read, keep) = (value.clone(), held.clone());
        let entity = cx.new(|cx: &mut Context<Holder>| Holder {
            _binding: watch(cx, move || {
                read.get();
                let _ = &keep;
            }),
        });
        assert_eq!(Rc::strong_count(&held), 2);
        drop(entity);
        // GPUI releases dropped entities when it next flushes its effects; any update does that.
        cx.update(|_| {});
        assert_eq!(Rc::strong_count(&held), 1, "the entity's binding was released with it");
        value.set(2);
        cx.run_until_parked();
    }
}
