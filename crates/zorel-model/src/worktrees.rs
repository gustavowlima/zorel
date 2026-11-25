// A channel's worktrees (spec 030): the state each one reads as in the side panel's Worktrees tab, and the counts of its
// summary line. Pure: no GPUI, tested here.
use crate::types::ChannelWorktree;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WorktreeState {
    /// Merging it would clash with the base: the agent is asked to resolve it first.
    Conflict,
    /// Its agent is working in it now.
    Working,
    /// It has work the base lacks and nobody is working in it.
    Ready,
    /// Nothing to join.
    Idle,
}

impl WorktreeState {
    /// The catalog key of the state's name (`worktrees.state<Key>`).
    pub fn key(self) -> &'static str {
        match self {
            WorktreeState::Conflict => "stateConflict",
            WorktreeState::Working => "stateWorking",
            WorktreeState::Ready => "stateReady",
            WorktreeState::Idle => "stateIdle",
        }
    }
}

/// How a worktree reads: a conflict first, then an agent at work in it, then work waiting to be joined.
pub fn state(w: &ChannelWorktree, working: bool) -> WorktreeState {
    if w.conflict {
        WorktreeState::Conflict
    } else if working {
        WorktreeState::Working
    } else if w.ahead > 0. || w.files > 0. {
        WorktreeState::Ready
    } else {
        WorktreeState::Idle
    }
}

/// Whether the worktree is an agent's own copy (it can be joined or discarded); the channel's own folder is not.
pub fn is_agents(w: &ChannelWorktree) -> bool {
    w.agent_id.is_some()
}

#[cfg(test)]
mod tests {
    use core::prelude::v1::test;
    use serde_json::json;

    use super::*;

    fn worktree(ahead: f64, files: f64, conflict: bool) -> ChannelWorktree {
        serde_json::from_value(json!({
            "agentId": "a1", "path": "/w", "branch": "zorel/x", "base": "main", "ahead": ahead, "behind": 0,
            "files": files, "added": 1, "removed": 0, "conflict": conflict
        }))
        .expect("a worktree")
    }

    #[test]
    fn a_conflict_outranks_work_in_progress_and_work_waiting() {
        assert_eq!(state(&worktree(2., 1., true), true), WorktreeState::Conflict);
        assert_eq!(state(&worktree(2., 1., false), true), WorktreeState::Working);
        assert_eq!(state(&worktree(2., 0., false), false), WorktreeState::Ready);
        assert_eq!(
            state(&worktree(0., 3., false), false),
            WorktreeState::Ready,
            "uncommitted files count too"
        );
        assert_eq!(state(&worktree(0., 0., false), false), WorktreeState::Idle);
    }
}
