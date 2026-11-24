// Settings › Storage (the web app's src/features/storage.tsx): how much Zorel's data folder takes on this computer, split
// by what it holds (one bar split into parts, its legend under it), by project, the largest chats, and what can be
// cleaned up safely; then moving the workspace to another computer (export one file; import replaces this
// workspace at the next start, the current one kept as a backup). Measured on open and on demand; cleanups ask first.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::Value;

use super::{Settings, list, row};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    route::Route,
    runtime,
    state::{remote::Remote, store::Method},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

#[derive(Default)]
pub struct Storage {
    report: Option<Remote<Value>>,
    measuring: bool,
    /// An import waiting for the next start (and what it holds), or that the file wasn't an export.
    import: Option<Value>,
    failed: Option<String>,
}

/// Each part's colour, in a fixed order: the chart series; "other" stays neutral.
fn color(id: &str, p: &Palette) -> Rgba {
    match id {
        "workspaces" => p.series_1,
        "attachments" => p.series_2,
        "history" => p.series_3,
        "backups" => p.series_4,
        "runs" => p.series_5,
        "accounts" => p.series_7,
        "browser" => p.series_6,
        _ => p.text_dim,
    }
}

impl Settings {
    pub(super) fn measure_storage(&mut self, cx: &mut Context<Self>) {
        self.storage.measuring = true;
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let h2 = http.clone();
            let (report, import) = runtime::spawn(async move {
                tokio::join!(
                    http.get::<Value>("/api/storage"),
                    h2.get::<Value>("/api/workspace/import")
                )
            })
            .await
            .unwrap_or_else(|_| (Ok(Value::Null), Ok(Value::Null)));
            let _ = this.update(cx, |this, cx| {
                this.storage.measuring = false;
                this.storage.report = Some(match report {
                    Ok(v) if !v.is_null() => Remote::Ready(v),
                    _ => Remote::Failed,
                });
                this.storage.import = import.ok();
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn storage_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        if self.storage.report.is_none() {
            self.storage.report = Some(Remote::Loading);
            self.measure_storage(cx);
        }
        let r = match self.storage.report.clone() {
            Some(Remote::Ready(v)) => v,
            Some(Remote::Failed) => {
                let view = cx.entity().downgrade();
                return crate::ui::layout::retry_row(
                    p,
                    "storage-retry",
                    t!("common.loadFailed").into_owned(),
                    move |_, _, cx| {
                        let _ = view.update(cx, |this, cx| this.measure_storage(cx));
                    },
                )
                .into_any_element();
            }
            _ => {
                return div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .child(crate::ui::skeleton::tiles("storage-sk", 1, window, cx))
                    .child(crate::ui::skeleton::rows("storage-rows-sk", 4, window, cx))
                    .into_any_element();
            }
        };
        let (now, l) = (format::now_ms(), format::lang());
        let total = r["total"].as_f64().unwrap_or(0.);
        let share = |b: f64| if total > 0. { b / total } else { 0. };
        let parts: Vec<(String, f64)> = r["categories"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| Some((c["id"].as_str()?.to_string(), c["bytes"].as_f64()?)))
            .filter(|(_, b)| *b > 0.)
            .collect();
        let measured = [
            Some(if self.storage.measuring {
                t!("storage.measuring").into_owned()
            } else {
                t!(
                    "storage.measured",
                    age = format::age(r["measuredAt"].as_f64().unwrap_or(now), now, l)
                )
                .into_owned()
            }),
            r["free"]
                .as_f64()
                .map(|f| t!("storage.free", size = format::bytes(f)).into_owned()),
        ]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" · ");
        let overview = crate::ui::layout::card(p)
            .px(px(space::X6))
            .py(px(space::X5))
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .child(
                div()
                    .flex()
                    .items_start()
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .gap(px(space::X1))
                            .child(
                                div()
                                    .type_size(Step::Body)
                                    .text_color(p.text_muted)
                                    .child(t!("storage.onThisComputer").into_owned()),
                            )
                            .child(
                                div()
                                    .type_step(Step::Display)
                                    .tabular_nums()
                                    .child(format::bytes(total)),
                            )
                            .child(div().type_size(Step::Body).text_color(p.text_muted).child(measured)),
                    )
                    .child(
                        Button::new("storage-measure", t!("storage.measure").into_owned())
                            .icon(IconName::RefreshCw)
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .disabled(self.storage.measuring)
                            .on_click(cx.listener(|this, _, _, cx| this.measure_storage(cx))),
                    ),
            )
            // One whole split into parts: widths by size, a 2px gap, no text inside; the legend names them.
            .child(div().flex().h(px(8.)).gap(px(2.)).children(parts.iter().map(|(id, b)| {
                div()
                    .h_full()
                    .rounded_full()
                    .flex_grow(*b as f32)
                    .flex_basis(px(0.))
                    .bg(color(id, p))
            })))
            .child(
                div()
                    .grid()
                    .grid_cols(2)
                    .gap_x(px(space::X6))
                    .gap_y(px(space::X2))
                    .children(parts.iter().map(|(id, b)| {
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .type_size(Step::Body)
                            .child(div().size(px(8.)).flex_none().rounded_full().bg(color(id, p)))
                            .child(div().flex_1().min_w_0().truncate().text_color(p.text_secondary).child(
                                if id == "other" {
                                    format!("{} · {}", t!("storage.categories.other"), t!("storage.otherShort"))
                                } else {
                                    t!(format!("storage.categories.{id}")).into_owned()
                                },
                            ))
                            .child(div().font_weight(FontWeight::MEDIUM).child(format::bytes(*b)))
                    })),
            );
        // By project: each one's share of everything, as a meter and in numbers.
        let projects: Vec<AnyElement> = r["projects"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|pr| {
                let b = pr["bytes"].as_f64().unwrap_or(0.);
                let named = pr["id"].as_str().is_some();
                meter_row(
                    if named {
                        IconName::Folder
                    } else {
                        IconName::MessageCircle
                    },
                    pr["name"].as_str().unwrap_or("").to_string(),
                    tn("storage.chatsIn", pr["chats"].as_i64().unwrap_or(0)),
                    format::bytes(b),
                    format::percent(share(b)),
                    share(b),
                    p,
                )
            })
            .collect();
        let store = self.store.read(cx);
        let chats: Vec<AnyElement> = r["chats"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|c| {
                let id = c["id"].as_str().unwrap_or("").to_string();
                let title = store
                    .chat(&id)
                    .map(crate::labels::chat_title)
                    .or_else(|| c["title"].as_str().map(str::to_string))
                    .unwrap_or_default();
                let project = c["projectId"]
                    .as_str()
                    .and_then(|pid| store.projects.iter().find(|x| x.id == pid))
                    .map_or_else(|| t!("storage.noProject").into_owned(), |x| x.name.clone());
                let hint = [
                    project,
                    tn("storage.files", c["files"].as_i64().unwrap_or(0)),
                    tn("storage.messages", c["messages"].as_i64().unwrap_or(0)),
                ]
                .join(" · ");
                let b = c["bytes"].as_f64().unwrap_or(0.);
                let largest = r["chats"][0]["bytes"].as_f64().unwrap_or(b).max(1.);
                let (project, rest) = hint.split_once(" · ").unwrap_or((hint.as_str(), ""));
                div()
                    .id(SharedString::from(format!("storage-chat-{id}")))
                    .role(Role::Button)
                    .aria_label(title.clone())
                    .cursor_pointer()
                    .rounded(px(theme::tokens::RADIUS_ITEM))
                    .hover(|d| d.bg(p.bg_control))
                    .child(meter_row(
                        IconName::MessageCircle,
                        title,
                        rest.to_string(),
                        format::bytes(b),
                        project.to_string(),
                        b / largest,
                        p,
                    ))
                    .on_click(cx.listener(move |_, _, _, cx| {
                        cx.emit(super::SettingsEvent::Navigate(Route::Chat {
                            id: id.clone(),
                            at: None,
                        }))
                    }))
                    .into_any_element()
            })
            .collect();
        let freeable: f64 = r["cleanup"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| c["bytes"].as_f64())
            .sum();
        let cleanups: Vec<AnyElement> = r["cleanup"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|c| {
                let id = c["id"].as_str()?.to_string();
                let b = c["bytes"].as_f64().unwrap_or(0.);
                let name = t!(format!("storage.cleanups.{id}")).into_owned();
                Some(row(
                    format!("{name} · {}", format::bytes(b)),
                    t!(format!("storage.cleanups.{id}Hint")).into_owned(),
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(
                            Button::new(
                                SharedString::from(format!("clean-{id}")),
                                t!("storage.clean").into_owned(),
                            )
                            .variant(Variant::Secondary)
                            .size(Size::Sm)
                            .disabled(b <= 0.)
                            .on_click(cx.listener(move |_, _, window, cx| {
                                let (view, id, name) = (cx.entity().downgrade(), id.clone(), name.clone());
                                let title = t!("storage.confirmTitle", name = name.to_lowercase()).into_owned();
                                let body = t!("storage.confirmBody", size = format::bytes(b)).into_owned();
                                super::confirm_text(
                                    window,
                                    cx,
                                    title,
                                    body,
                                    t!("storage.clean").into_owned(),
                                    move |cx| {
                                        let (id, name) = (id.clone(), name.clone());
                                        let _ = view.update(cx, |this, cx| this.clean(id, name, cx));
                                    },
                                );
                            })),
                        )
                        .into_any_element(),
                    p,
                ))
            })
            .collect();
        let import = self.storage.import.clone().unwrap_or(Value::Null);
        let pending = import["pending"].as_bool() == Some(true);
        let import_hint = match (pending, import["projects"].as_i64()) {
            (true, Some(n)) => {
                tn("storage.move.pending", n).replace("{chats}", &import["chats"].as_i64().unwrap_or(0).to_string())
            }
            (true, None) => t!("storage.move.pendingShort").into_owned(),
            _ => t!("storage.move.importHint").into_owned(),
        };
        let move_rows = vec![
            row(
                t!("storage.move.export").into_owned(),
                t!("storage.move.exportHint").into_owned(),
                Button::new("storage-export", t!("storage.move.exportAction").into_owned())
                    .icon(IconName::ArrowUp)
                    .variant(Variant::Secondary)
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| this.export_workspace(cx)))
                    .into_any_element(),
                p,
            ),
            row(
                t!("storage.move.import").into_owned(),
                import_hint,
                if pending {
                    Button::new("storage-import-cancel", t!("storage.move.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| {
                            let sent = this.store.update(cx, |s, cx| {
                                s.write(Method::Delete, "/api/workspace/import".to_string(), Value::Null, cx)
                            });
                            cx.spawn(async move |this, cx| {
                                sent.await;
                                let _ = this.update(cx, |this, cx| this.measure_storage(cx));
                            })
                            .detach();
                        }))
                        .into_any_element()
                } else {
                    Button::new("storage-import", t!("storage.move.importAction").into_owned())
                        .variant(Variant::Secondary)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| this.import_workspace(cx)))
                        .into_any_element()
                },
                p,
            ),
        ];
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(overview)
            .when(!projects.is_empty() || !chats.is_empty(), |d| {
                d.child(
                    div()
                        .flex()
                        .items_start()
                        .gap(px(space::X3))
                        .child(div().flex_1().min_w_0().child(list(
                            t!("storage.projects").into_owned(),
                            projects,
                            space::X3,
                            p,
                        )))
                        .when(!chats.is_empty(), |d| {
                            d.child(div().flex_1().min_w_0().child(list(
                                t!("storage.largestChats").into_owned(),
                                chats,
                                space::X3,
                                p,
                            )))
                        }),
                )
            })
            .child(crate::ui::layout::section_note(
                p,
                t!("storage.cleanUp").into_owned(),
                if freeable > 0. {
                    t!("storage.canFreeNote", size = format::bytes(freeable)).into_owned()
                } else {
                    t!("storage.nothing").into_owned()
                },
                None,
                super::card(cleanups, space::X3, p),
            ))
            .child(div().flex().flex_col().gap(px(space::X2)).child(list(
                t!("storage.move.title").into_owned(),
                move_rows,
                space::X3,
                p,
            )))
            .when_some(self.storage.failed.clone(), |d, e| {
                d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
            .into_any_element()
    }

    fn clean(&mut self, id: String, name: String, cx: &mut Context<Self>) {
        let sent = self.store.update(cx, |s, cx| {
            s.write(
                Method::Post,
                format!("/api/storage/clean/{id}"),
                serde_json::json!({}),
                cx,
            )
        });
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                this.storage.failed = (!ok).then(|| t!("storage.cleanFailed", name = name.to_lowercase()).into_owned());
                this.measure_storage(cx);
            });
        })
        .detach();
    }

    /// The workspace as one file, saved where the person picks.
    fn export_workspace(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        let saved = crate::screens::workspaces::export_to_file(http, cx);
        cx.spawn(async move |this, cx| {
            let ok = saved.await;
            let _ = this.update(cx, |this, cx| {
                this.storage.failed = (!ok).then(|| t!("common.loadFailed").into_owned());
                cx.notify();
            });
        })
        .detach();
    }

    /// A workspace file picked and confirmed, checked by the engine, then it waits for the next start.
    fn import_workspace(&mut self, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: None,
        });
        cx.spawn(async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(path) = paths.into_iter().next() else { return };
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let _ = this.update(cx, |_, cx| {
                let view = cx.entity().downgrade();
                let Some(window) = cx.windows().first().copied() else {
                    return;
                };
                let _ = window.update(cx, |_, window, cx| {
                    super::confirm_text(
                        window,
                        cx,
                        t!("storage.move.confirmTitle").into_owned(),
                        t!("storage.move.confirmBody", name = name).into_owned(),
                        t!("storage.move.confirm").into_owned(),
                        move |cx| {
                            let path = path.clone();
                            let _ = view.update(cx, |this, cx| this.upload_import(path, cx));
                        },
                    );
                });
            });
        })
        .detach();
    }

    fn upload_import(&mut self, path: std::path::PathBuf, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let got = match std::fs::read(&path) {
                Ok(bytes) => runtime::spawn(async move {
                    http.upload::<Value>("/api/workspace/import", &name, "application/gzip", bytes)
                        .await
                })
                .await
                .ok()
                .and_then(Result::ok),
                Err(_) => None,
            };
            let _ = this.update(cx, |this, cx| {
                if got.is_none() {
                    this.storage.failed = Some(t!("storage.move.notAnExport").into_owned());
                }
                this.measure_storage(cx);
            });
        })
        .detach();
    }
}

