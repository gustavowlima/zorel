// Settings › Skills (the web app's src/features/skills.tsx, the prototype's "Skills"): the procedures agents follow. On top
// the switch that lets Claude Code and Codex use their own skills ("New skill" is in the window's strip, a dialog); then
// a search over both lists, Zorel's own (the ones in use, then the archived ones, restorable) and the SKILL.md files
// already on this computer (Claude Code, Codex, other agents, plugins), each turned on or off for Zorel's agents. A row
// opens its skill in the section's place: Zorel's with its steps, Edit, its earlier versions and Archive or Restore
// (skill_edit.rs); a file's with where it comes from, its switch, who uses it (the "Used by" field, agents/used_by.rs)
// and the file itself.
use super::*;

use crate::screens::agents::used_by::{self, UsedBy};

use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use crate::{
    net::types::{
        FileSkill, FileSkillSource, MemoriesVersionsSuccessItem, Memory, MemoryKind, MemoryOrigin, MemoryState,
    },
    state::{remote::Remote, store::Method},
    ui::{
        button::{Button, Size, Variant},
        markdown,
    },
};
use gpui_kit::{
    base::input::{Textarea, TextareaState},
    component::WindowExt as _,
    component::input::{Input, InputEvent, InputState},
};

/// A list longer than this gets the search field (the prototype's short list has none).
const SEARCH_FROM: usize = 8;

/// What the section shows: the list, or one skill open.
#[derive(Default, Clone, PartialEq)]
pub(super) enum Page {
    #[default]
    List,
    Zorel(String),
    File(String),
}

#[derive(Default)]
pub struct Skills {
    /// The SKILL.md files on this computer, once read (None: not yet).
    pub(super) files: Option<Vec<FileSkill>>,
    /// The files were asked for (once, when the section first shows; Try again asks again).
    asked: bool,
    /// The files could not be read.
    files_failed: bool,
    pub(super) page: Page,
    /// The open file skill's SKILL.md, read from this computer when it opens (None: it couldn't be read).
    file_text: Option<(String, Option<Rc<Vec<markdown::Block>>>)>,
    /// The search over both lists.
    search: Option<Entity<InputState>>,
    /// The archived skills' list is open (it starts folded into one line).
    archived_open: bool,
    /// The open Zorel skill is being edited (its inputs are keyed by its id).
    pub(super) editing: bool,
    /// Why the last save of the open skill didn't go through.
    pub(super) edit_error: Option<String>,
    /// Who sees the open skill: its "Used by" field, while the page shows one.
    pub(super) used_by: Option<Entity<UsedBy>>,
    /// The open Zorel skill's earlier versions: the skill's id, and what was read.
    pub(super) versions: Option<(String, Remote<Vec<MemoriesVersionsSuccessItem>>)>,
    /// The version whose change is open.
    pub(super) open_version: Option<String>,
    /// Which edit of the open skill this is: each starts over from the skill's words.
    pub(super) edit_round: u32,
    /// The title and steps inputs of the edit on screen (made as the form draws).
    pub(super) edit_inputs: Option<(Entity<InputState>, Entity<TextareaState>)>,
}

fn source_of(f: &FileSkill) -> String {
    match f.source {
        FileSkillSource::Claude => t!("skills.source.claude"),
        FileSkillSource::Codex => t!("skills.source.codex"),
        FileSkillSource::Agents => t!("skills.source.agents"),
        FileSkillSource::Plugin => t!("skills.source.plugin"),
    }
    .into_owned()
}

pub(super) fn title_of(m: &Memory) -> String {
    if m.title.is_empty() {
        m.text.lines().next().unwrap_or_default().to_string()
    } else {
        m.title.clone()
    }
}

