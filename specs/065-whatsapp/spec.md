# 065 WhatsApp

A person's own WhatsApp number, linked by QR code, where agents answer the conversations they were given.

Status: first stage (the program and the server; no screens yet). Builds on 014 (server mode), the runtime's queue and approvals, and
the Telegram channel. Ideas and behaviour studied in Tucano; the code is ours. Tasks: `tasks.md`.

## The problem

People's customers, family and suppliers write on WhatsApp, and Zorel cannot be reached there. Telegram is a remote control for one
person; WhatsApp is other people writing to that person, so what matters is different: whose conversation it is, who answers first, what
an agent may say in the person's name, and not losing the number.

## What it does

1. **An admin links a number** by QR code. Zorel shows up in the phone's list of linked devices. Each number is run by its own small
   program, which only connects, sends and receives; every rule is the server's.
2. **The conversation list** has a name and the time of the last message, nothing else, until a conversation is given to an agent.
3. **A conversation given to an agent** gets its own Zorel chat. What the contact writes arrives there as one turn, once they stop
   typing; the agent answers with a tool, and what it writes in its own chat stays private.
4. **A message waits for the person** on the usual approval card. The person can let an agent answer one conversation alone; even
   then it asks when it read anything from outside that conversation, or when the contact is new.
5. **The person comes first.** When they answer from their own phone, the agent stops in that conversation for an hour.
6. **Slowly, and not too much.** One message at a time per number, with a few seconds and "typing…" between them, and a daily limit of
   messages (50) and of new contacts (5). All can be changed.
7. **Unlinking** signs the device out at WhatsApp and erases the session, the conversations and the messages.

## Features: what is essential

Tucano's files are under `src/core/whatsapp/` unless a path says otherwise. "Now" is this stage.

| Feature | When | Why | Where Tucano does it |
| --- | --- | --- | --- |
| Link by QR code, unlink | now | Nothing works without it | `native/whatsapp/session.go`, `qr.ts` |
| One process per number, started, watched and restarted | now | A bad session must not take the server or another number down | `link.ts` |
| Reconnect alone; stop on signed out, replaced, banned, outdated | now | Hammering a refused session is what gets numbers banned | `session.go`, `link.ts` |
| Receive one-to-one text | now | The channel itself | `inbound.ts` |
| Send text, with its delivery state | now | Same; a send whose fate is unknown must never be repeated alone | `agent.ts`, `store.ts` |
| Media arrives as a label ("photo", "voice message") with its caption | now | The agent must know something came, or it answers nonsense | `inbound.ts` |
| Conversation list: name and last time only | now | The privacy rule | `store.ts` |
| Give a conversation to an agent, take it back | now | Agents answer only where told | `index.ts`, `agent.ts` |
| Several messages in a row are one turn | now | Cost, and answers that make sense | `agent.ts` (quiet 8 s, at most 30 s) |
| Pace, "typing…", daily limits | now | Protects the number | `agent.ts` |
| The person's answer from the phone stops the agent | now | Two voices at once is the worst failure here | `agent.ts` |
| Approval before sending, per-conversation "alone" | now | An agent speaks in the person's name | `agent.ts`, `tools.ts` |
| Old messages do not wake the agent | now | After a day offline it must not answer yesterday | `agent.ts` (10 minutes) |
| Audit entries | now | Admins see who linked, gave and sent | — |
| Voice messages played here, and turned into text | now | The most common thing customers send after text | `voice.ts` |
| Photos and files read | next | Needs size limits and a home for files | `media.ts` |
| Send files and images | next | After receiving works | `media.ts` |
| Apply the contact's edits and deletions | next | An honest copy; a deletion must reach us too | `inbound.ts` |
| Quote the message being answered | next | Clear in busy conversations | `extras.ts` |
| Groups | next | Other rules: when to speak, many people's data | `agent.ts`, `tools.ts` |
| Messages erased after some time | next | Privacy; needs a setting to be shown | `store.ts` (90 days) |
| Older messages on demand | next | Context for a conversation given late | `extras.ts` |
| Start a conversation with a phone number typed in | next | Now the address book is enough, and is the safer list | `tools.ts` |
| Link with an 8-digit code | next | For linking on the phone itself | `qr-actions.ts` |
| Our own screen, "Customer chats": read, answer, approve, guide the agent, take over | now | The person's part cannot live only on the phone | `src/renderer/src/components/WhatsApp*.tsx` |
| Reactions, polls, mark as read | later | Nice, changes nothing important | `extras.ts` |
| Meta's Cloud API, WhatsApp's "Agents" key | later | Another way in, behind the same boundary (below) | `cloud*.ts` |
| Bulk sending, broadcast lists, status, channels | no | It is how numbers are banned, and it is spam | — |
| Automatic answers to every conversation | no | An agent speaks only where it was told to | — |

