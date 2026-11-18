// A project's Tools tab (the web's McpSection, the web app's src/features/mcp.tsx, on project.tsx's Tools tab): the MCP servers
// only this project's chats get. The global ones are on Settings › Connectors. Each row: its switch, its mode, Test (the
// tools it offers, or why it didn't connect; a read-only server dims the tools that would write) and Remove, asked first.
// Add opens Settings' custom connector dialog, which creates the server with this project's id. The engine's list holds
// every server, so this project's are picked out when drawn. It is read when the tab opens and after each change; until
// it answers a skeleton shows, and a read that failed offers Try again.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use super::ProjectPage;
use crate::net::types::McpServer;
use crate::screens::settings::Settings;
use crate::screens::settings::connectors::server_mark;
pub(super) use crate::screens::settings::servers::Connectors;
use crate::screens::settings::servers::connector_body;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    theme,
    ui::{layout, skeleton, space},
};

impl ProjectPage {
    /// Reads the engine's connectors (GET /api/mcp): when the tab opens and after each change.
    pub(super) fn load_connectors(&mut self, cx: &mut Context<Self>) {
        Connectors::load(self.store.read(cx).http.clone(), |t| &mut t.connectors, cx);
    }

    /// The Tools tab: this project's connectors as rows, or the empty state, with Add.
    pub(super) fn tools(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        // Until the engine answers nothing reads as "none yet": a skeleton, or Try again when the read failed.
        let Some(all) = self.connectors.list.as_ref() else {
            if self.connectors.failed {
                let view = cx.entity().downgrade();
                return layout::retry_row(
                    p,
                    "project-tools-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| this.load_connectors(cx));
                    },
                )
                .into_any_element();
            }
            return skeleton::rows("project-tools-sk", 3, window, cx);
        };
        let http = self.store.read(cx).http.clone();
        let mine: Vec<&McpServer> = all
            .iter()
            .filter(|s| s.project_id.as_deref() == Some(self.id.as_str()))
            .collect();
        let rows: Vec<AnyElement> = mine
            .iter()
            .map(|s| {
                self.connectors.row(
                    s,
                    ("project-tool", server_mark(s, space::X6), None),
                    (&http, |t: &mut Self| &mut t.connectors),
                    window,
                    cx,
                )
            })
            .collect();
        let empty = mine.is_empty();
        let body = if empty {
            div()
                .id("project-tools-empty")
                .test_support()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(crate::ui::scene::inset(
                    "project-tools-scene",
                    crate::ui::scene::Moment::Connect,
                    t!("mcp.empty").into_owned(),
                    Some(t!("mcp.emptyHint").into_owned().into()),
                    window,
                    cx,
                ))
                .child(div().flex().child(Self::add_button(cx)))
                .into_any_element()
        } else {
            crate::screens::settings::list(String::new(), rows, space::X3, p).into_any_element()
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex_1()
                            .child(layout::heading(p, t!("settings.mcp").into_owned())),
                    )
                    .when(!empty, |d| d.child(Self::add_button(cx))),
            )
            .child(
                div()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(t!("mcp.projectIntro").into_owned()),
            )
            .when_some(self.connectors.error.clone(), |d, e| {
                d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
            .child(body)
            .into_any_element()
    }

    /// Add a custom server: Settings' custom connector dialog, which creates it in this project.
    fn add_button(cx: &Context<Self>) -> Button {
        Button::new("project-tools-add", t!("mcp.add").into_owned())
            .icon(IconName::Plus)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(cx.listener(|_, _, window, cx| {
                let view = cx.entity().downgrade();
                Settings::custom_connector_dialog(
                    move |remote, name, target, env, cx| {
                        let _ = view.update(cx, |this, cx| {
                            let body = connector_body(remote, name, target, env, Some(this.id.clone()));
                            Connectors::add(this.store.read(cx).http.clone(), body, |t| &mut t.connectors, cx);
                        });
                    },
                    window,
                    cx,
                );
            }))
    }
}

#[cfg(test)]
mod tests {
    // The built-in #[test]: `use super::*` brings gpui_kit's `test` macro in (the kit's guide warns of it).
    use core::prelude::v1::test;
    use std::cell::RefCell;
    use std::rc::Rc;

    use gpui_kit::{
        Entity, TestAppContext, WindowHandle, base::Root, component::WindowExt as _, test::TestWindowExt as _,
    };
    use serde_json::json;

    use super::*;
    use crate::screens::agents::testing::{frame, host, store};

