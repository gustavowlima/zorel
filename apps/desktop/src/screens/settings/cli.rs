// An agent CLI on its provider's page (the web app's src/features/cli-version.tsx): its version against the latest, and the one
// move that fits: install it, update Zorel's copy, or nothing (it updates itself, or the person's own copy from Homebrew
// or npm is updated where it came from). Check now asks the sources instead of the engine's cache. Gemini CLI is an npm
// package: its page says the command to run. The engine installs from the official source; a failure says why.
use super::*;

use crate::net::types::{CliState, CliStateKeeper};
use crate::ui::button::{Button, Size, Variant};
use crate::ui::type_scale::{Step as TypeScale, TypeStep};

/// What a CLI's line says, by its state (the web's hintOf), without the words: the tests read these.
#[derive(Debug, PartialEq)]
pub(super) enum Line {
    NotInstalled,
    SelfUpdates,
    UpdateAvailable,
    YoursBehind,
    Yours,
    UpToDate,
    LatestUnknown,
}

pub(super) fn line_of(s: &CliState) -> Line {
    if s.version.is_none() {
        Line::NotInstalled
    } else if matches!(s.keeper, CliStateKeeper::Self_) {
        Line::SelfUpdates
    } else if s.update {
        Line::UpdateAvailable
    } else if matches!(s.keeper, CliStateKeeper::You) {
        if s.behind { Line::YoursBehind } else { Line::Yours }
    } else if s.latest.is_some() {
        Line::UpToDate
    } else {
        Line::LatestUnknown
    }
}

/// The line's words, and whether it asks for attention (a warning tone).
fn words(line: &Line, latest: &str) -> (String, bool) {
    match line {
        Line::NotInstalled => (t!("cli.notInstalled").into_owned(), false),
        Line::SelfUpdates => (t!("cli.selfUpdates").into_owned(), false),
        Line::UpdateAvailable => (t!("cli.updateAvailable", latest = latest).into_owned(), true),
        Line::YoursBehind => (t!("cli.yoursBehind", latest = latest).into_owned(), true),
        Line::Yours => (t!("cli.yours").into_owned(), false),
        Line::UpToDate => (t!("cli.upToDate").into_owned(), false),
        Line::LatestUnknown => (t!("cli.latestUnknown").into_owned(), false),
    }
}

