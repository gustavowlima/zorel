// The palette (⌘K / Ctrl K, the sidebar's search; the web app's src/features/palette.tsx and ui/command.tsx): the places and
// quick actions always; typing narrows them, and the chats, messages, projects and agents whose names hold what is typed
// are listed (messages: from two characters, the engine searches them once typing pauses). Arrows move, Enter opens,
// Escape or a click outside closes; the pointer selects what it rests on. A 576px float (card radius) 12% from the top:
// a 48px search row over the list (inset 6), group titles in small muted text, rows at the row radius with the selection
// washed in the accent. The matching rules are zorel_model::home::palette.
use std::{rc::Rc, time::Duration};

use gpui_kit::{
    assets::IconName,
    component::{
        WindowExt as _,
        input::{Input, InputEvent, InputState},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use zorel_model::home::palette as rules;

use crate::screens::settings::search as settings_search;
use zorel_wire::types::SearchHit;

use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    labels::chat_title,
    route::Route,
    runtime,
    screens::settings::Section,
    state::store::Store,
    theme::{self, tokens},
    ui::{
        icon::{self, icon},
        layout, space,
    },
};

/// What a palette row does.
#[derive(Clone)]
pub enum Target {
    Go(Route),
    ToggleSidebar,
    /// A setting Settings' search found (its section, its row).
    Setting(settings_search::Found),
}

pub type OnPick = Rc<dyn Fn(Target, &mut Window, &mut App) + 'static>;

#[derive(Clone)]
struct Entry {
    label: String,
    hint: Option<String>,
    icon: IconName,
    target: Target,
    /// What the typed text is matched against (a place's other names, such as "Knowledge" for Memory).
    keywords: String,
}

impl Entry {
    fn new(label: impl Into<String>, icon: IconName, target: Target) -> Self {
        let label = label.into();
        Self {
            keywords: label.clone(),
            label,
            hint: None,
            icon,
            target,
        }
    }
}

/// Opens the palette over the window.
pub fn open(store: &Entity<Store>, on_pick: OnPick, window: &mut Window, cx: &mut App) {
    let palette = cx.new(|cx| Palette::new(store.clone(), on_pick, window, cx));
    let top = window.viewport_size().height * 0.12;
    window.open_dialog(cx, move |dialog, window, _| {
        layout::float(
            dialog.close_button(false).w(px(576.)).margin_top(top),
            theme::palette(window),
        )
        .p_0()
        .child(palette.clone())
    });
}

struct Palette {
    store: Entity<Store>,
    query: Entity<InputState>,
    selected: usize,
    scroll: ScrollHandle,
    on_pick: OnPick,
    /// The engine's hits for what is typed (kept until the next answer).
    hits: Vec<SearchHit>,
    /// The message search waiting for typing to pause; a new change replaces (and so cancels) it.
    searching: Option<Task<()>>,
    _subscription: Subscription,
}

impl Palette {
    fn new(store: Entity<Store>, on_pick: OnPick, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("palette.placeholder").into_owned()));
        query.update(cx, |q, cx| q.focus(window, cx));
        let subscription = cx.subscribe_in(&query, window, |this, _, event: &InputEvent, window, cx| match event {
            InputEvent::Change => {
                this.selected = 0;
                this.search_messages(cx);
                cx.notify();
            }
            InputEvent::PressEnter { .. } => this.confirm(window, cx),
            _ => {}
        });
        Self {
            store,
            query,
            selected: 0,
            scroll: ScrollHandle::new(),
            on_pick,
            hits: Vec::new(),
            searching: None,
            _subscription: subscription,
        }
    }

    /// What is typed, as the matches compare it.
    fn typed(&self, cx: &App) -> String {
        rules::query(self.query.read(cx).value().as_ref())
    }

    /// Searches the messages for what is typed, once typing has paused (from two characters on).
    fn search_messages(&mut self, cx: &mut Context<Self>) {
        let q = self.typed(cx);
        self.searching = None;
        if !rules::searches_messages(&q) {
            self.hits.clear();
            return;
        }
        let http = self.store.read(cx).http.clone();
        self.searching = Some(cx.spawn(async move |this, cx| {
            cx.background_executor()
                .timer(Duration::from_millis(rules::SEARCH_PAUSE_MS))
                .await;
            let path = format!("/api/search?q={}", zorel_wire::http::uri_encode(&q));
            let hits = match runtime::spawn(async move { http.get::<Vec<SearchHit>>(&path).await }).await {
                Ok(Ok(hits)) => hits,
                Ok(Err(e)) => {
                    eprintln!("search: {e}");
                    Vec::new()
                }
                Err(e) => {
                    eprintln!("search: {e}");
                    Vec::new()
                }
            };
            let _ = this.update(cx, |this, cx| {
                this.hits = hits;
                cx.notify();
            });
        }));
    }

    /// The groups to show for what is typed: chats, messages, projects and agents once something is typed (as the web),
    /// then the places.
    fn groups(&self, cx: &App) -> Vec<(String, Vec<Entry>)> {
        let q = self.typed(cx);
        let has = |text: &str| rules::holds(text, &q);
        let store = self.store.read(cx);
        let now = format::now_ms();
        let lang = format::lang();
        let chats: Vec<Entry> = if q.is_empty() {
            Vec::new()
        } else {
            store
                .chats
                .chats
                .iter()
                .filter(|c| c.parent_id.is_none() && has(&chat_title(c)))
                .take(8)
                .map(|c| Entry {
                    hint: Some(format::age(c.last_at.unwrap_or(c.created_at), now, lang)),
                    ..Entry::new(
                        chat_title(c),
                        IconName::MessageCircle,
                        Target::Go(Route::Chat {
                            id: c.id.clone(),
                            at: None,
                        }),
                    )
                })
                .collect()
        };
        let messages: Vec<Entry> = self
            .hits
            .iter()
            .map(|h| {
                let chat = store.chat(&h.chat_id).map(chat_title).unwrap_or_default();
                Entry {
                    hint: Some(format!("{chat} · {}", format::age(h.at, now, lang))),
                    ..Entry::new(
                        h.snippet.clone(),
                        IconName::Search,
                        Target::Go(Route::Chat {
                            id: h.chat_id.clone(),
                            at: Some(h.message_id.clone()),
                        }),
                    )
                }
            })
            .collect();
        let projects: Vec<Entry> = if q.is_empty() {
            Vec::new()
        } else {
            store
                .projects
                .iter()
                .filter(|p| has(&p.name))
                .take(5)
                .map(|p| {
                    Entry::new(
                        p.name.clone(),
                        IconName::Folder,
                        Target::Go(Route::Home {
                            project_id: Some(p.id.clone()),
                        }),
                    )
                })
                .collect()
        };
        let agents: Vec<Entry> = if q.is_empty() {
            Vec::new()
        } else {
            store
                .agents
                .iter()
                .filter(|a| has(&a.name) || has(&a.title))
                .take(5)
                .map(|a| Entry {
                    hint: (!a.title.is_empty()).then(|| a.title.clone()),
                    ..Entry::new(
                        a.name.clone(),
                        IconName::Orbit,
                        Target::Go(Route::Agent { id: a.id.clone() }),
                    )
                })
                .collect()
        };
        let place = |key: &str, icon: IconName, target: Target| Entry::new(t!(key).into_owned(), icon, target);
        let places: Vec<Entry> = [
            place(
                "nav.homeScreen",
                IconName::House,
                Target::Go(Route::Home { project_id: None }),
            ),
            place("nav.tasks", IconName::ListChecks, Target::Go(Route::Tasks)),
            place("nav.agenda", IconName::Calendar, Target::Go(Route::Agenda)),
            place("nav.notifications", IconName::Bell, Target::Go(Route::Inbox)),
            place("nav.agents", IconName::Orbit, Target::Go(Route::Agents)),
            place(
                "nav.newAgent",
                IconName::Plus,
                Target::Go(Route::NewAgent {
                    project_id: None,
                    team_id: None,
                }),
            ),
            place("nav.routines", IconName::AlarmClock, Target::Go(Route::Routines)),
            Entry {
                keywords: format!("{} {}", t!("nav.memory"), t!("nav.knowledge")),
                ..place(
                    "nav.memory",
                    IconName::Brain,
                    Target::Go(Route::Memory {
                        owner: None,
                        pages: false,
                    }),
                )
            },
            Entry {
                keywords: format!("{} {}", t!("nav.pages"), t!("nav.knowledge")),
                ..place(
                    "nav.pages",
                    IconName::FileText,
                    Target::Go(Route::Memory {
                        owner: None,
                        pages: true,
                    }),
                )
            },
            place(
                "nav.skills",
                IconName::Layers,
                Target::Go(Route::Settings {
                    section: Section::Skills,
                    provider: None,
                    skill: None,
                }),
            ),
            place(
                "nav.usage",
                IconName::ChartColumn,
                Target::Go(Route::Usage { agent: None }),
            ),
            place(
                "nav.settings",
                IconName::Settings,
                Target::Go(Route::Settings {
                    section: Section::General,
                    provider: None,
                    skill: None,
                }),
            ),
            place(
                "agents.withAi",
                IconName::Plus,
                Target::Go(Route::Builder { project_id: None }),
            ),
            place(
                "nav.newChat",
                IconName::Plus,
                Target::Go(Route::Home { project_id: None }),
            ),
            place("palette.toggleSidebar", IconName::PanelLeftClose, Target::ToggleSidebar),
        ]
        .into_iter()
        .filter(|e| has(&e.keywords))
        .collect();
        // Settings' own search, its best matches first: the section names where each lives.
        let mut settings = settings_search::find(self.query.read(cx).value().as_ref(), store.http.credential.is_team());
        settings.sort_by_key(|f| std::cmp::Reverse(f.rank));
        let settings: Vec<Entry> = settings
            .into_iter()
            .take(6)
            .map(|f| {
                let section = settings_search::section_name(f.section);
                Entry {
                    hint: (section != f.title).then_some(section),
                    ..Entry::new(f.title.clone(), IconName::Settings, Target::Setting(f))
                }
            })
            .collect();
        [
            (t!("nav.chats").into_owned(), chats),
            (t!("palette.messages").into_owned(), messages),
            (t!("nav.projects").into_owned(), projects),
            (t!("nav.agents").into_owned(), agents),
            (t!("settings.title").into_owned(), settings),
            (t!("palette.go").into_owned(), places),
        ]
        .into_iter()
        .filter(|(_, items)| !items.is_empty())
        .collect()
    }

    fn confirm(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let entries: Vec<Entry> = self.groups(cx).into_iter().flat_map(|(_, e)| e).collect();
        if let Some(entry) = entries.get(self.selected) {
            window.close_dialog(cx);
            (self.on_pick)(entry.target.clone(), window, cx);
        }
    }

    fn step(&mut self, by: isize, cx: &mut Context<Self>) {
        let count = self.groups(cx).iter().map(|(_, e)| e.len()).sum::<usize>();
        if count == 0 {
            return;
        }
        self.selected = (self.selected as isize + by).rem_euclid(count as isize) as usize;
        cx.notify();
    }
}

