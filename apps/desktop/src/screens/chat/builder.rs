// The chat in Builder mode ("create agents"): Zorel proposes agents, you edit them, approve or decline, and see
// the ones made.
use super::*;
use crate::net::types::{AgentAccess, ProposedAgent, ProposedAgentAccess};
use crate::screens::proposal::Reach;

impl ChatScreen {
    /// A conversation with the Builder: its intro, its proposal as a card, and what you write while a proposal is out
    /// asks for a change (it declines the proposal with your words).
    pub fn builder(self) -> Self {
        self.feed.builder.replace(Some(BuilderMode::default()));
        self
    }

    /// Create (approved, with what was edited) or Discard (denied).
    pub(super) fn decide_proposal(&mut self, approve: bool, cx: &mut Context<Self>) {
        let Some(approval) = self.feed.proposal().map(|a| a.id.clone()) else {
            return;
        };
        let count = self.feed.drafts().len();
        // The mode is busy until the decision is in, and its edits go into the decision.
        let overrides: Vec<serde_json::Value> = {
            let mut builder = self.feed.builder.borrow_mut();
            let Some(mode) = builder.as_mut() else { return };
            mode.busy = true;
            mode.editing = None;
            (0..count)
                .map(|i| {
                    let e = mode.edits.get(i).cloned().unwrap_or_default();
                    let mut o = json!({});
                    if let Some(m) = e.model {
                        o["model"] = json!(m.model);
                        o["accountId"] = json!(m.account_id);
                        o["effort"] = json!(m.effort);
                    }
                    if let Some(a) = e.access {
                        o["access"] = serde_json::to_value(a).unwrap_or_default();
                    }
                    // What it may reach, as its drawer set it (absent: the Builder's proposal stands).
                    if let Some(permissions) = e.permissions {
                        o["permissions"] = permissions;
                    }
                    o
                })
                .collect()
        };
        let mut payload = json!({ "approvalId": approval, "outcome": if approve { "approved" } else { "denied" } });
        if approve {
            payload["overrides"] = json!(overrides);
        }
        let (rpc, store) = (self.rpc.clone(), self.store.downgrade());
        cx.spawn(async move |this, cx| {
            let done =
                runtime::spawn(async move { rpc.call::<serde_json::Value>("decide", Some(payload)).await }).await;
            if !matches!(done, Ok(Ok(_))) {
                let _ = this.update(cx, |this, cx| {
                    if let Some(m) = this.feed.builder.borrow_mut().as_mut() {
                        m.busy = false;
                    }
                    cx.notify();
                });
            }
            let _ = store.update(cx, |s, cx| s.load(cx)); // the new agents
        })
        .detach();
        self.relayout(cx);
        cx.notify();
    }

    /// The open proposal's setup drawer (one proposed agent), over the conversation.
    pub(super) fn editor(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let i = self.feed.builder.borrow().as_ref()?.editing?;
        let drafts = self.feed.drafts();
        let draft = drafts.get(i)?.clone();
        let store = self.store.clone();
        let view = cx.entity().downgrade();
        let set_up_view = view.clone();
        let (picker, edit) = {
            let mut builder = self.feed.builder.borrow_mut();
            let mode = builder.as_mut()?;
            let picker = mode
                .pickers
                .entry(i)
                .or_insert_with(|| {
                    let view = view.clone();
                    let on_change: crate::screens::model_picker::OnChange = Rc::new(move |choice, _, cx| {
                        let _ = view.update(cx, |this, cx| {
                            if let Some(m) = this.feed.builder.borrow_mut().as_mut()
                                && let Some(e) = m.edits.get_mut(i)
                            {
                                e.model = Some(choice);
                            }
                            cx.notify();
                        });
                    });
                    cx.new(|cx| {
                        ModelPicker::new(store.clone(), false, on_change, window, cx).on_set_up(Rc::new(
                            move |page, _, cx| {
                                let _ = set_up_view.update(cx, |_, cx| {
                                    cx.emit(ChatEvent::Navigate(crate::route::Route::Settings {
                                        section: crate::screens::settings::Section::Providers,
                                        provider: Some(page.to_string()),
                                        skill: None,
                                    }))
                                });
                            },
                        ))
                    })
                })
                .clone();
            let edit = mode.edits.get(i).cloned().unwrap_or_default();
            (picker, edit)
        };
        let value = edit.model.clone().unwrap_or(ModelChoice {
            model: draft.model.clone(),
            account_id: None,
            effort: None,
            pinned: true,
        });
        picker.update(cx, |p, cx| p.set_value(value, cx));
        let tone = self.store.read(cx).agents.len() + i;
        let reach = self.reach_of(i, &draft, cx);
        let (access, close) = (view.clone(), view);
        Some(crate::screens::proposal::editor_with(
            crate::screens::proposal::Editor {
                index: i,
                draft: &draft,
                edit,
                tone,
                picker: picker.into_any_element(),
                on_access: Rc::new(move |i, a, _, cx| {
                    let _ = access.update(cx, |this, cx| {
                        if let Some(m) = this.feed.builder.borrow_mut().as_mut()
                            && let Some(e) = m.edits.get_mut(i)
                        {
                            e.access = Some(a);
                        }
                        cx.notify();
                    });
                }),
                on_close: Rc::new(move |_, cx| {
                    let _ = close.update(cx, |this, cx| {
                        if let Some(m) = this.feed.builder.borrow_mut().as_mut() {
                            m.editing = None;
                        }
                        cx.notify();
                    });
                }),
            },
            Some(reach),
            window,
            cx,
        ))
    }

