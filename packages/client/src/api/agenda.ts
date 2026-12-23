// The engine's agenda endpoints (spec 036 phase 2): the person's own agenda (meetings from their calendar account,
// routine runs from Zorel) and the Google Calendar sign-in (spec 032).
import { Agenda, AgendaItem, GoogleAccount as GoogleAccountSchema, GoogleClientInfo as GoogleClientInfoSchema, GoogleConnect, MeetingConference, type StartMeetingNow, type MeetingPatch, type NewMeeting } from "@zorel/contracts"
import type { Client } from "../client"

export type { Agenda, AgendaItem, MeetingPatch, NewMeeting }
export type GoogleAccount = typeof GoogleAccountSchema.Type
export type GoogleClientInfo = typeof GoogleClientInfoSchema.Type

export const agendaApi = (client: Client) => ({
  /** The shown window: `from` and `to` in epoch ms. `account` null: no calendar account connected. */
  list: (from: number, to: number) => client.get(`/api/agenda?from=${Math.trunc(from)}&to=${Math.trunc(to)}`, Agenda),
  createMeeting: (body: NewMeeting) => client.post("/api/agenda/meetings", body, AgendaItem),
  startMeetingNow: (body: typeof StartMeetingNow.Type) => client.post("/api/agenda/meetings/now", body, MeetingConference),
  addMeetingConference: (id: string) => client.post(`/api/agenda/meetings/${encodeURIComponent(id)}/conference`, {}, MeetingConference),
  meetingConference: (id: string) => client.get(`/api/agenda/meetings/${encodeURIComponent(id)}/conference`, MeetingConference),
  updateMeeting: (id: string, body: MeetingPatch) => client.patch(`/api/agenda/meetings/${encodeURIComponent(id)}`, body, AgendaItem),

  deleteMeeting: (id: string) => client.remove(`/api/agenda/meetings/${encodeURIComponent(id)}`),

  /** Whether the person's Google Calendar is connected, and as whom. */
  google: () => client.get("/api/agenda/google", GoogleAccountSchema),
  /** The address to open in the browser; the engine refuses (AgendaFailed) when no client id is set up. */
  /** `drive`: also ask to make files in their Drive. */
  googleConnect: (scope?: "drive") => client.post(`/api/agenda/google/connect${scope ? "?drive=1" : ""}`, {}, GoogleConnect),
  googleDisconnect: () => client.remove("/api/agenda/google"),
  /** The Google OAuth client (one per Zorel): what is set, the redirect URI to register, whether the person can edit it. */
  googleClient: () => client.get("/api/agenda/google/client", GoogleClientInfoSchema),
  setGoogleClient: (clientId: string, clientSecret?: string) =>
    client.put("/api/agenda/google/client", clientSecret ? { clientId, clientSecret } : { clientId }, GoogleClientInfoSchema),
  clearGoogleClient: () => client.remove("/api/agenda/google/client")
})
