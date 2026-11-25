// The sidebar's rows: a chat, a group of them (the first few, then More), and a section's head. They are rows of the
// lists tree (ui/nav.rs NavTree): each keeps its focus state in the sidebar, and the sidebar tells it whether it is the
// tree's Tab stop. A row's own buttons (+, ⋯) aren't Tab stops: the row's menu, on the Menu key, offers the same.
use super::*;
use crate::labels::model_name;
use crate::net::types::{Agent, ModelInfo};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use gpui_kit::component::tooltip::Tooltip;

/// Wraps `child` in a tooltip (nothing is wrapped without text): a folded rail's name, a chat's agent and model. The
/// wrapper is a column, so a row inside it keeps its width (and, on the rail, its square).
pub(super) fn tip(id: impl Into<ElementId>, text: Option<SharedString>, child: AnyElement) -> AnyElement {
    match text {
        Some(text) => div()
            .id(id)
            .test_support()
            .flex()
            .flex_col()
            .tooltip(move |window, cx| Tooltip::new(text.clone()).build(window, cx))
            .child(child)
            .into_any_element(),
        None => child,
    }
}

/// A chat's tooltip, as the web's ChatItem: "agent · model" (the first agent, "+N" for more), the model alone when no
/// agent is named, nothing when neither is known.
pub(super) fn chat_detail(chat: &Chat, agents: &[Agent], models: &[ModelInfo]) -> Option<String> {
    let members: Vec<&Agent> = chat
        .agent_ids
        .iter()
        .filter_map(|id| agents.iter().find(|a| a.id == *id))
        .collect();
    let who = match members.as_slice() {
        [] => None,
        [only] => Some(only.name.clone()),
        [first, rest @ ..] => Some(format!("{} +{}", first.name, rest.len())),
    };
    let model = model_name(&chat.model, models);
    match (who, model.is_empty()) {
        (Some(who), false) => Some(t!("nav.withModel", agent = who.as_str(), model = model.as_str()).into_owned()),
        (Some(who), true) => Some(who),
        (None, false) => Some(model),
        (None, true) => None,
    }
}

impl Sidebar {
    pub(super) fn chat_row(
        &self,
        chat: &Chat,
        status: Option<&ChatStatus>,
        store: &Store,
        window: &Window,
        cx: &Context<Self>,
    ) -> NavRow {
        let p = theme::palette(window);
        let state = face_state(status);
        // Always the face of the agent who worked last (the status's, else the lead); a chat that never had one
        // keeps the default mark.
        let last = status
            .and_then(|s| s.agent_id.as_deref())
            .or(chat.agent_ids.first().map(String::as_str));
        let leading: AnyElement = match last {
            Some(agent) => AgentFace::new(
                SharedString::from(format!("side-face-{}", chat.id)),
                store.tone(Some(agent)),
            )
            .size(crate::ui::face::FACE_S)
            .state(state)
            .into_any_element(),
            None => icon(IconName::MessageCircle, icon::MD)
                .text_color(p.text_muted)
                .into_any_element(),
        };
        let detail = status.map(|s| status_label(s, store)).filter(|d| !d.is_empty());
        let tone = match state {
            FaceState::Waiting => Some(p.warning),
            FaceState::Failed => Some(p.danger),
            _ => None,
        };
        let at = chat
            .last_at
            .unwrap_or(chat.created_at)
            .max(status.map(|s| s.updated_at).unwrap_or(0.));
        let age = format::age(at, format::now_ms(), format::lang());
        let id = chat.id.clone();
        let active = self.route.chat_id() == Some(id.as_str());
        let menu = Self::chat_menu(&cx.entity(), chat.id.clone(), chat.title.clone());
        let more = more_button(format!("chat-more-{}", chat.id), chat_title(chat), menu.clone());
        NavRow::new(SharedString::from(format!("chat-{}", chat.id)), chat_title(chat))
            .menu(menu)
            .on_hover_trailing(more)
            .leading(leading)
            .when_some(detail, |r, d| r.detail(d, tone))
            .trailing(div().type_size(TypeScale::Small).text_color(p.text_dim).child(age))
            .indent(0.)
            .active(active)
            .emphasis(state == FaceState::Waiting)
            .on_click(cx.listener(move |this, _, _, cx| {
                this.go(
                    Route::Chat {
                        id: id.clone(),
                        at: None,
                    },
                    cx,
                )
            }))
    }

