// The `ref` of an embed element: a reference to another artifact (contracts `ArtifactRef`). Read defensively (a file may come from
// anywhere), written in a fixed key order so the same board always has the same bytes.
import type { ArtifactRef } from "@zorel/contracts/refs"

const KINDS: ReadonlySet<unknown> = new Set(["page", "section", "block", "frame"])
const id = (v: unknown, max: number): v is string => typeof v === "string" && v.length >= 1 && v.length <= max

/** A valid reference, or undefined (an embed without one draws as an empty card, never throws). */
export const readRef = (raw: unknown): ArtifactRef | undefined => {
  const r = raw as Record<string, unknown> | null
  if (!r || typeof r !== "object" || !id(r.artifact, 128) || (r.mode !== "card" && r.mode !== "live")) return undefined
  const t = r.target as Record<string, unknown> | undefined
  const target = t && typeof t === "object" && KINDS.has(t.kind) && id(t.id, 128) ? { kind: t.kind as "page", id: t.id } : undefined
  return {
    ...(typeof r.origin === "string" && r.origin.length <= 256 ? { origin: r.origin } : {}),
    artifact: r.artifact,
    ...(target ? { target } : {}),
    mode: r.mode,
    ...(typeof r.v === "number" && Number.isInteger(r.v) ? { v: r.v } : {})
  }
}

/** The stored form: fixed order, nothing but the five fields. */
export const refOut = (ref: ArtifactRef): ArtifactRef => readRef(ref) ?? ref
