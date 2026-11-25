// A meeting with other people starting in the next 2 hours: prepare it. Gone once it starts.
import { type Detector, HOUR, hhmm, meetingFacts, meetingOf } from "./types.ts"

export const meetingSoon: Detector = (signals, { now, zone }) =>
  signals.flatMap((s) => {
    const m = meetingOf(s)
    if (s.kind !== "event.upcoming" || m.start <= now || m.start > now + 2 * HOUR || !m.people.length) return []
    return [{
      kind: "meeting_soon", source: s.source, sourceKey: `${s.key}:meeting_soon`, signalId: s.id, expiresAt: m.start,
      title: `Preparar a reunião: ${m.title || "sem título"} (${hhmm(m.start, zone)})`,
      detail: `Com ${m.people.map((p) => p.name ?? p.email).join(", ")}`,
      brief: `${meetingFacts(m, zone)}\n\nPrepare an agenda for this meeting: gather recent e-mails with these people, the last notes about them or this subject, and open tasks that involve them. Give a short agenda the user can bring.`
    }]
  })