    /// A group's rows: the first five plus the open chat, then "Show N more" / "Show less". Each is an item of the lists
    /// tree under `under`'s folder; a closed group draws its rows (so they keep their place) but leaves them out of the
    /// tree, so nothing hidden takes focus.
    pub(super) fn group_rows(
        &self,
        key: &str,
        chats: Vec<&Chat>,
        lists: &Lists,
        under: Under,
        window: &Window,
        cx: &Context<Self>,
    ) -> (Vec<(String, AnyElement)>, Vec<TreeItem>) {
        let (store, statuses) = (lists.store, lists.statuses);
        // The order shown: dropped or being dragged first.
        let natural: Vec<String> = chats.iter().map(|c| c.id.clone()).collect();
        let shown = self.display(key, natural);
        let mut chats = chats;
        chats.sort_by_key(|c| shown.iter().position(|id| *id == c.id).unwrap_or(usize::MAX));
        let all = self.show_all.contains(key);
        let open = match &self.route {
            Route::Chat { id, .. } => Some(id.clone()),
            _ => None,
        };
        let total = chats.len();
        let visible: Vec<&Chat> = chats
            .into_iter()
            .enumerate()
            .filter(|(i, c)| all || *i < VISIBLE || Some(&c.id) == open.as_ref())
            .map(|(_, c)| c)
            .collect();
        let hidden = total - visible.len();
        // Drag to reorder within this group, live; the group's new order goes to the engine on the drop.
        let dragging = self.preview.as_ref().map(|p| p.dragged.clone());
        let mut rows: Vec<(String, AnyElement)> = Vec::new();
        let mut items: Vec<TreeItem> = Vec::new();
        for c in visible {
            let id = format!("chat-{}", c.id);
            let state = self.tree_row(id.clone(), cx);
            let label = chat_title(c);
            let reorder = self.reorder_of(key, &c.id, label.clone(), chat_mark(c, statuses.get(&c.id), store), cx);
            let row = self
                .chat_row(c, statuses.get(&c.id), store, window, cx)
                .tree(&state, under.level)
                .reorder(reorder.clone())
                .lifted(dragging.as_deref() == Some(c.id.as_str()))
                .into_any_element();
            if under.listed {
                items.push(TreeItem {
                    id: ElementId::from(id),
                    label: label.into(),
                    row: state,
                    parent: Some(under.parent.clone()),
                    folder: None,
                    reorder: Some(reorder),
                    scroll: Some(self.list_scroll.clone()),
                });
            }
            let detail = chat_detail(c, &store.agents, &store.models).map(SharedString::from);
            rows.push((c.id.clone(), tip(format!("chat-tip-{}", c.id), detail, row)));
        }
        if total > VISIBLE {
            let label = if all {
                t!("nav.showLess").into_owned()
            } else {
                tn("nav.showMore", hidden as i64)
            };
            let more_id = format!("more-{key}");
            let state = self.tree_row(more_id.clone(), cx);
            let p = theme::palette(window);
            let group = key.to_string();
            rows.push((
                "more".to_string(),
                NavRow::new(SharedString::from(more_id.clone()), label.clone())
                    .leading(div().size(px(20.)))
                    .indent(0.)
                    .trailing(div().text_color(p.text_dim))
                    .tree(&state, under.level)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if !this.show_all.remove(&group) {
                            this.show_all.insert(group.clone());
                        }
                        cx.notify();
                    }))
                    .into_any_element(),
            ));
            if under.listed {
                items.push(TreeItem {
                    id: ElementId::from(more_id),
                    label: label.into(),
                    row: state,
                    parent: Some(under.parent),
                    folder: None,
                    reorder: None,
                    scroll: Some(self.list_scroll.clone()),
                });
            }
        }
        (rows, items)
    }

    /// A section's head (Projects, Chats): a folder row of the lists tree, whose click, Enter and Right and Left open
    /// and close it. Its menu (New project, New chat) is the keyboard's way to its "+".
    pub(super) fn section(
        &self,
        key: &'static str,
        (label, waiting): (String, usize),
        add: Option<AnyElement>,
        turn: Pixels,
        cx: &Context<Self>,
    ) -> AnyElement {
        let closed = Prefs::get(cx).collapsed_sections.contains(key);
        let hint = (key == LOOSE).then(|| SharedString::from(t!("nav.chatsHint").into_owned()));
        let view = cx.entity();
        let on_toggle: OnToggle =
            Box::new(cx.listener(move |this, _: &ClickEvent, _, cx| this.toggle_section(key, cx)));
        SectionHead {
            key,
            label,
            waiting,
            closed,
            hint,
            add,
            turn,
            row: self.tree_row(format!("section-{key}"), cx),
            on_toggle,
            menu: Self::section_menu(&view, key),
        }
        .into_any_element()
    }
}

/// What a click on a section's head does: it opens or closes the section.
type OnToggle = Box<dyn Fn(&ClickEvent, &mut Window, &mut App) + 'static>;

