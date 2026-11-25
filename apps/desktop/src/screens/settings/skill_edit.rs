// Settings › Skills, a Zorel skill open (the web app's src/features/knowledge.tsx, the reader): its steps; Edit (the title and the
// steps, and who sees it when it isn't an agent's own); its earlier versions, each opened to read what changed against the
// text now, and restored; then Archive, or Restore for an archived one. What an agent learns is kept at once.
use super::skills::title_of;
use super::*;

use crate::net::types::{MemoriesVersionsSuccessItem, Memory, MemoryOrigin, MemoryState};
use crate::screens::agents::used_by;
use crate::state::remote::Remote;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::diff::{Kind, Line};
use crate::ui::markdown;
use crate::ui::type_scale::{Step as TypeScale, TypeStep};
use gpui_kit::{
    base::input::{Textarea, TextareaState},
    component::input::{Input, InputState},
};

/// The inputs of one edit: keyed by the skill and the round of editing, so each edit starts from the skill's words.
fn title_key(id: &str, round: u32) -> SharedString {
    SharedString::from(format!("skill-edit-title-{id}-{round}"))
}

fn steps_key(id: &str, round: u32) -> SharedString {
    SharedString::from(format!("skill-edit-steps-{id}-{round}"))
}

/// The lines of a change from `before` to `after` (the web's LineDiff): the lines both keep, the ones that went and the
/// ones that came, each with its number in the old text and in the new.
pub(super) fn line_diff(before: &str, after: &str) -> Vec<Line> {
    let (a, b): (Vec<&str>, Vec<&str>) = (before.lines().collect(), after.lines().collect());
    let (n, m) = (a.len(), b.len());
    // The longest common run from each pair of positions to the end, read back from the start.
    let mut run = vec![vec![0u32; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            run[i][j] = if a[i] == b[j] {
                run[i + 1][j + 1] + 1
            } else {
                run[i + 1][j].max(run[i][j + 1])
            };
        }
    }
    let line = |kind: Kind, old: Option<u32>, new: Option<u32>, text: &str| Line {
        kind,
        old,
        new,
        text: text.to_string(),
    };
    let (mut i, mut j) = (0, 0);
    let mut out = Vec::with_capacity(n.max(m));
    while i < n && j < m {
        if a[i] == b[j] {
            out.push(line(Kind::Context, Some(i as u32 + 1), Some(j as u32 + 1), a[i]));
            i += 1;
            j += 1;
        } else if run[i + 1][j] >= run[i][j + 1] {
            out.push(line(Kind::Removed, Some(i as u32 + 1), None, a[i]));
            i += 1;
        } else {
            out.push(line(Kind::Added, None, Some(j as u32 + 1), b[j]));
            j += 1;
        }
    }
    for (k, text) in a.iter().enumerate().skip(i) {
        out.push(line(Kind::Removed, Some(k as u32 + 1), None, text));
    }
    for (k, text) in b.iter().enumerate().skip(j) {
        out.push(line(Kind::Added, None, Some(k as u32 + 1), text));
    }
    out
}