impl Settings {
    fn load_file_skills(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<FileSkill>>("/api/skills/files").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(f)) => {
                        this.skills.files = Some(f);
                        this.skills.files_failed = false;
                    }
                    _ => this.skills.files_failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Opens a skill in the section's place. What the page reads (a file's SKILL.md, a Zorel skill's versions, who sees
    /// it) is read here, not while the page draws; what was being edited or changed is dropped.
    pub(super) fn open_skill(&mut self, page: Page, cx: &mut Context<Self>) {
        self.skills.editing = false;
        self.skills.edit_error = None;
        self.skills.open_version = None;
        self.skills.used_by = None;
        self.skills.versions = None;
        match &page {
            Page::Zorel(id) => {
                let agents = self
                    .store
                    .read(cx)
                    .memories
                    .iter()
                    .find(|m| m.id == *id)
                    .map(|m| m.agents.clone())
                    .unwrap_or_default();
                self.skills.used_by = Some(self.used_by_of(agents, cx));
                self.load_versions(id.clone(), cx);
            }
            Page::File(path) => {
                let agents = self
                    .skills
                    .files
                    .as_ref()
                    .and_then(|l| l.iter().find(|f| f.path == *path))
                    .map(|f| f.agents.clone())
                    .unwrap_or_default();
                self.skills.used_by = Some(self.used_by_of(agents, cx));
                let text = std::fs::read_to_string(path)
                    .ok()
                    .map(|t| Rc::new(markdown::parse(strip_front_matter(&t))));
                self.skills.file_text = Some((path.clone(), text));
            }
            Page::List => {}
        }
        self.skills.page = page;
        self.scroll.set_offset(point(px(0.), px(0.)));
        cx.notify();
    }

