// Agent page › Memory (the web app's src/features/agent-memory.tsx): whether the agent learns from its chats, where what it keeps
// goes (each place opens its tab in Memory), its access to Pages, what it keeps, and the skills it uses. Learning, access
// and a skill's agents are written at once, as the web writes them; a failed skill change keeps the list as it was and
// offers to try it again.
use super::*;
use crate::net::types::{AgentKnowledge, AgentMemory, FileSkill, Memory, MemoryKind, MemoryState};
use crate::route::SkillLanding;
use crate::screens::agents::used_by;
use crate::screens::settings::Section;
use crate::state::{remote::Remote, store::Method};
use crate::ui::icon::{self, icon};
use crate::ui::layout::{self, power_lead, power_row};
use crate::ui::segmented::OnPick;
use crate::ui::switch::{self, OnToggle};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use zorel_model::agents as rules;
use zorel_model::i18n::tn;

/// One change to who sees a skill, kept so a failed one can be tried again.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum SkillChange {
    /// A Zorel skill (PATCH /api/memories/:id).
    Zorel { id: String, agents: Vec<String> },
    /// A SKILL.md file on this computer (PATCH /api/skills/files, which also turns it on for Zorel's agents).
    File { path: String, agents: Vec<String> },
}

/// What a skill row's button does for this agent: put it in, take it out, or (when it is the only one using it) edit the
/// skill, since taking the agent out would leave nobody.
enum Act {
    Use(Vec<String>),
    Stop(Vec<String>),
    Edit,
}

fn act_for(agent: &str, ids: &[String], team: &[Agent], scope: Option<&str>) -> Act {
    if !rules::sees(ids, agent) {
        return Act::Use(rules::with_agent(ids, agent, team));
    }
    match rules::without_agent(ids, agent, team, scope) {
        Some(rest) => Act::Stop(rest),
        None => Act::Edit,
    }
}

/// A notice's title and its words, as a row of the list.
fn notice(title: String, body: String, p: &theme::tokens::Palette) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X1))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .child(div().font_weight(FontWeight::MEDIUM).child(title))
        .child(div().type_size(TypeScale::Small).text_color(p.text_muted).child(body))
        .into_any_element()
}

/// A skill's row: its title with who uses it, its first line (and the note about being the only user), the action.
fn skill_row(
    id: &str,
    title: String,
    hint: String,
    badge: AnyElement,
    note: Option<String>,
    action: AnyElement,
    p: &theme::tokens::Palette,
) -> AnyElement {
    div()
        .id(SharedString::from(format!("skill-row-{id}")))
        .test_support()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .px(px(space::X3))
        .py(px(space::X2_5))
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .gap(px(space::X0_5))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .min_w_0()
                        .child(div().font_weight(FontWeight::MEDIUM).truncate().child(title))
                        .child(badge),
                )
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .truncate()
                        .child(hint),
                )
                .when_some(note, |d, note| {
                    d.child(div().type_size(TypeScale::Small).text_color(p.text_dim).child(note))
                }),
        )
        .child(div().flex_none().child(action))
        .into_any_element()
}

/// A group of rows as a card (the settings' list), as the element the tab's sections are made of.
fn group(title: String, rows: Vec<AnyElement>, inset: f32, p: &theme::tokens::Palette) -> AnyElement {
    list(title, rows, inset, p).into_any_element()
}

fn first_line(text: &str) -> String {
    text.lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or_default()
        .to_string()
}

impl AgentPage {
    pub(super) fn memory(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let overview = self.overview(a, window, cx);
        let places = self.places(a, window, cx);
        let skills = self.skills_tab(a, window, cx);
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(layout::section_note(
                p,
                t!("agent.mem.title").into_owned(),
                t!("agent.mem.cardNote", name = a.name.clone()).into_owned(),
                None,
                overview,
            ))
            .child(layout::section_note(
                p,
                t!("agent.mem.whereTitle").into_owned(),
                t!("agent.mem.whereNote").into_owned(),
                None,
                places,
            ))
            .child(skills)
            .into_any_element()
    }

