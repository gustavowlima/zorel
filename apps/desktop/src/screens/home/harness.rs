// Test support for the screens Home shares with Pending and the palette: one window with a view over a Store that has no
// engine behind it (its reads fail and keep what the store holds), so a test sets the data it needs, draws a frame and
// reads what the view shows. Nothing here sends a message to a chat or an agent, and nothing writes the person's prefs.
use std::time::Duration;

use gpui_kit::{
    AppContext as _, Bounds, Entity, TestAppContext, Window, WindowBounds, WindowHandle, WindowOptions, base::Root, px,
    size, test::TestWindowExt,
};
use serde_json::Value;

use crate::{
    net::{
        http::{Credential, Http},
        rpc::Rpc,
    },
    shell::servers::Servers,
    state::{prefs::Prefs, store::Store},
    ui::layout,
};

/// Nothing listens on the discard port: the store's reads fail at once.
pub const NO_ENGINE: &str = "http://127.0.0.1:9";

/// The globals every window of these tests reads, set before the theme is installed.
pub fn globals(cx: &mut TestAppContext) {
    // The store's connection runs on a real thread (zorel-net): the test scheduler accepts it, as it would a timer.
    cx.executor().allow_parking();
    cx.update(|cx| {
        gpui_kit::init(cx);
        cx.set_global(Prefs::default());
        cx.set_global(Servers::default());
        crate::theme::install(cx);
    });
}

/// A store whose engine is the discard port: its reads fail, and the test edits the data itself.
pub fn store(cx: &mut TestAppContext) -> Entity<Store> {
    cx.update(|cx| {
        let credential = Credential::secret("test".to_string());
        let http = Http::new(NO_ENGINE, credential.clone());
        let rpc = Rpc::connect(NO_ENGINE, credential);
        cx.new(|cx| Store::new(http, rpc, cx))
    })
}

/// A panel-sized window, at the origin the test window puts it.
pub fn options() -> WindowOptions {
    WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds {
            origin: Default::default(),
            size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
        })),
        ..Default::default()
    }
}

/// Draws one frame of `window` and reads it: `read` sees the window the frame was drawn in.
pub fn frame<T>(cx: &mut TestAppContext, window: WindowHandle<Root>, read: impl FnOnce(&mut Window) -> T) -> T {
    // Motion (sections fade in, springs) finishes before the frame is read.
    cx.executor().advance_clock(Duration::from_secs(1));
    cx.run_until_parked();
    cx.update_window(window.into(), move |_, window, cx| {
        window.render_frame(cx);
        read(window)
    })
    .expect("the test window is open")
}

/// A wire value from its JSON, as the engine sends it.
pub fn wire<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).expect("a fixture the wire types read")
}
