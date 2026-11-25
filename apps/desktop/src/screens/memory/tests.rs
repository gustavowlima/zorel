// Memory's screens under test: the strip counts only what is not confirmed in 60 days and Review walks those one at a
// time, the tabs and the owner filter list the right facts, an owner's groups, pin, forget's receipt, Teach's owner, a
// learned fact has Undo, the pages search their own text, the map reads the owner its tab picks, and a removed project is named
// "Removed". The window draws a MemoryScreen over a Store with no engine behind it (its reads fail and keep what the
// store holds), so a test sets the store's memories and the screen's own state, draws a frame and reads what is on it
// by element id. Nothing here sends a message to an agent or a chat.
use std::time::Duration;

use gpui_kit::{
    AppContext as _, Bounds, Entity, TestAppContext, WindowBounds, WindowHandle, WindowOptions, base::Root,
    component::input::InputState, px, size, test::TestWindowExt,
};
use rust_i18n::t;
use serde_json::{Value, json};

use super::{
    MemoryScreen, View,
    map::scope_label,
    pages::{Page, page_save_body},
};
use crate::{
    net::{
        http::{Credential, Http},
        rpc::Rpc,
        types::{Memory, Project},
    },
    shell::servers::Servers,
    state::{prefs::Prefs, remote::Remote, store::Store},
    ui::layout,
};

/// Nothing listens on the discard port: the store's reads fail at once.
const NO_ENGINE: &str = "http://127.0.0.1:9";
const DAY_MS: f64 = 86_400_000.;

/// The window, its memory screen and the store under it.
struct Open {
    window: WindowHandle<Root>,
    screen: Entity<MemoryScreen>,
    store: Entity<Store>,
}

/// Lets the first reads (the map, the pages, the store's lists) answer their failure, so that a late answer cannot
/// overwrite the data a test sets next.
fn settle(cx: &mut TestAppContext) {
    for _ in 0..40 {
        std::thread::sleep(Duration::from_millis(5));
        cx.executor().advance_clock(Duration::from_millis(10));
        cx.run_until_parked();
    }
}

fn open_memory(cx: &mut TestAppContext) -> Open {
    // The store's connection runs on a real thread (zorel-net): the test scheduler accepts it, as it would a timer.
    cx.executor().allow_parking();
    cx.update(|cx| {
        gpui_kit::init(cx);
        crate::theme::install(cx);
        cx.set_global(Prefs::default());
        cx.set_global(Servers::default());
    });
    let (window, screen, store) = cx.update(|cx| {
        let credential = Credential::secret("test".to_string());
        let http = Http::new(NO_ENGINE, credential.clone());
        let rpc = Rpc::connect(NO_ENGINE, credential);
        let store = cx.new(|cx| Store::new(http, rpc, cx));
        let for_view = store.clone();
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::Windowed(Bounds {
                origin: Default::default(),
                size: size(px(layout::PANEL_W), px(layout::PANEL_W)),
            })),
            ..Default::default()
        };
        let (window, screen) = gpui_kit::open_window(options, cx, move |window, cx| {
            cx.new(|cx| MemoryScreen::new(for_view, window, cx))
        })
        .expect("the memory window opens");
        (window, screen, store)
    });
    Open {
        window: window.downcast::<Root>().expect("the window's root"),
        screen,
        store,
    }
}

/// A wire value from its JSON, as the engine sends it.
fn wire<T: serde::de::DeserializeOwned>(value: Value) -> T {
    serde_json::from_value(value).expect("a fixture the wire types read")
}

/// A fact as the engine lists it. `origin` is "auto" (an agent learned it) or "manual" (the person wrote it); `state`
/// is "active", "pending" or "forgotten"; `confirmed_at` is when it was last confirmed.
fn fact(id: &str, scope: &str, origin: &str, state: &str, confirmed_at: f64, now: f64) -> Memory {
    wire(json!({
        "agentId": null, "agents": [], "chatId": null, "confirmedAt": confirmed_at, "createdAt": now,
        "essential": null, "id": id, "kind": "fact", "origin": origin, "reason": null, "replaces": null,
        "scope": scope, "state": state, "text": format!("fact {id}"), "title": ""
    }))
}

fn page(id: &str, title: &str, body: &str) -> Page {
    wire(json!({
        "id": id, "scope": "user", "title": title, "body": body, "pinned": false, "file": null, "updatedAt": 0
    }))
}

