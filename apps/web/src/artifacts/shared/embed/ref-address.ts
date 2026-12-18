// The address of an embedded reference, as text and as a key. Pure: no engine, no DOM. Links come in three shapes, all of this
// workspace: `zorel://artifact/<id>#page=&block=` (the doc's internal link, parsed by doc-core), and the app's own address
// `#/artifacts/<id>?page=&block=` / `?section=` / `?frame=` / `?item=` (an item of a board is a frame).
import type { ArtifactRef } from "@zorel/client"
import { parseRef } from "@zorel/doc-core"
import { locale } from "@zorel/i18n"
import { m } from "./messages"

export type RefTarget = NonNullable<ArtifactRef["target"]>
const ID = /^[A-Za-z0-9_-]{1,64}$/
const TARGET_ID = /^[A-Za-z0-9_\-./:]{1,128}$/ // a section id carries its page: `p1/s2`
const TARGET_PARAM: ReadonlyArray<readonly [string, RefTarget["kind"]]> = [["block", "block"], ["section", "section"], ["frame", "frame"], ["item", "frame"], ["page", "page"]]

/** The artifact reference a pasted or stored link says, or null when it is not a link to an artifact of this app. */
export function refOfLink(text: string, mode: ArtifactRef["mode"] = "live"): ArtifactRef | null {
  const link = text.trim()
  const doc = parseRef(link)
  if (doc) {
    const target: RefTarget | undefined = doc.block ? { kind: "block", id: doc.block } : doc.page ? { kind: "page", id: doc.page } : undefined
    return { artifact: doc.artifact, ...(target && { target }), mode }
  }
  const found = /(?:^|#)\/?artifacts\/([^/?#]+)(?:\?([^#]*))?$/.exec(link)
  if (!found) return null
  const artifact = decodeURIComponent(found[1]!)
  if (!ID.test(artifact)) return null
  const params = new URLSearchParams(found[2] ?? "")
  for (const [key, kind] of TARGET_PARAM) {
    const id = params.get(key)
    if (id) return TARGET_ID.test(id) ? { artifact, target: { kind, id }, mode } : null
  }
  return { artifact, mode }
}

/** What two references share when they point at the same place (mode does not change what is resolved). */
export const refKey = (ref: ArtifactRef): string => `${ref.origin ?? ""}|${ref.artifact}|${ref.target ? `${ref.target.kind}:${ref.target.id}` : ""}|${ref.v ?? ""}`
export const sameRef = (a: ArtifactRef, b: ArtifactRef): boolean => refKey(a) === refKey(b) && a.mode === b.mode

/** The app's route of a reference, the part after `#`. */
export const routeOfRef = (ref: ArtifactRef): string => `/artifacts/${encodeURIComponent(ref.artifact)}${ref.target ? `?${ref.target.kind}=${encodeURIComponent(ref.target.id)}` : ""}`

/** A shareable link: the app's own address (`https://…/#/artifacts/<id>?page=…`), which `refOfLink` reads back and a browser opens. */
export const linkOfRef = (ref: ArtifactRef): string => `${location.origin}${location.pathname}#${routeOfRef(ref)}`

const TARGET_LABEL: Record<RefTarget["kind"], Parameters<typeof m>[0]> = { page: "targetPage", section: "targetSection", block: "targetBlock", frame: "targetFrame" }
/** "Page", "Section"... or "Whole artifact" when the reference has no target. */
export const targetLabel = (ref: ArtifactRef): string => m(ref.target ? TARGET_LABEL[ref.target.kind] : "targetWhole")

const STEPS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]]
/** "2 hours ago" / "há 2 horas" (Intl, current locale); under a minute: "now". */
export function agoOf(at: number, now = Date.now()): string {
  const format = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" })
  const diff = at - now
  const [unit, size] = STEPS.find(([, ms]) => Math.abs(diff) >= ms) ?? (["second", 1000] as const)
  return format.format(unit === "second" ? 0 : Math.round(diff / size), unit)
}