    /// A custom server of `project` (None: every chat's).
    fn server(id: &str, project: Option<&str>) -> McpServer {
        serde_json::from_value(json!({
            "id": id, "projectId": project, "name": id, "command": "npx", "args": ["-y", "docs"], "url": "",
            "envKeys": [], "mode": "approve", "auth": "none", "enabled": true, "createdAt": 0
        }))
        .expect("a server")
    }

    fn window_has(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .unwrap()
    }

    fn dialog_open(cx: &mut TestAppContext, window: WindowHandle<Root>) -> bool {
        cx.update_window(window.into(), |_, window, cx| window.has_active_dialog(cx))
            .unwrap()
    }

    /// The project's page in a window with its Tools tab open. `list` is what the engine answered (None: not yet). The
    /// tab's read doesn't run here: the test sets its answer.
    fn tools_tab(cx: &mut TestAppContext, list: Option<Vec<McpServer>>) -> (WindowHandle<Root>, Entity<ProjectPage>) {
        let store = store(cx, |s| {
            s.loaded = true;
            s.projects = vec![
                serde_json::from_value(json!({
                    "id": "p1", "name": "Atlas", "brief": "", "path": null, "agentIds": [], "teamIds": [],
                    "sharedBrowser": false, "createdAt": 0
                }))
                .expect("a project"),
            ];
        });
        let slot: Rc<RefCell<Option<Entity<ProjectPage>>>> = Rc::new(RefCell::new(None));
        let keep = slot.clone();
        let window = host(cx, move |window, cx| {
            let page = cx.new(|cx| ProjectPage::new(store.clone(), "p1".into(), window, cx));
            *keep.borrow_mut() = Some(page.clone());
            page
        });
        let page = slot.borrow().clone().expect("the page is made");
        page.update(cx, |p, cx| {
            p.tab = 2;
            p.connectors.list = list;
            cx.notify();
        });
        frame(cx, window);
        (window, page)
    }

    #[gpui_kit::test]
    async fn the_tools_tab_shows_the_empty_state_with_add(cx: &mut TestAppContext) {
        let (window, _) = tools_tab(cx, Some(Vec::new()));
        assert!(
            window_has(cx, window, "project-tools-empty"),
            "no connector of this project"
        );
        assert!(window_has(cx, window, "project-tools-add"), "and Add a custom server");
    }

    #[gpui_kit::test]
    async fn a_connector_of_this_project_is_a_row_and_a_global_one_is_not(cx: &mut TestAppContext) {
        let list = vec![server("docs", Some("p1")), server("github", None)];
        let (window, _) = tools_tab(cx, Some(list));
        assert!(window_has(cx, window, "project-tool-docs"));
        assert!(
            !window_has(cx, window, "project-tool-github"),
            "the global connector is on Settings, not here"
        );
        assert!(!window_has(cx, window, "project-tools-empty"));
    }

    #[gpui_kit::test]
    async fn remove_asks_before_it_removes(cx: &mut TestAppContext) {
        let (window, page) = tools_tab(cx, Some(vec![server("docs", Some("p1"))]));
        cx.update_window(window.into(), |_, window, cx| window.click("project-tool-rm-docs", cx))
            .unwrap();
        cx.run_until_parked();
        assert!(dialog_open(cx, window), "Remove asks first, in a dialog");
        assert_eq!(
            page.read_with(cx, |p, _| p.connectors.list.as_ref().map(Vec::len)),
            Some(1),
            "nothing is removed before the dialog's Remove"
        );
    }

    #[gpui_kit::test]
    async fn add_opens_the_custom_connector_dialog(cx: &mut TestAppContext) {
        let (window, _) = tools_tab(cx, Some(Vec::new()));
        cx.update_window(window.into(), |_, window, cx| window.click("project-tools-add", cx))
            .unwrap();
        cx.run_until_parked();
        assert!(dialog_open(cx, window));
    }

    #[gpui_kit::test]
    async fn before_the_answer_nothing_reads_as_empty_and_a_failed_read_offers_try_again(cx: &mut TestAppContext) {
        let (window, page) = tools_tab(cx, None);
        assert!(
            !window_has(cx, window, "project-tools-empty"),
            "still loading: not empty"
        );
        assert!(!window_has(cx, window, "project-tools-retry"));
        page.update(cx, |p, cx| {
            p.connectors.failed = true;
            cx.notify();
        });
        frame(cx, window);
        assert!(
            window_has(cx, window, "project-tools-retry"),
            "a read that failed says so, with Try again"
        );
        assert!(!window_has(cx, window, "project-tools-empty"));
    }
}