impl Settings {
    /// The agent CLIs' versions as the engine has them (its cache; Check now reads the sources).
    pub(super) fn load_clis(&mut self, cx: &mut Context<Self>) {
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<CliState>>("/api/cli").await }).await;
            let _ = this.update(cx, |this, cx| {
                match got {
                    Ok(Ok(list)) => {
                        this.providers.clis = Some(list);
                        this.providers.clis_failed = false;
                    }
                    _ => this.providers.clis_failed = true,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Asks the sources now (`fresh`), then shows what they say.
    fn check_cli(&mut self, cx: &mut Context<Self>) {
        if self.providers.checking {
            return;
        }
        self.providers.checking = true;
        self.providers.cli_error = None;
        cx.notify();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Vec<CliState>>("/api/cli?fresh=1").await }).await;
            let _ = this.update(cx, |this, cx| {
                this.providers.checking = false;
                match got {
                    Ok(Ok(list)) => {
                        this.providers.clis = Some(list);
                        this.providers.clis_failed = false;
                    }
                    _ => this.providers.cli_error = Some(t!("cli.checkFailed").into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Installs (or updates) a CLI from its official source. Busy while it runs; the engine's message if it fails.
    fn install_cli(&mut self, program: &'static str, cx: &mut Context<Self>) {
        if self.providers.installing.is_some() {
            return;
        }
        let name = self
            .providers
            .clis
            .as_ref()
            .and_then(|l| l.iter().find(|s| s.id.to_string() == program))
            .map_or_else(|| program.to_string(), |s| s.name.clone());
        self.providers.installing = Some(program);
        self.providers.cli_error = None;
        cx.notify();
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                http.post::<_, Value>(&format!("/api/cli/{program}/install"), &json!({}))
                    .await
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.providers.installing = None;
                match got {
                    Ok(Ok(_)) => {
                        this.load_clis(cx);
                        this.store.update(cx, |s, cx| s.load(cx)); // the sign-ins and models follow the install
                    }
                    Ok(Err(e)) => {
                        this.providers.cli_error = Some(
                            e.body_json()
                                .and_then(|v| v["message"].as_str().map(str::to_string))
                                .unwrap_or_else(|| t!("providers.installFailed", name = name).into_owned()),
                        )
                    }
                    Err(_) => this.providers.cli_error = Some(t!("providers.installFailed", name = name).into_owned()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// Whether the engine says this CLI has an update (its provider's line then says so).
    pub(super) fn cli_update(&self, program: &str) -> bool {
        self.providers
            .clis
            .as_ref()
            .is_some_and(|l| l.iter().any(|s| s.id.to_string() == program && s.update))
    }

    /// A provider's CLI section: one line with its version and the move that fits, and what went wrong when it failed.
    pub(super) fn cli_section(
        &mut self,
        program: &'static str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let state = self
            .providers
            .clis
            .as_ref()
            .and_then(|l| l.iter().find(|s| s.id.to_string() == program))
            .cloned();
        let Some(state) = state else {
            return if self.providers.clis_failed {
                let view = cx.entity().downgrade();
                crate::ui::layout::retry_row(p, "cli-retry", t!("common.loadFailed").into_owned(), move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.load_clis(cx));
                })
                .into_any_element()
            } else {
                group(
                    t!("cli.title").into_owned(),
                    vec![crate::ui::skeleton::row(format!("cli-sk-{program}"), window, cx)],
                    p,
                )
                .into_any_element()
            };
        };
        let latest = state.latest.clone().unwrap_or_default();
        let (hint, warning) = words(&line_of(&state), &latest);
        let title = match &state.version {
            Some(v) => format!("{} {v}", state.name),
            None => state.name.clone(),
        };
        let view = cx.entity().downgrade();
        let control = if state.version.is_none() || state.update {
            let label = if state.version.is_some() {
                t!("cli.update", latest = latest).into_owned()
            } else {
                t!("providers.install").into_owned()
            };
            Button::new(SharedString::from(format!("cli-install-{program}")), label)
                .icon(IconName::Download)
                .variant(Variant::Primary)
                .size(Size::Sm)
                .disabled(self.providers.installing.is_some())
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.install_cli(program, cx));
                })
                .into_any_element()
        } else {
            Button::new(
                SharedString::from(format!("cli-check-{program}")),
                t!("cli.checkNow").into_owned(),
            )
            .icon(IconName::RefreshCw)
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .disabled(self.providers.checking)
            .on_click(move |_, _, cx| {
                let _ = view.update(cx, |this, cx| this.check_cli(cx));
            })
            .into_any_element()
        };
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(group(
                t!("cli.title").into_owned(),
                vec![row_warn(title, hint, warning, control, p)],
                p,
            ))
            .when_some(self.providers.cli_error.clone(), |d, e| {
                d.child(div().type_size(TypeScale::Body).text_color(p.danger).child(e))
            })
            .into_any_element()
    }

    /// Gemini CLI on its page: installed or not, the command to run (an npm package, it needs Node.js), and Check again.
    pub(super) fn gemini_cli(&mut self, installed: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let (title, hint) = if installed {
            (t!("providers.installed"), t!("providers.cliHints.gemini"))
        } else {
            (t!("providers.notInstalled"), t!("providers.cliInstallHints.gemini"))
        };
        let check = Button::new("gemini-check", t!("providers.checkAgain").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(cx.listener(|this, _, _, cx| this.store.update(cx, |s, cx| s.load(cx))))
            .into_any_element();
        group(
            t!("providers.cli").into_owned(),
            vec![row(title.into_owned(), hint.into_owned(), check, p)],
            p,
        )
        .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{Line, line_of};
    use crate::net::types::CliState;
    use serde_json::json;

    fn cli(value: serde_json::Value) -> CliState {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn a_cli_says_what_the_move_is_by_its_keeper_and_version() {
        let base = |version: serde_json::Value, latest: serde_json::Value, keeper: &str, update: bool, behind: bool| {
            cli(
                json!({ "id": "claude", "name": "Claude Code", "version": version, "latest": latest,
                "keeper": keeper, "update": update, "behind": behind }),
            )
        };
        assert_eq!(
            line_of(&base(json!(null), json!("1.0"), "zorel", false, false)),
            Line::NotInstalled
        );
        assert_eq!(
            line_of(&base(json!("1.0"), json!("1.0"), "self", false, false)),
            Line::SelfUpdates
        );
        assert_eq!(
            line_of(&base(json!("1.0"), json!("1.1"), "zorel", true, false)),
            Line::UpdateAvailable
        );
        assert_eq!(
            line_of(&base(json!("1.0"), json!("1.1"), "you", false, true)),
            Line::YoursBehind
        );
        assert_eq!(
            line_of(&base(json!("1.1"), json!("1.1"), "you", false, false)),
            Line::Yours
        );
        assert_eq!(
            line_of(&base(json!("1.1"), json!("1.1"), "zorel", false, false)),
            Line::UpToDate
        );
        assert_eq!(
            line_of(&base(json!("1.1"), json!(null), "zorel", false, false)),
            Line::LatestUnknown
        );
    }
}
