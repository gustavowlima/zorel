// What a call does once it is started: the driver, the tap and the transcriber (T110 onwards). Until a driver exists
// the server says so honestly: every call ends `unavailable`, which the page turns into a sentence, instead of
// pretending to join. A later phase provides the real runner under the same tag.
import type { MeetingPlatform } from "@zorel/contracts"
import { Context, Effect, Layer } from "effect"
import { type Body, CallFailed } from "./bot"

export interface Call {
  readonly meetingId: string
  readonly personId: string
  readonly platform: MeetingPlatform
  readonly url: string // opened from the sealed copy, only for the time the call needs it
}

export class MeetingRunner extends Context.Service<MeetingRunner, { readonly body: (call: Call) => Body }>()("MeetingRunner") {
  static unavailable = Layer.succeed(MeetingRunner, { body: () => () => Effect.fail(new CallFailed({ reason: "unavailable" })) })
}
