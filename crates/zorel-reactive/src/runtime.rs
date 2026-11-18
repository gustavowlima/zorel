// The runtime behind the signals: which observers read which sources, the queue of observers waiting to run, and batches.
// Thread-local (the UI thread), so nothing here is shared between threads.
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    rc::{Rc, Weak},
};

/// Something that can be read: a signal's value.
pub(crate) struct Source {
    /// The observers that read it; they run when it changes.
    subscribers: RefCell<Vec<Weak<Observer>>>,
}

/// An effect that reads sources and runs again when one of them changes.
pub(crate) struct Observer {
    /// The computation. It is taken out of the cell while it runs.
    run: RefCell<Option<Box<dyn FnMut()>>>,
    /// The sources its last run read. They are left before it runs again, so its reads are collected afresh.
    sources: RefCell<Vec<Rc<Source>>>,
    /// Waiting in the queue, so it is queued once however many of its sources changed.
    queued: Cell<bool>,
    /// Its handle was dropped: it never runs again.
    disposed: Cell<bool>,
}

#[derive(Default)]
struct Runtime {
    /// The observers running now, innermost last: a read is recorded for the last one.
    running: RefCell<Vec<Rc<Observer>>>,
    queue: RefCell<VecDeque<Rc<Observer>>>,
    /// Open batches; the queue waits for the outermost one to end.
    batch_depth: Cell<usize>,
    /// The queue is being run; writes made by the observers it runs join the same run.
    flushing: Cell<bool>,
}

thread_local! {
    static RUNTIME: Runtime = Runtime::default();
}

impl Source {
    pub(crate) fn new() -> Rc<Self> {
        Rc::new(Self {
            subscribers: RefCell::new(Vec::new()),
        })
    }

    /// Records that the observer running now reads this source (nothing happens outside an observer).
    pub(crate) fn track(self: &Rc<Self>) {
        RUNTIME.with(|rt| {
            let running = rt.running.borrow();
            let Some(observer) = running.last() else {
                return;
            };
            let mut sources = observer.sources.borrow_mut();
            if sources.iter().any(|s| Rc::ptr_eq(s, self)) {
                return;
            }
            sources.push(self.clone());
            self.subscribers.borrow_mut().push(Rc::downgrade(observer));
        });
    }

    /// Queues every observer that reads this source. They run now, or when the outermost batch ends.
    pub(crate) fn notify(&self) {
        // Collected first: running an observer may change this list (it reads the source again).
        let readers: Vec<Rc<Observer>> = {
            let mut subscribers = self.subscribers.borrow_mut();
            subscribers.retain(|w| w.strong_count() > 0);
            subscribers.iter().filter_map(Weak::upgrade).collect()
        };
        for observer in &readers {
            enqueue(observer);
        }
        flush_unless_busy();
    }
}

impl Observer {
    /// Leaves every source its last run read.
    fn unsubscribe(&self) {
        let sources = std::mem::take(&mut *self.sources.borrow_mut());
        let me = self as *const Observer;
        for source in sources {
            source
                .subscribers
                .borrow_mut()
                .retain(|w| !std::ptr::eq(w.as_ptr(), me));
        }
    }

    /// The handle is gone: the observer never runs again, and what its computation captured is released.
    pub(crate) fn dispose(&self) {
        self.disposed.set(true);
        self.unsubscribe();
        let computation = self.run.borrow_mut().take();
        drop(computation);
    }
}

impl Drop for Observer {
    fn drop(&mut self) {
        self.unsubscribe();
    }
}

/// Creates an observer and runs its computation once, so it reads its sources.
pub(crate) fn observe(run: Box<dyn FnMut()>) -> Rc<Observer> {
    let observer = Rc::new(Observer {
        run: RefCell::new(Some(run)),
        sources: RefCell::new(Vec::new()),
        queued: Cell::new(false),
        disposed: Cell::new(false),
    });
    // The first run is a batch: what it writes is queued and runs when it ends, so a computation may write what it
    // reads without running itself from inside its own run.
    batch(|| execute(&observer));
    observer
}

/// Marks the observer as the one reading, for the length of a run.
struct Running;

impl Running {
    fn enter(observer: &Rc<Observer>) -> Self {
        RUNTIME.with(|rt| rt.running.borrow_mut().push(observer.clone()));
        Running
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        let top = RUNTIME.with(|rt| rt.running.borrow_mut().pop());
        drop(top);
    }
}

/// Marks the queue as being run, for the length of a flush (also when an observer panics).
struct Flushing;

impl Drop for Flushing {
    fn drop(&mut self) {
        RUNTIME.with(|rt| rt.flushing.set(false));
    }
}

/// Runs one observer: it leaves its sources and reads them again while it runs.
fn execute(observer: &Rc<Observer>) {
    observer.unsubscribe();
    let Some(mut computation) = observer.run.borrow_mut().take() else {
        return;
    };
    {
        let _running = Running::enter(observer);
        computation();
    }
    if !observer.disposed.get() {
        *observer.run.borrow_mut() = Some(computation);
    }
}

/// Queues an observer once. Nothing runs here: the caller runs the queue when it has queued all it means to.
fn enqueue(observer: &Rc<Observer>) {
    if observer.queued.get() || observer.disposed.get() {
        return;
    }
    observer.queued.set(true);
    RUNTIME.with(|rt| rt.queue.borrow_mut().push_back(observer.clone()));
}

fn flush_unless_busy() {
    let idle = RUNTIME.with(|rt| rt.batch_depth.get() == 0 && !rt.flushing.get());
    if idle {
        flush();
    }
}

fn flush() {
    RUNTIME.with(|rt| rt.flushing.set(true));
    let _flushing = Flushing;
    while let Some(observer) = RUNTIME.with(|rt| rt.queue.borrow_mut().pop_front()) {
        observer.queued.set(false);
        if !observer.disposed.get() {
            execute(&observer);
        }
    }
}

/// Counts an open batch, for the length of the batch (also when it panics).
struct BatchScope;

impl BatchScope {
    fn enter() -> Self {
        RUNTIME.with(|rt| rt.batch_depth.set(rt.batch_depth.get() + 1));
        BatchScope
    }
}

impl Drop for BatchScope {
    fn drop(&mut self) {
        RUNTIME.with(|rt| rt.batch_depth.set(rt.batch_depth.get() - 1));
    }
}

/// Runs `f` as one batch. Writes inside it are visible at once, but whatever reads them runs once, when the outermost
/// batch ends.
pub(crate) fn batch<R>(f: impl FnOnce() -> R) -> R {
    let out = {
        let _scope = BatchScope::enter();
        f()
    };
    flush_unless_busy();
    out
}
