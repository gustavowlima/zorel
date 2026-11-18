// Signals and effects: the handles the model and the views share. Cloning a handle shares its value.
use std::{cell::RefCell, rc::Rc};

use crate::runtime::{Observer, Source, observe};

/// A value that notifies whatever read it when it changes.
pub struct Signal<T> {
    value: Rc<RefCell<T>>,
    source: Rc<Source>,
}

impl<T> Clone for Signal<T> {
    fn clone(&self) -> Self {
        Self {
            value: self.value.clone(),
            source: self.source.clone(),
        }
    }
}

impl<T: 'static> Signal<T> {
    pub fn new(value: T) -> Self {
        Self {
            value: Rc::new(RefCell::new(value)),
            source: Source::new(),
        }
    }

    /// Reads the value in place, without copying it. The read is recorded for the effect running now.
    pub fn with<R>(&self, f: impl FnOnce(&T) -> R) -> R {
        self.source.track();
        f(&self.value.borrow())
    }

    /// Writes `value` and notifies the readers even when it equals the current value. For types without `PartialEq`;
    /// otherwise use [`Signal::set`].
    pub fn replace(&self, value: T) {
        *self.value.borrow_mut() = value;
        self.source.notify();
    }

    /// Edits the value in place. `edit` reports whether it changed the value, and only then are the readers notified.
    pub fn modify(&self, edit: impl FnOnce(&mut T) -> bool) {
        let changed = edit(&mut self.value.borrow_mut());
        if changed {
            self.source.notify();
        }
    }
}

impl<T: Clone + 'static> Signal<T> {
    /// Reads a copy of the value. The read is recorded for the effect running now.
    pub fn get(&self) -> T {
        self.with(T::clone)
    }
}

impl<T: PartialEq + 'static> Signal<T> {
    /// Writes `value`. An equal value changes nothing and notifies nobody.
    pub fn set(&self, value: T) {
        if *self.value.borrow() != value {
            self.replace(value);
        }
    }
}

/// Runs a closure now, and again whenever what it read changes. Dropping the handle unsubscribes it for good, and
/// releases what the closure captured.
pub struct Effect {
    observer: Rc<Observer>,
}

impl Effect {
    pub fn new(run: impl FnMut() + 'static) -> Self {
        Self {
            observer: observe(Box::new(run)),
        }
    }
}

impl Drop for Effect {
    fn drop(&mut self) {
        self.observer.dispose();
    }
}

#[cfg(test)]
mod tests {
    use std::{
        cell::{Cell, RefCell},
        panic::{AssertUnwindSafe, catch_unwind},
        rc::Rc,
    };

    use crate::{Effect, Signal, runtime::batch};

    /// An effect that reads `read` and counts its runs. Keep the handle alive for it to stay subscribed.
    fn counted(read: impl Fn() + 'static) -> (Effect, Rc<Cell<u32>>) {
        let runs = Rc::new(Cell::new(0));
        let counted = runs.clone();
        let effect = Effect::new(move || {
            read();
            counted.set(counted.get() + 1);
        });
        (effect, runs)
    }

    #[test]
    fn clones_of_a_signal_share_its_value() {
        let a = Signal::new(1);
        let b = a.clone();
        b.set(2);
        assert_eq!(a.get(), 2);
    }

    #[test]
    fn an_equal_write_notifies_nobody() {
        let s = Signal::new(3);
        let r = s.clone();
        let (_obs, runs) = counted(move || {
            r.get();
        });
        s.set(3);
        assert_eq!(runs.get(), 1);
        s.set(4);
        assert_eq!(runs.get(), 2);
    }

    #[test]
    fn replace_notifies_even_an_equal_value_and_needs_no_equality() {
        struct Opaque(u8);
        let s = Signal::new(Opaque(1));
        let r = s.clone();
        let (_obs, runs) = counted(move || {
            r.with(|o| o.0);
        });
        s.replace(Opaque(1));
        assert_eq!(runs.get(), 2);
    }

    #[test]
    fn modify_notifies_only_when_the_edit_reports_a_change() {
        let s = Signal::new(vec![1]);
        let r = s.clone();
        let (_obs, runs) = counted(move || {
            r.with(|v| v.len());
        });
        s.modify(|v| {
            v.push(2);
            true
        });
        assert_eq!(runs.get(), 2);
        s.modify(|_| false);
        assert_eq!(runs.get(), 2, "an edit that changed nothing notifies nobody");
        assert_eq!(s.get(), vec![1, 2]);
    }

    #[test]
    fn an_effect_runs_when_made_and_again_on_each_change() {
        let s = Signal::new(1);
        let (r, seen) = (s.clone(), Rc::new(RefCell::new(Vec::new())));
        let log = seen.clone();
        let _effect = Effect::new(move || log.borrow_mut().push(r.get()));
        s.set(2);
        s.set(3);
        assert_eq!(*seen.borrow(), vec![1, 2, 3]);
    }

