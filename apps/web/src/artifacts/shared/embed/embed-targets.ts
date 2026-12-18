// The parts of a document an embed can point at, read from its saved bytes: its pages and, under each, its sections.
// A section's id is only unique inside its page, so the target id carries both: `<pageId>/<sectionId>`.
import { decodeDoc, sections } from "@zorel/doc-core"
import { m } from "./messages"
import type { RefTarget } from "./ref-address"

export interface TargetOption { id: string; label: string; target?: RefTarget }

export const sectionTargetId = (pageId: string, sectionId: string): string => `${pageId}/${sectionId}`
export const WHOLE_TARGET = "whole"

/** "Whole artifact", then each page and its titled sections; a document with one untitled page offers its sections only. */
export function docTargets(bytes: Uint8Array): TargetOption[] {
  const out: TargetOption[] = [{ id: WHOLE_TARGET, label: m("targetWhole") }]
  let model: ReturnType<typeof decodeDoc>
  try {
    model = decodeDoc(new TextDecoder().decode(bytes))
  } catch {
    return out
  }
  model.pages.forEach((page, n) => {
    const label = m("pagePrefix", { title: page.title || m("pageNumbered", { n: n + 1 }) })
    out.push({ id: `page:${page.id}`, label, target: { kind: "page", id: page.id } })
    for (const s of sections(page.tree)) {
      if (s.level === 0 || !s.title.trim()) continue
      out.push({ id: `section:${page.id}/${s.id}`, label: `${label} / ${m("sectionPrefix", { title: s.title.trim() })}`, target: { kind: "section", id: sectionTargetId(page.id, s.id) } })
    }
  })
  return out
}