    /// Archives a Zorel skill (Forgotten: it goes under Archived) or restores it (Active), at once here, then on the engine.
    pub(super) fn set_skill(&mut self, id: String, state: MemoryState, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| {
            match state {
                MemoryState::Active => {
                    if let Some(m) = s.memories.iter_mut().find(|m| m.id == id) {
                        m.state = MemoryState::Active;
                    }
                }
                _ => {
                    if let Some(m) = s.memories.iter_mut().find(|m| m.id == id) {
                        m.state = MemoryState::Forgotten;
                    }
                }
            }
            cx.notify();
            let body = json!({ "state": state.to_string() });
            s.write(Method::Patch, format!("/api/memories/{id}"), body, cx).detach()
        });
        self.open_skill(Page::List, cx);
    }

    /// The "Used by" field of a skill, starting from the agents it has (none: everyone).
    pub(super) fn used_by_of(&self, agents: Vec<String>, cx: &mut Context<Self>) -> Entity<UsedBy> {
        let store = self.store.clone();
        cx.new(|cx| UsedBy::new(store, agents, cx))
    }

    /// Saves a file skill's agents (PATCH /api/skills/files), which also turns the skill on for Zorel's agents.
    fn save_file_agents(&mut self, path: String, agents: Vec<String>, cx: &mut Context<Self>) {
        self.skills.edit_error = None;
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let body = json!({ "path": path, "enabled": true, "agents": agents });
            let got =
                runtime::spawn(async move { http.patch::<_, Vec<FileSkill>>("/api/skills/files", &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(list)) => {
                        let now = list
                            .iter()
                            .find(|f| f.path == path)
                            .map(|f| f.agents.clone())
                            .unwrap_or_default();
                        this.skills.used_by = Some(this.used_by_of(now, cx));
                        this.skills.files = Some(list);
                    }
                    _ => this.skills.edit_error = Some(t!("knowledge.saveFailed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn pick_file_skill(&mut self, path: String, enabled: bool, cx: &mut Context<Self>) {
        if let Some(f) = self
            .skills
            .files
            .as_mut()
            .and_then(|l| l.iter_mut().find(|f| f.path == path))
        {
            f.enabled = enabled;
        }
        cx.notify();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                http.patch::<_, Vec<FileSkill>>("/api/skills/files", &json!({ "path": path, "enabled": enabled }))
                    .await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(f)) = got {
                    this.skills.files = Some(f);
                } else {
                    this.load_file_skills(cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn scope_label(&self, scope: &str, cx: &App) -> String {
        let store = self.store.read(cx);
        match scope.split_once(':') {
            Some(("project", id)) => store
                .projects
                .iter()
                .find(|p| p.id == id)
                .map_or(id.to_string(), |p| p.name.clone()),
            Some(("agent", id)) => store.agent_name(Some(id)),
            _ => t!("agents.global").into_owned(),
        }
    }

    pub(super) fn skills_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if !self.skills.asked {
            self.skills.asked = true;
            self.load_file_skills(cx);
        }
        if self.skills.search.is_none() {
            let search = cx.new(|cx| InputState::new(window, cx).placeholder(t!("common.search").into_owned()));
            cx.subscribe(&search, |_, _, event: &InputEvent, cx| {
                if matches!(event, InputEvent::Change) {
                    cx.notify();
                }
            })
            .detach();
            self.skills.search = Some(search);
        }
        match self.skills.page.clone() {
            Page::List => self.skills_list(window, cx),
            Page::Zorel(id) => self.zorel_skill(&id, window, cx),
            Page::File(path) => self.file_skill(&path, window, cx),
        }
    }

    /// Back to the list, left-aligned with the page's words.
    pub(super) fn back_to_skills(&self, cx: &mut Context<Self>) -> Div {
        div().flex().ml(px(-space::X2_5)).child(
            Button::new("skills-back", t!("settings.skills").into_owned())
                .icon(IconName::ChevronLeft)
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.open_skill(Page::List, cx))),
        )
    }

    /// One Zorel skill in the list: its title, where it came from and its scope, and who sees it when not everyone.
    fn zorel_row(
        &self,
        m: &Memory,
        p: &theme::tokens::Palette,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let open = m.id.clone();
        let origin = match m.origin {
            MemoryOrigin::Auto => t!("skills.fromChat").into_owned(),
            _ => t!("skills.added").into_owned(),
        };
        let hint = format!("{origin} · {}", self.scope_label(&m.scope, cx));
        div()
            .id(SharedString::from(format!("skill-{}", m.id)))
            .flex()
            .items_center()
            .gap(px(space::X3))
            .py(px(space::X2_5))
            .px(px(space::X3))
            .rounded(px(theme::tokens::RADIUS_ITEM))
            .cursor_pointer()
            .hover(|d| d.bg(p.bg_control))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(div().font_weight(FontWeight::MEDIUM).truncate().child(title_of(m)))
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .truncate()
                            .child(hint),
                    ),
            )
            .child(used_by::badge(
                SharedString::from(format!("skill-used-{}", m.id)),
                &m.agents,
                &self.store,
                window,
                cx,
            ))
            .child(icon(IconName::ChevronRight, icon::SM).text_color(p.text_muted))
            .on_click(cx.listener(move |this, _, _, cx| this.open_skill(Page::Zorel(open.clone()), cx)))
            .test_support()
            .into_any_element()
    }

    /// One file skill in the list: where it comes from, its switch, and who uses it while it's on.
    fn file_row(
        &self,
        f: &FileSkill,
        p: &theme::tokens::Palette,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let source = source_of(f);
        let (path, open, view) = (f.path.clone(), f.path.clone(), cx.entity().downgrade());
        let usage = f.enabled.then(|| {
            used_by::badge(
                SharedString::from(format!("file-used-{}", f.path)),
                f.agents.as_slice(),
                &self.store,
                window,
                cx,
            )
        });
        div()
            .id(SharedString::from(format!("file-skill-row-{}", f.path)))
            .flex()
            .items_center()
            .gap(px(space::X3))
            .py(px(space::X2_5))
            .px(px(space::X3))
            .rounded(px(theme::tokens::RADIUS_ITEM))
            .cursor_pointer()
            .hover(|d| d.bg(p.bg_control))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .child(div().font_weight(FontWeight::MEDIUM).child(f.name.clone()))
                    .child(
                        div()
                            .truncate()
                            .type_size(TypeScale::Small)
                            .text_color(p.text_muted)
                            .child(if f.description.is_empty() {
                                source.clone()
                            } else {
                                f.description.clone()
                            }),
                    ),
            )
            .children(usage)
            .child(
                div()
                    .flex_none()
                    .px(px(space::X2))
                    .h(px(space::X5))
                    .flex()
                    .items_center()
                    .rounded_full()
                    .border_1()
                    .border_color(p.border)
                    .type_size(TypeScale::Label)
                    .text_color(p.text_secondary)
                    .child(source.clone()),
            )
            .child(bare(
                SharedString::from(format!("file-skill-{}", f.path)),
                f.name.clone(),
                f.enabled,
                Rc::new(move |on, _, cx| {
                    let path = path.clone();
                    let _ = view.update(cx, |this, cx| this.pick_file_skill(path, on, cx));
                }),
                window,
                cx,
            ))
            .on_click(cx.listener(move |this, _, _, cx| this.open_skill(Page::File(open.clone()), cx)))
            .test_support()
            .into_any_element()
    }

    /// The list: the native switch, the search, then Zorel's skills in use, the skills on this computer and the archived
    /// ones. A list that hasn't answered yet shows a skeleton; one that couldn't be read says so with Try again.
    pub(super) fn skills_list(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let query = self
            .skills
            .search
            .as_ref()
            .map(|s| s.read(cx).value().trim().to_lowercase())
            .unwrap_or_default();
        let memories: Vec<Memory> = self
            .store
            .read(cx)
            .memories
            .iter()
            .filter(|m| matches!(m.kind, MemoryKind::Skill))
            .cloned()
            .collect();
        let matches =
            |m: &Memory| query.is_empty() || format!("{} {}", title_of(m), m.text).to_lowercase().contains(&query);
        // Pending ones aren't listed: what agents learn is kept at once (the engine adopts the old proposals).
        let active: Vec<Memory> = memories
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Active) && matches(m))
            .cloned()
            .collect();
        let archived: Vec<Memory> = memories
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Forgotten) && matches(m))
            .cloned()
            .collect();
        let loaded = self.skills.files.is_some();
        let files: Vec<FileSkill> = self
            .skills
            .files
            .iter()
            .flatten()
            .filter(|f| {
                query.is_empty()
                    || format!("{} {} {}", f.name, f.description, f.plugin.clone().unwrap_or_default())
                        .to_lowercase()
                        .contains(&query)
            })
            .cloned()
            .collect();
        let zorel_rows: Vec<AnyElement> = active.iter().map(|m| self.zorel_row(m, p, window, cx)).collect();
        let archived_rows: Vec<AnyElement> = archived.iter().map(|m| self.zorel_row(m, p, window, cx)).collect();
        let file_rows: Vec<AnyElement> = files.iter().map(|f| self.file_row(f, p, window, cx)).collect();
        let files_failed = self.skills.files_failed;
        let retry = files_failed.then(|| {
            let view = cx.entity().downgrade();
            crate::ui::layout::retry_row(
                p,
                "skills-files-retry",
                t!("common.loadFailed").into_owned(),
                move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.load_file_skills(cx));
                },
            )
            .into_any_element()
        });
        let none_found =
            !query.is_empty() && zorel_rows.is_empty() && archived_rows.is_empty() && file_rows.is_empty() && loaded;
        let search = self.skills.search.clone().expect("made when the section shows");
        let total = zorel_rows.len() + archived_rows.len() + file_rows.len();
        let zorel_count = zorel_rows.len();
        let archived_count = archived_rows.len();
        let used = files.iter().filter(|f| f.enabled).count();
        let file_note = if used == 0 {
            t!("skills.offCount", n = files.len()).into_owned()
        } else {
            t!("skills.usedOff", used = used, off = files.len() - used).into_owned()
        };
        // "New skill" belongs to the Zorel group's heading (the prototype), not to the window's strip.
        let new_skill = {
            let view = cx.entity().downgrade();
            Button::new("skills-new", t!("skills.new").into_owned())
                .icon(IconName::Plus)
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(move |_, window, cx| {
                    if let Some(settings) = view.upgrade() {
                        Settings::new_skill_dialog(&settings, window, cx)
                    }
                })
                .into_any_element()
        };
        // The archived ones: one line saying how many, with Show; open, the list follows.
        let open = self.skills.archived_open;
        let archived_block = {
            let view = cx.entity().downgrade();
            let fold = div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X3))
                .py(px(space::X2_5))
                .child(icon(IconName::Archive, icon::MD).text_color(p.text_muted))
                .child(
                    div()
                        .flex_1()
                        .type_size(TypeScale::Small)
                        .text_color(p.text_muted)
                        .child(
                            div()
                                .flex()
                                .gap(px(space::X1_5))
                                .child(
                                    div()
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .text_color(p.text_secondary)
                                        .child(t!("skills.archivedCount", n = archived_count).into_owned()),
                                )
                                .child(t!("skills.archivedHint").into_owned()),
                        ),
                )
                .child(
                    Button::new(
                        "skills-archived-toggle",
                        if open { t!("skills.hide") } else { t!("skills.show") }.into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| {
                            this.skills.archived_open = !this.skills.archived_open;
                            cx.notify();
                        });
                    }),
                )
                .into_any_element();
            let mut rows = vec![fold];
            if open {
                rows.extend(archived_rows);
            }
            card(rows, space::X3, p)
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            // On top: whether Claude Code and Codex use their own skills ("New skill" sits in the window's strip).
            .child(group(
                String::new(),
                vec![row(
                    t!("skills.native").into_owned(),
                    t!("skills.nativeHint").into_owned(),
                    self.native_skills_switch(window, cx),
                    p,
                )],
                p,
            ))
            .when(total > SEARCH_FROM || !query.is_empty(), |d| {
                d.child(crate::ui::field::search(Input::new(&search).appearance(false), p))
            })
            .when(none_found, |d| d.child(note(t!("skills.noMatch").into_owned(), p)))
            .when(!loaded && !files_failed, |d| {
                d.child(crate::ui::skeleton::rows("skills-sk", 3, window, cx))
            })
            .child(crate::ui::layout::section_note(
                p,
                t!("skills.zorelHead").into_owned(),
                t!("skills.inUseCount", n = zorel_count).into_owned(),
                Some(new_skill),
                card(
                    if zorel_rows.is_empty() {
                        vec![note(t!("skills.noneYetHint").into_owned(), p)]
                    } else {
                        zorel_rows
                    },
                    space::X3,
                    p,
                ),
            ))
            .children(retry)
            .when(!file_rows.is_empty(), |d| {
                d.child(crate::ui::layout::section_note(
                    p,
                    t!("skills.onComputer").into_owned(),
                    file_note,
                    None,
                    card(file_rows, space::X3, p),
                ))
            })
            .when(!archived_count.eq(&0), |d| d.child(archived_block))
            .into_any_element()
    }

    fn native_skills_switch(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let native = self.prefs.as_ref().is_some_and(|p| p.native_skills);
        let view = cx.entity().downgrade();
        bare(
            "native-skills",
            t!("skills.native").into_owned(),
            native,
            Rc::new(move |on, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    this.put_pref("native-skills", json!({ "enabled": on }), cx)
                });
            }),
            window,
            cx,
        )
    }

    /// A skill on this computer: where it comes from and its file, whether Zorel's agents use it and who among them,
    /// and the file itself (read when it opened, so edits show after reopening).
    fn file_skill(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(f) = self
            .skills
            .files
            .as_ref()
            .and_then(|l| l.iter().find(|f| f.path == path))
            .cloned()
        else {
            return self.skills_list(window, cx);
        };
        let text = match &self.skills.file_text {
            Some((at, text)) if at == path => text.clone(),
            _ => None,
        };
        let (toggle, view) = (f.path.clone(), cx.entity().downgrade());
        let use_here = bare(
            SharedString::from(format!("file-skill-page-{}", f.path)),
            t!("skills.useHere").into_owned(),
            f.enabled,
            Rc::new(move |on, _, cx| {
                let path = toggle.clone();
                let _ = view.update(cx, |this, cx| this.pick_file_skill(path, on, cx));
            }),
            window,
            cx,
        );
        let field = self.skills.used_by.clone();
        let used = f
            .enabled
            .then(|| field.clone().map(IntoElement::into_any_element))
            .flatten();
        let changed = field.as_ref().is_some_and(|u| u.read(cx).changed());
        let ready = field.as_ref().is_none_or(|u| u.read(cx).valid(cx));
        let save = (f.enabled && changed).then(|| {
            let (path, view) = (f.path.clone(), cx.entity().downgrade());
            Button::new("file-skill-agents-save", t!("common.save").into_owned())
                .variant(Variant::Primary)
                .size(Size::Sm)
                .disabled(!ready)
                .on_click(move |_, _, cx| {
                    let path = path.clone();
                    let _ = view.update(cx, |this, cx| {
                        let agents = this
                            .skills
                            .used_by
                            .as_ref()
                            .map(|u| u.read(cx).value())
                            .unwrap_or_default();
                        this.save_file_agents(path, agents, cx);
                    });
                })
                .into_any_element()
        });
        let body = match text {
            Some(blocks) => {
                markdown::render(&format!("file-skill-text-{}", f.path), &blocks, window).into_any_element()
            }
            None => div()
                .type_size(TypeScale::Body)
                .text_color(p.text_muted)
                .child(t!("common.loadFailed").into_owned())
                .into_any_element(),
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .child(self.back_to_skills(cx))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X1_5))
                    .child(
                        div()
                            .type_size(TypeScale::Small)
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(p.text_muted)
                            .child(source_of(&f)),
                    )
                    .child(div().type_step(TypeScale::Lead).child(f.name.clone()))
                    .child(
                        div()
                            .type_size(TypeScale::Body)
                            .font_family(crate::ui::code::MONO)
                            .text_color(p.text_muted)
                            .child(f.path.clone()),
                    ),
            )
            .when(!f.description.is_empty(), |d| {
                d.child(div().text_color(p.text_secondary).child(f.description.clone()))
            })
            .child(group(
                String::new(),
                vec![row(
                    t!("skills.useHere").into_owned(),
                    t!("skills.useHereHint").into_owned(),
                    use_here,
                    p,
                )],
                p,
            ))
            .children(used)
            .children(save)
            .when_some(self.skills.edit_error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .child(
                div()
                    .p(px(crate::ui::layout::CONTENT_PAD))
                    .rounded(px(theme::tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .bg(p.bg_surface)
                    .child(body),
            )
            .into_any_element()
    }
}

impl Settings {
    /// "New skill" (the window's strip, on Skills): a dialog with where it applies, its title and its steps.
    pub fn new_skill_dialog(settings: &Entity<Settings>, window: &mut Window, cx: &mut App) {
        let store = settings.read(cx).store.clone();
        let title = cx.new(|cx| InputState::new(window, cx).placeholder(t!("knowledge.titleField").into_owned()));
        let steps = cx.new(|cx| {
            let mut t = TextareaState::new(window, cx).placeholder(t!("knowledge.steps").into_owned());
            t.set_auto_grow(8, 16, cx);
            t
        });
        let scope = Rc::new(std::cell::RefCell::new("user".to_string()));
        let options: Vec<SelectOption> = {
            let s = store.read(cx);
            std::iter::once(SelectOption {
                id: "user".into(),
                label: t!("scope.user").into_owned().into(),
                mark: select::Mark::None,
                ..Default::default()
            })
            .chain(s.projects.iter().map(|pr| SelectOption {
                id: format!("project:{}", pr.id),
                label: t!("scope.project", name = pr.name).into_owned().into(),
                mark: select::Mark::None,
                ..Default::default()
            }))
            .chain(
                s.agents
                    .iter()
                    .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
                    .map(|a| SelectOption {
                        id: format!("agent:{}", a.id),
                        label: t!("scope.agent", name = a.name).into_owned().into(),
                        mark: select::Mark::None,
                        ..Default::default()
                    }),
            )
            .collect()
        };
        let used = cx.new(|cx| UsedBy::new(store.clone(), Vec::new(), cx));
        let focus = std::cell::Cell::new(true);
        window.open_dialog(cx, move |dialog, window, cx| {
            if focus.replace(false) {
                title.focus_handle(cx).focus(window, cx);
            }
            let p = theme::palette(window);
            let picked = scope.clone();
            let for_agents = !scope.borrow().starts_with("agent:");
            let pick = Select::new(
                "skill-new-scope",
                t!("knowledge.scope").into_owned(),
                options.clone(),
                scope.borrow().clone(),
                Rc::new(move |v, window, _| {
                    *picked.borrow_mut() = v.to_string();
                    window.refresh();
                }),
            )
            .pill();
            let body = div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(crate::ui::drawer::field(
                    t!("knowledge.scope").into_owned(),
                    None,
                    div().w_full().child(pick).into_any_element(),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    t!("knowledge.titleField").into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&title).appearance(false), p).into_any_element(),
                    window,
                ))
                .child(crate::ui::drawer::field(
                    t!("knowledge.steps").into_owned(),
                    None,
                    crate::ui::field::area(Textarea::new(&steps), p).into_any_element(),
                    window,
                ))
                .when(for_agents, |d| d.child(used.clone()));
            let ready = !title.read(cx).value().trim().is_empty()
                && !steps.read(cx).value().trim().is_empty()
                && used.read(cx).valid(cx);
            let (t2, s2, scope2, store2, used2) = (title.clone(), steps.clone(), scope.clone(), store.clone(), used.clone());
            crate::ui::dialog::sheet(
                dialog,
                window,
                crate::ui::dialog::Width::Lg,
                crate::ui::dialog::Sheet {
                    title: t!("knowledge.newSkill").into_owned(),
                    description: None,
                    body: Some(body.into_any_element()),
                    actions: vec![
                        Button::new("cancel", t!("common.cancel").into_owned())
                            .on_click(|_, window, cx| window.close_dialog(cx))
                            .into_any_element(),
                        Button::new("create", t!("common.create").into_owned())
                            .variant(Variant::Primary)
                            .disabled(!ready)
                            .on_click(move |_, window, cx| {
                                let title = t2.read(cx).value().trim().to_string();
                                let text = s2.read(cx).value().trim().to_string();
                                if title.is_empty() || text.is_empty() {
                                    return;
                                }
                                let agents = used2.read(cx).value();
                                let body = json!({
                                    "scope": *scope2.borrow(), "kind": "skill", "title": title, "text": text, "agents": agents
                                });
                                window.close_dialog(cx);
                                store2.update(cx, |s, cx| s.write(Method::Post, "/api/memories", body, cx).detach());
                            })
                            .into_any_element(),
                    ],
                },
            )
        });
    }
}