impl Render for Palette {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Palette {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let groups = self.groups(cx);
        let mut rows: Vec<AnyElement> = Vec::new();
        let mut ix = 0;
        let mut selected_child = 0;
        for (title, entries) in groups {
            rows.push(
                div()
                    .px(px(space::X2_5))
                    .pt(px(space::X2))
                    .pb(px(space::X1))
                    .type_step(Step::Label)
                    .text_color(p.text_muted)
                    .child(title)
                    .into_any_element(),
            );
            for entry in entries {
                let on = ix == self.selected;
                if on {
                    selected_child = rows.len();
                }
                let here = ix;
                rows.push(
                    div()
                        .id(("palette-row", ix))
                        .role(Role::ListBoxOption)
                        .aria_selected(on)
                        .flex()
                        .flex_none()
                        .items_center()
                        .gap(px(space::X2_5))
                        .min_h(px(tokens::CONTROL_H))
                        .px(px(space::X2_5))
                        .py(px(space::X1_5))
                        .rounded(px(tokens::RADIUS_ITEM))
                        .when(on, |r| r.bg(p.bg_control))
                        .text_color(if on { p.text } else { p.text_secondary })
                        .child(icon(entry.icon, icon::MD).text_color(if on { p.accent_text } else { p.text_muted }))
                        .child(
                            div()
                                .flex()
                                .flex_col()
                                .flex_1()
                                .min_w_0()
                                .child(div().truncate().child(entry.label))
                                .when_some(entry.hint, |c, h| {
                                    c.child(div().truncate().type_size(Step::Body).text_color(p.text_muted).child(h))
                                }),
                        )
                        .on_mouse_move(cx.listener(move |this, _, _, cx| {
                            if this.selected != here {
                                this.selected = here;
                                cx.notify();
                            }
                        }))
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.selected = here;
                            this.confirm(window, cx);
                        }))
                        .into_any_element(),
                );
                ix += 1;
            }
        }
        if ix > 0 {
            self.scroll.scroll_to_item(selected_child);
        }
        div()
            .flex()
            .flex_col()
            .max_h(window.viewport_size().height * 0.6)
            // Arrows move the selection before the field sees them.
            .capture_key_down(
                cx.listener(|this, event: &KeyDownEvent, _, cx| match event.keystroke.key.as_str() {
                    "down" => {
                        this.step(1, cx);
                        cx.stop_propagation();
                    }
                    "up" => {
                        this.step(-1, cx);
                        cx.stop_propagation();
                    }
                    _ => {}
                }),
            )
            .child(
                div()
                    .flex()
                    .flex_none()
                    .items_center()
                    .gap(px(space::X2_5))
                    .h(px(space::X12))
                    .px(px(space::X4))
                    .border_b_1()
                    .border_color(p.border)
                    .child(icon(IconName::Search, icon::MD).text_color(p.text_muted))
                    .child(div().flex_1().child(Input::new(&self.query).appearance(false))),
            )
            .child(
                div()
                    .id("palette-list")
                    .flex()
                    .flex_col()
                    .min_h_0()
                    .flex_1()
                    .overflow_y_scroll()
                    .track_scroll(&self.scroll)
                    .p(px(tokens::INSET_CARD))
                    .when(ix == 0, |l| {
                        l.child(
                            div()
                                .px(px(space::X4))
                                .py(px(space::X6))
                                .text_center()
                                .type_size(Step::Body)
                                .text_color(p.text_muted)
                                .child(t!("palette.empty").into_owned()),
                        )
                    })
                    .children(rows),
            )
    }
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use gpui_kit::{AppContext as _, TestAppContext};
    use rust_i18n::t;
    use serde_json::json;

    use super::{OnPick, Palette, Target};
    use crate::{
        net::types::{Agent, SearchHit},
        route::Route,
        screens::home::harness,
    };

    fn agent(id: &str, name: &str) -> Agent {
        harness::wire(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
    }

    /// Typing narrows every group: the engine's messages (from two characters), agents by name, and the places by their
    /// other names ("Knowledge" finds Memory and Pages); Pages opens Memory on its Pages tab.
    #[gpui_kit::test]
    async fn typing_finds_messages_agents_and_places_by_their_other_names(cx: &mut TestAppContext) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.agents = vec![agent("a1", "Ana")];
            cx.notify();
        });
        let on_pick: OnPick = Rc::new(|_: Target, _, _| {});
        let (window, palette) = cx.update(|cx| {
            let (for_view, on_pick) = (store.clone(), on_pick.clone());
            let (window, palette) = gpui_kit::open_window(harness::options(), cx, move |window, cx| {
                cx.new(|cx| Palette::new(for_view, on_pick, window, cx))
            })
            .expect("the window opens");
            (window.downcast::<gpui_kit::base::Root>().expect("the root"), palette)
        });
        let hit: SearchHit = harness::wire(json!({
            "chatId": "chat-1", "messageId": "m1", "snippet": "the invoice for Ana", "at": 1.0
        }));
        let set = |query: &'static str, cx: &mut TestAppContext| {
            cx.update_window(window.into(), |_, window, cx| {
                palette.update(cx, |p, cx| {
                    p.query.update(cx, |q, cx| q.set_value(query, window, cx));
                    p.hits = vec![hit.clone()];
                    cx.notify();
                });
            })
            .expect("the window is open");
        };
        let groups = |cx: &mut TestAppContext| palette.read_with(cx, |p, cx| p.groups(cx));

        set("ana", cx);
        let titles: Vec<String> = groups(cx).into_iter().map(|(title, _)| title).collect();
        assert_eq!(
            titles,
            [t!("palette.messages").into_owned(), t!("nav.agents").into_owned()],
            "messages and agents match what is typed, and the places that hold it are none"
        );

        set("knowledge", cx);
        let places = groups(cx)
            .into_iter()
            .find(|(title, _)| *title == t!("palette.go"))
            .map(|(_, entries)| entries)
            .expect("the places that match");
        let memory = places
            .iter()
            .find(|e| e.label == t!("nav.memory"))
            .expect("Memory matches Knowledge");
        let pages = places
            .iter()
            .find(|e| e.label == t!("nav.pages"))
            .expect("Pages matches Knowledge");
        assert!(matches!(memory.target, Target::Go(Route::Memory { pages: false, .. })));
        assert!(
            matches!(pages.target, Target::Go(Route::Memory { pages: true, .. })),
            "Pages opens Memory on its Pages tab"
        );
    }
}