    /// The reach editor of proposed agent `i`: its access and permissions, drawn as the agent's Tools tab draws them.
    /// Made on first use from what Create would send (the edit, else the Builder's proposal). Its changes go back into
    /// the edit, so the card counts them and Create sends them (`decide_proposal`).
    fn reach_of(&mut self, i: usize, draft: &ProposedAgent, cx: &mut Context<Self>) -> Reach {
        if let Some((powers, _)) = self.feed.builder.borrow().as_ref().and_then(|m| m.reach.get(&i)) {
            return Reach(powers.clone());
        }
        let edit = self
            .feed
            .builder
            .borrow()
            .as_ref()
            .and_then(|m| m.edits.get(i).cloned())
            .unwrap_or_default();
        let access = edit.access.unwrap_or(draft.access);
        let permissions = edit
            .permissions
            .unwrap_or_else(|| serde_json::to_value(&draft.permissions).unwrap_or_default());
        let (http, project) = {
            let store = self.store.read(cx);
            (
                store.http.clone(),
                store.chat(&self.chat_id).and_then(|c| c.project_id.clone()),
            )
        };
        let powers = cx.new(|cx| Powers::new(http, None, project, as_agent_access(access), permissions, false, cx));
        let subscription = cx.subscribe(&powers, move |this, powers, _: &PowersEvent, cx| {
            let (access, permissions) = {
                let powers = powers.read(cx);
                (powers.access(), powers.permissions().clone())
            };
            if let Some(mode) = this.feed.builder.borrow_mut().as_mut()
                && let Some(e) = mode.edits.get_mut(i)
            {
                e.access = Some(as_proposed_access(access));
                e.permissions = Some(permissions);
            }
            cx.notify();
        });
        if let Some(mode) = self.feed.builder.borrow_mut().as_mut() {
            mode.reach.insert(i, (powers.clone(), subscription));
        }
        Reach(powers)
    }
}

/// The same access level as the agent's (the proposal's and the agent's wire types name them alike).
fn as_agent_access(access: ProposedAgentAccess) -> AgentAccess {
    serde_json::from_value(serde_json::to_value(access).unwrap_or_default()).unwrap_or(AgentAccess::Ask)
}

/// The same access level as the proposal's (see `as_agent_access`).
fn as_proposed_access(access: AgentAccess) -> ProposedAgentAccess {
    serde_json::from_value(serde_json::to_value(access).unwrap_or_default()).unwrap_or(ProposedAgentAccess::Ask)
}

// The row as the list draws it: it reads the chat's shared state (feed.rs), never the chat entity.
impl Feed {
    /// The Builder's open proposal (an agent or a team to create).
    pub(super) fn proposal(&self) -> Option<crate::net::types::Approval> {
        self.builder.borrow().as_ref()?;
        self.log
            .borrow()
            .approvals
            .iter()
            .rev()
            .find(|a| a.tool == "zorel_create_agent")
            .cloned()
    }
    pub(super) fn drafts(&self) -> Vec<crate::net::types::ProposedAgent> {
        match self.proposal().and_then(|a| a.proposal.clone()) {
            Some(crate::net::types::ProposalOf::Create { agents }) => agents,
            _ => Vec::new(),
        }
    }
    /// Agents this conversation made (the server's clock on both sides).
    pub(super) fn made(&self, cx: &App) -> Vec<(crate::net::types::Agent, usize)> {
        let store = self.store.read(cx);
        let since = store.chat(&self.chat_id).map_or(f64::MAX, |c| c.created_at);
        store
            .agents
            .iter()
            .filter(|a| a.builtin.is_none() && a.archived_at.is_none() && a.created_at >= since)
            .map(|a| (a.clone(), store.tone(Some(&a.id))))
            .collect()
    }
    pub(super) fn proposal_row(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let drafts = self.drafts();
        let approval = self.proposal().map(|a| a.id.clone());
        let mut builder = self.builder.borrow_mut();
        let Some(mode) = builder.as_mut() else {
            return div().into_any_element();
        };
        // A new proposal starts from what the Builder proposed.
        if mode.approval != approval {
            *mode = BuilderMode {
                approval,
                ..BuilderMode::default()
            };
        }
        mode.edits.resize(drafts.len(), Default::default());
        let edits = mode.edits.clone();
        let busy = mode.busy;
        let first_tone = self.store.read(cx).agents.len();
        let models = self.store.read(cx).models.clone();
        let (create, discard, edit) = (self.chat.clone(), self.chat.clone(), self.chat.clone());
        crate::screens::proposal::card(
            crate::screens::proposal::Card {
                drafts: &drafts,
                edits: &edits,
                first_tone,
                busy,
                models: &models,
                on_create: Rc::new(move |_, cx| {
                    let _ = create.update(cx, |this, cx| this.decide_proposal(true, cx));
                }),
                on_discard: Rc::new(move |_, cx| {
                    let _ = discard.update(cx, |this, cx| this.decide_proposal(false, cx));
                }),
                on_edit: Rc::new(move |i, _, cx| {
                    let _ = edit.update(cx, |this, cx| {
                        if let Some(m) = this.feed.builder.borrow_mut().as_mut() {
                            m.editing = Some(i);
                        }
                        cx.notify();
                    });
                }),
            },
            window,
        )
    }
}