/// A SKILL.md without its YAML front matter (name and description already show above it).
fn strip_front_matter(text: &str) -> &str {
    text.strip_prefix("---")
        .and_then(|rest| rest.split_once("\n---"))
        .map_or(text, |(_, body)| body.trim_start_matches(['\r', '\n']))
}

#[cfg(test)]
mod tests {
    use super::strip_front_matter;

    #[test]
    fn a_skill_file_shows_without_its_front_matter() {
        assert_eq!(strip_front_matter("---\nname: x\n---\n\n# Steps"), "# Steps");
        assert_eq!(strip_front_matter("# No header"), "# No header");
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::{AppContext as _, TestAppContext};
    use serde_json::json;

    use super::Page;
    use crate::screens::settings::{Section, harness};

    fn skill(id: &str, title: &str, state: &str) -> crate::net::types::Memory {
        harness::wire(json!({
            "agentId": null, "agents": [], "chatId": null, "confirmedAt": 0, "createdAt": 0, "essential": null,
            "id": id, "kind": "skill", "origin": "manual", "reason": null, "replaces": null, "scope": "user",
            "state": state, "text": format!("Steps for {title}"), "title": title
        }))
    }

    #[gpui_kit::test]
    async fn archived_skills_are_listed_and_a_zorel_skill_opens_for_editing(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Skills);
        open.store(cx, |s| {
            s.memories = vec![
                skill("m1", "Write tests", "active"),
                skill("m2", "Old recipe", "forgotten"),
            ];
        });
        open.edit(cx, |s, _| {
            s.skills.asked = true;
            s.skills.files = Some(Vec::new());
        });
        assert!(open.shows(cx, "skill-m1"), "a skill in use is listed");
        assert!(
            !open.shows(cx, "skill-m2"),
            "the archived ones are folded into one line until Show"
        );
        open.click(cx, "skills-archived-toggle");
        assert!(
            open.shows(cx, "skill-m2"),
            "an archived skill stays listed, under Archived"
        );
        open.edit(cx, |s, _| s.skills.page = Page::Zorel("m1".to_string()));
        assert!(
            open.shows(cx, "skill-edit"),
            "a Zorel skill can be edited from its page"
        );
        open.click(cx, "skill-edit");
        assert!(
            open.shows(cx, "skill-save"),
            "editing shows Save for the title and steps"
        );
    }

    #[gpui_kit::test]
    async fn the_skill_list_filters_by_what_is_typed_in_its_search(cx: &mut TestAppContext) {
        let open = harness::open(cx, Section::Skills);
        open.store(cx, |s| {
            s.memories = vec![
                skill("m1", "Write tests", "active"),
                skill("m2", "Old recipe", "active"),
            ];
        });
        open.edit(cx, |s, _| {
            s.skills.asked = true;
            s.skills.files = Some(Vec::new());
        });
        assert!(open.shows(cx, "skill-m2"));
        cx.update_window(open.window.into(), |_, window, cx| {
            open.settings.update(cx, |s, cx| {
                let search = s
                    .skills
                    .search
                    .clone()
                    .expect("the search is there once the section shows");
                search.update(cx, |field, cx| field.set_value("tests", window, cx));
            });
        })
        .expect("the settings window is open");
        // Setting the text emits no change event: the section draws again on its own.
        open.edit(cx, |_, _| {});
        assert!(open.shows(cx, "skill-m1"), "a skill whose words match stays");
        assert!(!open.shows(cx, "skill-m2"), "a skill that doesn't match is left out");
    }
}
