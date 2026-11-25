// The app's update (row 1.12, spec 022 Phase 5): Velopack checks the release feed at start and every 6 hours, downloads
// a newer release in the background, and shows it in the sidebar (ui/update_card.rs). Restart applies it, but the swap
// waits while a turn runs on this computer (spec 022, US4); then the updater waits for Zorel to exit, swaps the app and
// starts it again. Outside a Velopack install (`cargo run`) or without a feed there is no manager: nothing is checked
// and the state stays Idle. The decisions are the pure `next` below; the rest is the glue to Velopack and the tasks.
// Quitting installs a downloaded release without starting it again (`Event::Quit`, from `install`'s quit hook). `update_now`
// is the hidden `--update-now` run: the same model with no window, for the end-to-end test (.agent/memory/desktop.md).
use std::{collections::BTreeSet, time::Duration};

use gpui_kit::*;
use velopack::{UpdateCheck, UpdateInfo, UpdateManager, VelopackAsset, sources::HttpSource};

/// The release feed (the directory the packages are published to). Set when the app is built for a release (the
/// packaging job); unset, the app never checks.
const FEED: Option<&str> = option_env!("ZOREL_UPDATE_URL");
/// The feed is checked at start and then this often.
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// What the update shows: nothing, a download, a finished download waiting for Restart, a restart waiting for the
/// running turns, an install under way, or an install that failed (Retry starts it again).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Phase {
    Idle,
    Downloading { version: String, percent: i16 },
    Ready { version: String },
    Waiting { version: String },
    Installing { version: String },
    Failed { version: String, reason: String },
}

/// What a check the person asked for said (About › Check for updates): the feed has no newer release, it has one, the
/// check failed, there is no feed to ask (a dev build, or no update model), or the app is installed but its build has
/// no feed, so it can never update itself (the person gets the new version from the site).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    Latest,
    Found,
    Failed,
    Unsupported,
    NoFeed,
}

/// The answer when there is no manager: an installed Zorel built without a feed gets `NoFeed`; a dev build (not
/// installed), or an installed one whose feed is set, gets `Unsupported`.
fn answer_without_manager(installed: bool, has_feed: bool) -> Answer {
    if installed && !has_feed {
        Answer::NoFeed
    } else {
        Answer::Unsupported
    }
}

/// Whether this process runs from an installed Velopack release (its manifest is where Velopack puts it).
fn installed() -> bool {
    velopack::locator::auto_locate_app_manifest(velopack::locator::LocationContext::FromCurrentExe).is_ok()
}

/// What a check's result says (`Updates::checked` acts on the same result).
fn answer_of(checked: &Result<UpdateCheck, velopack::Error>) -> Answer {
    match checked {
        Ok(UpdateCheck::UpdateAvailable(_)) => Answer::Found,
        Ok(_) => Answer::Latest,
        Err(_) => Answer::Failed,
    }
}

/// What happened: the feed answered, a download moved or ended, the person pressed Restart, the turns ended, Zorel is
/// quitting, or the updater didn't start.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    Found(String),
    NoUpdate,
    Progress(i16),
    Downloaded,
    DownloadFailed,
    Restart,
    TurnsDone,
    Quit,
    Failed(String),
}

/// The work an event starts: the download, or the updater, which waits for Zorel to exit and installs the release.
/// `Apply` starts Zorel again afterwards (Restart), `ApplyOnQuit` leaves it closed (quitting).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Effect {
    Download,
    Apply,
    ApplyOnQuit,
}