impl Settings {
    /// A Zorel skill's page: its steps (or the edit form), who sees it, its versions and Archive or Restore.
    pub(super) fn zorel_skill(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(m) = self.store.read(cx).memories.iter().find(|m| m.id == id).cloned() else {
            return self.skills_list(window, cx);
        };
        let limitable = !m.scope.starts_with("agent:");
        let forgotten = matches!(m.state, MemoryState::Forgotten);
        let active = matches!(m.state, MemoryState::Active);
        let editing = self.skills.editing;
        let origin = match m.origin {
            MemoryOrigin::Auto => t!("knowledge.learned"),
            _ => t!("knowledge.added"),
        };
        let meta = format!(
            "{} · {origin} · {}",
            self.scope_label(&m.scope, cx),
            crate::format::date(m.created_at, crate::format::lang())
        );
        // Where it was learned: a link to that chat, when the chat is still here (parity 8.14).
        let from_chat = m.chat_id.clone().and_then(|chat| {
            let title = self
                .store
                .read(cx)
                .chats
                .chats
                .iter()
                .find(|c| c.id == chat)?
                .title
                .clone();
            Some(
                Button::new("skill-from-chat", t!("knowledge.fromChat", chat = title).into_owned())
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(SettingsEvent::Navigate(crate::route::Route::Chat {
                            id: chat.clone(),
                            at: None,
                        }))
                    })),
            )
        });
        let badge = (limitable && !editing).then(|| {
            used_by::badge(
                SharedString::from(format!("skill-used-{}", m.id)),
                &m.agents,
                &self.store,
                window,
                cx,
            )
        });
        let body = if editing {
            self.edit_form(&m, limitable, window, cx)
        } else {
            let blocks = markdown::parse(&m.text);
            div()
                .p(px(crate::ui::layout::CONTENT_PAD))
                .rounded(px(crate::theme::tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border)
                .bg(p.bg_surface)
                .child(markdown::render(&format!("skill-text-{}", m.id), &blocks, window))
                .into_any_element()
        };
        let edit = (!editing && !forgotten).then(|| {
            let id = m.id.clone();
            Button::new("skill-edit", t!("common.edit").into_owned())
                .icon(IconName::Pencil)
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(move |this, _, _, cx| this.start_edit(&id, cx)))
        });
        let archive = (!editing && active).then(|| {
            let id = m.id.clone();
            Button::new("skill-archive", t!("settings.archive").into_owned())
                .variant(Variant::Ghost)
                .size(Size::Sm)
                .on_click(cx.listener(move |this, _, _, cx| this.set_skill(id.clone(), MemoryState::Forgotten, cx)))
        });
        let restore = (!editing && forgotten).then(|| {
            let id = m.id.clone();
            Button::new("skill-restore", t!("knowledge.restore").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(move |this, _, _, cx| this.set_skill(id.clone(), MemoryState::Active, cx)))
        });
        let note_forgotten = forgotten.then(|| note(t!("knowledge.state.forgotten").into_owned(), p));
        let versions = (active && !editing)
            .then(|| self.versions_block(&m, window, cx))
            .flatten();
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
                            .child(t!("knowledge.skill").into_owned()),
                    )
                    .child(div().type_step(TypeScale::Lead).child(title_of(&m)))
                    .child(div().type_size(TypeScale::Body).text_color(p.text_muted).child(meta))
                    .children(from_chat),
            )
            .children(badge)
            .children(note_forgotten)
            .child(body)
            .child(
                div()
                    .flex()
                    .gap(px(space::X2))
                    .children(edit)
                    .children(archive)
                    .children(restore),
            )
            .children(versions)
            .into_any_element()
    }

    /// Opens the edit form. Its inputs are made as the form draws (keyed by a new round), with the skill's words, and the
    /// field of who sees it starts as the skill has it. Inputs can only be made while drawing, not here.
    fn start_edit(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(m) = self.store.read(cx).memories.iter().find(|m| m.id == id).cloned() else {
            return;
        };
        self.skills.edit_round += 1;
        self.skills.edit_inputs = None;
        self.skills.editing = true;
        self.skills.edit_error = None;
        self.skills.used_by = Some(self.used_by_of(m.agents.clone(), cx));
        cx.notify();
    }

    /// The edit form: the title and steps, who sees it (a Zorel skill that isn't an agent's own), and Save / Cancel.
    fn edit_form(&mut self, m: &Memory, limitable: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let round = self.skills.edit_round;
        let (title_words, steps_words) = (m.title.clone(), m.text.clone());
        let title = window.use_keyed_state(title_key(&m.id, round), cx, |window, cx| {
            let mut title = InputState::new(window, cx).placeholder(t!("knowledge.titleField").into_owned());
            title.set_value(title_words, window, cx);
            title
        });
        let steps = window.use_keyed_state(steps_key(&m.id, round), cx, |window, cx| {
            let mut steps = TextareaState::new(window, cx).placeholder(t!("knowledge.steps").into_owned());
            steps.set_auto_grow(6, 16, cx);
            steps.set_value(steps_words, window, cx);
            steps
        });
        // The handles the Save click reads (a click can't make inputs; they are made as the form draws).
        self.skills.edit_inputs = Some((title.clone(), steps.clone()));
        let ready = !title.read(cx).value().trim().is_empty()
            && !steps.read(cx).value().trim().is_empty()
            && self.skills.used_by.as_ref().is_none_or(|u| u.read(cx).valid(cx));
        let used = limitable
            .then(|| self.skills.used_by.clone().map(IntoElement::into_any_element))
            .flatten();
        let id = m.id.clone();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X4))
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
            .children(used)
            .when_some(self.skills.edit_error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .child(
                div()
                    .flex()
                    .gap(px(space::X2))
                    .child(
                        Button::new("skill-save", t!("common.save").into_owned())
                            .variant(Variant::Primary)
                            .size(Size::Sm)
                            .disabled(!ready)
                            .on_click(cx.listener(move |this, _, _, cx| this.save_edit(&id, cx))),
                    )
                    .child(
                        Button::new("skill-cancel", t!("common.cancel").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.skills.editing = false;
                                this.skills.edit_error = None;
                                cx.notify();
                            })),
                    ),
            )
            .into_any_element()
    }

    /// Saves the edit (PATCH the memory). A conflict means another memory already says the same; the form stays open.
    fn save_edit(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some((title_input, steps_input)) = self.skills.edit_inputs.clone() else {
            return;
        };
        let title = title_input.read(cx).value().trim().to_string();
        let text = steps_input.read(cx).value().trim().to_string();
        let Some(m) = self.store.read(cx).memories.iter().find(|m| m.id == id).cloned() else {
            return;
        };
        let mut body = json!({ "title": title, "text": text });
        if !m.scope.starts_with("agent:")
            && let Some(field) = self.skills.used_by.as_ref().filter(|u| u.read(cx).changed())
        {
            body["agents"] = json!(field.read(cx).value());
        }
        let http = self.store.read(cx).http.clone();
        self.skills.edit_error = None;
        cx.notify();
        let id = id.to_string();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/memories/{id}");
            let got = runtime::spawn(async move { http.patch::<_, Value>(&path, &body).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(_)) => {
                        this.skills.editing = false;
                        this.store.update(cx, |s, cx| s.load(cx));
                    }
                    Ok(Err(e)) => {
                        let conflict = e.body_json().and_then(|v| v["_tag"].as_str().map(str::to_string))
                            == Some("Conflict".to_string());
                        this.skills.edit_error = Some(if conflict {
                            t!("knowledge.sameText").into_owned()
                        } else {
                            t!("knowledge.saveFailed").into_owned()
                        });
                    }
                    Err(_) => this.skills.edit_error = Some(t!("knowledge.saveFailed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Reads the skill's earlier versions (GET /api/memories/:id/versions) into the page's state.
    pub(super) fn load_versions(&mut self, id: String, cx: &mut Context<Self>) {
        self.skills.versions = Some((id.clone(), Remote::Loading));
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/memories/{id}/versions");
            let got = runtime::spawn(async move { http.get::<Vec<MemoriesVersionsSuccessItem>>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                let state = match got {
                    Ok(Ok(list)) => Remote::Ready(list),
                    _ => Remote::Failed,
                };
                this.skills.versions = Some((id, state));
                cx.notify();
            });
        })
        .detach();
    }

    /// Brings an earlier version back (POST /api/memories/:id/restore), then reads the skill and its versions again.
    fn restore_version(&mut self, memory: String, version: String, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let path = format!("/api/memories/{memory}/restore");
            let restored = matches!(
                runtime::spawn(async move { http.post::<_, Value>(&path, &json!({ "versionId": version })).await })
                    .await,
                Ok(Ok(_))
            );
            let _ = this.update(cx, |this, cx| {
                if restored {
                    this.store.update(cx, |s, cx| s.load(cx));
                    this.load_versions(memory, cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The earlier versions, newest first: each one's author and date, a row opens what changed against the text now,
    /// and Restore brings it back. None while there are none.
    fn versions_block(&mut self, m: &Memory, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let p = theme::palette(window);
        let (id, state) = self.skills.versions.clone()?;
        if id != m.id {
            return None;
        }
        let list = match state {
            Remote::Loading => {
                return Some(crate::ui::skeleton::rows(
                    format!("versions-sk-{}", m.id),
                    2,
                    window,
                    cx,
                ));
            }
            Remote::Failed => {
                let (view, memory) = (cx.entity().downgrade(), m.id.clone());
                return Some(
                    crate::ui::layout::retry_row(
                        p,
                        SharedString::from(format!("versions-retry-{}", m.id)),
                        t!("common.loadFailed").into_owned(),
                        move |_, _, cx| {
                            let _ = view.update(cx, |this, cx| this.load_versions(memory.clone(), cx));
                        },
                    )
                    .into_any_element(),
                );
            }
            Remote::Ready(list) => list,
        };
        if list.is_empty() {
            return None;
        }
        let open = self.skills.open_version.clone();
        let (now, lang) = (format::now_ms(), format::lang());
        let rows: Vec<AnyElement> = list
            .iter()
            .map(|v| {
                let who = if v.by == "you" {
                    t!("agent.byYou").into_owned()
                } else {
                    v.by.clone()
                };
                let when = format!("{} {}", format::date(v.at, lang), format::age(v.at, now, lang));
                let shown = open.as_deref() == Some(v.id.as_str());
                let (open_id, restore_id, memory) = (v.id.clone(), v.id.clone(), m.id.clone());
                let diff = shown.then(|| crate::ui::diff::render(&line_diff(&v.text, &m.text), window));
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X3))
                            .child(
                                div().flex_1().min_w_0().child(
                                    Button::new(
                                        SharedString::from(format!("version-open-{}", v.id)),
                                        format!("{who} · {when}"),
                                    )
                                    .variant(Variant::Ghost)
                                    .size(Size::Sm)
                                    .on_click(cx.listener(
                                        move |this, _, _, cx| {
                                            this.skills.open_version = if shown { None } else { Some(open_id.clone()) };
                                            cx.notify();
                                        },
                                    )),
                                ),
                            )
                            .child(
                                Button::new(
                                    SharedString::from(format!("version-restore-{}", v.id)),
                                    t!("agent.restore").into_owned(),
                                )
                                .icon(IconName::Undo2)
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.restore_version(memory.clone(), restore_id.clone(), cx)
                                })),
                            ),
                    )
                    .children(diff)
                    .into_any_element()
            })
            .collect();
        Some(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .pt(px(space::X5))
                .border_t_1()
                .border_color(p.border)
                .child(crate::ui::layout::heading(p, t!("knowledge.versions").into_owned()))
                .children(rows)
                .into_any_element(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::line_diff;
    use crate::ui::diff::Kind;

    fn kinds(before: &str, after: &str) -> Vec<Kind> {
        line_diff(before, after).iter().map(|l| l.kind).collect()
    }

    #[test]
    fn a_changed_line_is_removed_then_added_between_the_lines_kept() {
        let lines = line_diff("a\nb\nc", "a\nX\nc");
        assert_eq!(
            lines.iter().map(|l| l.kind).collect::<Vec<_>>(),
            vec![Kind::Context, Kind::Removed, Kind::Added, Kind::Context]
        );
        assert_eq!((lines[1].old, lines[1].new), (Some(2), None));
        assert_eq!((lines[2].old, lines[2].new), (None, Some(2)));
        assert_eq!(lines[3].new, Some(3));
        assert_eq!(lines[2].text, "X");
    }

    #[test]
    fn lines_added_or_removed_at_the_end_show_as_such() {
        assert_eq!(kinds("", "x"), vec![Kind::Added]);
        assert_eq!(kinds("x\ny", "x"), vec![Kind::Context, Kind::Removed]);
        assert_eq!(kinds("x", "x"), vec![Kind::Context]);
    }
}
