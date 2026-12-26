# 060 Parts of one work, each in its own copy

Status: implemented (2026-12-26, approved by the owner). Builds on 016 (an agent's own worktree), 055 and 058 (tasks and the team
lead). No migration: two optional fields in `AgentWorktree`.

## The problem

A lead gives two teammates a part each. Every task has its own chat, and the rule that kept two agents out of the same folder
(016) only looked inside one chat: both edited the project folder at once, over each other.

## What it does

1. **A copy per task.** A task that may edit by itself starts while another task edits the project folder: it gets a git worktree
   (016), filled with the folder's files as they are, uncommitted ones included. The first one at work keeps the project folder.
2. **Joined by the server.** When a task hands in its result, what it changed in its copy goes into the project folder with a
   three-way merge against the checkpoint both started from (`base`). Every file or none. **Never a commit, a stage or a branch
   of the person's**: the changes show in Diff. The copy and its branch go. The report says which files were joined.
3. **Not under someone's hands.** While the asker's chat or another of its tasks edits the project folder, the part is marked
   `ready` and joins when that turn ends, before the lead goes on, or at the next start of Zorel.
4. **A clash goes back to its agent.** Both sides changed the same place: the project stays as it is, the copy gets the project's
   files with the clash marked, and the agent that made the part gets a turn to settle it. The lead isn't told until it does. It
   counts in the chain's budget (`MAX_CHAIN_TURNS`). A copy with marks left is never joined.
5. **A part that failed or is blocked** stays in its copy, with Merge and Discard in its chat, and the report says so. Merge joins
   it the same way. Given the task again (`continues`), its agent goes on in that copy.
6. **Without git** (or no commit yet, or a project that is a folder inside a repository), the tasks take turns in the folder.

No model decides anything here; the merge runs in Zorel's own shadow repository (`workspace.ts`), never in the person's.

## Known limits

- Files git ignores (a `.env`, installed packages) aren't in the copy and don't come back from it; the agent is told. One the
  project's git follows all the same (a committed `dist/`) joins as any other.
- Two unrelated chats, or a lead that edits while its tasks run, still share the project folder, as before.
- A lead in a worktree of its own hands out tasks that work in the project folder, as before.
- Joining needs git 2.38 or later. With an older one the part stays in its copy, with its card.
- Turns of an agent that asks before each edit don't count as editing.