fn project(id: &str, name: &str) -> Project {
    wire(json!({
        "agentIds": [], "brief": "", "createdAt": 0, "id": id, "name": name, "path": null,
        "sharedBrowser": false, "teamIds": []
    }))
}

impl Open {
    /// Draws a frame and says whether an element with this id is on it.
    fn shows(&self, cx: &mut TestAppContext, id: &str) -> bool {
        self.frame(cx, |window| window.try_find(id.to_string()).is_some())
    }

    /// Changes the store (its memories, projects), then draws the next frame.
    fn change_store(&self, cx: &mut TestAppContext, change: impl FnOnce(&mut Store)) {
        self.store.update(cx, |s, cx| {
            change(s);
            cx.notify();
        });
    }

    /// Changes the screen's own state, then draws the next frame.
    fn edit(
        &self,
        cx: &mut TestAppContext,
        change: impl FnOnce(&mut MemoryScreen, &mut gpui_kit::Context<MemoryScreen>),
    ) {
        self.screen.update(cx, |s, cx| {
            change(s, cx);
            cx.notify();
        });
    }

    /// Types into one of the screen's fields (the search of Facts or of Pages), then draws the next frame.
    fn type_into(&self, cx: &mut TestAppContext, field: fn(&MemoryScreen) -> Entity<InputState>, text: &'static str) {
        let screen = self.screen.clone();
        cx.update_window(self.window.into(), move |_, window, cx| {
            screen.update(cx, |s, cx| {
                field(s).update(cx, |input, cx| input.set_value(text, window, cx));
            })
        })
        .expect("the memory window is open");
    }

    fn frame<T>(&self, cx: &mut TestAppContext, read: impl FnOnce(&mut gpui_kit::Window) -> T) -> T {
        // The rows and the strip arrive with a motion: let it finish before the frame is read.
        cx.executor().advance_clock(Duration::from_secs(1));
        cx.run_until_parked();
        cx.update_window(self.window.into(), move |_, window, cx| {
            window.render_frame(cx);
            read(window)
        })
        .expect("the memory window is open")
    }
}

#[gpui_kit::test]
async fn review_walks_the_stale_facts_one_at_a_time(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![
            fact("old1", "user", "auto", "active", now - 61. * DAY_MS, now),
            fact("old2", "project:p1", "auto", "active", now - 70. * DAY_MS, now),
            fact("fresh", "user", "auto", "active", now, now),
            fact("waiting", "user", "auto", "pending", now, now),
        ];
        s.loaded = true;
    });
    click(&open, cx, "memory-review");
    assert!(open.shows(cx, "review-card"), "Review opens its card");
    assert!(
        open.shows(cx, "review-fact-old1"),
        "the first stale fact is asked about"
    );
    assert!(
        !open.shows(cx, "review-fact-old2") && !open.shows(cx, "review-fact-fresh"),
        "one fact at a time, and never a fresh one"
    );
    assert!(!open.shows(cx, "memory-review"), "the strip gives way to the card");
    // Still true answers it (the absent engine refuses the change; the card moves on all the same).
    click(&open, cx, "review-still");
    assert!(
        open.shows(cx, "review-fact-old2"),
        "Still true moves on to the next stale fact"
    );
    assert!(
        !open.shows(cx, "review-fact-old1"),
        "and the answered one leaves the card"
    );
    click(&open, cx, "review-forget");
    assert!(
        !open.shows(cx, "review-card"),
        "with every stale fact answered, the review ends"
    );
    assert!(
        !open.shows(cx, "review-fact-waiting"),
        "a pending fact is never in review"
    );
}

#[gpui_kit::test]
async fn the_strip_counts_only_facts_not_confirmed_in_sixty_days(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![fact("waiting", "user", "auto", "pending", now, now)];
        s.loaded = true;
    });
    assert!(
        !open.shows(cx, "memory-review"),
        "nothing waits for a pending fact: no strip"
    );
    open.change_store(cx, |s| {
        s.memories
            .push(fact("stale", "user", "auto", "active", now - 61. * DAY_MS, now));
    });
    assert!(
        open.shows(cx, "memory-review"),
        "a fact not confirmed in 60 days opens the strip"
    );
}

