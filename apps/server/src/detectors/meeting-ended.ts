// A meeting with other people that ended in the last 2 hours: record its decisions. Kept 12 hours after the end.
import { type Detector, HOUR, meetingFacts, meetingOf } from "./types.ts"

export const meetingEnded: Detector = (signals, { now, zone }) =>
  signals.flatMap((s) => {
    const m = meetingOf(s)
    if (s.kind !== "event.ended" || m.end > now || m.end < now - 2 * HOUR || !m.people.length) return []
    return [{
      kind: "meeting_ended", source: s.source, sourceKey: `${s.key}:meeting_ended`, signalId: s.id, expiresAt: m.end + 12 * HOUR,
      title: `Registrar decisões de ${m.title || "reunião sem título"}`,
      detail: `Terminou com ${m.people.map((p) => p.name ?? p.email).join(", ")}`,
      brief: `${meetingFacts(m, zone)}\n\nThis meeting just ended. Ask the user what was decided if you can't find notes, then write down the decisions and next steps (who does what, by when) and offer to turn the next steps into tasks.`
    }]
  })
