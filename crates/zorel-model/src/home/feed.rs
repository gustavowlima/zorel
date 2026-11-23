// What Home shows under the box, decided without drawing (so it can be tested): each section's state in order, or one
// "Start here" block. Rules (design spec, phases 1–2 › Estados):
// - while the lists load, Pendências and Working now show their skeletons (never a false "all clear");
// - while the brief loads, its skeleton holds its place; a failed first read shows the reason and Try again;
// - a section with nothing in it isn't drawn;
// - with all three empty and everything loaded, "Start here" stands in for them.

/// Home's sections, top to bottom.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Section {
    NeedsYou,
    Working,
    Brief,
}

/// How a shown section draws.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shown {
    Loading,
    Failed,
    Rows,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HomeFeed {
    Sections(Vec<(Section, Shown)>),
    StartHere,
}

/// The brief ("Since your last brief") as Home knows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Brief {
    Loading,
    /// The first read failed (a later failure keeps what was shown).
    Failed,
    /// Read: how many rows it has.
    Rows(usize),
}

/// What the feed is decided from.
#[derive(Clone, Copy, Debug)]
pub struct Facts {
    /// The store's lists arrived (approvals, chats and their statuses).
    pub lists_loaded: bool,
    /// Approvals and questions waiting on the person.
    pub waiting: usize,
    /// Chats an agent works in now.
    pub working: usize,
    pub brief: Brief,
}

/// Whose work Home shows: the whole workspace's (Home proper), or one project's new chat, which is its own screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
    All,
    Project,
}

pub fn feed(f: Facts) -> HomeFeed {
    feed_in(Scope::All, f)
}

/// The feed for a scope. A project's new chat has no brief (the brief is the whole workspace's day) and no "Start here"
/// ideas: with nothing of the project to show, only the box is left. Its counts are the project's (the store counts).
pub fn feed_in(scope: Scope, f: Facts) -> HomeFeed {
    let list = |n: usize| match (f.lists_loaded, n) {
        (false, _) => Some(Shown::Loading),
        (true, 0) => None,
        (true, _) => Some(Shown::Rows),
    };
    let brief = match (scope, f.brief) {
        (Scope::Project, _) => None,
        (Scope::All, Brief::Loading) => Some(Shown::Loading),
        (Scope::All, Brief::Failed) => Some(Shown::Failed),
        (Scope::All, Brief::Rows(0)) => None,
        (Scope::All, Brief::Rows(_)) => Some(Shown::Rows),
    };
    let shown: Vec<(Section, Shown)> = [
        (Section::NeedsYou, list(f.waiting)),
        (Section::Working, list(f.working)),
        (Section::Brief, brief),
    ]
    .into_iter()
    .filter_map(|(section, shown)| shown.map(|s| (section, s)))
    .collect();
    match (scope, shown.is_empty()) {
        (Scope::All, true) => HomeFeed::StartHere,
        _ => HomeFeed::Sections(shown),
    }
}

/// The brief's rows: one per run that needs the person (until opened), one per run that found something, one for the
/// quiet runs, one for the next run.
pub fn brief_rows(needs: usize, found: usize, quiet: f64, next_run: bool) -> usize {
    needs + found + usize::from(quiet > 0.) + usize::from(next_run)
}

#[cfg(test)]
mod tests {
    use super::{Brief, Facts, HomeFeed, Section, Shown, brief_rows, feed};

    fn facts(lists_loaded: bool, waiting: usize, working: usize, brief: Brief) -> Facts {
        Facts {
            lists_loaded,
            waiting,
            working,
            brief,
        }
    }

    #[test]
    fn loading_shows_every_skeleton_never_an_empty_state() {
        assert_eq!(
            feed(facts(false, 0, 0, Brief::Loading)),
            HomeFeed::Sections(vec![
                (Section::NeedsYou, Shown::Loading),
                (Section::Working, Shown::Loading),
                (Section::Brief, Shown::Loading),
            ])
        );
    }

    #[test]
    fn start_here_only_when_everything_loaded_and_empty() {
        assert_eq!(feed(facts(true, 0, 0, Brief::Rows(0))), HomeFeed::StartHere);
        // Lists still loading, or the brief still loading: skeletons, not "Start here".
        assert_eq!(
            feed(facts(false, 0, 0, Brief::Rows(0))),
            HomeFeed::Sections(vec![
                (Section::NeedsYou, Shown::Loading),
                (Section::Working, Shown::Loading),
            ])
        );
        assert_eq!(
            feed(facts(true, 0, 0, Brief::Loading)),
            HomeFeed::Sections(vec![(Section::Brief, Shown::Loading)])
        );
    }

    #[test]
    fn a_failed_brief_says_so_instead_of_start_here() {
        assert_eq!(
            feed(facts(true, 0, 0, Brief::Failed)),
            HomeFeed::Sections(vec![(Section::Brief, Shown::Failed)])
        );
    }

    #[test]
    fn content_shows_every_section_in_order() {
        assert_eq!(
            feed(facts(true, 2, 1, Brief::Rows(3))),
            HomeFeed::Sections(vec![
                (Section::NeedsYou, Shown::Rows),
                (Section::Working, Shown::Rows),
                (Section::Brief, Shown::Rows),
            ])
        );
    }

    #[test]
    fn an_empty_section_is_not_drawn() {
        assert_eq!(
            feed(facts(true, 0, 1, Brief::Rows(0))),
            HomeFeed::Sections(vec![(Section::Working, Shown::Rows)])
        );
        assert_eq!(
            feed(facts(true, 1, 0, Brief::Rows(2))),
            HomeFeed::Sections(vec![(Section::NeedsYou, Shown::Rows), (Section::Brief, Shown::Rows)])
        );
    }

    #[test]
    fn the_brief_counts_needs_found_runs_quiet_runs_and_the_next_run() {
        assert_eq!(brief_rows(0, 0, 0., false), 0);
        assert_eq!(brief_rows(0, 0, 3., false), 1);
        assert_eq!(brief_rows(0, 2, 0., true), 3);
        assert_eq!(brief_rows(0, 2, 1., true), 4);
        assert_eq!(brief_rows(1, 2, 1., true), 5);
    }

    #[test]
    fn a_project_scope_never_shows_the_brief() {
        use super::{Scope, feed_in};
        assert_eq!(
            feed_in(Scope::Project, facts(true, 1, 1, Brief::Rows(3))),
            HomeFeed::Sections(vec![(Section::NeedsYou, Shown::Rows), (Section::Working, Shown::Rows)])
        );
        assert_eq!(
            feed_in(Scope::Project, facts(true, 0, 0, Brief::Failed)),
            HomeFeed::Sections(vec![])
        );
        assert_eq!(
            feed_in(Scope::Project, facts(true, 0, 0, Brief::Loading)),
            HomeFeed::Sections(vec![])
        );
    }

    #[test]
    fn a_project_scope_with_nothing_shows_no_start_here() {
        use super::{Scope, feed_in};
        assert_eq!(
            feed_in(Scope::Project, facts(true, 0, 0, Brief::Rows(0))),
            HomeFeed::Sections(vec![])
        );
        assert_eq!(feed(facts(true, 0, 0, Brief::Rows(0))), HomeFeed::StartHere);
        assert_eq!(
            feed_in(Scope::Project, facts(false, 0, 0, Brief::Rows(0))),
            HomeFeed::Sections(vec![
                (Section::NeedsYou, Shown::Loading),
                (Section::Working, Shown::Loading),
            ])
        );
    }
}