/// The next phase for an event, and the work it starts. `turns` says whether a turn runs on this computer right now.
pub fn next(phase: &Phase, event: Event, turns: bool) -> (Phase, Option<Effect>) {
    use Phase::*;
    match (phase, event) {
        (Idle, Event::Found(version)) => (Downloading { version, percent: 0 }, Some(Effect::Download)),
        // A newer release than the one held replaces it; the same release is not downloaded twice.
        (Downloading { version: held, .. } | Ready { version: held }, Event::Found(version)) if *held != version => {
            (Downloading { version, percent: 0 }, Some(Effect::Download))
        }
        (Downloading { version, .. }, Event::Progress(percent)) => (
            Downloading {
                version: version.clone(),
                percent,
            },
            None,
        ),
        (Downloading { version, .. }, Event::Downloaded) => (
            Ready {
                version: version.clone(),
            },
            None,
        ),
        // The next check tries the download again.
        (Downloading { .. }, Event::DownloadFailed) => (Idle, None),
        (Ready { version } | Failed { version, .. }, Event::Restart) => restart(version.clone(), turns),
        (Waiting { version }, Event::TurnsDone) if !turns => (
            Installing {
                version: version.clone(),
            },
            Some(Effect::Apply),
        ),
        // Quitting installs what is downloaded, turns or not: the engine stops with Zorel. Zorel is not started again.
        (Ready { version } | Waiting { version }, Event::Quit) => (
            Installing {
                version: version.clone(),
            },
            Some(Effect::ApplyOnQuit),
        ),
        (Installing { version }, Event::Failed(reason)) => (
            Failed {
                version: version.clone(),
                reason,
            },
            None,
        ),
        (current, _) => (current.clone(), None),
    }
}

/// Restart: applied at once when no turn runs, otherwise the install waits for the turns to end.
fn restart(version: String, turns: bool) -> (Phase, Option<Effect>) {
    if turns {
        (Phase::Waiting { version }, None)
    } else {
        (Phase::Installing { version }, Some(Effect::Apply))
    }
}

/// The chats running a turn on this computer, as the local store reports them (app.rs `Root::start`). The update waits
/// for them, so a swap never stops a turn in progress.
#[derive(Default)]
pub struct Turns(BTreeSet<String>);

impl Global for Turns {}

impl Turns {
    /// Makes `chats` the running set. Observers hear of it only when the set changes.
    pub fn sync(cx: &mut App, chats: BTreeSet<String>) {
        if cx.try_global::<Turns>().is_none_or(|turns| turns.0 != chats) {
            cx.set_global(Turns(chats));
        }
    }

    /// Makes `chats` one place's running set (each workspace's store reports its own), keeping the other places'.
    pub fn sync_place(cx: &mut App, place: &str, chats: BTreeSet<String>) {
        let prefix = format!("{place}\u{0}");
        let mut all: BTreeSet<String> = cx
            .try_global::<Turns>()
            .map(|t| t.0.iter().filter(|c| !c.starts_with(&prefix)).cloned().collect())
            .unwrap_or_default();
        all.extend(chats.into_iter().map(|c| format!("{prefix}{c}")));
        Self::sync(cx, all);
    }

    fn running(cx: &App) -> bool {
        cx.try_global::<Turns>().is_some_and(|turns| !turns.0.is_empty())
    }
}

/// The update's model: the phase the card shows, and the Velopack calls behind it.
pub struct Updates {
    phase: Phase,
    /// None when there is nothing to update (no feed, or not a Velopack install): then no check runs.
    manager: Option<UpdateManager>,
    /// The release the last check found: what the download fetches.
    release: Option<UpdateInfo>,
    /// The downloaded package: what Restart applies.
    package: Option<VelopackAsset>,
    /// Whether a turn runs on this computer (from `Turns`).
    turns: bool,
    _turns_watch: Subscription,
    _every_check: Task<()>,
}

/// The app's one update model, made by `install`.
#[derive(Clone)]
struct Handle(Entity<Updates>);

impl Global for Handle {}

/// Every change of phase is emitted, so a caller that drives the model (`update_now`) hears each result.
impl EventEmitter<Event> for Updates {}

/// The update model for the sidebar's card and rail mark (None until `install` has run).
pub fn model(cx: &App) -> Option<Entity<Updates>> {
    cx.try_global::<Handle>().map(|handle| handle.0.clone())
}

/// Sets up the update: Velopack's manager (when this is an installed release), then a check now and every 6 hours.
pub fn install(cx: &mut App) {
    if cx.try_global::<Turns>().is_none() {
        cx.set_global(Turns::default());
    }
    let model = cx.new(|cx| Updates::new(manager(), cx));
    cx.set_global(Handle(model.clone()));
    // Quitting by any road (⌘Q, the menus, the tray, the system's own): a downloaded release is installed as Zorel exits.
    cx.on_app_quit(|cx| {
        quitting(cx);
        async {}
    })
    .detach();
    model.update(cx, |updates, cx| updates.start(cx));
}

/// Zorel is quitting: a downloaded release goes to Velopack's updater, which installs it once Zorel has exited.
fn quitting(cx: &mut App) {
    if let Some(model) = model(cx) {
        model.update(cx, |updates, cx| updates.send(Event::Quit, cx));
    }
}

