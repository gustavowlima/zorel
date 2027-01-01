# The line protocol, version 1

One JSON object per line, UTF-8, on stdin and stdout. One process is one number. The process ends when its stdin closes.

Times are milliseconds since 1970. A **chat** is a one-to-one conversation, named by the other person's WhatsApp address:
`5511999990000@s.whatsapp.net` when the phone number is known, `123456789@lid` (a hidden id) when it is not. When both are known, the
phone is the `chat` and the hidden id comes as `alt`: a conversation first seen as `@lid` can so be recognised later.

## Requests

`{"id": 1, "method": "send", "params": {…}}` is answered once, in any order, by `{"id": 1, "result": {…}}` or
`{"id": 1, "error": {"message": "<code>"}}`.

| Method | Params | Result | What it does |
| --- | --- | --- | --- |
| `connect` | `link?: boolean` | `{}` | Connects. With no phone linked: starts linking if `link` is true, else `not_linked`. Already connecting: nothing. The outcome comes as events |
| `logout` | | `told: boolean` | Unlinks and erases the session. `told` is false when WhatsApp could not be told: the device then stays in the phone's list until removed there |
| `send` | `chat, id, text` | `at` | Sends a text. The caller makes the `id` (`3EB0` and 18 upper-case hex digits), so it can store the message first; the same id again is the same message |
| `typing` | `chat, on` | `{}` | Shows or hides "typing…" |
| `audio` | `ref` | `data` | A recording in base64, as WhatsApp keeps it (a voice message is Opus in Ogg), up to 5 MB. `bad_request`: not a `ref` of this session; `failed`: WhatsApp no longer has it |
| `contacts` | | `[{chat, alt?, name}]` | The phone's address book |

| Code | Meaning |
| --- | --- |
| `bad_request` | Unknown method or wrong parameters (a group is one) |
| `not_linked` | No phone is linked |
| `not_connected` | Not connected now. A `send` surely did not leave |
| `refused` | WhatsApp said no. A `send` did not leave |
| `unconfirmed` | No answer came: a `send` may have left or not. Never repeat it without asking |
| `failed` | Anything else |

A code is all there is: the libraries' own error texts can carry a phone number.

## Events

`{"method": "message", "params": {…}}`, with no `id`.

| Method | Params | When |
| --- | --- | --- |
| `ready` | `protocol, version, linked` | First line, once |
| `qr` | `code, expires` | While linking. `code` is what the QR code must contain; a new one comes before `expires` |
| `connected` | `phone` | Linked and online, also after each reconnection |
| `disconnected` | `reason, retrying` | See below |
| `message` | `id, chat, alt?, fromMe, at, kind, text, name?, audio?` | A new message, or one that waited while offline. `fromMe`: the person wrote it on another device (what `send` sent does not come back) |
| `receipt` | `ids, state, at` | `state` is `delivered` or `read`, for messages of ours |
| `contact` | `chat, alt?, name?, lastAt?` | A name from the address book, or a conversation the phone already had and when it last moved. After linking, many |

`kind` is `text`, `image`, `video`, `voice`, `audio`, `document`, `sticker`, `location`, `contact` or `poll`. `text` is what can be read in it
(a caption, a file's name, a poll's question) and may be empty. `name` is the one saved in the address book, or else the one the
contact chose.

`audio` comes with a `voice` or `audio` that isn't view-once: `{ref, seconds, wave}`. `ref` is what the `audio` request takes: where the recording is
and its keys, sealed with a key of the session, so only this program can read it and unlinking ends it. `wave` is up to 64 heights, 0 to 100.

| Reason | Retrying | What happened |
| --- | --- | --- |
| `network` | yes | The connection dropped; `connected` follows when it is back |
| `logged_out` | no | Unlinked on the phone. The session is erased; `connect {link: true}` starts over |
| `replaced` | no | The same session connected somewhere else |
| `temp_banned` | no | WhatsApp blocked the number for a time |
| `client_outdated` | no | WhatsApp no longer takes this version |
| `connect_failed` | no | WhatsApp refused, for another reason |
| `qr_timeout` | no | Nobody scanned the code |
| `pair_failed` | no | The phone scanned it, but linking failed |
| `passkey_needed` | no | The account asks for a passkey to link, which only a browser can answer |

With `retrying` false the process stays, idle, and connects again only when asked.

## What never comes out

Groups, status, channels, broadcast lists, bots and the chat with oneself; the messages of the history a phone sends after linking (only
names and times); the words of a view-once message; reactions, votes, edits and deletions. Keys and session data have no message at all.