    /// The memory card: whether the agent learns from its chats (applied at once; a chat learns only when every agent in
    /// it does, so a teammate that doesn't learn is named), its own work notes (a link to them in Memory) and its access
    /// to Pages.
    fn overview(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let learns = a.memory != AgentMemory::Read;
        let (store, id) = (self.store.clone(), a.id.clone());
        let toggle: OnToggle = Rc::new(move |on, _, cx| {
            // "ask" keeps what it learns at once (with Undo in the chat); "read" uses what is kept and keeps nothing.
            let mode = if on { "ask" } else { "read" };
            let path = format!("/api/agents/{id}");
            store.update(cx, |s, cx| {
                s.write(Method::Patch, path, json!({ "memory": mode }), cx).detach()
            });
        });
        let control = switch::bare(
            SharedString::from("agent-learns"),
            t!("agent.mem.learns").into_owned(),
            learns,
            toggle,
            window,
            cx,
        );
        let hint = if learns {
            t!("agent.mem.learnsUndo").into_owned()
        } else {
            t!("agent.mem.readHint").into_owned()
        };
        let (blocker, notes) = {
            let s = self.store.read(cx);
            let scope = format!("agent:{}", a.id);
            let notes = s
                .memories
                .iter()
                .filter(|m| {
                    m.scope == scope && matches!(m.kind, MemoryKind::Fact) && matches!(m.state, MemoryState::Active)
                })
                .count();
            (
                rules::not_learning(&a.id, &s.agents, &s.chats.chats).map(|other| other.name.clone()),
                notes,
            )
        };
        let lead =
            |glyph: IconName| power_lead(icon(glyph, icon::MD).text_color(p.text_secondary).into_any_element(), p);
        let mut rows = vec![power_row(
            lead(IconName::Brain),
            t!("agent.mem.learns").into_owned(),
            hint,
            control,
            false,
            p,
        )];
        if let (true, Some(other)) = (learns, blocker) {
            rows.push(notice(
                t!("agent.mem.sharedTitle").into_owned(),
                t!("agent.mem.sharedRead", other = other, name = a.name.clone()).into_owned(),
                p,
            ));
        }
        let own = format!("agent:{}", a.id);
        let open_notes = Button::new(
            SharedString::from(format!("agent-place-{own}")),
            t!("agent.mem.notesLink").into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(cx.listener(move |_, _, _, cx| {
            cx.emit(AgentPageEvent::Navigate(Route::Memory {
                owner: Some(own.clone()),
                pages: false,
            }));
        }));
        rows.push(power_row(
            lead(IconName::FileText),
            t!("agent.mem.notes", name = a.name.clone()).into_owned(),
            t!("agent.mem.notesHint", name = a.name.clone()).into_owned(),
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .child(
                    div()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(tn("agent.mem.notesCount", notes as i64)),
                )
                .child(open_notes)
                .into_any_element(),
            false,
            p,
        ));
        rows.push(power_row(
            lead(IconName::FileText),
            t!("agent.know.title").into_owned(),
            self.knowledge_hint(a),
            self.knowledge_control(a, cx),
            false,
            p,
        ));
        power_card(rows, p).into_any_element()
    }

    /// What Pages access means at the level the agent has now.
    fn knowledge_hint(&self, a: &Agent) -> String {
        match a.knowledge {
            AgentKnowledge::None => t!("agent.know.noneHint"),
            AgentKnowledge::Read => t!("agent.know.readHint"),
            AgentKnowledge::Write => t!("agent.know.writeHint"),
        }
        .into_owned()
    }

    /// The Pages access control: none, reads, reads and writes (written at once).
    fn knowledge_control(&self, a: &Agent, _cx: &mut Context<Self>) -> AnyElement {
        let at = match a.knowledge {
            AgentKnowledge::None => 0,
            AgentKnowledge::Read => 1,
            AgentKnowledge::Write => 2,
        };
        let (store, id) = (self.store.clone(), a.id.clone());
        let pick: OnPick = Rc::new(move |i, _, cx| {
            let value = ["none", "read", "write"][i];
            let path = format!("/api/agents/{id}");
            store.update(cx, |s, cx| {
                s.write(Method::Patch, path, json!({ "knowledge": value }), cx).detach()
            });
        });
        Segmented::new(
            "agent-knowledge",
            t!("agent.know.label").into_owned(),
            vec![
                t!("agent.know.none").into_owned().into(),
                t!("agent.know.read").into_owned().into(),
                t!("agent.know.write").into_owned().into(),
            ],
            at,
            pick,
        )
        .into_any_element()
    }

    /// Where what the agent keeps goes: about you and its project, each with its count of facts. A row opens that
    /// owner's tab in Memory.
    fn places(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let places: Vec<(String, String, String, IconName, usize)> = {
            let s = self.store.read(cx);
            let count = |scope: &str| {
                s.memories
                    .iter()
                    .filter(|m| {
                        m.scope == scope && matches!(m.kind, MemoryKind::Fact) && matches!(m.state, MemoryState::Active)
                    })
                    .count()
            };
            let mut places = vec![(
                "user".to_string(),
                t!("memory.aboutYou").into_owned(),
                t!("agent.mem.seenByAll").into_owned(),
                IconName::User,
            )];
            if let Some(project) = s.projects.iter().find(|x| Some(&x.id) == a.project_id.as_ref()) {
                places.push((
                    format!("project:{}", project.id),
                    project.name.clone(),
                    t!("agent.mem.seenByProject", name = project.name.clone()).into_owned(),
                    IconName::Folder,
                ));
            }
            places
                .into_iter()
                .map(|(scope, title, hint, glyph)| {
                    let n = count(&scope);
                    (scope, title, hint, glyph, n)
                })
                .collect()
        };
        let rows: Vec<AnyElement> = places
            .into_iter()
            .map(|(scope, title, hint, glyph, n)| {
                let go = scope.clone();
                let control = div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .child(tn("agent.mem.notesCount", n as i64)),
                    )
                    .child(icon(IconName::ChevronRight, icon::SM).text_color(p.text_muted))
                    .into_any_element();
                div()
                    .id(SharedString::from(format!("agent-place-{scope}")))
                    .test_support()
                    .cursor_pointer()
                    .hover(|d| d.bg(p.bg_control))
                    .child(power_row(
                        power_lead(icon(glyph, icon::MD).text_color(p.text_secondary).into_any_element(), p),
                        title,
                        hint,
                        control,
                        false,
                        p,
                    ))
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(AgentPageEvent::Navigate(Route::Memory {
                            owner: Some(go.clone()),
                            pages: false,
                        }));
                    }))
                    .into_any_element()
            })
            .collect();
        power_card(rows, p).into_any_element()
    }

    /// The skills the agent uses: its own (Remove), the shared ones and the skills on this computer (each Use it, Stop
    /// using, or Edit when it is the only one using it). The agent's teammates are read from the store as it is now.
    fn skills_tab(&mut self, a: &Agent, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let own_scope = format!("agent:{}", a.id);
        let (team, own, shared) = {
            let s = self.store.read(cx);
            let project_scope = a.project_id.as_ref().map(|id| format!("project:{id}"));
            let skills: Vec<Memory> = s
                .memories
                .iter()
                .filter(|m| matches!(m.kind, MemoryKind::Skill) && matches!(m.state, MemoryState::Active))
                .cloned()
                .collect();
            let own: Vec<Memory> = skills.iter().filter(|m| m.scope == own_scope).cloned().collect();
            let shared: Vec<Memory> = skills
                .iter()
                .filter(|m| m.scope == "user" || Some(&m.scope) == project_scope.as_ref())
                .cloned()
                .collect();
            (s.agents.clone(), own, shared)
        };
        let files: Option<Vec<FileSkill>> = match &self.files {
            Remote::Ready(list) => Some(list.iter().filter(|f| f.enabled).cloned().collect()),
            _ => None,
        };
        // "3 of 5 in use": its own skills always are; a shared or file skill is when this agent sees it.
        let seen = |ids: &[String]| usize::from(rules::sees(ids, &a.id));
        let file_list = files.as_deref().unwrap_or_default();
        let total = own.len() + shared.len() + file_list.len();
        let in_use = own.len()
            + shared.iter().map(|m| seen(&m.agents)).sum::<usize>()
            + file_list.iter().map(|f| seen(&f.agents)).sum::<usize>();
        let mut sections: Vec<AnyElement> = Vec::new();
        if let Some(change) = self.skill_change.clone() {
            sections.push(notice(
                t!("agent.skillsTab.errorTitle").into_owned(),
                t!("agent.skillsTab.errorBody").into_owned(),
                p,
            ));
            sections.push(
                div()
                    .px(px(space::X3))
                    .child(
                        Button::new("agent-skill-retry", t!("common.retry").into_owned())
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .on_click(cx.listener(move |this, _, _, cx| this.change_skill(change.clone(), cx))),
                    )
                    .into_any_element(),
            );
        }
        if !own.is_empty() {
            let mut rows = Vec::new();
            for m in &own {
                let (store, id) = (self.store.clone(), m.id.clone());
                rows.push(skill_row(
                    &m.id,
                    m.title.clone(),
                    first_line(&m.text),
                    div().into_any_element(),
                    None,
                    Button::new(
                        SharedString::from(format!("agent-skill-remove-{}", m.id)),
                        t!("agent.skillsTab.remove").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        let (path, body) = (format!("/api/memories/{id}"), json!({ "state": "forgotten" }));
                        store.update(cx, |s, cx| s.write(Method::Patch, path, body, cx).detach());
                    })
                    .into_any_element(),
                    p,
                ));
            }
            sections.push(group(
                t!("agent.skillsTab.own", name = a.name.clone()).into_owned(),
                rows,
                space::X3,
                p,
            ));
        }
        if !shared.is_empty() {
            let mut rows = Vec::new();
            for m in &shared {
                let act = act_for(&a.id, &m.agents, &team, Some(m.scope.as_str()));
                let badge = used_by::badge(
                    SharedString::from(format!("skill-used-{}", m.id)),
                    &m.agents,
                    &self.store,
                    window,
                    cx,
                );
                let (button, note) = self.skill_button(a, &m.id, act, true, cx);
                rows.push(skill_row(
                    &m.id,
                    m.title.clone(),
                    first_line(&m.text),
                    badge,
                    note,
                    button,
                    p,
                ));
            }
            sections.push(group(t!("agent.skillsTab.shared").into_owned(), rows, space::X3, p));
        }
        let failed = matches!(self.files, Remote::Failed);
        match (&files, failed) {
            (Some(list), _) if !list.is_empty() => {
                let mut rows = Vec::new();
                for f in list {
                    let scope: Option<&str> = None;
                    let act = act_for(&a.id, &f.agents, &team, scope);
                    let badge = used_by::badge(
                        SharedString::from(format!("file-used-{}", f.path)),
                        &f.agents,
                        &self.store,
                        window,
                        cx,
                    );
                    let (button, note) = self.skill_button(a, &f.path, act, false, cx);
                    rows.push(skill_row(
                        &f.path,
                        f.name.clone(),
                        f.description.clone(),
                        badge,
                        note,
                        button,
                        p,
                    ));
                }
                sections.push(group(t!("agent.skillsTab.machine").into_owned(), rows, space::X3, p));
            }
            (None, true) => {
                let view = cx.entity();
                sections.push(
                    layout::retry_row(
                        p,
                        "agent-files-retry",
                        t!("common.loadFailed").into_owned(),
                        move |_, _, cx| {
                            view.update(cx, |this, cx| this.load_files(cx));
                        },
                    )
                    .into_any_element(),
                );
            }
            (None, false) => sections.push(crate::ui::skeleton::rows("agent-skills-sk", 2, window, cx)),
            _ => {}
        }
        let nothing = own.is_empty() && shared.is_empty() && files.as_ref().is_some_and(Vec::is_empty);
        // The Zorel skills are the memories: a read that failed says so, with Try again, instead of "no skills yet" (8.5).
        if self.store.read(cx).memories_failed {
            let store = self.store.clone();
            sections.push(
                div()
                    .px(px(space::X3))
                    .child(layout::retry_row(
                        p,
                        "agent-skills-retry",
                        t!("common.loadFailed").into_owned(),
                        move |_, _, cx| store.update(cx, |s, cx| s.reload_memories(cx)),
                    ))
                    .into_any_element(),
            );
        } else if nothing {
            sections.push(group(
                String::new(),
                vec![row(
                    t!("agent.skillsTab.empty", name = a.name.clone()).into_owned(),
                    t!("agent.skillsTab.emptyHint", name = a.name.clone()).into_owned(),
                    Button::new("agent-skills-open", t!("agent.skillsTab.openKnowledge").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(cx.listener(|_, _, _, cx| {
                            cx.emit(AgentPageEvent::Navigate(Route::Settings {
                                section: Section::Skills,
                                provider: None,
                                skill: None,
                            }));
                        }))
                        .into_any_element(),
                    p,
                )],
                space::X3,
                p,
            ));
        }
        if !shared.is_empty() || files.as_ref().is_some_and(|l| !l.is_empty()) {
            sections.push(note(
                t!("agent.skillsTab.limitsNote", name = a.name.clone()).into_owned(),
                p,
            ));
        }
        sections.push(notice(
            t!("agent.skillsTab.nativeTitle").into_owned(),
            t!("agent.skillsTab.nativeBody").into_owned(),
            p,
        ));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .px(px(space::X1))
                    .child(
                        div()
                            .flex()
                            .items_baseline()
                            .gap(px(space::X2))
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(p.text_secondary)
                                    .child(t!("agent.skillsTab.title").into_owned()),
                            )
                            .child(
                                div()
                                    .type_size(TypeScale::Small)
                                    .text_color(p.text_muted)
                                    .child(t!("agent.skillsTab.inUse", n = in_use, total = total).into_owned()),
                            ),
                    )
                    .child(
                        Button::new("agent-skill-new", t!("skills.new").into_owned())
                            .icon(IconName::Plus)
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|_, _, _, cx| {
                                cx.emit(AgentPageEvent::Navigate(Route::Settings {
                                    section: Section::Skills,
                                    provider: None,
                                    skill: None,
                                }));
                            })),
                    ),
            )
            .children(sections)
            .into_any_element()
    }

    /// A shared or file skill's button for this agent, and the note under its row when it is the only user.
    fn skill_button(
        &mut self,
        a: &Agent,
        id: &str,
        act: Act,
        zorel: bool,
        cx: &mut Context<Self>,
    ) -> (AnyElement, Option<String>) {
        let key = if zorel { "agent-skill" } else { "agent-file" };
        let kind = match &act {
            Act::Use(_) => "use",
            Act::Stop(_) => "stop",
            Act::Edit => "edit",
        };
        let (label, change, note) = match act {
            Act::Use(agents) => (
                t!("agent.skillsTab.use").into_owned(),
                Some(self.change_for(zorel, id, agents)),
                None,
            ),
            Act::Stop(agents) => (
                t!("agent.skillsTab.stop").into_owned(),
                Some(self.change_for(zorel, id, agents)),
                None,
            ),
            Act::Edit => (
                t!("agent.skillsTab.edit").into_owned(),
                None,
                Some(t!("agent.skillsTab.onlyOne", name = a.name.clone()).into_owned()),
            ),
        };
        let skill = id.to_string();
        let button = Button::new(SharedString::from(format!("{key}-{kind}-{id}")), label)
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(cx.listener(move |this, _, _, cx| match &change {
                Some(change) => this.change_skill(change.clone(), cx),
                None => {
                    let landing = if zorel {
                        SkillLanding::Zorel(skill.clone())
                    } else {
                        SkillLanding::File(skill.clone())
                    };
                    cx.emit(AgentPageEvent::Navigate(Route::Settings {
                        section: Section::Skills,
                        provider: None,
                        skill: Some(landing),
                    }));
                }
            }));
        (button.into_any_element(), note)
    }

    fn change_for(&self, zorel: bool, id: &str, agents: Vec<String>) -> SkillChange {
        if zorel {
            SkillChange::Zorel {
                id: id.to_string(),
                agents,
            }
        } else {
            SkillChange::File {
                path: id.to_string(),
                agents,
            }
        }
    }

    /// Writes a skill's agents at once. A failed write keeps the list as it was and the page offers to try it again.
    pub(super) fn change_skill(&mut self, change: SkillChange, cx: &mut Context<Self>) {
        self.skill_change = None;
        match change.clone() {
            SkillChange::Zorel { id, agents } => {
                let task = self.store.update(cx, |s, cx| {
                    s.write(
                        Method::Patch,
                        format!("/api/memories/{id}"),
                        json!({ "agents": agents }),
                        cx,
                    )
                });
                cx.spawn(async move |this, cx| {
                    let saved = task.await.is_some();
                    let _ = this.update(cx, |this, cx| {
                        if !saved {
                            this.skill_change = Some(change);
                        }
                        cx.notify();
                    });
                })
                .detach();
            }
            SkillChange::File { path, agents } => {
                let http = self.store.read(cx).http.clone();
                cx.spawn(async move |this, cx| {
                    let body = json!({ "path": path, "enabled": true, "agents": agents });
                    let got =
                        runtime::spawn(
                            async move { http.patch::<_, Vec<FileSkill>>("/api/skills/files", &body).await },
                        )
                        .await;
                    let _ = this.update(cx, |this, cx| {
                        match got {
                            Ok(Ok(list)) => this.files = Remote::Ready(list),
                            _ => this.skill_change = Some(change),
                        }
                        cx.notify();
                    });
                })
                .detach();
            }
        }
        cx.notify();
    }

    /// The skills on this computer (the Memory tab's machine skills), read on each visit; a failed read says so, with Retry.
    pub(super) fn load_files(&mut self, cx: &mut Context<Self>) {
        if self.id.is_none() {
            return;
        }
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<FileSkill>>("/api/skills/files").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.files = match got {
                    Ok(Ok(list)) => Remote::Ready(list),
                    _ => Remote::Failed,
                };
                cx.notify();
            });
        })
        .detach();
    }
}
