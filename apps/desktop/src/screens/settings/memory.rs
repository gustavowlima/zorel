// Settings › General › Memory (the web app's src/features/settings.tsx, MemorySettings): the model that learns from the chats
// (the summary, the memories and the map). Automatic is each chat's provider's small model; a chosen one learns for every
// chat, and "Use automatic" goes back. Nothing waits for an approval: what is learned is kept at once, with Undo in the
// chat. What memory does is the group's hint; the model's row is folded under an "Advanced" row of the card until a
// model is chosen, as the web does.
use std::rc::Rc;

use super::*;

use crate::screens::model_picker::{ModelChoice, ModelPicker, OnChange};
use crate::ui::button::{Button, Size, Variant};

/// The model a person gets when they choose one (the web's default; "Use automatic" clears it).
const DEFAULT_CHOICE: &str = "claude-cli/haiku";

#[derive(Default)]
pub struct Memory {
    /// The picker of the chosen model, made the first time one is chosen; it shows what the engine holds.
    picker: Option<Entity<ModelPicker>>,
    /// "Advanced" is open (it opens by itself once a model is chosen).
    advanced: bool,
}

impl Settings {
    /// The memory group: what it does as its hint, and the model row (automatic, or the one chosen) under an Advanced row.
    pub(super) fn memory_group(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Some(model) = self.prefs.as_ref().map(|prefs| prefs.memory_model.clone()) else {
            // The preferences are still on their way: a skeleton, not "automatic" before the answer.
            return group(
                t!("settings.modelsTitle").into_owned(),
                vec![crate::ui::skeleton::row("memory-sk", window, cx)],
                p,
            )
            .into_any_element();
        };
        let chosen = !model.is_empty();
        let mut rows = Vec::new();
        // Automatic: the choice waits behind the Advanced row, the card's first row.
        if !chosen {
            rows.push(self.memory_fold(window, cx));
        }
        if chosen || self.memory.advanced {
            let control = if chosen {
                let picker = self.memory_picker(&model, window, cx);
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .child(picker)
                    .child(
                        Button::new("memory-use-auto", t!("settings.memoryModelUseAuto").into_owned())
                            .variant(Variant::Ghost)
                            .size(Size::Sm)
                            .on_click(
                                cx.listener(|this, _, _, cx| this.put_pref("memory-model", json!({ "model": "" }), cx)),
                            ),
                    )
                    .into_any_element()
            } else {
                Button::new("memory-choose", t!("settings.memoryModelChoose").into_owned())
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.put_pref("memory-model", json!({ "model": DEFAULT_CHOICE }), cx)
                    }))
                    .into_any_element()
            };
            let hint = if chosen {
                t!("settings.memoryModelChosen")
            } else {
                t!("settings.memoryModelAuto")
            };
            rows.push(row(
                t!("settings.memoryModel").into_owned(),
                hint.into_owned(),
                control,
                p,
            ));
        }
        group_with(
            t!("settings.modelsTitle").into_owned(),
            Some(t!("settings.memoryHint").into_owned()),
            None,
            rows,
            p,
        )
        .into_any_element()
    }

    /// The Advanced row: a chevron and the label, the whole row a button (Enter or Space on it
    /// too) that opens the model's row under it, in place.
    fn memory_fold(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let open = self.memory.advanced;
        let pointer = crate::ui::motion::pointer(&ElementId::from("memory-advanced"), window, cx);
        let hovered = pointer.read(cx).hovered;
        // gpui-base's button: a tab stop that Enter and Space press, as every other control on the page.
        let row = gpui_kit::base::Button::new("memory-advanced")
            .accessibility_label(t!("settings.advanced").into_owned())
            .aria_expanded(open)
            .w_full()
            .flex()
            .items_center()
            .justify_start()
            .gap(px(space::X2))
            .min_h(px(crate::theme::tokens::CONTROL_H))
            .px(px(space::X3))
            .rounded(px(crate::theme::tokens::RADIUS_ITEM))
            .when(hovered, |d| d.bg(p.bg_control))
            .type_size(Step::Body)
            .font_weight(FontWeight::MEDIUM)
            .text_color(if hovered { p.text } else { p.text_secondary })
            .child(
                icon(
                    if open {
                        IconName::ChevronDown
                    } else {
                        IconName::ChevronRight
                    },
                    icon::SM,
                )
                .text_color(p.text_muted),
            )
            .child(t!("settings.advanced").into_owned())
            .on_click(cx.listener(|this, _, _, cx| {
                this.memory.advanced = !this.memory.advanced;
                cx.notify();
            }));
        crate::ui::motion::track(row, &pointer).into_any_element()
    }

    /// The picker of the chosen model: made once, then kept in step with the preferences (`sync_memory_picker`).
    fn memory_picker(&mut self, model: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if self.memory.picker.is_none() {
            let store = self.store.clone();
            let view = cx.entity().downgrade();
            let on_change: OnChange = Rc::new(move |choice: ModelChoice, _, cx| {
                let model = choice.model;
                let _ = view.update(cx, |this, cx| {
                    this.put_pref("memory-model", json!({ "model": model }), cx)
                });
            });
            let choice = ModelChoice {
                model: model.to_string(),
                account_id: None,
                effort: None,
                pinned: true,
            };
            let settings = cx.entity().downgrade();
            let picker = cx.new(|cx| {
                let mut picker =
                    ModelPicker::new(store, false, on_change, window, cx).on_set_up(Rc::new(move |page, _, cx| {
                        // Set up goes to the provider's page, as a route, so Back returns here (parity 6.17).
                        let _ = settings.update(cx, |_, cx| {
                            cx.emit(SettingsEvent::Navigate(crate::route::Route::Settings {
                                section: Section::Providers,
                                provider: Some(page.to_string()),
                                skill: None,
                            }))
                        });
                    }));
                picker.set_value(choice, cx);
                picker
            });
            self.memory.picker = Some(picker);
        }
        self.memory
            .picker
            .clone()
            .map_or_else(|| div().into_any_element(), |picker| picker.into_any_element())
    }

    /// Shows the engine's memory model in the picker (after a read or a change of the preferences).
    pub(super) fn sync_memory_picker(&self, cx: &mut Context<Self>) {
        let (Some(picker), Some(prefs)) = (self.memory.picker.clone(), self.prefs.as_ref()) else {
            return;
        };
        let choice = ModelChoice {
            model: prefs.memory_model.clone(),
            account_id: None,
            effort: None,
            pinned: true,
        };
        picker.update(cx, |picker, cx| picker.set_value(choice, cx));
    }
}