/// The hidden flag (main.rs) that runs the update with no window: see `update_now`.
pub const NOW: &str = "--update-now";

/// `--update-now`: the update with no window, for the end-to-end test (.agent/memory/desktop.md). It drives the same
/// model as the card: check and download, then quit, which installs the download (`install`'s quit hook). It does not
/// restart: Velopack's macOS updater relaunches with `open`, which doesn't carry this process's environment. It prints
/// each step. The process ends after the quit (0), when nothing newer is out (0), or on a failure (1).
pub fn update_now() {
    if !crate::shell::single_instance::claim() {
        fail("Zorel is running; quit it first");
    }
    gpui_kit::application().with_quit_mode(QuitMode::Explicit).run(|cx| {
        install(cx);
        let Some(model) = model(cx) else { fail("no update feed") };
        let Some(version) = model.read(cx).current_version() else {
            fail("this is not an installed Zorel with an update feed")
        };
        println!("update: installed {version}");
        cx.subscribe(&model, |_, event: &Event, cx| match event {
            Event::Found(version) => println!("update: {version} found"),
            Event::Downloaded => {
                println!("update: downloaded; quitting installs it");
                cx.quit();
            }
            Event::NoUpdate => {
                println!("update: nothing newer");
                cx.quit();
            }
            Event::DownloadFailed => fail("the download failed"),
            Event::Failed(reason) => fail(reason),
            _ => {}
        })
        .detach();
    });
}

fn fail(message: &str) -> ! {
    eprintln!("update: {message}");
    std::process::exit(1)
}

/// Velopack's manager for this install; None without a feed, or outside a Velopack install (a `cargo run` build).
fn manager() -> Option<UpdateManager> {
    let feed = FEED.filter(|feed| !feed.trim().is_empty())?;
    match UpdateManager::new(HttpSource::new(feed), None, None) {
        Ok(manager) => Some(manager),
        Err(velopack::Error::NotInstalled(_)) => None,
        Err(e) => {
            eprintln!("updates: {e}");
            None
        }
    }
}

impl Updates {
    fn new(manager: Option<UpdateManager>, cx: &mut Context<Self>) -> Self {
        let turns_watch = cx.observe_global::<Turns>(|this, cx| {
            let running = Turns::running(cx);
            this.turns_changed(running, cx);
        });
        // A release downloaded before this start (not applied yet) is ready to restart into.
        let package = manager.as_ref().and_then(|m| m.get_update_pending_restart());
        let phase = package.as_ref().map_or(Phase::Idle, |p| Phase::Ready {
            version: p.Version.clone(),
        });
        Self {
            phase,
            manager,
            release: None,
            package,
            turns: false,
            _turns_watch: turns_watch,
            _every_check: Task::ready(()),
        }
    }

    /// What the card and the rail show now.
    pub fn phase(&self) -> &Phase {
        &self.phase
    }

    /// The version installed now (Velopack's manifest); None when this is not an installed release.
    pub fn current_version(&self) -> Option<String> {
        self.manager.as_ref().map(UpdateManager::get_current_version_as_string)
    }

    /// Starts the checks (none without a manager): now, then every `CHECK_EVERY`.
    fn start(&mut self, cx: &mut Context<Self>) {
        if self.manager.is_none() {
            return;
        }
        self._every_check = cx.spawn(async move |this, cx| {
            loop {
                let Ok(check) = this.update(cx, |updates, cx| updates.check(cx)) else {
                    return;
                };
                check.detach();
                cx.background_executor().timer(CHECK_EVERY).await;
            }
        });
    }

    /// Asks the feed now (on a thread of its own: Velopack's calls block) and returns what it answered, for About's
    /// Check for updates. A newer release starts its download, as the periodic check does (`checked`). With no manager
    /// (a dev build) nothing is asked.
    pub fn check(&mut self, cx: &mut Context<Self>) -> Task<Answer> {
        let Some(manager) = self.manager.clone() else {
            let has_feed = FEED.is_some_and(|feed| !feed.trim().is_empty());
            return Task::ready(answer_without_manager(installed(), has_feed));
        };
        cx.spawn(async move |this, cx| {
            let checked = cx
                .background_executor()
                .spawn(async move { manager.check_for_updates() })
                .await;
            let answer = answer_of(&checked);
            let _ = this.update(cx, |updates, cx| updates.checked(checked, cx));
            answer
        })
    }

