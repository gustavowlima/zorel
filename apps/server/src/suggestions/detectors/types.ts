// Spec 033: a detector is a pure rule over a person's signals (no AI): (signals, ctx) → suggestions to make.
export type Signal = { id: string; source: string; kind: string; key: string; at: number; payload: Record<string, unknown> }
export type Candidate = { kind: string; source: string; sourceKey: string; signalId: string; title: string; detail: string; brief: string; expiresAt: number }
export type Ctx = { now: number; zone: string }
export type Detector = (signals: ReadonlyArray<Signal>, ctx: Ctx) => Candidate[]

// A calendar event signal's payload (calendar-sync in suggestions.ts writes it).
export type Meeting = { title: string; start: number; end: number; link?: string; people: { email: string; name?: string }[] }
export const meetingOf = (s: Signal) => s.payload as Meeting
export const HOUR = 60 * 60_000
export const hhmm = (ms: number, zone: string) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(ms)
export const peopleLine = (m: Meeting) => m.people.map((p) => (p.name ? `${p.name} <${p.email}>` : p.email)).join(", ")
// What the agent gets on Iniciar about the meeting itself.
export const meetingFacts = (m: Meeting, zone: string) =>
  [`Meeting: ${m.title || "(no title)"}`, `When: ${new Date(m.start).toISOString()} to ${new Date(m.end).toISOString()} (${hhmm(m.start, zone)}–${hhmm(m.end, zone)} ${zone})`, `Attendees: ${peopleLine(m)}`, ...(m.link ? [`Link: ${m.link}`] : [])].join("\n")
