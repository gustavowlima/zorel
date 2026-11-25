// Zorel on another computer (spec 017), started from the place picker's "Install on another computer…": the Installer
// works over SSH, one approved command at a time, and ends with the setup link to paste into "Connect to a server…".
use gpui_kit::{
    component::{WindowExt as _, notification::Notification},
    *,
};
use rust_i18n::t;
use serde_json::json;

use super::sidebar::{Sidebar, SidebarEvent};
use crate::{net::types::Chat, route::Route, runtime};

/// Starts the Installer chat (POST /api/installer, with the model that builds agents) and opens it through the
/// sidebar's Navigate; a failure is a toast in this window. Nothing happens while no AI is connected (the picker
/// doesn't offer it then).
pub fn start(sidebar: WeakEntity<Sidebar>, window: &mut Window, cx: &mut App) {
    let Some(sidebar_entity) = sidebar.upgrade() else {
        return;
    };
    let store = sidebar_entity.read(cx).store.clone();
    let Some(model) = crate::screens::builder::builder_model(&store.read(cx).models) else {
        return;
    };
    let http = store.read(cx).http.clone();
    let handle = window.window_handle();
    cx.spawn(async move |cx| {
        let got =
            runtime::spawn(async move { http.post::<_, Chat>("/api/installer", &json!({ "model": model })).await })
                .await;
        let _ = handle.update(cx, |_, window, cx| match got {
            Ok(Ok(chat)) => {
                let _ = sidebar.update(cx, |_, cx| {
                    cx.emit(SidebarEvent::Navigate(Route::Chat { id: chat.id, at: None }))
                });
            }
            _ => window.push_notification(Notification::error(t!("servers.installFailed").into_owned()), cx),
        });
    })
    .detach();
}