    fn checked(&mut self, checked: Result<UpdateCheck, velopack::Error>, cx: &mut Context<Self>) {
        let event = match checked {
            Ok(UpdateCheck::UpdateAvailable(release)) => {
                let version = release.TargetFullRelease.Version.clone();
                self.release = Some(*release);
                Event::Found(version)
            }
            Ok(_) => Event::NoUpdate,
            Err(e) => {
                eprintln!("update check: {e}");
                return;
            }
        };
        self.send(event, cx);
    }

    /// Applies an event to the phase, then starts the work it asks for.
    fn send(&mut self, event: Event, cx: &mut Context<Self>) {
        let heard = event.clone();
        let (phase, effect) = next(&self.phase, event, self.turns);
        self.phase = phase;
        cx.notify();
        cx.emit(heard);
        match effect {
            Some(Effect::Download) => self.download(cx),
            Some(Effect::Apply) => self.apply(cx),
            Some(Effect::ApplyOnQuit) => self.apply_on_quit(),
            None => {}
        }
    }

    /// Downloads the release. Velopack reports progress on a std channel; a thread relays it to the foreground.
    fn download(&mut self, cx: &mut Context<Self>) {
        let (Some(manager), Some(release)) = (self.manager.clone(), self.release.clone()) else {
            return self.send(Event::DownloadFailed, cx);
        };
        let (progress, velopack_progress) = std::sync::mpsc::channel::<i16>();
        let (relay, mut relayed) = tokio::sync::mpsc::unbounded_channel::<i16>();
        std::thread::spawn(move || {
            for percent in velopack_progress {
                if relay.send(percent).is_err() {
                    break;
                }
            }
        });
        let download = cx
            .background_executor()
            .spawn(async move { manager.download_updates(&release, Some(progress)) });
        cx.spawn(async move |this, cx| {
            while let Some(percent) = relayed.recv().await {
                if this
                    .update(cx, |updates, cx| updates.send(Event::Progress(percent), cx))
                    .is_err()
                {
                    return;
                }
            }
            let done = download.await;
            let _ = this.update(cx, |updates, cx| updates.downloaded(done, cx));
        })
        .detach();
    }

    fn downloaded(&mut self, done: Result<(), velopack::Error>, cx: &mut Context<Self>) {
        let event = match done {
            Ok(()) => {
                self.package = self.manager.as_ref().and_then(|m| m.get_update_pending_restart());
                if self.package.is_some() {
                    Event::Downloaded
                } else {
                    eprintln!("update download: the package is missing after the download");
                    Event::DownloadFailed
                }
            }
            Err(e) => {
                eprintln!("update download: {e}");
                Event::DownloadFailed
            }
        };
        self.send(event, cx);
    }

    /// Hands the package to Velopack's updater, which waits for Zorel to exit, swaps the app and starts it again. Zorel
    /// quits now, with its engine (the updater doesn't wait for turns: `restart` already did). The quit runs after this
    /// borrow of the model ends, since its quit hook (`install`) reads the model.
    fn apply(&mut self, cx: &mut Context<Self>) {
        let (Some(manager), Some(package)) = (self.manager.clone(), self.package.clone()) else {
            return self.send(Event::Failed("the package is missing".into()), cx);
        };
        match manager.wait_exit_then_apply_updates(&package, true, true, Vec::<String>::new()) {
            Ok(()) => cx.defer(crate::shell::quit::quit_now),
            Err(e) => self.send(Event::Failed(e.to_string()), cx),
        }
    }

    /// Quitting: the package goes to the updater, which installs it once Zorel has exited. Zorel is not started again,
    /// so the next start finds the new release installed.
    fn apply_on_quit(&self) {
        let (Some(manager), Some(package)) = (self.manager.clone(), self.package.clone()) else {
            return;
        };
        if let Err(e) = manager.wait_exit_then_apply_updates(&package, true, false, Vec::<String>::new()) {
            eprintln!("update on quit: {e}");
        }
    }

    /// Restart pressed (or Retry): applies now, or waits for the running turns (`next`).
    pub fn restart(&mut self, cx: &mut Context<Self>) {
        self.send(Event::Restart, cx);
    }

