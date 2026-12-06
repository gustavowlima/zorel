// A saved version as the history drawer's row: pure, so the labels and day groups are tested without a screen.
import { formatDate, formatTime } from "@zorel/i18n"
import type { VersionItem } from "@zorel/ui"
import type { ArtifactVersion } from "@zorel/client"
import { m } from "./messages"
import type { Who } from "./use-who"

/** Newest first, as the server lists them; the first is the current one. */
export function versionRows(versions: readonly ArtifactVersion[], whoOf: (kind: "person" | "agent", id: string) => Who, now = Date.now()): VersionItem[] {
  const newest = Math.max(0, ...versions.map((v) => v.n))
  return [...versions]
    .sort((a, b) => b.n - a.n)
    .map((v) => {
      const who = whoOf(v.authorType, v.authorId)
      const label = v.name ?? (v.n === 1 ? m("versionCreated") : v.runId ? m("versionByAgent") : m("versionEdited"))
      return { id: String(v.n), author: { kind: v.authorType, name: who.name, color: who.color }, label, time: formatTime(v.createdAt, now), day: formatDate(v.createdAt), current: v.n === newest, named: v.name !== null }
    })
}
