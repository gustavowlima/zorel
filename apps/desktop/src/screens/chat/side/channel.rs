// What makes a chat a channel in the side panel (spec 030, the Doop frames "Canal · Membros" and "Painel · Worktrees"):
// - Members (a team server): the people and their roles, the agents; an owner ticks people in or out, and changes roles
//   (PUT /api/chats/:id/people with the whole list; the engine refuses anyone else and keeps the creator an owner).
// - Worktrees: the channel's own folder and each agent's copy, how far it is from its base, its diff stat and whether it
//   would clash (GET /api/chats/:id/worktrees). Owners join (merge) or discard an agent's copy; others read it.
// - the picker of Alterações, which narrows the turns to one worktree's agent.
use gpui_kit::component::{
    WindowExt as _,
    input::{Input, InputState},
};
use serde_json::json;
use zorel_model::{
    people, search,
    types::{ChannelWorktree, ChatPerson, ChatPersonRole},
    worktrees::{self, WorktreeState},
};

use super::*;
use crate::ui::{
    layout,
    menu::{Items, Menu},
    person,
    select::{OnPick, Select, SelectOption},
};

/// The channel parts' state: the worktrees as last read, a change on the way, and the people search.
#[derive(Default)]
pub struct Channel {
    worktrees: Option<Vec<ChannelWorktree>>,
    loading: bool,
    busy: bool,
    error: Option<String>,
    query: Option<Entity<InputState>>,
    /// Alterações narrowed to one worktree: an agent's id, or "" for the project folder; None: every turn.
    pub(super) only: Option<String>,
}

/// The key the picker gives the project folder (an agent's id is never empty).
const FOLDER: &str = "";

/// The branch a worktree is cut from, as its name reads in the panel.
fn base_of(list: &[ChannelWorktree], git_base: Option<&str>) -> String {
    list.iter()
        .find_map(|w| w.base.clone())
        .or_else(|| git_base.map(str::to_string))
        .unwrap_or_else(|| "main".to_string())
}