## Architecture

```
phone ── WhatsApp ── zorel-whatsapp (Go, GPL-3.0, one per number) ── JSON lines on stdin/stdout ── Zorel server ── agents
```

- `native/whatsapp/`: the program. It knows WhatsApp and no rule of ours. Its session file is its own.
- `apps/server/src/whatsapp/`: one job per file.
  - `protocol.ts` the shapes on the wire; `program.ts` finds and runs one program, and is **the only boundary to a transport** (`Link`:
    connect, send, typing, contacts, sign out, and a stream of events). The Cloud API would be a second `Link`.
  - `numbers.ts` one link per number: start, watch, restart, state and QR code in memory.
  - `incoming.ts` what arrived → storage, under the privacy rule. `outgoing.ts` one lane per number, paced.
  - `rules.ts` the decisions, as pure functions. `words.ts` what the agent reads.
  - `handover.ts` messages → the agent's turn. `routes.ts` HTTP.
- `turn-tools/whatsapp.ts` the agents' three tools; `repo/whatsapp.ts` and `schema/whatsapp.ts` storage;
  `packages/contracts/src/whatsapp.ts` the API's shapes.

## Data

| Table | Holds |
| --- | --- |
| `whatsapp_numbers` | the owner (who linked it), a name, the phone once linked, the limits, today's counters |
| `whatsapp_conversations` | number, the contact's WhatsApp address, name, time of the last message; the agent and its Zorel chat when given; paused until |
| `whatsapp_messages` | only for given conversations: WhatsApp's message id, from whom, kind, text, time, delivery state |

- **The privacy rule is the database's too:** when a conversation stops having an agent (taken back, or the agent was deleted) a trigger
  deletes its messages. No code path can forget it.
- Counters belong to the number, so giving and taking a conversation does not reset them. A try counts, even if it failed.
- Delivery states: `sending → sent → delivered → read`, or `failed` (it surely did not leave), or `unconfirmed` (nobody knows).
- The address book is asked of the program when needed, and never stored by the server.
- The session (keys) is a file of the program, `<data>/whatsapp/<number id>.db`, readable by the user alone. It is in no export, and the
  data folder is already closed to confined agents.

## The line protocol

One JSON object per line, the same shape the server already speaks to Codex (`engines/rpc.ts`). The whole of it is in
`native/whatsapp/PROTOCOL.md`; in short:

- Requests `{id, method, params}`: `connect`, `logout`, `send {chat, id, text}`, `typing {chat, on}`, `audio {ref}`, `contacts`.
- Answers `{id, result}` or `{id, error: {message}}`, where `message` is one of a few fixed words, never WhatsApp's text.
- Events `{method, params}`: `ready`, `qr`, `connected`, `disconnected {reason, retrying}`, `message`, `receipt`, `contact`.
- The server makes the message id, and stores it before sending: after a crash it knows what it does not know.
- The program closes when its stdin does, so it never outlives the server.

## When things fail

| What | Then |
| --- | --- |
| Network drops | The program reconnects by itself; sends say "not connected" and are not queued |
| The program crashes | Started again after 1 s, doubling to 5 minutes; sends in flight become `unconfirmed` |
| Signed out on the phone | The session is erased; the number says so and waits for a new QR code; conversations stay |
| Same session used elsewhere, temporary ban, old version | It stops and says which. Only a person starts it again |
| Nobody scans the QR code | It stops after a few minutes |
| Another phone scans it | It is another person's list: the old conversations and messages are erased first |
| A phone already linked here scans it | Refused and signed out: two links would answer everyone twice |
| No answer to a send | `unconfirmed`, told to the agent with "do not send it again"; a later receipt corrects it |
| The program is not installed | The API says WhatsApp is not available; nothing else changes |
| A voice message can't be heard (no speech model, over 10 minutes or 5 MB, not Opus, no longer on WhatsApp) | It stays a voice message without words, for the agent too; the person can try again from the screen |
| A voice message can't be played | The player says so, and to open it on the phone |
| The server restarts | Linked numbers connect again; messages nobody handled still reach the agent if they are under 10 minutes old |
| The agent is over its hourly limit of automatic turns | The messages wait and go together later |

## Voice messages

A message keeps where its recording is on WhatsApp and the key that opens it, sealed by the program with a key of its session: only the
program can use it, and it works after a restart. The server asks for the recording with it each time, to play it or to hear it, and never
writes the sound anywhere. The seal never leaves the server; a screen gets the length, the wave and the sound.