/// A section's head: its name, a summary while closed (how many wait), its "+", and the menu the Menu key and Shift+F10
/// open under it. A tree row (a folder), so it takes focus from the arrows and shows the focus ring.
#[derive(IntoElement)]
pub(super) struct SectionHead {
    key: &'static str,
    label: String,
    waiting: usize,
    closed: bool,
    hint: Option<SharedString>,
    add: Option<AnyElement>,
    turn: Pixels,
    row: TreeRow,
    on_toggle: OnToggle,
    menu: crate::ui::menu::Items,
}

impl RenderOnce for SectionHead {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        let id = ElementId::from(format!("section-{}", self.key));
        let head = div()
            .id(id.clone())
            .test_support()
            .role(Role::TreeItem)
            .aria_label(self.label.clone())
            .aria_expanded(!self.closed)
            .aria_level(1)
            .flex()
            .items_center()
            .gap(px(space::X0_5))
            .h(px(tokens::CONTROL_H))
            .pl(px(space::X2_5))
            .pr(px(space::X1))
            .mt(px(space::X2))
            .type_step(TypeScale::Label)
            .text_color(p.text_muted)
            .cursor_pointer()
            .track_focus(&self.row.tracked())
            .focus_visible(crate::ui::nav::focus_ring(p))
            .on_click(self.on_toggle)
            .when_some(self.hint, |r, h| {
                r.tooltip(move |window, cx| Tooltip::new(h.clone()).build(window, cx))
            })
            .child(div().flex_1().child(self.label))
            .when(self.closed && self.waiting > 0, |r| {
                r.child(
                    div()
                        .mr(px(space::X1))
                        .text_color(p.warning)
                        .child(tn("nav.waitingIn", self.waiting as i64)),
                )
            })
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .size(px(tokens::CONTROL_H_XS))
                    .child(
                        icon(IconName::ChevronDown, icon::XS)
                            .text_color(p.text_dim)
                            .rotate(radians(f32::from(self.turn).to_radians())),
                    ),
            )
            .when_some(self.add, |r, a| r.child(a))
            .child(self.row.record_place());
        crate::ui::menu::on_right_click(&id, head, self.menu, Some(self.row.place_cell()), window, cx)
    }
}

/// A chat's ghost mark: the face of the agent who worked last, else the default chat mark.
pub(super) fn chat_mark(chat: &Chat, status: Option<&ChatStatus>, store: &Store) -> DragMark {
    status
        .and_then(|s| s.agent_id.as_deref())
        .or(chat.agent_ids.first().map(String::as_str))
        .map_or(DragMark::Icon(IconName::MessageCircle), |agent| {
            DragMark::Face(store.tone(Some(agent)))
        })
}

/// The ⋯ button that opens a row's menu (same items as its right-click). Not a Tab stop: the row's menu is reached by
/// the keyboard's Menu key, so a tree stays one Tab stop.
pub(super) fn more_button(id: String, name: String, menu: crate::ui::menu::Items) -> impl IntoElement {
    let trigger = Button::icon_only(
        SharedString::from(format!("{id}-trigger")),
        IconName::Ellipsis,
        t!("nav.moreFor", name = name).into_owned(),
    )
    .size(Size::Xs)
    .tab_stop(false);
    crate::ui::menu::dropdown(SharedString::from(id), trigger, menu)
}

#[cfg(test)]
mod tests {
    use super::chat_detail;
    use crate::net::types::{Agent, Chat};
    use serde_json::json;

    fn chat(agents: &[&str], model: &str) -> Chat {
        serde_json::from_value(json!({
            "id": "c", "title": "c", "createdAt": 0, "position": null, "lastAt": null, "parentId": null,
            "projectId": null, "agentIds": agents, "model": model, "accountId": null, "effort": null,
            "access": null, "agentWorktrees": {}, "learnedUntil": 0, "preview": null,
            "resumeAt": null, "summary": "", "modelPinned": false, "visibility": "private", "people": [], "summaryUntil": 0, "worktree": null
        }))
        .expect("a chat")
    }

    fn agent(id: &str, name: &str) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    #[test]
    fn a_chat_tooltip_names_its_agent_and_model() {
        let agents = [agent("a", "Atlas"), agent("b", "Vera")];
        let text = |c: Chat| chat_detail(&c, &agents, &[]);
        assert_eq!(text(chat(&["a"], "claude-cli/opus")).as_deref(), Some("Atlas · Opus"));
        assert_eq!(
            text(chat(&["a", "b"], "claude-cli/opus")).as_deref(),
            Some("Atlas +1 · Opus")
        );
        assert_eq!(text(chat(&[], "claude-cli/opus")).as_deref(), Some("Opus"));
        assert_eq!(text(chat(&["a"], "")).as_deref(), Some("Atlas"));
        assert_eq!(text(chat(&[], "")), None);
    }
}
