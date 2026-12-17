// What the version drawer shows for two saved versions of a document: per page, the Markdown lines added or removed. Pages
// are matched by id, so a rename or a move is not a rewrite; a page only in one version is added or removed as a whole.
import { type DocModel, pageMarkdown } from "./doc-model"
import { type DiffLine, textDiff } from "./text-diff"

export interface PageDiff {
  readonly id: string
  readonly title: string
  readonly status: "added" | "removed" | "changed" | "same"
  readonly lines: readonly DiffLine[]
}

export function diffDocs(from: DocModel, to: DocModel): PageDiff[] {
  const before = new Map(from.pages.map((page) => [page.id, page]))
  const kept = new Set(to.pages.map((page) => page.id))
  const now = to.pages.map((page): PageDiff => {
    const old = before.get(page.id)
    const lines = textDiff(old ? pageMarkdown(from, old) : "", pageMarkdown(to, page))
    const status = !old ? "added" : lines.every((line) => line.kind === "same") ? (old.title === page.title ? "same" : "changed") : "changed"
    return { id: page.id, title: page.title, status, lines }
  })
  const gone = from.pages.filter((page) => !kept.has(page.id)).map((page): PageDiff => ({ id: page.id, title: page.title, status: "removed", lines: textDiff(pageMarkdown(from, page), "") }))
  return [...now, ...gone]
}
