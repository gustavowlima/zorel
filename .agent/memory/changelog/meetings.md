2026-12-16 | created: spec 049 meeting bot (draft) | owner asked for a local-transcribing Meet bot with autonomous notes and task suggestions
2026-12-16 | added server mode to spec 049 (owner per person, admin limits, one bot per meeting, isolation) | owner reminded that the server mode exists
2026-12-17 | spike results S1 (macOS fixture) and S2 (synthetic) written into spec 049; default engine Parakeet v3 via sherpa-onnx-node | measured, see the spec
2026-12-17 | S3 result: guest join refused on owner's Workspace meetings | measured with the test script and confirmed in the owner's browser
2026-12-17 | spec 049 v2: local capture first, bot account for servers, AudioSource port, spike S4 | owner chose it after S3 showed guests are refused on Workspace meetings
2026-12-17 | spec 049: meeting-owned notes, promote to Artefatos (M17), two-column meeting page | owner chose it
2026-12-17 | spec 049: M18 in-call answers (V1.1, narrow), M19 meetings list and search | owner asked after comparing with another note-taker's feature list
2026-12-17 | spec 049: meeting events go to the central signals log; future-compatibility note for a Zorel-wide assistant | owner clarified the assistant is Zorel-wide, not Meet-only
2026-12-31 | a bot starts only when Zorel Notes is signed in (meetings/routes.ts); only the owner's bot uses that session, members' bots still join as guests | owner's decision: guests are refused