#[gpui_kit::test]
async fn a_learned_fact_has_undo_and_the_persons_own_does_not(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![
            fact("learned", "user", "auto", "active", now, now),
            fact("own", "user", "manual", "active", now, now),
        ];
        s.loaded = true;
    });
    assert!(
        open.shows(cx, "fact-undo-learned"),
        "a fact an agent kept at once has Undo"
    );
    assert!(!open.shows(cx, "fact-undo-own"), "a fact the person wrote has no Undo");
    assert!(open.shows(cx, "fact-pin-own"), "every active fact keeps its pin");
}

#[gpui_kit::test]
async fn pages_search_their_text_with_their_own_field(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.edit(cx, |s, _| {
        s.view = View::Pages;
        s.pages.list = Remote::Ready(vec![
            page("deploy", "Deploy notes", "Run the migrations first"),
            page("retro", "Retro", "The team liked the checklist"),
        ]);
    });
    // A query typed in Facts does not filter the pages.
    open.type_into(cx, |s| s.query.clone(), "retro");
    assert!(
        open.shows(cx, "page-row-deploy") && open.shows(cx, "page-row-retro"),
        "Pages ignore the Facts search"
    );
    // Pages search what they say, not only their titles.
    open.type_into(cx, |s| s.pages.query.clone(), "migrations");
    assert!(open.shows(cx, "page-row-deploy"), "a page whose text matches is listed");
    assert!(
        !open.shows(cx, "page-row-retro"),
        "a page that does not match is hidden"
    );
}

#[gpui_kit::test]
async fn the_map_is_read_for_the_owner_its_tab_picks(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.edit(cx, |s, _| s.view = View::Map);
    assert!(open.shows(cx, "memory-map-tabs"), "the map keeps its owner tabs");
    open.screen.update(cx, |s, cx| s.open_tab("user".into(), cx));
    // The read goes to the engine on a thread and comes back as a failure (no engine), which still sets the scope.
    let mut scope = String::new();
    for _ in 0..200 {
        cx.run_until_parked();
        scope = open.screen.read_with(cx, |s, _| s.map.scope.clone());
        if scope == "user" {
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(scope, "user", "a new owner tab reads the map for that owner");
}

#[gpui_kit::test]
async fn a_removed_project_is_named_removed_not_by_its_id(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.change_store(cx, |s| s.projects = vec![project("p1", "Zorel")]);
    let (found, gone) = open.store.read_with(cx, |s, _| {
        (scope_label("project:p1", s), scope_label("project:gone", s))
    });
    assert_eq!(
        found,
        t!("scope.project", name = "Zorel").into_owned(),
        "a project that exists is named"
    );
    assert_eq!(
        gone,
        t!("scope.unknown").into_owned(),
        "a removed project reads Removed, never its id"
    );
}

#[gpui_kit::test]
async fn a_long_owner_mounts_the_facts_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = (0..500)
            .map(|i| fact(&format!("f{i}"), "user", "auto", "active", now, now))
            .collect();
        s.loaded = true;
    });
    // One owner's tab: its facts, as one card (no group heading), 500 rows.
    open.edit(cx, |s, _| s.tab = "user".into());
    // The facts whose rows the frame drew: the ones a person can see, with the overscan.
    let mounted = |open: &Open, cx: &mut TestAppContext| {
        open.frame(cx, |w| {
            (0..500)
                .filter(|i| w.try_find(format!("fact-row-f{i}")).is_some())
                .collect::<Vec<usize>>()
        })
    };
    let top = mounted(&open, cx);
    assert!(top.contains(&0), "the first fact is in view");
    assert!(
        !top.is_empty() && top.len() < 20,
        "{} of 500 facts mounted at the top",
        top.len()
    );
    open.screen.update(cx, |s, cx| {
        s.facts_rows.state().scroll_to_end();
        cx.notify();
    });
    let end = mounted(&open, cx);
    assert!(
        end.contains(&499) && !end.contains(&0),
        "the last fact is in view after scrolling"
    );
    assert!(
        !end.is_empty() && end.len() < 20,
        "{} of 500 facts mounted at the end",
        end.len()
    );
}

