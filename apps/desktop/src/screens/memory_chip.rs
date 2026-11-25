// A memory an agent kept while it worked, where it was learned: one line under the reply it came from (the web's
// MemoryChip). Kept at once, so the line says whose it is (a scope pill) and offers Undo, which forgets it again. Nothing
// waits for a decision (the engine keeps every learned fact), so there is no Keep or Discard.
use std::rc::Rc;

use gpui_kit::{assets::IconName, *};
use rust_i18n::t;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::types::Memory,
    screens::memory::facts::{destinations, owner_name},
    state::store::Store,
    theme::{tokens, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        layout,
        menu::{Items, Menu, dropdown},
        space,
    },
};

/// Undo: forgets the memory (the chat's line goes at once).
pub type Undo = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

/// Move: gives the memory another owner (its id, then the scope it moves to).
pub type Move = Rc<dyn Fn(String, String, &mut Window, &mut App) + 'static>;

/// Whose it is: "about you", "in Tech Leader's notes", "for the project zero", "for every agent".
pub fn scope_label(scope: &str, store: &Store) -> String {
    if scope == "user" {
        return t!("memoryChip.aboutYou").into_owned();
    }
    if let Some(id) = scope.strip_prefix("agent:") {
        return t!("memoryChip.notesOf", name = store.agent_name(Some(id))).into_owned();
    }
    if scope.starts_with("project:") {
        let name = crate::screens::memory::facts::owner_name(scope, store);
        return t!("memoryChip.inProject", name = name).into_owned();
    }
    t!("memoryChip.everyone").into_owned()
}

/// The line's lead: "Tech Leader kept:" when an agent's notes took it, else "Learned:" (the web's words).
pub fn lead(m: &Memory, store: &Store) -> String {
    match m.agent_id.as_deref().and_then(|id| store.agent(id)) {
        Some(agent) => t!("memory.chipKept", name = agent.name.as_str()).into_owned(),
        None => t!("memory.chipLearned").into_owned(),
    }
}

/// The chat's line: the mark, the lead and the memory's text (two lines at most), its scope as a pill, Move (to each
/// other owner it can go to: you, a project, an agent's notes) and Undo.
pub fn chip(m: &Memory, store: &Store, undo: Undo, move_to: Move, p: &Palette) -> AnyElement {
    let text = if m.title.trim().is_empty() {
        m.text.clone()
    } else {
        m.title.clone()
    };
    let id = m.id.clone();
    let places: Vec<(String, String)> = destinations(m, store)
        .into_iter()
        .map(|scope| (format!("{} {}", t!("memory.moveTo"), owner_name(&scope, store)), scope))
        .collect();
    let items: Items = Rc::new({
        let (id, move_to, places) = (id.clone(), move_to.clone(), places.clone());
        move || {
            let mut menu = Menu::default();
            for (label, scope) in places.clone() {
                let (id, move_to) = (id.clone(), move_to.clone());
                menu = menu
                    .item(label, move |window, cx| move_to(id.clone(), scope.clone(), window, cx))
                    .icon(IconName::CornerDownRight);
            }
            menu.build()
        }
    });
    let trigger = Button::new(
        SharedString::from(format!("mem-move-{id}")),
        t!("memory.move").into_owned(),
    )
    .variant(Variant::Ghost)
    .size(Size::Sm)
    .disabled(places.is_empty());
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .rounded(px(tokens::RADIUS_CARD))
        .border_1()
        .border_color(p.border)
        .bg(p.bg_surface)
        .child(icon(IconName::Brain, icon::MD).text_color(p.text_muted))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .items_baseline()
                .gap(px(space::X1_5))
                .type_size(Step::Body)
                .child(div().flex_none().text_color(p.text_muted).child(lead(m, store)))
                .child(div().min_w_0().text_color(p.text_secondary).line_clamp(2).child(text)),
        )
        .child(
            div()
                .flex_none()
                .max_w(px(layout::PILL_W))
                .truncate()
                .rounded_full()
                .bg(p.bg_control)
                .px(px(space::X2))
                .py(px(space::X0_5))
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(scope_label(&m.scope, store)),
        )
        .child(
            div()
                .id(SharedString::from(format!("mem-move-slot-{id}")))
                .test_support()
                .child(dropdown(
                    SharedString::from(format!("mem-move-menu-{id}")),
                    trigger,
                    items,
                )),
        )
        .child(
            Button::new(
                SharedString::from(format!("mem-undo-{id}")),
                t!("memoryChip.undo").into_owned(),
            )
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click({
                let id = id.clone();
                move |_, window, cx| undo(id.clone(), window, cx)
            }),
        )
        .into_any_element()
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use gpui_kit::{
        AppContext as _, Context, Entity, IntoElement, Render, TestAppContext, Window, base::Root, test::TestWindowExt,
    };
    use serde_json::json;

    use super::{Move, Undo, chip};
    use crate::{net::types::Memory, screens::home::harness, state::store::Store, theme};

    /// One line of a chat on its own in a window, with the store its memories move in.
    struct Line {
        store: Entity<Store>,
        memory: Memory,
    }

    impl Render for Line {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let store = self.store.clone();
            let move_to: Move = Rc::new(move |id, scope, _, cx| {
                store.update(cx, |s, cx| s.move_memory(&id, &scope, cx));
            });
            let undo: Undo = Rc::new(|_, _, _| {});
            chip(&self.memory, self.store.read(cx), undo, move_to, theme::palette(window))
        }
    }

    /// A memory an agent kept in a chat moves from its line: Move offers the owners it can go to, and picking one moves the
    /// memory there at once.
    #[gpui_kit::test]
    async fn a_kept_memory_moves_to_another_owner_from_its_line(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        let memory: Memory = harness::wire(json!({
            "agentId": "a1", "agents": [], "chatId": "chat-1", "confirmedAt": 0, "createdAt": 0, "essential": null,
            "id": "m1", "kind": "fact", "origin": "auto", "reason": null, "replaces": null, "scope": "agent:a1",
            "state": "active", "text": "Prefers short replies", "title": ""
        }));
        cx.update(|cx| {
            store.update(cx, |s, cx| {
                s.memories = vec![memory.clone()];
                cx.notify();
            })
        });
        let window = cx.update(|cx| {
            let (store, memory) = (store.clone(), memory.clone());
            let (window, _) =
                gpui_kit::open_window(harness::options(), cx, move |_, cx| cx.new(|_| Line { store, memory }))
                    .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });

        cx.update_window(window.into(), |_, window, cx| window.click("mem-move-slot-m1", cx))
            .expect("the window is open");
        let offered = harness::frame(cx, window, |w| {
            w.try_find("mem-move-menu-m1-item-0".to_string()).is_some()
        });
        assert!(offered, "Move offers the owners the memory can go to");

        cx.update_window(window.into(), |_, window, cx| {
            window.click("mem-move-menu-m1-item-0", cx)
        })
        .expect("the window is open");
        cx.run_until_parked();
        let scope = store.read_with(cx, |s, _| s.memories[0].scope.clone());
        assert_eq!(scope, "user", "the memory moved to you at once");
    }
}
