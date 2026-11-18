// Test support for the Settings views: one window with a Settings over a Store that has no engine behind it. Its reads
// fail and keep what the store holds, so a test sets the data it needs (the store's lists, the view's own state), draws a
// frame and reads what the view shows by element id. Nothing here sends a message to a chat or an agent, and nothing
// writes the person's preferences file: the tests set `Prefs` in memory only.
use gpui_kit::{
    AppContext as _, Bounds, Context, Entity, Render, TestAppContext, Window, WindowBounds, WindowHandle,
    WindowOptions, base::Root, point, px, size, test::TestWindowExt,
};
use serde_json::Value;

use super::*;
use crate::{
    net::{http::Credential, http::Http, rpc::Rpc},
    shell::servers::Servers,
    state::prefs::Prefs,
    ui::{layout, space},
};

/// Nothing listens on the discard port: the store's reads fail at once.
const NO_ENGINE: &str = "http://127.0.0.1:9";

/// The globals every window of these tests reads, set before the theme is installed (the theme reads the saved
/// action colour from `Prefs`, which the tests leave at its default).
fn globals(cx: &mut TestAppContext) {
    // The store's connection runs on a real thread (zorel-net): the test scheduler accepts it, as it would a timer.
    cx.executor().allow_parking();
    isolate_config();
    cx.update(|cx| {
        gpui_kit::init(cx);
        cx.set_global(Prefs::default());
        cx.set_global(Servers::default());
        crate::theme::install(cx);
    });
}

/// Points the app's own files (the preferences, the servers, the workspace, the kept drafts) at a temp folder for this
/// test process. Every save in a test build calls this first (`state::prefs::guard_writes`), so no test can overwrite the
/// person's files. Set once; it is an override in zorel-model, not an environment variable, so no environment changes.
pub(crate) fn isolate_config() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        // The folder is made by the first save (Prefs::save creates its parent), so a run that saves nothing leaves none.
        let dir = std::env::temp_dir().join(format!("zorel-tests-{}", std::process::id()));
        zorel_model::prefs::redirect_config_dir(dir);
    });
}

/// The window's options: a panel's width, the origin where the test window puts it.
fn options() -> WindowOptions {
    WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds {
            origin: Default::default(),
            size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
        })),
        ..Default::default()
    }
}

/// Draws one frame of `window` and reads it: `read` sees the window the frame was drawn in.
fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
    // The sections arrive with a motion: let it finish before the frame is read.
    cx.executor().advance_clock(std::time::Duration::from_secs(1));
    cx.run_until_parked();
    cx.update_window(window.into(), move |_, window, cx| {
        window.render_frame(cx);
        read(window)
    })
    .expect("the test window is open")
}

/// The window, its Settings view and the store it reads.
pub(super) struct Open {
    pub(super) window: WindowHandle<Root>,
    pub(super) settings: Entity<Settings>,
    pub(super) store: Entity<Store>,
}

/// A window showing `section`, with the globals the views read.
pub(super) fn open(cx: &mut TestAppContext, section: Section) -> Open {
    globals(cx);
    let (window, settings, store) = cx.update(|cx| {
        let credential = Credential::secret("test".to_string());
        let http = Http::new(NO_ENGINE, credential.clone());
        let rpc = Rpc::connect(NO_ENGINE, credential);
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        let for_view = store.clone();
        let (window, settings) = gpui_kit::open_window(options(), cx, move |_, cx| {
            cx.new(|cx| Settings::new(for_view, section, cx))
        })
        .expect("the settings window opens");
        (window, settings, store)
    });
    Open {
        window: window.downcast::<Root>().expect("the window's root"),
        settings,
        store,
    }
}

/// A wire value from its JSON, as the engine sends it.
pub(super) fn wire<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).expect("a fixture the wire types read")
}

impl Open {
    /// Changes the view's own state, then draws the next frame.
    pub(super) fn edit(&self, cx: &mut TestAppContext, change: impl FnOnce(&mut Settings, &mut Context<Settings>)) {
        self.settings.update(cx, |s, cx| {
            change(s, cx);
            cx.notify();
        });
    }

    /// Changes the store's lists, then draws the next frame.
    pub(super) fn store(&self, cx: &mut TestAppContext, change: impl FnOnce(&mut Store)) {
        self.store.update(cx, |s, cx| {
            change(s);
            cx.notify();
        });
    }

    /// Draws a frame (the view's first draw makes what it lazily holds, such as a field).
    pub(super) fn draw(&self, cx: &mut TestAppContext) {
        frame(cx, self.window, |_| ());
    }

    /// Draws a frame and says whether an element with this id is on it.
    pub(super) fn shows(&self, cx: &mut TestAppContext, id: &str) -> bool {
        frame(cx, self.window, |window| window.try_find(id.to_string()).is_some())
    }

    /// Draws a frame and where the element with this id was drawn (None: it isn't on the frame).
    pub(super) fn bounds(&self, cx: &mut TestAppContext, id: &str) -> Option<gpui_kit::Bounds<gpui_kit::Pixels>> {
        frame(cx, self.window, |window| {
            window.try_find(id.to_string()).map(|e| e.bounds())
        })
    }

    /// Draws a frame and whether the element with this id is disabled (None: it isn't on the frame).
    pub(super) fn disabled(&self, cx: &mut TestAppContext, id: &str) -> Option<bool> {
        frame(cx, self.window, |window| {
            window.try_find(id.to_string()).and_then(|e| e.disabled())
        })
    }

