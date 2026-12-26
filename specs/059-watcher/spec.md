# 059 The watcher and its diary

Status: implemented (2026-12-26, approved by the owner). Builds on 058 (team lead), 046/047 (recovery) and 033 (the `signals` log). First step of
"Zorel follows everything"; the next one (Zorel answering about all projects) reads this diary. No migration, no new table.

## The problem

When a team's chat went quiet, the server called the agent of an open goal again (058), except after a failure. So a lead whose
last reply failed left the goal open and nobody went on, unless every account was at its limit before it did anything.

## What it does

1. **Tries again.** An agent's reply fails in a team's chat (two agents or more) with a goal open on the board: the chat gets a
   time to go on, in the field that already served usage limits (`chats.resume_at`): 1, 5 and 15 minutes after each failure in a
   row, or the reset of the limit. The chat shows the time, with Cancel. The person's message cancels it too, and so does the
   agent being called for anything else.
2. **When the time comes** (the routines' tick), the agent that failed is called with what it was answering. Not when the goal was
   closed or set to waiting, someone is at work, or a part still reports back (that wakes it by itself). It counts in the chain's
   budget (`MAX_CHAIN_TURNS`), and no message is written as if the person did.
3. **Or tells the person.** Sign-in, billing, the agent's own token budget or reply limit, a loop, a restart in the middle of a
   step that may have happened, or three tries without an answer: nothing is retried, and the phone hears "needs you".
4. **Keeps a diary.** `work.failed`, `work.again` and `work.stopped` (no progress, or out of turns) go to `signals` with source
   `zorel`, for whoever the chat works for: chat, agent, reason, next try. Never words of the conversation. Kept 30 days.
   `GET /api/diary` gives the last 7, only the caller's own, of chats they still see.
5. **Shows it** in Notifications, by day, with the closed tasks and expired requests.

No model decides anything here.

## Known limits

- A chat with one agent, or a team that failed before writing a goal, isn't tried again: the diary says it failed, and Retry is in the chat.
  At its usage limit it still goes on by itself, as before.
- A failure the engine doesn't explain is tried again too, up to three times.
- The computer's own notifications don't say it; the phone's do.