/// One line of a storage list (the prototype's usage row): an icon, the name over a muted line, the size over a muted
/// note, and a capsule meter under them, `fill` of the way across (0 to 1).
fn meter_row(
    glyph: IconName,
    name: String,
    detail: String,
    size: String,
    note: String,
    fill: f64,
    p: &Palette,
) -> AnyElement {
    div()
        .flex()
        .flex_col()
        .gap(px(space::X2))
        .px(px(space::X3))
        .py(px(space::X3))
        .child(
            div()
                .flex()
                .items_start()
                .gap(px(space::X3))
                .child(crate::ui::icon::icon(glyph, crate::ui::icon::MD).text_color(p.text_muted))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .child(div().font_weight(FontWeight::MEDIUM).child(name))
                        .child(div().type_size(Step::Small).text_color(p.text_muted).child(detail)),
                )
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_none()
                        .items_end()
                        .child(div().font_weight(FontWeight::MEDIUM).tabular_nums().child(size))
                        .child(div().type_size(Step::Small).text_color(p.text_muted).child(note)),
                ),
        )
        .child(
            div().h(px(space::X1_5)).rounded_full().bg(p.bg_control).child(
                div()
                    .h_full()
                    .rounded_full()
                    .bg(p.accent)
                    .w(relative(fill.clamp(0., 1.) as f32)),
            ),
        )
        .into_any_element()
}