#[gpui_kit::test]
async fn a_point_with_many_facts_mounts_the_facts_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    let ids: Vec<String> = (0..500).map(|i| format!("f{i}")).collect();
    open.change_store(cx, |s| {
        s.memories = ids
            .iter()
            .map(|id| fact(id, "user", "auto", "active", now, now))
            .collect();
        s.loaded = true;
    });
    open.edit(cx, |s, _| {
        s.view = View::Map;
        s.map.install(wire(json!({
            "points": [{
                "id": "p", "scope": "user", "name": "Notes", "type": "topic", "weight": 1.0, "facts": 500.0,
                "memoryIds": ids
            }],
            "links": []
        })));
        s.map.selected = Some("p".into());
    });
    // The facts whose rows the frame drew: the ones a person can see, with the overscan.
    let mounted = |open: &Open, cx: &mut TestAppContext| {
        open.frame(cx, |w| {
            (0..500)
                .filter(|i| w.try_find(format!("map-fact-f{i}")).is_some())
                .collect::<Vec<usize>>()
        })
    };
    let top = mounted(&open, cx);
    assert!(top.contains(&0), "the first fact of the point is in view");
    assert!(
        !top.is_empty() && top.len() < 20,
        "{} of 500 facts mounted at the top",
        top.len()
    );
    open.screen.update(cx, |s, cx| {
        s.map.panel.state().scroll_to_end();
        cx.notify();
    });
    let end = mounted(&open, cx);
    assert!(
        end.contains(&499) && !end.contains(&0),
        "the last fact is in view after scrolling"
    );
    assert!(
        !end.is_empty() && end.len() < 20,
        "{} of 500 facts mounted at the end",
        end.len()
    );
}

#[gpui_kit::test]
async fn a_long_list_of_pages_mounts_the_rows_in_view_and_follows_the_scroll(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.edit(cx, |s, _| {
        s.view = View::Pages;
        s.pages.list = Remote::Ready(
            (0..500)
                .map(|i| page(&format!("p{i}"), &format!("Page {i}"), "Some text"))
                .collect(),
        );
    });
    // The pages whose rows the frame drew: the ones a person can see, with the overscan.
    let mounted = |open: &Open, cx: &mut TestAppContext| {
        open.frame(cx, |w| {
            (0..500)
                .filter(|i| w.try_find(format!("page-row-p{i}")).is_some())
                .collect::<Vec<usize>>()
        })
    };
    let top = mounted(&open, cx);
    assert!(top.contains(&0), "the first page is in view");
    assert!(
        !top.is_empty() && top.len() < 20,
        "{} of 500 pages mounted at the top",
        top.len()
    );
    open.screen.update(cx, |s, cx| {
        s.pages.rows.state().scroll_to_end();
        cx.notify();
    });
    let end = mounted(&open, cx);
    assert!(
        end.contains(&499) && !end.contains(&0),
        "the last page is in view after scrolling"
    );
    assert!(
        !end.is_empty() && end.len() < 20,
        "{} of 500 pages mounted at the end",
        end.len()
    );
}

// The Pages place opens Memory on its Pages tab (Route::Memory { pages: true }, parity 0.10): the screen opens there.
#[gpui_kit::test]
async fn the_pages_place_opens_memory_on_its_pages(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.screen.update(cx, |s, cx| s.open(None, true, cx));
    let on_pages = open.screen.read_with(cx, |s, _| s.view == View::Pages);
    assert!(on_pages, "Route::Memory {{ pages: true }} shows the Pages tab");
}

#[gpui_kit::test]
async fn a_memories_read_that_failed_says_so_and_retries_instead_of_reading_empty(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.change_store(cx, |s| {
        s.memories.clear();
        s.memories_failed = true;
    });
    assert!(open.shows(cx, "memory-retry"), "a read that failed offers Try again");
    assert!(
        !open.shows(cx, "memory-empty-state"),
        "a read that failed doesn't read as Nothing kept yet"
    );
    open.change_store(cx, |s| s.memories_failed = false);
    assert!(
        open.shows(cx, "memory-empty-state"),
        "a read that worked, with nothing kept, says so"
    );
    assert!(!open.shows(cx, "memory-retry"), "and there is nothing to retry");
}

#[test]
fn a_refused_change_names_its_cause() {
    assert_eq!(
        MemoryScreen::refusal_note(Some("Conflict")),
        t!("knowledge.sameText").into_owned(),
        "the same text as another memory's"
    );
    assert_eq!(
        MemoryScreen::refusal_note(None),
        t!("knowledge.saveFailed").into_owned(),
        "any other refusal"
    );
}

