// Test support for the agents screens: a store whose data the test sets (no engine answers: the port is closed, so
// a request fails at once), and a window whose root renders one view, for `TestWindowExt` to find and click.
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

use gpui_kit::{
    AnyView, AnyWindowHandle, App, AppContext as _, Bounds, Context, Entity, Render, TestAppContext, Window,
    WindowBounds, WindowHandle, WindowOptions, base::Root, div, prelude::*, px, size,
};
use serde_json::Value;
use zorel_wire::http::Credential;

use crate::net::http::Http;
use crate::net::rpc::Rpc;
use crate::state::store::{Store, StoreData};

/// A request an engine stub read: its method, its path, and its JSON body (Null when it has none).
#[derive(Clone, Debug)]
pub struct Sent {
    pub method: String,
    pub path: String,
    pub body: Value,
}

/// An engine address that accepts connections and never answers, and records each request it reads. A store built on
/// it (`store_at`) sends its writes here and the test reads what they carried.
pub fn recording_engine() -> (String, Arc<Mutex<Vec<Sent>>>) {
    recording_engine_with(|_| None)
}

/// `recording_engine`, where a request that `answer` gives a body to is answered with it (200, JSON); the others stay
/// open. An answer arrives on the network thread, so the test's store must allow parking (`store_at` does): the test
/// then waits for the answer's effect with `run_until_parked` in a loop, as the app's own tests wait for a request.
pub fn recording_engine_with(answer: fn(&Sent) -> Option<String>) -> (String, Arc<Mutex<Vec<Sent>>>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a local port");
    let url = format!("http://{}", listener.local_addr().expect("the port's address"));
    let sent: Arc<Mutex<Vec<Sent>>> = Default::default();
    let log = sent.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let log = log.clone();
            std::thread::spawn(move || {
                let mut stream = stream;
                let mut raw = Vec::new();
                let mut chunk = [0u8; 1024];
                let head_end = loop {
                    if let Some(at) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        break at + 4;
                    }
                    match stream.read(&mut chunk) {
                        Ok(0) | Err(_) => return,
                        Ok(n) => raw.extend_from_slice(&chunk[..n]),
                    }
                };
                let head = String::from_utf8_lossy(&raw[..head_end]).to_string();
                let mut words = head.split_whitespace();
                let method = words.next().unwrap_or_default().to_string();
                let path = words.next().unwrap_or_default().to_string();
                let length = head
                    .lines()
                    .find_map(|line| {
                        let (name, value) = line.split_once(':')?;
                        name.trim()
                            .eq_ignore_ascii_case("content-length")
                            .then(|| value.trim().parse::<usize>().ok())
                            .flatten()
                    })
                    .unwrap_or(0);
                while raw.len() < head_end + length {
                    match stream.read(&mut chunk) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => raw.extend_from_slice(&chunk[..n]),
                    }
                }
                let end = (head_end + length).min(raw.len());
                let body = serde_json::from_slice(&raw[head_end..end]).unwrap_or(Value::Null);
                let sent = Sent { method, path, body };
                let reply = answer(&sent);
                log.lock().expect("the request log").push(sent);
                match reply {
                    Some(reply) => {
                        let response = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                            reply.len()
                        );
                        let _ = stream.write_all(response.as_bytes());
                        let _ = stream.flush();
                    }
                    None => std::mem::forget(stream),
                }
            });
        }
    });
    (url, sent)
}

/// A store whose engine is `base` (see `recording_engine`), with `setup`'s data.
pub fn store_at(cx: &mut TestAppContext, base: &str, setup: impl FnOnce(&mut StoreData)) -> Entity<Store> {
    cx.executor().allow_parking();
    cx.update(|cx| {
        let http = Http::new(base, Credential::secret("test".to_string()));
        let rpc = Rpc::connect(base, Credential::secret("test".to_string()));
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        store.update(cx, |s, _| setup(s));
        store
    })
}

/// A store with `setup`'s data. Its requests go to a closed port: they fail and change nothing.
pub fn store(cx: &mut TestAppContext, setup: impl FnOnce(&mut StoreData)) -> Entity<Store> {
    // The store's connection runs on a real thread (zorel-net): the test scheduler accepts it, as it would a timer.
    cx.executor().allow_parking();
    cx.update(|cx| {
        let base = "http://127.0.0.1:9";
        let http = Http::new(base, Credential::secret("test".to_string()));
        let rpc = Rpc::connect(base, Credential::secret("test".to_string()));
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        store.update(cx, |s, _| setup(s));
        store
    })
}

/// Hosts one view as a window's content.
struct Host(AnyView);

impl Render for Host {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Host {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement + use<> {
        div().size_full().child(self.0.clone())
    }
}

/// Opens a window showing the view `build` makes, and returns its root.
pub fn host<V: Render + 'static>(
    cx: &mut TestAppContext,
    build: impl FnOnce(&mut Window, &mut App) -> Entity<V>,
) -> WindowHandle<Root> {
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::theme::install(cx);
    });
    let (window, _): (AnyWindowHandle, Entity<Host>) = cx.update(|cx| {
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(Bounds {
                origin: Default::default(),
                size: size(px(crate::ui::layout::PANEL_W), px(crate::ui::layout::PANEL_W)),
            })),
            ..Default::default()
        };
        gpui_kit::open_window(options, cx, |window: &mut Window, cx: &mut App| {
            let view = build(window, cx);
            cx.new(|_| Host(view.into()))
        })
        .expect("open the test window")
    });
    window.downcast::<Root>().expect("the base root")
}

/// Draws the next frame of the window (its elements exist after this). The motion of what just opened finishes first,
/// as the settings tests do: a menu or a page that is still arriving isn't on the frame yet.
pub fn frame(cx: &mut TestAppContext, window: WindowHandle<Root>) {
    use gpui_kit::test::TestWindowExt as _;
    cx.executor().advance_clock(std::time::Duration::from_secs(1));
    cx.run_until_parked();
    // A real window draws again while what it drew still asks for it: a popup is placed on the frame after its trigger
    // is, and an entity made while drawing lays out on the next frame. One draw is not enough for those.
    for _ in 0..3 {
        cx.update_window(window.into(), |_, window, cx| window.render_frame(cx))
            .expect("the window is open");
    }
}
