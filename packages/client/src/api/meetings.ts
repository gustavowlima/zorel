import { Dictation, DictationText, MeetingNotesRevisionFailed, Meeting, MeetingDetail, MeetingNotes, type MeetingNotesUpdate, type MeetingNotesRevision, MeetingSettings, OpenRouterAudioModel, type MeetingSpeechModelId, MeetingBrowserCheck, MeetingPending, type NewMeetingCall } from "@zorel/contracts"
import { Schema } from "effect"
import { EngineError, type Client } from "../client"

const decodeRevisionFailure = Schema.decodeUnknownOption(Schema.toCodecJson(MeetingNotesRevisionFailed))

export function meetingNotesRevisionFailure(error: unknown) {
  const body = error instanceof EngineError ? error.body : null
  const decoded = decodeRevisionFailure(body)
  return decoded._tag === "Some" ? decoded.value : undefined
}

const path = (id: string) => `/api/meetings/${encodeURIComponent(id)}`

export const meetingsApi = (client: Client) => ({
  settings: () => client.get("/api/settings/meetings", MeetingSettings),
  setEnabled: (enabled: boolean) => client.put("/api/settings/meetings", { enabled }, MeetingSettings),
  setSpeechModel: (speechModel: MeetingSpeechModelId) => client.put("/api/settings/meetings", { speechModel }, MeetingSettings),
  setSummaryModel: (summaryModel: string | null) => client.put("/api/settings/meetings", { summaryModel }, MeetingSettings),
  setAutoNotes: (autoNotes: boolean) => client.put("/api/settings/meetings", { autoNotes }, MeetingSettings),
  setOpenRouterModel: (openRouterModel: string | null) => client.put("/api/settings/meetings", { openRouterModel }, MeetingSettings),
  openRouterAudioModels: () => client.get("/api/settings/meetings/openrouter-models", Schema.Array(OpenRouterAudioModel)),
  downloadSpeechModel: (id: MeetingSpeechModelId) => client.post(`/api/settings/meetings/models/${id}`, {}, MeetingSettings),
  removeSpeechModel: (id: MeetingSpeechModelId) => client.remove(`/api/settings/meetings/models/${id}`),
  dictation: () => client.get("/api/dictation", Dictation),
  dictate: (audio: string) => client.post("/api/dictation", { audio }, DictationText),
  checkBrowser: () => client.post("/api/settings/meetings/browser", {}, MeetingBrowserCheck),
  list: () => client.get("/api/meetings", Schema.Array(Meeting)),
  start: (input: NewMeetingCall) => client.post("/api/meetings", input, Meeting),
  retry: (id: string) => client.post(`${path(id)}/retry`, {}, Meeting),
  detail: (id: string, from = 0) => client.get(`${path(id)}?from=${from}`, MeetingDetail),
  rename: (id: string, title: string) => client.put(`${path(id)}/title`, { title }, Meeting),
  saveNotes: (id: string, input: MeetingNotesUpdate) => client.put(`${path(id)}/notes`, input, MeetingNotes),
  reviseNotes: (id: string, input: MeetingNotesRevision) => client.post(`${path(id)}/notes/revise`, input, MeetingNotes),
  generateNotes: (id: string, model?: string) => client.post(`${path(id)}/notes/generate`, model ? { model } : {}, MeetingDetail),
  extractItems: (id: string, model?: string) => client.post(`${path(id)}/items/extract`, model ? { model } : {}, MeetingDetail),
  acceptItems: (id: string, ids: string[]) => client.post(`${path(id)}/items/accept`, { ids }, Schema.Struct({ suggestionId: Schema.String })),
  setItemsStatus: (id: string, ids: string[], status: "open" | "dismissed") => client.put(`${path(id)}/items/status`, { ids, status }, MeetingDetail),
  pendingItems: () => client.get("/api/meeting-items/pending", Schema.Array(MeetingPending)),
  removeRecord: (id: string) => client.remove(`${path(id)}/record`),
  leave: (id: string) => client.remove(path(id))
})