    fn turns_changed(&mut self, running: bool, cx: &mut Context<Self>) {
        self.turns = running;
        if !running {
            self.send(Event::TurnsDone, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{cell::Cell, collections::BTreeSet, rc::Rc};

    use gpui_kit::{AppContext as _, TestAppContext};
    use velopack::{UpdateCheck, UpdateInfo, VelopackAsset};

    use super::{Answer, Effect, Event, Phase, Turns, answer_of, next};

    #[test]
    fn a_check_answers_what_the_feed_said() {
        assert_eq!(answer_of(&Ok(UpdateCheck::NoUpdateAvailable)), Answer::Latest);
        let found = UpdateInfo {
            TargetFullRelease: VelopackAsset::default(),
            BaseRelease: None,
            DeltasToTarget: Vec::new(),
            IsDowngrade: false,
        };
        assert_eq!(
            answer_of(&Ok(UpdateCheck::UpdateAvailable(Box::new(found)))),
            Answer::Found
        );
        assert_eq!(
            answer_of(&Err(velopack::Error::FileNotFound(std::path::PathBuf::new()))),
            Answer::Failed
        );
    }

    #[gpui_kit::test]
    async fn a_check_without_a_feed_is_unsupported_and_asks_nothing(cx: &mut TestAppContext) {
        // A test build has no feed (ZOREL_UPDATE_URL is unset) and so no manager: the answer is at once.
        let model = cx.update(|cx| cx.new(|cx| super::Updates::new(None, cx)));
        let check = cx.update(|cx| model.update(cx, |updates, cx| updates.check(cx)));
        assert_eq!(check.await, Answer::Unsupported);
    }

    #[test]
    fn an_installed_build_without_a_feed_says_so_and_a_dev_build_says_unsupported() {
        // Installed, no feed built in: it can never update itself, so the person is told to download the new version.
        assert_eq!(super::answer_without_manager(true, false), Answer::NoFeed);
        // A dev build (not installed) has nothing to ask, feed or not.
        assert_eq!(super::answer_without_manager(false, false), Answer::Unsupported);
        assert_eq!(super::answer_without_manager(false, true), Answer::Unsupported);
        // Installed with a feed but no manager (the manager failed): not a missing feed.
        assert_eq!(super::answer_without_manager(true, true), Answer::Unsupported);
    }

    #[gpui_kit::test]
    fn the_running_turns_are_what_the_store_reports_and_observers_hear_only_a_change(cx: &mut TestAppContext) {
        let heard = Rc::new(Cell::new(0));
        let counter = heard.clone();
        // Each step is its own update: observers run when an update ends, so two changes in one would be heard once.
        cx.update(|cx| {
            cx.observe_global::<Turns>(move |_| counter.set(counter.get() + 1))
                .detach()
        });
        let chat = BTreeSet::from(["chat-1".to_string()]);
        cx.update(|cx| Turns::sync(cx, chat.clone()));
        cx.update(|cx| assert!(Turns::running(cx), "a chat with a running turn holds the update"));
        assert_eq!(heard.get(), 1, "the first running turn is a change");
        cx.update(|cx| Turns::sync(cx, chat));
        assert_eq!(heard.get(), 1, "the same set is no change");
        cx.update(|cx| Turns::sync(cx, BTreeSet::new()));
        cx.update(|cx| assert!(!Turns::running(cx), "no running turn lets it swap"));
        assert_eq!(heard.get(), 2, "the turns ending is a change");
    }

    fn downloading(version: &str, percent: i16) -> Phase {
        Phase::Downloading {
            version: version.into(),
            percent,
        }
    }

    fn ready(version: &str) -> Phase {
        Phase::Ready {
            version: version.into(),
        }
    }

    #[test]
    fn a_newer_release_is_downloaded_once() {
        let (phase, effect) = next(&Phase::Idle, Event::Found("2.0".into()), false);
        assert_eq!(phase, downloading("2.0", 0));
        assert_eq!(effect, Some(Effect::Download));
        let (again, effect) = next(&phase, Event::Found("2.0".into()), false);
        assert_eq!(again, phase, "the release already downloading is not started again");
        assert_eq!(effect, None);
    }

    #[test]
    fn a_newer_release_replaces_the_one_being_downloaded() {
        let (phase, effect) = next(&downloading("2.0", 40), Event::Found("2.1".into()), false);
        assert_eq!(phase, downloading("2.1", 0));
        assert_eq!(effect, Some(Effect::Download));
    }

    #[test]
    fn progress_moves_the_meter_and_a_finished_download_is_ready() {
        let (phase, effect) = next(&downloading("2.0", 0), Event::Progress(55), false);
        assert_eq!(phase, downloading("2.0", 55));
        assert_eq!(effect, None);
        let (phase, effect) = next(&phase, Event::Downloaded, false);
        assert_eq!(phase, ready("2.0"));
        assert_eq!(effect, None);
    }

    #[test]
    fn a_failed_download_goes_idle_and_the_next_check_tries_again() {
        let (phase, _) = next(&downloading("2.0", 30), Event::DownloadFailed, false);
        assert_eq!(phase, Phase::Idle);
        let (_, effect) = next(&phase, Event::Found("2.0".into()), false);
        assert_eq!(effect, Some(Effect::Download));
    }

    #[test]
    fn restart_applies_at_once_when_no_turn_runs() {
        let (phase, effect) = next(&ready("2.0"), Event::Restart, false);
        assert_eq!(phase, Phase::Installing { version: "2.0".into() });
        assert_eq!(effect, Some(Effect::Apply));
    }

    #[test]
    fn restart_waits_for_the_running_turns_and_then_applies() {
        let (waiting, effect) = next(&ready("2.0"), Event::Restart, true);
        assert_eq!(waiting, Phase::Waiting { version: "2.0".into() });
        assert_eq!(effect, None, "the swap waits for the turns (spec 022, US4)");
        let (still, effect) = next(&waiting, Event::TurnsDone, true);
        assert_eq!(still, waiting, "a turn is still running");
        assert_eq!(effect, None);
        let (installing, effect) = next(&waiting, Event::TurnsDone, false);
        assert_eq!(installing, Phase::Installing { version: "2.0".into() });
        assert_eq!(effect, Some(Effect::Apply));
    }

    #[test]
    fn a_failed_install_offers_retry_which_starts_it_again() {
        let installing = Phase::Installing { version: "2.0".into() };
        let (failed, effect) = next(&installing, Event::Failed("no updater".into()), false);
        assert_eq!(
            failed,
            Phase::Failed {
                version: "2.0".into(),
                reason: "no updater".into()
            }
        );
        assert_eq!(effect, None);
        let (retried, effect) = next(&failed, Event::Restart, false);
        assert_eq!(retried, installing);
        assert_eq!(effect, Some(Effect::Apply));
    }

    #[test]
    fn a_check_that_finds_nothing_leaves_a_held_release_alone() {
        let (phase, effect) = next(&ready("2.0"), Event::NoUpdate, false);
        assert_eq!(phase, ready("2.0"));
        assert_eq!(effect, None);
        let (phase, effect) = next(&Phase::Idle, Event::TurnsDone, false);
        assert_eq!(phase, Phase::Idle);
        assert_eq!(effect, None, "turns ending only matter to a waiting restart");
    }

    #[test]
    fn quitting_installs_a_downloaded_release_without_starting_it_again() {
        let (phase, effect) = next(&ready("2.0"), Event::Quit, false);
        assert_eq!(phase, Phase::Installing { version: "2.0".into() });
        assert_eq!(effect, Some(Effect::ApplyOnQuit), "quitting leaves Zorel closed");
        // A restart that waited for the turns is installed on quit too: quitting stops the engine, so the turns end.
        let waiting = Phase::Waiting { version: "2.0".into() };
        let (phase, effect) = next(&waiting, Event::Quit, true);
        assert_eq!(phase, Phase::Installing { version: "2.0".into() });
        assert_eq!(effect, Some(Effect::ApplyOnQuit));
        // The turns ending after the quit don't start a second install (it would start Zorel again).
        let (again, effect) = next(&phase, Event::TurnsDone, false);
        assert_eq!(again, phase);
        assert_eq!(effect, None);
        // A download still running is not installed, and nothing is held without a download.
        let (still, effect) = next(&downloading("2.0", 40), Event::Quit, false);
        assert_eq!(still, downloading("2.0", 40));
        assert_eq!(effect, None);
        let (idle, effect) = next(&Phase::Idle, Event::Quit, false);
        assert_eq!(idle, Phase::Idle);
        assert_eq!(effect, None);
    }
}