#[test]
fn a_page_save_sends_its_trimmed_title_and_its_body_as_markdown() {
    let body = page_save_body("  Notes ", "# Notes\n\n**bold** and [a link](https://zorel.dev)\n");
    assert_eq!(
        body,
        json!({ "title": "Notes", "body": "# Notes\n\n**bold** and [a link](https://zorel.dev)\n" })
    );
}

#[gpui_kit::test]
async fn a_forgotten_fact_has_restore_and_delete_as_two_distinct_controls(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![fact("gone", "user", "auto", "forgotten", now, now)];
        s.loaded = true;
    });
    open.edit(cx, |s, cx| s.open_tab("forgotten".to_string(), cx));
    assert!(open.shows(cx, "fact-restore-gone"), "a forgotten fact can come back");
    assert!(
        open.shows(cx, "fact-delete-gone"),
        "and go for good, by its own icon control"
    );
    assert!(!open.shows(cx, "fact-pin-gone"), "a forgotten fact has no pin");
    // Delete for good asks first: its confirmation opens, nothing is deleted yet.
    let window = open.window;
    cx.update_window(window.into(), |_, window, cx| window.click("fact-delete-gone", cx))
        .expect("the memory window is open");
    assert!(open.shows(cx, "delete"), "Delete for good asks before deleting");
    open.store.read_with(cx, |s, _| {
        assert_eq!(s.memories.len(), 1, "nothing left before the answer")
    });
    // Restore sends the change (the absent engine refuses it, and the row says so).
    cx.update_window(window.into(), |_, window, cx| window.click("cancel", cx))
        .expect("the memory window is open");
    cx.update_window(window.into(), |_, window, cx| window.click("fact-restore-gone", cx))
        .expect("the memory window is open");
    settle(cx);
    open.screen.read_with(cx, |s, _| {
        assert_eq!(
            s.failed.as_ref().map(|(id, _)| id.as_str()),
            Some("gone"),
            "Restore sent its change for this fact"
        )
    });
}

/// Clicks an element of the memory window by its id.
fn click(open: &Open, cx: &mut TestAppContext, id: &str) {
    let id = id.to_string();
    cx.update_window(open.window.into(), move |_, window, cx| window.click(id, cx))
        .expect("the memory window is open");
}

#[gpui_kit::test]
async fn the_tabs_and_the_owner_filter_list_the_right_facts(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.projects = vec![project("p1", "Zorel")];
        s.memories = vec![
            fact("you", "user", "manual", "active", now, now),
            fact("p1a", "project:p1", "manual", "active", now, now),
            fact("p1b", "project:p1", "manual", "active", now, now),
            fact("p1c", "project:p1", "manual", "active", now, now),
            fact("p1d", "project:p1", "manual", "active", now, now),
            fact("note", "agent:a1", "manual", "active", now, now),
            fact("gone", "user", "manual", "forgotten", now, now),
        ];
        s.loaded = true;
    });
    // All: one group per owner, three facts at most, and See all for the owner with more.
    assert!(open.shows(cx, "group-user") && open.shows(cx, "group-project:p1"));
    assert!(open.shows(cx, "fact-row-you") && open.shows(cx, "fact-row-note"));
    assert!(!open.shows(cx, "fact-row-p1d"), "an owner's group shows three facts");
    assert!(!open.shows(cx, "fact-row-gone"), "All lists no forgotten fact");
    assert!(open.shows(cx, "memory-owner-filter"), "All has the owner filter");
    // See all sets the filter to that owner: all its facts, nobody else's, in the owner's groups.
    click(&open, cx, "see-all-project:p1");
    assert_eq!(open.screen.read_with(cx, |s, _| s.tab.clone()), "project:p1");
    assert!(open.shows(cx, "fact-row-p1d") && open.shows(cx, "fact-row-p1a"));
    assert!(!open.shows(cx, "fact-row-you") && !open.shows(cx, "fact-row-note"));
    assert!(open.shows(cx, "memory-owner-filter"), "a filtered owner is still All");
    // About you: only yours, and no filter.
    open.edit(cx, |s, cx| s.open_tab("user".into(), cx));
    assert!(open.shows(cx, "fact-row-you") && !open.shows(cx, "fact-row-p1a"));
    assert!(!open.shows(cx, "memory-owner-filter"), "About you has no owner filter");
    // Forgotten: only the forgotten, with its owner.
    open.edit(cx, |s, cx| s.open_tab("forgotten".into(), cx));
    assert!(open.shows(cx, "fact-row-gone") && !open.shows(cx, "fact-row-you"));
}

