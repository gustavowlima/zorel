# 066 The team behind a request, as a map

Status: accepted (owner, 2027-01-01, from a drawing that could be pressed). Builds on 035 (the trace of a reply). No new table.

## The problem

One request can put many agents to work: some answer in the chat, others get a task with a chat of its own, and these hand out parts
too. The person saw one reply and a list of tasks. Who asked whom, who works now, who waits for them and what each one delivered
was spread over many chats, and the trace of a reply showed only its own chat.

## What it does

1. **One read.** `GET /api/turns/:id/trace` gathers all that was done for the request: the chat's turns and every task handed out, as
   deep as it went. `turns` has the whole team, so **Time** shows it too, and `parts` says who asked whom, how each stands, its time,
   cost, checks, files and result.
2. **Map | Time.** With more than one part, the trace window opens on the map: who leads on top, a card for each part under who asked
   for it, and a line that moves while someone works. A card says who, one line of the task and its state. The foot says
   "3 of 7 · 2 min 24 s" (who leads isn't counted).
3. **A press on a card opens that part** beside the map (on a phone, from below): what it asks you, with the same buttons as in the
   chat; what it does now; what it delivered, its files and what shows each check; or why it failed. Model and tokens stay folded.
   Open conversation goes to its chat; Stop is the same stop as there.
4. **It opens** from a reply's Details, and from a quiet "See the team at work" over the message box while a team works. One agent
   alone has only Time, as before.

## What it never does

- Show anything of a chat the person can't see: that part is left out, with all that came of it.
- Count twice: a part's time is the time its work covered, each moment once; its cost is its own turns'.
- Change the work: cards don't move or connect, and there is no box to write to an agent.

## Decisions

- **The same canvas as the routines** (React Flow behind `components/flow-canvas.tsx`), with our cards, lines and layout
  (`screens/chat/model/team.ts`, pure). One library for both, and pinch and pan come tested.
- **Green works and is done, amber waits for you, red failed**, as everywhere.
- **An agent is one part in a chat**, however many times it was called there.
- **No "stop everything".** Stop ends one agent's turn, and a part that stops wakes who asked for it: a button for all would promise
  what it can't do.

## Limits

- A routine's turns carry no request, so a team a routine started shows only its round.
- A task that goes on from an earlier request shows in the request it was first given in.
