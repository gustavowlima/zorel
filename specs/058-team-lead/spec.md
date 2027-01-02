# 058 A lead that takes work to its end

Status: implemented. Builds on 027 (tasks), 053 (reviews) and 055 (hand-offs). Migrations: `chats.task_turn`,
`chats.task_report`, `turns.follow_up`; `tasks.checks`, `tasks.tree`. Contract: `Task.checks` (optional). agentes.chat (AGPL) was read for comparison; no code copied.

The lead is a chat's first member. It leads any kind of work: code, content, research, operations.

1. **It gets the demand.** A message that calls no one goes to the lead (or on with the teammate it was talking to), no longer
   to whoever the router picked. Only an @team call is still routed.
2. **It is told so.** `LEAD_RULE`: the goal on the board, parts handed out with what counts as done, results checked, the goal
   closed when it's met. `TEAM_WORK_RULE`, for every agent of a team's chat: start when asked, never answer with only a plan,
   decide what can be undone, ask only for what only the person can decide. A chat with one agent gets neither.
3. **It sees the board.** The open tasks, who has them, their state and age come with each of its turns (`boardText`, 20 at
   most); `zorel_task` has `list`, and `update` takes `status`: `waiting` (only the person can move it) or `open`.
4. **One wake.** Tasks started in one turn call their asker once, when the last reports. Each result shows as it comes. One that
   is blocked or ended without an answer calls it at once. Reports it hasn't read move to the end of the chat, in order, so a
   live session reads them all.
5. **It doesn't stop halfway.** When a team's chat goes quiet, with no task awaited, and an agent's own entry is still open on
   the board, that agent gets a turn of its own (`followUp`; no message shows). Up to `MAX_STALL` times with nothing started or
   closed in between; then the chat says it stopped, with Continue. Not after a failure, a Stop, or `NOTHING_TO_REPORT`; not
   for a goal set to waiting; never for a task the person wrote.
6. **A card nobody answers doesn't hold the team.** After `HELD.ms` (5 minutes) with no answer to a card in a task, the agent
   waiting for that task gets a turn for what doesn't depend on it, once per turn of the task (`heldUp`). The board says
   "waiting for the user's OK". That task no longer holds back the results of the parts started with it. The card doesn't
   change: only the person can approve it, it expires at 30 minutes, and the lead is told not to do that step another way.
7. **The check (optional, off).** Who answers › Lead's check: weekdays, every day or every hour. It is a routine that runs in the
   chat, so it has the routines' caps, history and quiet runs. It moves with the lead.
8. **What counts as done.** A task has a list of 1 to 8 items (`done_when` in `zorel_task` and `zorel_start_task`), required for
   an agent's own goal in a team's chat. Its agent, or who handed it out, marks each with its proof (`action check`). A report
   of done with an item unproven is recorded as `partial`, and the asker reads which. Items are added later, never removed. A
   task's answer without its `Status:` line is taken as a word along the way: its agent gets one more turn to hand the result in.
9. **Closing a goal** (`turn-tools/tasks.ts` `notYet`): every item has its proof; no part it waits for is at work; when two or more
   parts were handed out and someone other than their only maker is there to look, the last review since the goal is `approved`
   (work sent back counts once: with `continues`, or by mentioning the same teammate again);
   and no file of the project changed since that review was asked (`tasks.tree`, a checkpoint). A review asked but not approved
   holds it too. The goal's parts then close with it (`blocked` and never begun as dropped). With another goal of the same agent
   open in the chat, this waits for the last one, as parts are tied to a goal by time alone. The person can always close it in Tasks.
10. **Whose work it is.** `LEAD_RULE`: work in a teammate's field goes to that teammate.
11. **Looking at the page.** On a team server each browser profile has its own way out, which reaches a local port only when it is
   a preview (`zorel_preview`, Run) of a chat it has a tab in, or of the same work (`runtime/previews.ts`).
12. **Limits.** A result's wake and a follow-up count in the chain's budget (`MAX_CHAIN_TURNS`, 30 since the person's last
   message); before, a result's wake didn't. Approvals, access levels, open-task and depth limits are unchanged.

## Known limits

- A proof is the agent's word: the server checks that there is one, not that it is true. The review is what looks at it.
- A change outside the project's folder (an artifact, a connector) after an approval isn't noticed; a change another chat makes
  in the same folder is, and asks for one more review.
- Whether a lead writes the goal down and splits it well is up to its model: the server only acts on what is on the board.
- Parts started in one turn wait for the slowest one, unless one is stuck or its card is unanswered.
- A card in the lead's own turn, or in a teammate's answer to an @mention, still waits where it is. In a task given from
  another task, only the agent right above is told.
- The check of a lead changed outside "Who answers" stays with the old one until it's saved again.