#[gpui_kit::test]
async fn an_owners_facts_are_grouped_by_pinned_learned_today_and_others(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    let mut pinned = fact("pinned", "user", "manual", "active", now, now);
    pinned.essential = Some(true);
    open.change_store(cx, |s| {
        s.memories = vec![
            pinned,
            fact("today", "user", "auto", "active", now, now),
            fact("older", "user", "auto", "active", now, now - 3. * DAY_MS),
        ];
        s.loaded = true;
    });
    open.edit(cx, |s, cx| s.open_tab("user".into(), cx));
    assert!(open.shows(cx, "group-always") && open.shows(cx, "group-today") && open.shows(cx, "group-others"));
    assert!(open.shows(cx, "fact-undo-today"), "a fact learned today has Undo");
    assert!(!open.shows(cx, "fact-undo-older"), "an older learned fact has none");
}

#[gpui_kit::test]
async fn the_pin_sends_its_toggle(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![fact("own", "user", "manual", "active", now, now)];
        s.loaded = true;
    });
    assert!(open.shows(cx, "fact-pin-own"));
    click(&open, cx, "fact-pin-own");
    settle(cx);
    open.screen.read_with(cx, |s, _| {
        assert_eq!(
            s.failed.as_ref().map(|(id, _)| id.as_str()),
            Some("own"),
            "the pin sent its change for this fact"
        )
    });
}

#[gpui_kit::test]
async fn forget_leaves_a_receipt_whose_undo_puts_it_back(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    let now = crate::format::now_ms();
    open.change_store(cx, |s| {
        s.memories = vec![fact("learned", "user", "auto", "active", now, now)];
        s.loaded = true;
    });
    // Undo of a fact learned today forgets it (the absent engine refuses, and the row says so).
    click(&open, cx, "fact-undo-learned");
    settle(cx);
    open.screen.read_with(cx, |s, _| {
        assert_eq!(s.failed.as_ref().map(|(id, _)| id.as_str()), Some("learned"))
    });
    // A forget that went through leaves its receipt; its Undo sends the change back and the receipt goes.
    open.edit(cx, |s, cx| {
        s.show_receipt(
            super::Receipt {
                id: "learned".into(),
                label: t!("memory.forgot").into_owned(),
                text: "fact learned".into(),
                undo: json!({ "state": "active" }),
                generation: 0,
            },
            cx,
        )
    });
    assert!(open.shows(cx, "memory-undo"), "the receipt offers Undo");
    click(&open, cx, "memory-undo");
    assert!(
        open.screen.read_with(cx, |s, _| s.receipt.is_none()),
        "Undo takes the receipt away"
    );
}

#[gpui_kit::test]
async fn teach_adds_to_the_owner_in_view_and_names_it(cx: &mut TestAppContext) {
    let open = open_memory(cx);
    settle(cx);
    open.change_store(cx, |s| {
        s.projects = vec![project("p1", "Zorel")];
        s.loaded = true;
    });
    assert!(open.shows(cx, "memory-teach"), "All has Teach");
    open.edit(cx, |s, cx| s.open_tab("project:p1".into(), cx));
    assert!(open.shows(cx, "memory-teach"));
    assert_eq!(open.screen.read_with(cx, |s, _| s.teach_for.clone()), "project:p1");
    open.edit(cx, |s, cx| s.open_tab("forgotten".into(), cx));
    assert!(!open.shows(cx, "memory-teach"), "Forgotten has no Teach");
}

#[test]
fn teach_and_the_filter_read_the_tab() {
    use super::facts::{owner_filter, teach_scope};
    assert_eq!(teach_scope("all"), "user", "All with no filter teaches about you");
    assert_eq!(teach_scope("user"), "user");
    assert_eq!(teach_scope("project:p1"), "project:p1", "a filtered owner is taught");
    assert_eq!(teach_scope("agent:a1"), "agent:a1");
    assert_eq!(owner_filter("all"), None);
    assert_eq!(owner_filter("forgotten"), None);
    assert_eq!(owner_filter("project:p1"), Some("project:p1"));
}