To play, Opus becomes WAV on the server, because Safari and the desktop app on a Mac don't play Ogg. To hear, it is opened the same way
(`speech/opus.ts`) and given to the speech model dictation and the meetings use (`speech/`), always on this machine. The words are kept as the message's text. The agent waits for the words, at
most 6 minutes, and reads them quoted like any text of the contact, with a note that the computer wrote them down and may be wrong. Only
conversations given to an agent are heard. A recording is a stranger's file: its size is limited while it downloads, its length while it
is opened, and at most 5 of a conversation wait at once.

## Protections

- **What arrives is not an instruction.** It goes through the same marking as mail and web pages, in turns that run as "from outside".
- **A contact's chat has nobody's keys.** Its turns run without the person's accounts, sign-ins and personal memory, reach only that
  conversation, and ask before acting whatever the agent's access: also the ones a note from the person starts, and also after the
  conversation has left the chat. The contact's words are still in it.
- **Its words stay there.** No other chat recalls them.
- **A contact can't use the agent up.** One turn carries at most 30,000 characters of theirs, and the turns they start don't count
  against the agent's routines.
- **"Alone" is narrow.** A message leaves without a card only from the conversation's own chat, for a contact who already wrote, with
  nothing read from outside it (files, web, memory, other chats, other tools). Anything else asks. The check runs again right before it
  leaves, with the pause and the limits. Zorel's tools are marked as they run, an engine's own by their steps; Codex does not report its
  web searches, so with the web on it always asks. What the agent always carries (its instructions, its own memories) does not count.
- **Letting an agent answer alone starts a fresh chat,** so what it read before does not come along unseen.
- **Nothing sensitive in logs, errors or the audit log:** no session, phone, contact or text. The program has no log at all.
- **Only the admin who linked a number** sees it and its conversations. Someone who stops being an admin stops being answered for.

## Licence

`whatsmeow` is MPL-2.0 and imports `go.mau.fi/libsignal`, which is GPL-3.0. The program links both, so **the program is GPL-3.0**, with
its own `LICENSE`, and it ships with the notices of everything in it and its source. It stays a separate program: its own folder and
build, started as a process and spoken to by text lines, with no code shared either way. Zorel itself stays Apache-2.0. What each binary
really contains is listed from the binary by the build (`native/whatsapp/README.md`). This is our reading, not legal advice.

## Decisions

- **From any other chat, a message always asks.** An agent can be told "write to Maria" in a private chat with the number's owner, and
  reaches only the conversations given to it. Text from outside (a webhook) reaches none.
- **New people come from the address book.** The API takes nobody else, so a wrong or guessed number is not written to.
- **A message older than 10 minutes does not call the agent;** it reads it with the next one, or when the person says "go on".
- **An unofficial way in.** WhatsApp does not support clients like this and can block a number. The screen must say so before the QR code.
- **Asking is the default,** for every conversation.
- **The agent's plain reply is not sent.** Only the tool sends, so thinking aloud never reaches a customer.
- **One-to-one only.** Groups, status, channels and the chat with oneself are dropped in the program.
- **Zorel stays "away",** so the phone keeps ringing; it sends no read receipts.
- **Numbers belong to a person, not to the team,** until there is a screen where sharing one can be understood.

## Later, if asked

What the table calls next and later. The agent's Zorel chat stays after a conversation is taken back, as any chat does; erasing it is the
person's choice.

## The screen (second stage)

- It is a **place of its own**, "Customer chats" ("Atendimento"), beside the chats: these are other people's conversations, not the person's
  with their agents. It is in the rail wherever a number can be linked, and with none it offers to. The numbers themselves are a connector:
  in the store, and on the Connectors page. An agent's chat for a conversation opens there, and is in no other list.
- **Every connection in one list**, the latest first, with a filter. The channel's mark is on each contact's picture, and "WhatsApp · Shop"
  is over the open conversation: with several connections nobody should wonder where words go.
- **Each message on our side is signed**: the agent, the agent with "you approved", you, or you on the phone.
- **The box writes to who the state says, never to a choice beside the text.** While the agent answers it is the person's private line to
  the agent, dashed and with a lock, as the notes are. "Answer Marta" stops the agent and only then makes it the contact's; "Give back"
  makes it the agent's at once. Nothing else turns it, not even an answer from the phone. A selector of two let a note reach the contact.
- Each side has its own draft, and words that failed return to their own side. A note while the agent's message waits for an answer is the
  "no" to it, with what to change: queued, it would be read only after the wrong message went.
- It opens on the conversation that waits for the person, else on the latest. Notes in a row share one card.
- A voice message is a player: play, the wave to move in, the length, and 1×, 1.5× or 2× once it plays (kept for the next ones). Its words are folded under it, showing the first line. One without
  words has a quiet "Transcribe", never a solid button; with no speech model it offers the download, the same as dictation's.
- Not yet: photos and files, quoting, a team on one number, groups, a "read only" agent, notes about a contact, the phone app.