    #[test]
    fn dropping_an_effect_unsubscribes_it_and_releases_what_it_captured() {
        let s = Signal::new(0);
        let captured = Rc::new(());
        let runs = Rc::new(Cell::new(0));
        let (r, held, n) = (s.clone(), captured.clone(), runs.clone());
        let effect = Effect::new(move || {
            r.get();
            let _keep = &held;
            n.set(n.get() + 1);
        });
        assert_eq!(Rc::strong_count(&captured), 2);
        drop(effect);
        assert_eq!(
            Rc::strong_count(&captured),
            1,
            "the closure is released with its handle"
        );
        s.set(1);
        assert_eq!(runs.get(), 1, "a dropped effect never runs again");
    }

    #[test]
    fn an_effect_collects_its_dependencies_again_on_each_run() {
        let (flag, a, b) = (Signal::new(true), Signal::new(1), Signal::new(10));
        let (f, ra, rb) = (flag.clone(), a.clone(), b.clone());
        let (_obs, runs) = counted(move || {
            if f.get() {
                ra.get();
            } else {
                rb.get();
            }
        });
        assert_eq!(runs.get(), 1);
        a.set(2);
        assert_eq!(runs.get(), 2);
        flag.set(false);
        assert_eq!(runs.get(), 3);
        a.set(3);
        assert_eq!(runs.get(), 3, "a read the last run did not make leaves no subscription");
        b.set(11);
        assert_eq!(runs.get(), 4);
    }

    #[test]
    fn an_effect_that_writes_what_it_reads_settles_without_recursing() {
        let s = Signal::new(0);
        let (r, w) = (s.clone(), s.clone());
        let _effect = Effect::new(move || {
            let v = r.get();
            if v < 5 {
                w.set(v + 1);
            }
        });
        assert_eq!(s.get(), 5);
    }

    #[test]
    fn an_effect_sees_a_write_another_effect_made_in_the_same_run() {
        let (a, b) = (Signal::new(0), Signal::new(0));
        let (a1, b1) = (a.clone(), b.clone());
        let _copy = Effect::new(move || b1.set(a1.get() * 10));
        let seen = Rc::new(RefCell::new(Vec::new()));
        let (b2, log) = (b.clone(), seen.clone());
        let _read = Effect::new(move || log.borrow_mut().push(b2.get()));
        a.set(1);
        assert_eq!(*seen.borrow(), vec![0, 10]);
    }

    #[test]
    fn an_effect_made_inside_another_tracks_only_its_own_reads() {
        let (a, b) = (Signal::new(0), Signal::new(0));
        let (outer_runs, inner_runs) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
        let inner_slot: Rc<RefCell<Option<Effect>>> = Rc::new(RefCell::new(None));
        let (ra, rb, orr, irr, slot) = (
            a.clone(),
            b.clone(),
            outer_runs.clone(),
            inner_runs.clone(),
            inner_slot.clone(),
        );
        let _outer = Effect::new(move || {
            ra.get();
            orr.set(orr.get() + 1);
            if slot.borrow().is_none() {
                let (rb, irr) = (rb.clone(), irr.clone());
                *slot.borrow_mut() = Some(Effect::new(move || {
                    rb.get();
                    irr.set(irr.get() + 1);
                }));
            }
        });
        b.set(1);
        assert_eq!((outer_runs.get(), inner_runs.get()), (1, 2));
        a.set(1);
        assert_eq!((outer_runs.get(), inner_runs.get()), (2, 2));
    }

    #[test]
    fn a_batch_wakes_its_readers_once_and_each_write_is_visible_at_once() {
        let (a, b) = (Signal::new(0), Signal::new(0));
        let (ra, rb) = (a.clone(), b.clone());
        let (_obs, runs) = counted(move || {
            ra.get();
            rb.get();
        });
        batch(|| {
            a.set(1);
            a.set(2);
            b.set(5);
            assert_eq!(a.get(), 2, "a write inside a batch is visible at once");
            assert_eq!(runs.get(), 1, "the readers wait for the batch to end");
        });
        assert_eq!(runs.get(), 2, "three writes, one run");
    }

    #[test]
    fn nested_batches_wake_their_readers_when_the_outermost_one_ends() {
        let s = Signal::new(0);
        let r = s.clone();
        let (_obs, runs) = counted(move || {
            r.get();
        });
        batch(|| {
            batch(|| s.set(1));
            assert_eq!(runs.get(), 1, "an inner batch ending is not the outermost end");
            s.set(2);
        });
        assert_eq!(runs.get(), 2);
    }

    #[test]
    fn a_batch_that_panics_leaves_the_runtime_usable() {
        let s = Signal::new(0);
        let r = s.clone();
        let (_obs, runs) = counted(move || {
            r.get();
        });
        let _ = catch_unwind(AssertUnwindSafe(|| {
            batch(|| {
                s.set(1);
                panic!("a batch fails midway");
            })
        }));
        s.set(2);
        assert_eq!(s.get(), 2);
        assert_eq!(runs.get(), 2, "the reader catches up once the runtime is free again");
        s.set(3);
        assert_eq!(runs.get(), 3, "and later writes notify as usual");
    }
}