    /// Draws a frame and whether the switch with this id is on (None: it isn't on the frame).
    pub(super) fn checked(&self, cx: &mut TestAppContext, id: &str) -> Option<bool> {
        frame(cx, self.window, |window| {
            window.try_find(id.to_string()).and_then(|e| e.checked())
        })
    }

    /// Presses a key in the window (a dialog closes on escape).
    pub(super) fn press(&self, cx: &mut TestAppContext, key: &str) {
        let key = key.to_string();
        cx.update_window(self.window.into(), move |_, window, cx| window.press(&key, cx))
            .expect("the settings window is open");
    }

    /// Presses the element with this id, as a pointer does.
    pub(super) fn click(&self, cx: &mut TestAppContext, id: &str) {
        let id = id.to_string();
        cx.update_window(self.window.into(), move |_, window, cx| window.click(id, cx))
            .expect("the settings window is open");
    }

    /// Presses the left or right end of a segmented control. Its segments are not elements of their own, so the press
    /// lands on the segment at that end: one space step (4 px) in, past the control's 3 px track.
    pub(super) fn press_end(&self, cx: &mut TestAppContext, id: &str, right: bool) {
        let bounds = frame(cx, self.window, |window| {
            window.try_find(id.to_string()).map(|e| e.bounds())
        })
        .expect("the segmented control is on the frame");
        let inset = px(space::X1);
        let x = if right { bounds.size.width - inset } else { inset };
        let offset = point(x, bounds.size.height / 2.);
        let id = id.to_string();
        cx.update_window(self.window.into(), move |_, window, cx| window.click_at(id, offset, cx))
            .expect("the settings window is open");
    }
}

/// A window drawing one part of Settings (a group of General): the page's own places need the app's shell, which a
/// test doesn't open. `draw` is that part's view, read from the same Settings.
pub(super) struct Part {
    settings: Entity<Settings>,
    draw: fn(&mut Settings, &mut gpui_kit::Window, &mut Context<Settings>) -> gpui_kit::AnyElement,
}

impl gpui_kit::Render for Part {
    fn render(&mut self, window: &mut gpui_kit::Window, cx: &mut Context<Self>) -> impl gpui_kit::IntoElement {
        let draw = self.draw;
        self.settings.update(cx, |s, cx| draw(s, window, cx))
    }
}

/// A window drawing only `draw` (over a General Settings with the store of `open`).
pub(super) fn open_part(
    cx: &mut TestAppContext,
    draw: fn(&mut Settings, &mut gpui_kit::Window, &mut Context<Settings>) -> gpui_kit::AnyElement,
) -> Open {
    globals(cx);
    let (window, settings, store) = cx.update(|cx| {
        let credential = Credential::secret("test".to_string());
        let http = Http::new(NO_ENGINE, credential.clone());
        let rpc = Rpc::connect(NO_ENGINE, credential);
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        let for_view = store.clone();
        let settings = cx.new(|cx| Settings::new(for_view, Section::General, cx));
        let for_part = settings.clone();
        let (window, _part) = gpui_kit::open_window(options(), cx, move |_, cx| {
            cx.new(|cx| {
                cx.observe(&for_part, |_, _, cx| cx.notify()).detach();
                Part {
                    settings: for_part,
                    draw,
                }
            })
        })
        .expect("the settings window opens");
        (window, settings, store)
    });
    Open {
        window: window.downcast::<Root>().expect("the window's root"),
        settings,
        store,
    }
}

/// A window showing one view of its own (a component: its state is the view's), over the same no-engine store
/// setup. The view is built inside the window, so it can make its fields and read the theme.
pub(super) struct Shown<V: 'static> {
    pub(super) window: WindowHandle<Root>,
    pub(super) view: Entity<V>,
}

pub(super) fn open_view<V: Render + 'static>(
    cx: &mut TestAppContext,
    build: impl FnOnce(&mut Window, &mut Context<V>) -> V + 'static,
) -> Shown<V> {
    globals(cx);
    let (window, view) = cx.update(|cx| {
        gpui_kit::open_window(options(), cx, move |window, cx| cx.new(|cx| build(window, cx)))
            .expect("the view's window opens")
    });
    Shown {
        window: window.downcast::<Root>().expect("the window's root"),
        view,
    }
}

impl<V: Render + 'static> Shown<V> {
    /// Changes the view's state, then draws the next frame.
    pub(super) fn edit(&self, cx: &mut TestAppContext, change: impl FnOnce(&mut V, &mut Context<V>)) {
        self.view.update(cx, |v, cx| {
            change(v, cx);
            cx.notify();
        });
    }

    /// Draws a frame and says whether an element with this id is on it.
    pub(super) fn shows(&self, cx: &mut TestAppContext, id: &str) -> bool {
        frame(cx, self.window, |window| window.try_find(id.to_string()).is_some())
    }
}

/// A wire value from its JSON, for the component tests (the same as `wire`, for the views' own types).
pub(super) fn account(id: &str, provider: &str, logged_in: bool) -> crate::net::types::ProviderAccount {
    wire(serde_json::json!({
        "id": id, "label": id, "kind": "subscription", "provider": provider, "isDefault": false,
        "installed": true, "loggedIn": logged_in, "identity": null, "loggingIn": false,
        "limitedUntil": null, "usage": null, "createdAt": 0
    }))
}