#[cfg(test)]
mod ui_tests {
    use gpui_kit::TestAppContext;
    use serde_json::json;

    use crate::screens::settings::harness;

    fn draw(
        s: &mut crate::screens::settings::Settings,
        window: &mut gpui_kit::Window,
        cx: &mut gpui_kit::Context<crate::screens::settings::Settings>,
    ) -> gpui_kit::AnyElement {
        s.memory_group(window, cx)
    }

    fn preferences(model: &str) -> crate::net::types::Preferences {
        harness::wire(json!({
            "failoverTermsAcceptedAt": null, "failover": [], "paused": false, "nativeSkills": false, "maxRunning": 4,
            "maxPerChat": 0, "memoryModel": model,
            "timeProfile": { "timeZone": "UTC", "quietHours": null, "dayStartMinutes": 0, "dayStartSet": null, "learned": 0 }
        }))
    }

    #[gpui_kit::test]
    async fn the_memory_model_is_folded_until_a_model_is_chosen(cx: &mut TestAppContext) {
        let open = harness::open_part(cx, draw);
        open.edit(cx, |s, _| s.prefs = Some(preferences("")));
        assert!(
            open.shows(cx, "memory-advanced"),
            "automatic: the choice is under Advanced"
        );
        assert!(!open.shows(cx, "memory-choose"));
        open.click(cx, "memory-advanced");
        assert!(open.shows(cx, "memory-choose"), "Advanced opens the choice");
        open.edit(cx, |s, _| s.prefs = Some(preferences("claude-cli/haiku")));
        assert!(
            open.shows(cx, "memory-use-auto"),
            "a chosen model can go back to automatic"
        );
        assert!(
            !open.shows(cx, "memory-advanced"),
            "the fold is left out once a model is chosen"
        );
    }
}
