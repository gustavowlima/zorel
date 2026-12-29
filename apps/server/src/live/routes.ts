// GET /api/live/:id upgrades to a binary WebSocket: one room per artifact (rooms.ts). Not allowed is a 404 before the
// upgrade, like every artifact route; frames in go to the room, frames out are written in order.
import { Effect, Queue, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { personOf } from "../artifacts/person"
import { closeWhenEnded } from "#server/server-mode/live-sessions"
import type { Rooms } from "./rooms"
import { Socket } from "effect/socket"

const idOnly = Schema.Struct({ id: Schema.String })

export const liveSocket = (rooms: Rooms) =>
  HttpRouter.add(
    "GET",
    "/api/live/:id",
    Effect.gen(function* () {
      const { id } = yield* HttpRouter.schemaPathParams(idOnly)
      const who = yield* personOf
      if (!(yield* rooms.canJoin(who, id))) return HttpServerResponse.jsonUnsafe({ error: "artifact.not_found" }, { status: 404 })
      const req = yield* HttpServerRequest.HttpServerRequest
      const socket = yield* req.upgrade
      const { write } = yield* socket.writer
      const reader = yield* socket.reader
      // One writer fiber per socket keeps the frames in the order the room made them; it ends with the request's scope.
      // A frame the socket refuses (it is already closed) has nowhere to go, so a failed write is dropped.
      const frames = yield* Queue.unbounded<Uint8Array | Socket.CloseEvent>()
      yield* Effect.forkScoped(Effect.forever(Effect.flatMap(Queue.take(frames), (frame) => Effect.ignore(write(frame)))))
      const out = (frame: Uint8Array | Socket.CloseEvent) => void Queue.offerUnsafe(frames, frame)
      const joined = yield* rooms.join(who, id, { send: out, close: (code) => out(new Socket.CloseEvent(code)) })
      if (!joined) {
        yield* Effect.ignore(write(new Socket.CloseEvent(4404)))
        return HttpServerResponse.empty()
      }
      yield* Effect.forever(
        Effect.flatMap(reader.pull, (chunks) =>
          Effect.sync(() => {
            for (const chunk of chunks) if (typeof chunk !== "string") joined.receive(chunk)
          })
        )
      ).pipe(
        Effect.ignore,
        Effect.raceFirst(closeWhenEnded(write)), // the session ended or the device was removed: closed with the code
        Effect.ensuring(joined.leave)
      )
      return HttpServerResponse.empty()
    }).pipe(Effect.scoped, Effect.orDie)
  )