impl ChatScreen {
    /// The channel's worktrees, read again (the tab opened, or one was joined or discarded).
    pub(super) fn load_worktrees(&mut self, cx: &mut Context<Self>) {
        if self.channel.loading {
            return;
        }
        self.channel.loading = true;
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/chats/{}/worktrees", self.chat_id);
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<ChannelWorktree>>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                this.channel.loading = false;
                // A chat with no folder has none to list: an empty answer, not a failure to show.
                this.channel.worktrees = Some(got.ok().and_then(Result::ok).unwrap_or_default());
                cx.notify();
            });
        })
        .detach();
    }

    /// Whether the person owns this channel (a private one is always theirs).
    fn owns_channel(&self, cx: &App) -> bool {
        let store = self.store.read(cx);
        store
            .chat(&self.chat_id)
            .is_some_and(|c| people::owns(c, store.me.as_deref()))
    }

    // ---------- Members ----------

    /// Sends the channel's whole list of people; the chats are read again either way.
    fn set_people(&mut self, list: Vec<ChatPerson>, cx: &mut Context<Self>) {
        self.channel.error = None;
        let (http, path) = (
            self.store.read(cx).http.clone(),
            format!("/api/chats/{}/people", self.chat_id),
        );
        let body = people::put_body(&list);
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move { http.put::<_, serde_json::Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                if !matches!(done, Ok(Ok(_))) {
                    this.channel.error = Some(t!("channel.panel.failed").into_owned());
                }
                this.store.update(cx, |s, cx| s.reload_chats(cx));
                cx.notify();
            });
        })
        .detach();
    }

    /// The people now: the chat's own list, or just the person (a private channel lists nobody).
    fn people_now(&self, cx: &App) -> Vec<ChatPerson> {
        let store = self.store.read(cx);
        let mut list = store.chat(&self.chat_id).map(|c| c.people.clone()).unwrap_or_default();
        if list.is_empty()
            && let Some(me) = &store.me
        {
            list.push(ChatPerson {
                person_id: me.clone(),
                role: ChatPersonRole::Owner,
            });
        }
        list
    }

    pub(super) fn members_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.channel.query.is_none() {
            let input = cx.new(|cx| InputState::new(window, cx).placeholder(t!("channel.searchPeople").into_owned()));
            cx.subscribe(&input, |_, _, _: &gpui_kit::component::input::InputEvent, cx| {
                cx.notify()
            })
            .detach();
            self.channel.query = Some(input);
        }
        let store = self.store.read(cx);
        let Some(chat) = store.chat(&self.chat_id).cloned() else {
            return div().into_any_element();
        };
        let me = store.me.clone();
        let owner = people::owns(&chat, me.as_deref());
        let team = store.people.clone();
        let name_of = |id: &str| {
            team.iter()
                .find(|x| x.id == id)
                .map(|x| x.name.clone())
                .unwrap_or_else(|| id.to_string())
        };
        let members = self.people_now(cx);
        let agents: Vec<_> = chat
            .agent_ids
            .iter()
            .filter_map(|id| store.agent(id).cloned())
            .collect();
        let projects = store.projects.clone();
        let query = self.channel.query.clone().expect("made above");
        let q = query.read(cx).value().to_string();

        // The heading: how many people and agents.
        let head = div()
            .flex()
            .items_baseline()
            .gap(px(space::X2))
            .child(
                div()
                    .type_size(TypeScale::Lead)
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(t!("channel.panel.title").into_owned()),
            )
            .child(
                div()
                    .type_size(TypeScale::Small)
                    .text_color(p.text_muted)
                    .child(format!(
                        "{} · {}",
                        tn("channel.panel.people", members.len() as i64),
                        tn("channel.panel.agents", agents.len() as i64)
                    )),
            );

        // Add a person (owners): the team's people not in the channel yet, ticked to add.
        let adding = owner.then(|| {
            let rows: Vec<AnyElement> = team
                .iter()
                .filter(|x| !members.iter().any(|m| m.person_id == x.id) && Some(&x.id) != me.as_ref())
                .filter(|x| search::hit(&x.name, &[] as &[&str], &q).is_some())
                .take(6)
                .map(|x| {
                    let id = x.id.clone();
                    person::pick_row(
                        p,
                        SharedString::from(format!("member-add-{}", x.id)),
                        &x.name,
                        None,
                        false,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        let next = people::with_member(&this.people_now(cx), &id, true);
                        this.set_people(next, cx);
                    }))
                    .into_any_element()
                })
                .collect();
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(crate::ui::field::label(t!("channel.panel.addPerson").into_owned(), p))
                .child(crate::ui::field::search_sm(Input::new(&query).appearance(false), p))
                .child(crate::ui::field::hint(t!("channel.panel.addHint").into_owned(), p))
                .children((!rows.is_empty()).then(|| {
                    div()
                        .flex()
                        .flex_col()
                        .p(px(space::X1))
                        .rounded(px(tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(p.border)
                        .children(rows)
                }))
        });

        // The people: their role, and for owners a menu on everyone but themselves.
        let view = cx.entity().downgrade();
        let person_rows: Vec<AnyElement> = members
            .iter()
            .map(|m| {
                let mine = Some(&m.person_id) == me.as_ref();
                let name = if mine {
                    t!("channel.panel.you").into_owned()
                } else {
                    name_of(&m.person_id)
                };
                let role = match m.role {
                    ChatPersonRole::Owner => t!("channel.panel.owner").into_owned(),
                    ChatPersonRole::Member => t!("channel.panel.member").into_owned(),
                };
                let menu = (owner && !mine).then(|| {
                    let (view, id, role_now, list_name) = (view.clone(), m.person_id.clone(), m.role, name.clone());
                    let items: Items = Rc::new(move || {
                        let (v1, v2, i1, i2) = (view.clone(), view.clone(), id.clone(), id.clone());
                        let (key, to) = match role_now {
                            ChatPersonRole::Owner => ("channel.panel.makeMember", ChatPersonRole::Member),
                            ChatPersonRole::Member => ("channel.panel.makeOwner", ChatPersonRole::Owner),
                        };
                        Menu::default()
                            .act(key, move |_, cx| {
                                let _ = v1.update(cx, |this, cx| {
                                    let next = people::with_role(&this.people_now(cx), &i1, to);
                                    this.set_people(next, cx);
                                });
                            })
                            .separator()
                            .act_danger("channel.panel.remove", move |_, cx| {
                                let _ = v2.update(cx, |this, cx| {
                                    // The role goes first: an owner is only taken out as a member.
                                    let list = people::with_role(&this.people_now(cx), &i2, ChatPersonRole::Member);
                                    let next = people::with_member(&list, &i2, false);
                                    this.set_people(next, cx);
                                });
                            })
                            .build()
                    });
                    crate::ui::menu::dropdown(
                        SharedString::from(format!("member-more-{}", m.person_id)),
                        Button::icon_only(
                            SharedString::from(format!("member-more-trigger-{}", m.person_id)),
                            IconName::Ellipsis,
                            t!("channel.panel.more", name = list_name).into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Xs),
                        items,
                    )
                });
                div()
                    .id(SharedString::from(format!("member-{}", m.person_id)))
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(person::avatar(p, &name_of(&m.person_id), px(face::FACE_M)))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .type_size(TypeScale::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(name),
                    )
                    .child(div().type_size(TypeScale::Body).text_color(p.text_muted).child(role))
                    .child(div().w(px(space::X6)).flex().justify_end().children(menu))
                    .into_any_element()
            })
            .collect();

        let agent_rows: Vec<AnyElement> = agents
            .iter()
            .map(|a| {
                let from = a
                    .project_id
                    .as_deref()
                    .and_then(|id| projects.iter().find(|pr| pr.id == id))
                    .map(|pr| t!("channel.panel.fromProject", name = pr.name.clone()).into_owned());
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .px(px(space::X3))
                    .py(px(space::X2))
                    .child(
                        AgentFace::new(
                            SharedString::from(format!("member-face-{}", a.id)),
                            self.store.read(cx).tone(Some(&a.id)),
                        )
                        .size(face::FACE_M),
                    )
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .type_size(TypeScale::Body)
                            .font_weight(FontWeight::MEDIUM)
                            .child(a.name.clone()),
                    )
                    .children(from.map(|f| div().type_size(TypeScale::Small).text_color(p.text_muted).child(f)))
                    .into_any_element()
            })
            .collect();

        let section = |title: String, rows: Vec<AnyElement>| {
            div()
                .flex()
                .flex_col()
                .gap(px(space::X2))
                .child(
                    div()
                        .px(px(space::X1))
                        .type_step(TypeScale::Label)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.text_muted)
                        .child(title.to_uppercase()),
                )
                .child(layout::rows(p).children(rows))
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .p(px(space::X4))
            .child(head)
            .children(adding)
            .child(section(t!("channel.panel.peopleHeading").into_owned(), person_rows))
            .child(section(t!("channel.panel.agentsHeading").into_owned(), agent_rows))
            .child(crate::ui::field::hint(t!("channel.panel.note").into_owned(), p))
            // A member (not an owner) leaves: the list minus only themself, the one change the engine lets them make.
            .children(
                me.filter(|m| !owner && members.iter().any(|x| &x.person_id == m))
                    .map(|m| {
                        Button::new("channel-leave", t!("channel.panel.leave").into_owned())
                            .variant(Variant::DangerGhost)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                let next: Vec<ChatPerson> =
                                    this.people_now(cx).into_iter().filter(|x| x.person_id != m).collect();
                                this.set_people(next, cx);
                            }))
                    }),
            )
            .children(
                self.channel
                    .error
                    .clone()
                    .map(|e| div().type_size(TypeScale::Small).text_color(p.danger).child(e)),
            )
            .into_any_element()
    }

    // ---------- Worktrees ----------

    /// Joins an agent's worktree into its base, or throws it away (owners; the engine refuses anyone else).
    fn worktree_act(&mut self, agent: String, join: bool, cx: &mut Context<Self>) {
        if self.channel.busy {
            return;
        }
        self.channel.busy = true;
        self.channel.error = None;
        let http = self.store.read(cx).http.clone();
        let path = if join {
            format!("/api/chats/{}/agents/{agent}/worktree/merge", self.chat_id)
        } else {
            format!("/api/chats/{}/agents/{agent}/worktree", self.chat_id)
        };
        cx.spawn(async move |this, cx| {
            let done = runtime::spawn(async move {
                if join {
                    http.post::<_, serde_json::Value>(&path, &json!({})).await.map(|_| ())
                } else {
                    http.delete(&path).await
                }
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.channel.busy = false;
                if !matches!(done, Ok(Ok(()))) {
                    this.channel.error = Some(t!("worktrees.failed").into_owned());
                }
                this.channel.worktrees = None;
                this.load_worktrees(cx);
                this.load_git(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// "Discard this worktree?" before it goes.
    fn ask_discard(&mut self, agent: String, window: &mut Window, cx: &mut Context<Self>) {
        let view = cx.entity().downgrade();
        window.open_dialog(cx, move |dialog, window, _| {
            let (view, agent) = (view.clone(), agent.clone());
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Sm,
                crate::ui::dialog::Sheet {
                    title: t!("worktrees.discardTitle").into_owned(),
                    description: Some(t!("worktrees.discardBody").into_owned()),
                    body: None,
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("discard", t!("worktrees.discard").into_owned())
                            .variant(Variant::Destructive)
                            .on_click(move |_, window, cx| {
                                window.close_dialog(cx);
                                let _ = view.update(cx, |this, cx| this.worktree_act(agent.clone(), false, cx));
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }

    /// "Novo worktree": the Git tab with its "Work in a worktree" form open (the same action as there).
    fn new_worktree(&mut self, cx: &mut Context<Self>) {
        self.git.new_branch = Some(true);
        self.open_tab(Tab::Git, cx);
    }

    pub(super) fn worktrees_tab(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.channel.worktrees.is_none() {
            self.load_worktrees(cx);
        }
        let Some(list) = self.channel.worktrees.clone() else {
            return div()
                .flex()
                .justify_center()
                .p(px(space::X6))
                .child(Loader::new("worktrees-loading").size(icon::MD))
                .into_any_element();
        };
        let owner = self.owns_channel(cx);
        let store = self.store.read(cx);
        let status = store.status(&self.chat_id).cloned();
        let git_base = self.git.status.as_ref().and_then(|s| s.base.clone());
        let base = base_of(&list, git_base.as_deref());
        let working = |agent: &Option<String>| {
            status
                .as_ref()
                .is_some_and(|s| s.state == zorel_model::types::ChatStatusState::Running && s.agent_id == *agent)
        };
        let ready = list
            .iter()
            .filter(|w| worktrees::is_agents(w) && worktrees::state(w, working(&w.agent_id)) == WorktreeState::Ready)
            .count();
        let summary = div()
            .type_size(TypeScale::Body)
            .text_color(p.text_muted)
            .child(match ready {
                0 => tn("worktrees.summary", list.len() as i64),
                n => format!(
                    "{} · {}",
                    tn("worktrees.summary", list.len() as i64),
                    t!("worktrees.ready", count = n)
                ),
            });
        if list.is_empty() {
            return crate::ui::scene::empty(
                "worktrees-empty",
                crate::ui::scene::Moment::AllClear,
                t!("worktrees.empty").into_owned(),
                Some(t!("worktrees.emptyHint").into_owned().into()),
                window,
                cx,
            )
            .size_full()
            .justify_center()
            .into_any_element();
        }
        let mono = |text: String, color: Rgba| {
            div()
                .font_family(MONO)
                .type_size(TypeScale::Body)
                .text_color(color)
                .child(text)
        };
        let sub = |text: String| div().type_size(TypeScale::Small).text_color(p.text_muted).child(text);
        // The project folder: the base everything is joined into.
        let mut rows: Vec<AnyElement> = vec![
            div()
                .flex()
                .items_start()
                .gap(px(space::X3))
                .p(px(space::X3))
                .child(
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_center()
                        .size(px(face::FACE_M))
                        .rounded(px(tokens::RADIUS_ITEM))
                        .bg(p.bg_control)
                        .child(icon(IconName::Folder, icon::SM).text_color(p.text_muted)),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .gap(px(space::X0_5))
                        .child(mono(base.clone(), p.text))
                        .child(sub(t!("worktrees.folder").into_owned()))
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(space::X1_5))
                                .type_size(TypeScale::Small)
                                .text_color(p.text_muted)
                                .child(div().size(px(space::X1_5)).rounded_full().bg(p.text_dim))
                                .child(t!("worktrees.base").into_owned()),
                        ),
                )
                .into_any_element(),
        ];
        for w in &list {
            let is_agent = worktrees::is_agents(w);
            let state = worktrees::state(w, working(&w.agent_id));
            let color = match state {
                WorktreeState::Conflict => p.danger,
                WorktreeState::Working => p.accent,
                WorktreeState::Ready => p.success,
                WorktreeState::Idle => p.text_muted,
            };
            let who = match &w.agent_id {
                Some(id) => store.agent_name(Some(id)),
                None => t!("worktrees.channelOwn").into_owned(),
            };
            let base_name = w.base.clone().unwrap_or_else(|| base.clone());
            let mut line = vec![who, t!("worktrees.fromBase", base = base_name.clone()).into_owned()];
            if w.behind > 0. {
                line.push(tn("worktrees.behind", w.behind as i64));
            }
            let leading: AnyElement = match &w.agent_id {
                Some(id) => AgentFace::new(SharedString::from(format!("wt-face-{id}")), store.tone(Some(id)))
                    .size(face::FACE_M)
                    .into_any_element(),
                None => icon(IconName::GitBranch, icon::SM)
                    .text_color(p.text_muted)
                    .into_any_element(),
            };
            let stat = div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap(px(space::X2))
                .type_size(TypeScale::Small)
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X1_5))
                        .text_color(color)
                        .child(div().size(px(space::X1_5)).rounded_full().bg(color))
                        .child(t!(format!("worktrees.{}", state.key()), base = base_name.clone()).into_owned()),
                )
                .child(delta(w.added, w.removed, p))
                .child(
                    div()
                        .text_color(p.text_muted)
                        .child(format!("· {}", tn("worktrees.files", w.files as i64))),
                );
            let agent = w.agent_id.clone();
            let mut actions = div().flex().items_center().gap(px(space::X2)).pt(px(space::X1_5));
            if let Some(agent) = agent.clone() {
                let key = agent.clone();
                actions = actions.child(
                    Button::new(
                        SharedString::from(format!("wt-view-{agent}")),
                        t!("worktrees.viewChanges").into_owned(),
                    )
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.channel.only = Some(key.clone());
                        this.open_tab(Tab::Changes, cx);
                    })),
                );
                if state == WorktreeState::Conflict {
                    let (branch, base) = (w.branch.clone(), base_name.clone());
                    actions = actions.child(
                        Button::new(
                            SharedString::from(format!("wt-resolve-{agent}")),
                            t!("worktrees.askResolve").into_owned(),
                        )
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            let text = t!("worktrees.askResolveText", branch = branch.clone(), base = base.clone())
                                .into_owned();
                            this.add_to_chat(text, cx);
                        })),
                    );
                }
                if owner {
                    let join_to = agent.clone();
                    if state == WorktreeState::Ready {
                        actions = actions.child(
                            Button::new(
                                SharedString::from(format!("wt-join-{agent}")),
                                t!("worktrees.join").into_owned(),
                            )
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(self.channel.busy)
                            .on_click(cx.listener(move |this, _, _, cx| this.worktree_act(join_to.clone(), true, cx))),
                        );
                    }
                }
                // The ⋯ menu: everyone opens a terminal in it or the pull request flow; owners also join or discard.
                let (view, path, join_id, drop_id, term_id) = (
                    cx.entity().downgrade(),
                    w.path.clone(),
                    agent.clone(),
                    agent.clone(),
                    agent.clone(),
                );
                let base_label = base_name.clone();
                let items: Items = Rc::new(move || {
                    let (v1, v2, v3, v4, v5) = (view.clone(), view.clone(), view.clone(), view.clone(), view.clone());
                    let (j, d, tid, path) = (join_id.clone(), drop_id.clone(), term_id.clone(), path.clone());
                    let mut menu = Menu::default()
                        .act("worktrees.openTerminal", move |window, cx| {
                            let _ = v4.update(cx, |this, cx| this.add_worktree_tab(tid.clone(), window, cx));
                        })
                        .act("git.openPr", move |_, cx| {
                            let _ = v5.update(cx, |this, cx| this.open_tab(Tab::Git, cx));
                        })
                        .item(t!("worktrees.copyPath").into_owned(), move |_, cx| {
                            let _ = v2.update(cx, |_, cx| {
                                cx.write_to_clipboard(ClipboardItem::new_string(path.clone()))
                            });
                        });
                    if owner {
                        menu = menu
                            .item(
                                t!("worktrees.joinInBase", base = base_label.clone()).into_owned(),
                                move |_, cx| {
                                    let _ = v1.update(cx, |this, cx| this.worktree_act(j.clone(), true, cx));
                                },
                            )
                            .separator()
                            .act_danger("worktrees.discard", move |window, cx| {
                                let _ = v3.update(cx, |this, cx| this.ask_discard(d.clone(), window, cx));
                            });
                    }
                    menu.build()
                });
                actions = actions.child(crate::ui::menu::dropdown(
                    SharedString::from(format!("wt-more-{agent}")),
                    Button::icon_only(
                        SharedString::from(format!("wt-more-trigger-{agent}")),
                        IconName::Ellipsis,
                        t!("common.more").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm),
                    items,
                ));
            }
            let _ = is_agent;
            rows.push(
                div()
                    .id(SharedString::from(format!("wt-{}", w.path)))
                    .flex()
                    .items_start()
                    .gap(px(space::X3))
                    .p(px(space::X3))
                    .border_t_1()
                    .border_color(p.border)
                    .child(leading)
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .flex_col()
                            .gap(px(space::X0_5))
                            .child(mono(w.branch.clone(), p.text))
                            .child(sub(line.join(" · ")))
                            .child(stat)
                            .child(actions),
                    )
                    .into_any_element(),
            );
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X3))
            .p(px(space::X4))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .gap(px(space::X2))
                    .child(summary)
                    .child(
                        Button::new("wt-new", t!("worktrees.new").into_owned())
                            .icon(IconName::Plus)
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| this.new_worktree(cx))),
                    ),
            )
            .child(layout::rows(p).children(rows))
            .child(crate::ui::field::hint(t!("worktrees.ownerNote").into_owned(), p))
            .children(
                self.channel
                    .error
                    .clone()
                    .map(|e| div().type_size(TypeScale::Small).text_color(p.danger).child(e)),
            )
            .into_any_element()
    }

    // ---------- Alterações per worktree ----------

    /// The picker over Alterações: every worktree, the project folder, or one agent's copy. None when the channel has
    /// no agent worktrees (there is nothing to pick between).
    pub(super) fn changes_picker(&mut self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if self.channel.worktrees.is_none() {
            self.load_worktrees(cx);
        }
        let list = self.channel.worktrees.clone()?;
        let agents: Vec<&ChannelWorktree> = list.iter().filter(|w| worktrees::is_agents(w)).collect();
        if agents.is_empty() {
            return None;
        }
        let store = self.store.read(cx);
        let base = base_of(&list, self.git.status.as_ref().and_then(|s| s.base.as_deref()));
        let mut options = vec![
            SelectOption {
                id: "*".into(),
                label: t!("worktrees.all").into_owned().into(),
                mark: crate::ui::select::Mark::Icon(IconName::List),
                ..Default::default()
            },
            SelectOption {
                id: FOLDER.into(),
                label: base.into(),
                detail: Some(t!("worktrees.folder").into_owned().into()),
                mark: crate::ui::select::Mark::Icon(IconName::Folder),
                ..Default::default()
            },
        ];
        options.extend(agents.iter().map(|w| {
            let id = w.agent_id.clone().unwrap_or_default();
            SelectOption {
                id: id.clone(),
                label: w.branch.clone().into(),
                detail: Some(store.agent_name(Some(&id)).into()),
                side: Some(format!("+{:.0} −{:.0}", w.added, w.removed).into()),
                mark: crate::ui::select::Mark::Face(store.tone(Some(&id))),
                ..Default::default()
            }
        }));
        let view = cx.entity().downgrade();
        let pick: OnPick = Rc::new(move |id, _, cx| {
            let _ = view.update(cx, |this, cx| {
                this.channel.only = (id != "*").then(|| id.to_string());
                this.focus_turn(None, cx);
            });
        });
        Some(
            div()
                .px(px(space::X4))
                .pt(px(space::X3))
                .child(
                    Select::new(
                        "changes-worktree",
                        t!("worktrees.pick").into_owned(),
                        options,
                        self.channel.only.clone().unwrap_or_else(|| "*".into()),
                        pick,
                    )
                    .pill()
                    .prefix(IconName::GitBranch),
                )
                .into_any_element(),
        )
    }

    /// Whether Alterações keeps a turn: all of them, the project folder's (an agent with no copy of its own), or the
    /// turns of the one agent whose worktree was picked.
    pub(super) fn keeps_turn(&self, agent: Option<&str>) -> bool {
        let Some(only) = &self.channel.only else { return true };
        let copies: Vec<&str> = self
            .channel
            .worktrees
            .iter()
            .flatten()
            .filter_map(|w| w.agent_id.as_deref())
            .collect();
        if only == FOLDER {
            return agent.is_none_or(|a| !copies.contains(&a));
        }
        agent == Some(only.as_str())
    }
}
