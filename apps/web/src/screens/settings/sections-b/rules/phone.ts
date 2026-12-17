// Settings › Phone: who is connected, and which device is the phone that just read the QR. Ported from the rules and tests
// of apps/desktop/src/screens/settings/phone.rs (and `DeviceList` of crates/zorel-wire/src/link.rs).
import type { DeviceRow, PairingAnswer } from "../types"
import { encode } from "uqr"

export type Device = DeviceRow

/** The person this computer belongs to (its own row's), when the list has it. */
export const ownerOf = (devices: readonly Device[], here: string | null): string | undefined =>
  here === null ? undefined : devices.find((d) => d.id === here)?.personId

/** The devices of this computer's person; all of them when the list doesn't say whose this computer is. */
export function mine(devices: readonly Device[], here: string | null): Device[] {
  const owner = ownerOf(devices, here)
  return devices.filter((d) => owner === undefined || d.personId === owner)
}

export const isPhone = (device: Device): boolean => device.kind === "phone"

/**
 * The devices read again while a QR waits: a device that was not there when the QR was made is the phone that read it.
 * `local`: the phones of this computer's own phone link, which are all this person's, so any new one counts. On a team
 * server only a new device of this computer's person counts (an admin's list holds everyone's); without this computer's
 * row nobody can tell whose a device is, so none counts.
 */
export function newDevice(known: ReadonlySet<string>, devices: readonly Device[], here: string | null, local: boolean): Device | undefined {
  if (local) return devices.find((d) => !known.has(d.id))
  const owner = ownerOf(devices, here)
  return owner === undefined ? undefined : devices.find((d) => d.personId === owner && !known.has(d.id))
}

/** A QR on screen that nobody used yet and that still works: worth asking who's connected. */
export const waiting = (pairing: PairingAnswer | undefined, connected: Device | undefined, now: number): boolean =>
  connected === undefined && pairing !== undefined && ((pairing.expiresAt ?? 0) <= 0 || (pairing.expiresAt ?? 0) > now)

export const expired = (pairing: PairingAnswer, now: number): boolean => (pairing.expiresAt ?? 0) > 0 && (pairing.expiresAt ?? 0) <= now

/** The address a phone reaches this computer at, from the QR's text (`{v, url, code, fp}`): the whole address, path included. */
export function phoneAddress(pairing: PairingAnswer): string | undefined {
  if (!pairing.qr) return undefined
  try {
    const url = (JSON.parse(pairing.qr) as { url?: unknown }).url
    return typeof url === "string" ? url : undefined
  } catch {
    return undefined
  }
}

/** The white margin around the code, in modules per side: the tile is about two, so the code fills it. */
const QUIET = 2

/** The QR as dark runs (x, y, length) on a grid of `size` modules including the margin; undefined when the text does not encode. */
export function qrRuns(text: string): { size: number; runs: Array<[number, number, number]> } | undefined {
  let data: boolean[][]
  try {
    data = encode(text, { border: 0 }).data
  } catch {
    return undefined
  }
  const runs: Array<[number, number, number]> = []
  data.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) {
        x += 1
        continue
      }
      const start = x
      while (x < row.length && row[x]) x += 1
      runs.push([start + QUIET, y + QUIET, x - start])
    }
  })
  return { size: data.length + 2 * QUIET, runs }
}

/** Why a code could not be made: this computer has no address a phone reaches (the engine answers 409 `no_network`), or anything else. */
export function pairFailure(error: unknown): "noAddress" | "failed" {
  const body = (error as { body?: { error?: unknown } } | null)?.body
  return body?.error === "no_network" ? "noAddress" : "failed"
}
