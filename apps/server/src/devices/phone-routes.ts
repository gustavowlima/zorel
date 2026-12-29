// Settings › Phone on this computer (desktop mode): a one-time code with its QR for a phone on the same network, the
// phones this computer has let in, and taking one back. The phone link (relay-start.ts) keeps the codes and the phones;
// these routes only hand them to the screen. A team server pairs phones through devices.ts instead, so these routes are
// mounted in desktop mode only. With no link running (ZOREL_PHONE=off, or it couldn't start) they answer 503.
import { Effect, Layer, Schema } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"
import { LOCAL_ACTOR } from "#server/access/access"
import { clip } from "./pairing"
import { type PhoneLink, Phones } from "./relay-start"

export type Answer = { readonly status: number; readonly body: unknown }

const notReady: Answer = { status: 503, body: { error: "phone_link_not_ready" } }

/** A new code for a phone on this network: the code, when it ends, its QR and its link. 409 when this computer has no
 * network address (a phone couldn't reach it). */
export function pairingAnswer(link: PhoneLink | undefined, body: unknown = {}): Answer {
  if (!link) return notReady
  // The name the person gave the phone in the dialog: the claim names the device with it.
  const pairing = link.pairing(clip((body as { name?: unknown } | null)?.name, 60))
  return pairing ? { status: 200, body: pairing } : { status: 409, body: { error: "no_network" } }
}

/** The phones of this computer, in the shape the devices list uses (the phone screen reads both the same way). */
export function devicesAnswer(link: PhoneLink | undefined): Answer {
  if (!link) return notReady
  const devices = link.phones().map((d) => ({ ...d, personId: LOCAL_ACTOR.id }))
  return { status: 200, body: { devices } }
}

/** Takes a phone back: its key stops working at once (the phone link checks the device on every request). */
export function revokeAnswer(link: PhoneLink | undefined, id: string): Answer {
  if (!link) return notReady
  return link.revoke(id) ? { status: 200, body: { ok: true } } : { status: 404, body: { error: "not_found" } }
}

const send = (answer: Answer) => HttpServerResponse.jsonUnsafe(answer.body, { status: answer.status })

export const PhoneRoutes = Layer.unwrap(
  Effect.gen(function* () {
    const { link } = yield* Phones
    return Layer.mergeAll(
      HttpRouter.add("POST", "/api/phone/pairing", (req) => Effect.map(Effect.orElseSucceed(req.json, () => ({})), (body) => send(pairingAnswer(link, body)))),
      HttpRouter.add(
        "GET",
        "/api/phone/devices",
        Effect.sync(() => send(devicesAnswer(link)))
      ),
      HttpRouter.add(
        "DELETE",
        "/api/phone/devices/:id",
        Effect.map(HttpRouter.schemaPathParams(Schema.Struct({ id: Schema.String })), ({ id }) => send(revokeAnswer(link, id)))
      )
    )
  })
)
