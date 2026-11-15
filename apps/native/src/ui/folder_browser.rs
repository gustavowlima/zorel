// Picking a folder inside the app (the New project dialog; the web's folder list): the engine lists the folders of
// one folder (GET /api/folders, names and paths only, git repositories marked), so it works the same on this computer
// and on a team server, whose folders the system's picker can't see. A head with Up, Home and where you are, the
// subfolders as rows (a click goes in), and "Use this folder". On this computer the system's picker is one more way in.
use std::rc::Rc;

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde::Deserialize;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::http::Http,
    runtime, theme,
    theme::tokens,
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        space,
    },
};

#[derive(Deserialize, Clone)]
struct Listing {
    dir: String,
    home: String,
    parent: Option<String>,
    folders: Vec<Folder>,
}

#[derive(Deserialize, Clone)]
struct Folder {
    name: String,
    path: String,
    git: bool,
}

pub type OnPick = Rc<dyn Fn(String, &mut Window, &mut App) + 'static>;

/// How tall the list is: about six rows, then it scrolls.
const LIST_H: f32 = 240.;

pub struct FolderBrowser {
    http: Http,
    listing: Option<Listing>,
    error: Option<String>,
    /// This computer's engine: the system's picker can help.
    local: bool,
    on_pick: OnPick,
    scroll: ScrollHandle,
}

impl FolderBrowser {
    pub fn new(http: Http, local: bool, on_pick: OnPick, cx: &mut Context<Self>) -> Self {
        let mut this = Self {
            http,
            listing: None,
            error: None,
            local,
            on_pick,
            scroll: ScrollHandle::new(),
        };
        this.open("~".into(), cx);
        this
    }

    /// Lists `dir` (absolute or "~/…"); a folder that can't be read keeps the last listing and says why.
    pub fn open(&mut self, dir: String, cx: &mut Context<Self>) {
        let http = self.http.clone();
        let path = format!("/api/folders?dir={}", crate::net::http::uri_encode(&dir));
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Listing>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(listing)) => {
                        this.listing = Some(listing);
                        this.error = None;
                        this.scroll.set_offset(point(px(0.), px(0.)));
                    }
                    _ => this.error = Some(t!("project.cantOpenFolder").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The system's picker (this computer only): where it lands is listed here, so you can still pick from there.
    fn system(&mut self, cx: &mut Context<Self>) {
        let picked = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: None,
        });
        cx.spawn(async move |this, cx| {
            let Ok(Ok(Some(paths))) = picked.await else { return };
            let Some(dir) = paths.first() else { return };
            let dir = dir.to_string_lossy().to_string();
            let _ = this.update(cx, |this, cx| this.open(dir, cx));
        })
        .detach();
    }
}

/// "/Users/me/dev" → "~/dev".
fn tilde(path: &str, home: &str) -> String {
    match path.strip_prefix(home) {
        Some("") => "~".into(),
        Some(rest) if rest.starts_with('/') => format!("~{rest}"),
        _ => path.to_string(),
    }
}

impl Render for FolderBrowser {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = theme::palette(window);
        let listing = self.listing.clone();
        let here = listing.as_ref().map(|l| tilde(&l.dir, &l.home)).unwrap_or_default();
        let parent = listing.as_ref().and_then(|l| l.parent.clone());
        let dir = listing.as_ref().map(|l| l.dir.clone());
        let head = div()
            .flex()
            .items_center()
            .gap(px(space::X1))
            .child(
                Button::icon_only("folders-up", IconName::ArrowUp, t!("project.up").into_owned())
                    .size(Size::Sm)
                    .disabled(parent.is_none())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if let Some(up) = parent.clone() {
                            this.open(up, cx);
                        }
                    })),
            )
            .child(
                Button::icon_only("folders-home", IconName::House, t!("project.home").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| this.open("~".into(), cx))),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .px(px(space::X1_5))
                    .truncate()
                    .type_size(Step::Body)
                    .text_color(p.text_secondary)
                    .child(here),
            )
            .when(self.local, |h| {
                h.child(
                    Button::icon_only(
                        "folders-system",
                        IconName::Monitor,
                        t!("project.systemPicker").into_owned(),
                    )
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| this.system(cx))),
                )
            })
            .child({
                let pick = self.on_pick.clone();
                Button::new("folders-use", t!("project.useFolder").into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .disabled(dir.is_none())
                    .on_click(move |_, window, cx| {
                        if let Some(d) = dir.clone() {
                            pick(d, window, cx)
                        }
                    })
            });
        let folders = listing.map(|l| l.folders).unwrap_or_default();
        let empty = folders.is_empty();
        let rows = folders.into_iter().enumerate().map(|(i, f)| {
            let path = f.path.clone();
            div()
                .id(("folder-row", i))
                .role(Role::Button)
                .aria_label(t!("project.open", name = f.name).into_owned())
                .flex()
                .flex_none()
                .items_center()
                .gap(px(space::X2_5))
                .h(px(tokens::CONTROL_H))
                .px(px(space::X2_5))
                .rounded(px(tokens::RADIUS_ROW))
                .cursor_pointer()
                .type_size(Step::Body)
                .hover(|d| d.bg(p.bg_control))
                .child(
                    icon(if f.git { IconName::GitBranch } else { IconName::Folder }, icon::MD).text_color(p.text_muted),
                )
                .child(div().flex_1().min_w_0().truncate().child(f.name))
                .when(f.git, |r| {
                    r.child(
                        div()
                            .type_size(Step::Small)
                            .text_color(p.text_dim)
                            .child(t!("project.gitRepo").into_owned()),
                    )
                })
                .child(icon(IconName::ChevronRight, icon::SM).text_color(p.text_dim))
                .on_click(cx.listener(move |this, _, _, cx| this.open(path.clone(), cx)))
        });
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(head)
            .child(
                div()
                    .id("folders-list")
                    .h(px(LIST_H))
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .p(px(tokens::INSET_CARD))
                    .rounded(px(tokens::RADIUS_CARD))
                    .border_1()
                    .border_color(p.border)
                    .bg(p.bg_surface)
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .when(empty, |l| {
                        l.child(
                            div()
                                .px(px(space::X2_5))
                                .py(px(space::X2))
                                .type_size(Step::Body)
                                .text_color(p.text_dim)
                                .child(t!("project.noFolders").into_owned()),
                        )
                    })
                    .children(rows),
            )
            .when_some(self.error.clone(), |c, e| {
                c.child(div().type_size(Step::Body).text_color(p.danger).child(e))
            })
    }
}

#[cfg(test)]
mod tests {
    use super::tilde;

    #[test]
    fn paths_read_from_home() {
        assert_eq!(tilde("/Users/me", "/Users/me"), "~");
        assert_eq!(tilde("/Users/me/dev", "/Users/me"), "~/dev");
        assert_eq!(tilde("/Users/meow", "/Users/me"), "/Users/meow");
    }
}
