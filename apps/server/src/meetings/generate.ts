// Writes the notes and the points of a meeting with a model, once, when it ends (or when the person asks again).
// The state of a run lives in memory: a failed or interrupted run leaves the notes empty, and the screen offers "Gerar notas".
import { meetingNotesDefaultModel, MeetingNotesRevisionFailed } from "@zorel/contracts"
import { Effect } from "effect"
import { type Repository, Store } from "../db"
import { listModels } from "../engines"
import { Secrets } from "../secrets"
import { generateMeeting } from "./extract"
import { localDate } from "#server/routines/routine-runs"
import { personZone } from "#server/routines/time-profile"
import { settingKey } from "#server/suggestions/suggestions"
import { MEETING_SUMMARY_MODEL } from "./keys"
import { triageSuggestion } from "./triage"
import { isNotesModel, modelAnswer } from "./notes"

const generating = new Set<string>()
const failed = new Set<string>()

export const notesStatus = (id: string) => (generating.has(id) ? ("generating" as const) : failed.has(id) ? ("failed" as const) : undefined)

/** Whether any meeting's notes are being written. */
export const writingNotes = () => generating.size > 0

// One run per meeting at a time: false when one is already going.
export const beginNotes = (id: string) => {
  if (generating.has(id)) return false
  generating.add(id)
  failed.delete(id)
  return true
}

/** The day a meeting was on where its person is: in UTC an evening call west of Greenwich is already tomorrow. */
export const meetingDay = (store: Repository, meeting: { personId: string; startedAt: number | null; createdAt: number }) =>
  Effect.map(personZone(store, meeting.personId), (zone) => localDate(meeting.startedAt ?? meeting.createdAt, zone))

// Call only after `beginNotes` answered true. `explicit`: the model the person picked for this run.
// `itemsOnly`: the points are made again and the notes (and the suggestion) are left alone.
export const writeNotes = (meetingId: string, explicit?: string, itemsOnly = false) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const row = yield* store.meeting(meetingId)
    if (!row) return yield* new MeetingNotesRevisionFailed({ reason: "invalid_request", until: null })
    const chosen = explicit || (yield* store.preference(MEETING_SUMMARY_MODEL))
    const model = chosen || meetingNotesDefaultModel(yield* listModels(secrets))
    if (!model || !isNotesModel(model)) return yield* new MeetingNotesRevisionFailed({ reason: "invalid_request", until: null })
    const segments = yield* store.segmentsOf(meetingId)
    const date = yield* meetingDay(store, row)
    const apps = (yield* store.mcpServersFor(null, row.personId)).map((s) => s.name)
    const result = yield* generateMeeting((prompt) => modelAnswer(model, prompt), segments, date, row.title, apps)
    yield* store.setMeetingItems(meetingId, result.items)
    if (itemsOnly) return result
    yield* store.saveMeetingNotes(meetingId, null, result.markdown) // only while the notes are empty: what the person wrote stays
    // The points the person may have to act on, offered as one suggestion. On unless they turned suggestions off: the notes were their own request, so this reads nothing more.
    if ((yield* store.preference(settingKey(row.personId))) !== "0") {
      const offer = triageSuggestion({ id: meetingId, title: row.title }, result.items, date, false, new Map(segments.filter((l) => !l.gap && l.text.trim()).map((l) => [l.seq, l.text.trim()])))
      if (offer) yield* store.addSuggestion({ ownerId: row.personId, connector: "Reuniões", ...offer })
    }
    return result
  }).pipe(
    Effect.tapError(() => Effect.sync(() => void failed.add(meetingId))),
    Effect.tapDefect(() => Effect.sync(() => void failed.add(meetingId))),
    Effect.ensuring(Effect.sync(() => void generating.delete(meetingId)))
  )
