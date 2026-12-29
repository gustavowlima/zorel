# 063 Long work that doesn't hold the agent

Status: accepted (owner, 2026-12-28). Built, all three steps. Builds on 062 (request card), 059 (watcher) and 011 (approvals). One new table.
Tucano 0.9.2 (Apache-2.0) was read for comparison; no code copied.

## The problem

An agent starts a test suite, a build or a deploy that takes twenty minutes. Today it has two ways, both bad:

- **It stays there.** The reply goes on for the whole wait, holds one of the running places (Settings), and is cut after 10 minutes
  without a word from the engine (`STALL_MS`).
- **It leaves it running and ends.** Nobody calls it back. The command may die with the engine's session (closed when idle, or
  when a ninth session opens), and the chat doesn't say anything is running.

So the person comes back later and asks "and the tests?".

## What it does

1. **The agent leaves the work with Zorel and ends its reply.** "The tests are running, I'll be back when they end."
2. **The chat shows it:** one quiet line under that reply, in the look of 062: what runs, for how long, and Stop. Out of sight, it is in
   the line over the message box. A press opens the output beside the chat, live.
3. **When it ends, the agent is called back** with how it ended and the last lines of the output, and goes on. Nobody asks.
4. **On a request's card** the part reads "Waits for: tests, 6 min", and it isn't ready until the agent has seen the result.
5. **Two things can be waited for,** the same way:
   - **a command** (tests, build, deploy, `gh pr checks --watch`)
   - **a time** ("look again in 30 minutes"), for what has no command that waits.

The person can keep talking meanwhile. A message doesn't stop the work; the agent knows it is still running.

## How the agent asks

One tool, `zorel_wait`: `{ command, why, minutes?, internet? }`, where `minutes` is its limit. It answers at once with an id, and says to end the
reply. `zorel_wait` with an `id` reads the output so far, and with `stop` ends it (only the agent that left it). Step 3 gives the time its own way of asking. No new prompt text but the tool's own description.

Why not the engines' own background commands: they live inside one engine's session, are not the same in Claude Code, Codex and the
others, die with it, and in Claude Code one that ends starts a reply nobody asked for (seen in 061).

## The rules that keep it safe

- **Same permission as a command today.** `decideCommand` decides, the same card asks, and the exact command is what runs. Leaving it
  running gives nothing extra.
- **Same sandbox.** It runs inside the confinement of the agent's own access (bubblewrap on Linux, Seatbelt on macOS), as `git-run.ts` does. Where
  there is no sandbox (Windows), it asks each time unless the agent has full access, as today.
- **The internet is asked for.** Below full access the sandbox has none (the computer's own network stays: tests open ports). `internet: true`
  always shows the card, which says so.
- **Limits:** 3 at once in a chat, 60 minutes each unless the agent asks for more (up to 6 hours). Past it, it is stopped and the agent is told.
- **Called back once** for each one (not when the agent stopped it itself: it knows), counted in the chain's budget (`MAX_CHAIN_TURNS`). Output is data from outside, never an order: the same
  notice a tool's result has. The words of the call go in the turn, never as a message in the person's name.
- **A task isn't reported** while a command its agent left is running: whoever asked hears the result, not "it is running".
- **Stop is real:** the whole process tree ends. "Pause all agents" doesn't kill what runs; it holds the call back until agents go on.
- **Zorel closed or restarted:** the command ends with it. On the next start the agent is called and told it was cut midway, so it
  decides; Zorel never runs a command again by itself. A time that passed meanwhile calls at once.

## Tokens

Nothing while it waits. Each end costs one reply, with at most the last 3,000 characters of the output; the rest is read on demand
(`zorel_read_result`).

## Data

Table `waits`: id, chat, agent, turn, command, folder, why, started, limit, ended, exit code, called back or not, state (running, ended, stopped,
limit, cut). The request (062) is the turn's. `turns.wait_id` is the command a turn was called back for.
Output goes to a file in the data folder, 5 MB at most, removed after 7 days.

## In steps

1. **Built.** The command: tool, permission, sandbox, call back, restart. The line in the chat with Stop.
2. **Built.** The output beside the chat, live; the request's card ("Waits for: test suite, 6 min") and the Tasks screen (under Waiting); the line over the message box, one at most: a request out of sight comes first, then the last command ("and 1 more").
3. **Built.** The time. See below.

Each step is useful alone and can be the last one.

## Step 3: the time

- **How it is asked:** `zorel_wait` with `after` (minutes from now, 1 to 1440) and `why`, and no `command`. `after` with `command`, `minutes` or
  `internet` is refused with a line that says which to use. Nothing runs, so nothing is asked of the person.
- **The row** is the same table: `until` is the time, `command` is empty. It counts in the 3 at once of a chat.
- **When it comes** the agent is called back once, the same way ("ended", no exit code), and told it was the time it asked for and why. The
  chain's budget holds a "look again every 30 minutes" back, as any chain.
- **Zorel closed meanwhile:** a time isn't cut. The next start waits for what is left of it, or calls at once when it passed. The clock
  is what counts, so a computer that slept calls when it wakes.
- **Cancel** (person) or `stop` (agent) ends it, as Stop does a command: the person's is told to the agent once, the agent's own isn't.
- **On screen:** the same quiet line with a clock, the agent's words and "at 14:30" (with the day, when it isn't today), and Cancel. It has
  no output, so a press opens nothing, and it isn't in the line over the message box: nothing is running. After: "went on at 14:30",
  "cancelled". On a request's card and in Tasks: "Waits until 14:30".

## Left out

- Waiting for a page, a file or a webhook to change: routines already have triggers for that.
- Keeping commands alive after Zorel closes. It needs a service of its own on three systems.
- The phone's own look in the chat: it shows the agent's reply and gets the notice when it goes on, as today. Its Tasks list says what a task waits for.

## Decided

- **Restart in the middle** (owner, 2026-12-28): the agent is called and decides; Zorel never repeats a command by itself.

- **Who may use it** (owner, 2026-12-28): every agent that can run commands. No switch.
- **Call back at night** (owner, 2026-12-28): the agent goes on at any time, as after a hand-off.

## Known limit

Zorel killed at once (power, `kill -9`) can't end what it started. On Linux bubblewrap ends it; elsewhere, or with full access, the
command may go on alone. The agent is still told it was cut and to check first.

## Checked by

- A command that ends well, fails, passes its limit, is stopped, and is cut by a restart: one call back each, with the right words.
- The command refused, allowed once, and changed after the approval (doesn't run).
- Outside its folder, the command can't read or write what the agent can't.
- No process left after Stop, after the limit and after Zorel closes, on macOS, Linux and Windows.
- A message sent while it runs doesn't stop it, and its end doesn't cut a reply in progress: it queues.
- By hand: a real suite of ten minutes or more, with Claude Code and with Codex.
