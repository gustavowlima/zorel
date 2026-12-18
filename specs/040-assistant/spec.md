# 040 Assistant

Status: draft, 2026-12-05. Feature map only; awaiting owner approval before decisions and phases are written.

Zorel acts as the person's assistant: it knows what is happening in their day, suggests what to do, does the work when asked,
follows things over time, and asks before anything that leaves their computer. Built as a module on the spec 038 contract.

Legend: ✅ exists · 🟡 partial · 🔴 missing · ❓ not verified

## Principles

- Nothing starts on its own: a suggestion waits for Add, Start or Dismiss.
- Every outward action (send, book, buy, publish, accept) shows the full detail (recipient, total, terms) and waits for approval.
- Every suggestion and alert says why it exists (source and signal).
- Quiet hours hold alerts for the morning brief.

## 1. Awareness

| Feature | Zorel |
| --- | --- |
| Calendar of the day | ✅ |
| E-mail triage: important, unanswered, deadlines | 🔴 |
| Changes in docs and issues from connected apps | 🟡 connector watches exist, no suggestions |
| Memory of people, preferences, agreements | ✅ |
| Central signals log fed by every source | 🟡 calendar only |

## 2. Proactive suggestions

| Feature | Zorel |
| --- | --- |
| Suggestion lifecycle: Add (becomes a task), Start, Dismiss; waits up to 5 days | 🟡 meeting only, hours, no Add |
| Prepare a meeting / record its decisions | ✅ |
| E-mail waiting for a reply | 🔴 |
| Deadline coming (task, event, bill) | 🔴 |
| A promise the person made ("I'll send it tomorrow") | 🔴 |
| Calendar conflict or overloaded day | 🔴 |
| Learn from dismissals | 🔴 |

## 3. Delivery

| Feature | Zorel |
| --- | --- |
| Morning brief as cards in the app (agenda, suggestions, needs you, what routines found) | 🔴 Telegram text only |
| "Curate for tomorrow": the person says what to watch | 🔴 |
| Daytime alerts only when something needs the person | 🟡 phone push for approvals and hand-offs |
| Quiet hours | ✅ |
| Desktop notification | ❓ |
| Channels: app, phone, Telegram | ✅ |

## 4. Doing the work

| Feature | Zorel |
| --- | --- |
| Long request becomes a task with progress; "tell me when ready" | ❓ |
| Next-step buttons under a reply | 🔴 |
| Write and revise e-mails, messages, documents | ✅ chat |
| Act in connected apps (search mail, schedule, files) with approval | 🟡 depends on connector |
| Web on the person's behalf: compare prices, availability, real options | 🟡 remote browser exists |
| Bookings and purchases: total and terms shown before confirm | 🔴 |
| Scheduled routines in plain words | ✅ |
| Event triggers ("when an e-mail from X arrives") | 🟡 polling watches |
| Reusable skills | 🔴 (spec 038 D14) |
| Draft a reply for review | 🔴 |

## 5. Making things

| Feature | Zorel |
| --- | --- |
| Documents, sheets, slides, pages, small apps | 🟡 pages and files |
| Images, audio, spoken summaries | 🔴 |
| Library: everything made is saved and reopenable | 🟡 artifacts port planned (spec 038) |

## 6. Following over time

| Feature | Zorel |
| --- | --- |
| Watch something and alert on change (flight, delivery, price, deadline) | 🟡 routines can, no template |
| Goals with progress and next steps (trip, saving, habit) | 🔴 |

## 7. Trust

| Feature | Zorel |
| --- | --- |
| Approval before outward actions | ✅ |
| Undo, audit, per-agent permissions | ✅ |
| Connect and disconnect apps at any time | ✅ |
| "Why this?" on suggestions | 🟡 data exists, no UI |
| Cost cap for proactive AI work | 🟡 routines only |

## Proposed order

1. Morning brief in the app.
2. Suggestion lifecycle (Add, Dismiss, Start, 5 days, why).
3. E-mail source and its detectors (unanswered, deadline, promise).
4. Daytime alerts with urgency rules.
5. Next-step buttons; long request becomes a task.
6. Watches as templates (flight, delivery, price) and goals.
7. Event triggers, skills, learning from dismissals, curate for tomorrow.
8. Bookings and purchases with a confirm screen; media generation.
