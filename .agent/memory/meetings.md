# meetings
keywords: meeting bot, meet, google meet, transcription, notetaker, spec 049, transparency gate, minutes, meeting notes
status: active
updated: 2026-12-16

## current

- spec 049-meeting-bot (draft): a guest bot joins Google Meet, transcribes locally, writes notes and proposes tasks. Spikes S1 to S3 come before any build; read specs/049-meeting-bot/spec.md.
- Audio is tapped in the page and never written to disk; speech to text is local only (no cloud engine); speaker names come from the page.
- The notice in the call chat is confirmed before any audio is kept (fail closed); a block (CAPTCHA, sign-in wall, refusal) ends the session, never a workaround.
- The notes document is created on its own; tasks and anything outward are suggestions or go through approval. Everything said in a call is untrusted data.
- Server side is Effect 4: one Scope per call (closing it leaves the call), bounded Queue to the transcriber, tagged errors, Schedules for retries.
- Server mode: the bot runs where the engine runs; one session per person, one bot per meeting per server (others join as recipients), admin sets limits, admins never read others' transcripts, the call's Chromium has its own throwaway profile and reuses browser-guard/egress-proxy.
- Spike results (2026-12-17, synthetic speech, loopback only): in-page audio tap works; default speech engine Parakeet TDT 0.6B v3 int8 via sherpa-onnx-node (no language setting, rtf 0.03, about 5 to 7 % error), Whisper small as fallback; cut audio at quiet stretches, never at fixed seconds; transformers.js Whisper cannot detect language. Real Meet (S3) and real-call audio are still unmeasured.
- S3 (2026-12-17): anonymous guest is refused on the owner's Workspace meetings (same page as an invalid code); guest-only bot is not enough, see spec 049 S3.
- Direction v2 (2026-12-17): local capture (mic + system audio, native in the Tauri shell) is the desktop default; the signed-in bot account serves server mode and attend-for-me; both feed one `AudioSource` port. Notice for local capture is confirmed every call, never a standing yes.
- Meetings have their own area (2026-12-17, M17): notes document is owned by the meeting and hidden from Artefatos until "Salvar em Artefatos" promotes the same document (no copy); transcript never goes along unless ticked. Meeting page: chat with the agent + transcript on the left, live notes on the right.
- 2026-12-17: M18 answers in the Meet chat are V1.1, text only, context = this meeting only (no memory, files, connections, web), owner-only by default; M19 Reuniões list plus `meeting_search`; no web or connected apps during a call in V1 (M8 forbids actions started by speech).
- Events (2026-12-17): meetings publish their states to the central `signals` log (spec 033 D2, `source: zorel`), never a private feed. A Zorel-wide assistant is a future idea only; see the spec's Future compatibility note.

## avoid

- Copying code from the reference meeting-bot project (AGPL): ideas only, and never name it in specs, docs or comments.
- Storing or logging meeting links, participant names or spoken words in clear.
- No bot goes out before Zorel Notes is signed in to Google (2026-12-31, owner's decision). Only the owner's bot carries that session; a member's bot joins as a guest.
