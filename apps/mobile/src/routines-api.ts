// Rotinas' calls to the team's Zorel: the list, running one now, turning one on or off. The same transport as server.ts
// (its session, its signing fetch, one retry after a 401).
// HACK: these belong in server.ts beside getToday; they live here only because the redesign's groups could not edit
// server.ts in parallel. Move them there and drop this file.
import { Api, type Routine } from "@zorel/contracts"
import { Effect, Layer } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import type { Device } from "./pairing.ts"
import { dropSession, http, newNonce, session, statusOf } from "./server.ts"
import { type Confirmation, signingFetch } from "./signed.ts"

const makeApi = (d: Device, token: string) => HttpApiClient.make(Api, { baseUrl: d.server, transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(token)) })
type ApiClient = Effect.Success<ReturnType<typeof makeApi>>

async function request<A>(d: Device, f: (api: ApiClient) => Effect.Effect<A, unknown>, c?: Confirmation): Promise<A> {
  const layer = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(signingFetch(d, http, newNonce, c))))
  const once = async () => {
    const s = await session(d)
    return makeApi(d, s.token).pipe(Effect.flatMap(f), Effect.provide(layer), Effect.runPromise)
  }
  try {
    return await once()
  } catch (e) {
    if (statusOf(e) !== 401) throw e
    dropSession()
    return once()
  }
}

export const listRoutines = (d: Device): Promise<ReadonlyArray<Routine>> => request(d, (api) => api.routines.list())
// Runs a routine now: work, not a decision, so no lock; it starts in the routine's own chat.
export const runRoutine = (d: Device, id: string) => request(d, (api) => api.routines.run({ params: { id } }))
// Turns a routine on or off: a decision, so it runs signed with the confirmation the person gave on this phone.
export const setRoutineEnabled = (d: Device, id: string, enabled: boolean, c: Confirmation) =>
  request(d, (api) => api.routines.update({ params: { id }, payload: { enabled } }), c)
