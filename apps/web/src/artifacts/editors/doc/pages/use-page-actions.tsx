// What the page menu's ids do (one table), and the two dialogs they may need (delete asks first). Shared by the dropdown, the pinned rail,
// the dock's list, so a page behaves the same wherever it is opened from.
import { formatRef, type PageEntry } from "@zorel/doc-core"
import { t } from "@zorel/i18n"
import { ConfirmDialog } from "@zorel/ui"
import { useEffect, useState, type ReactNode } from "react"
import { m } from "../messages"
import { pageLabel, type PageAction } from "./page-model"
import type { Pages } from "./use-pages"

export interface PageActions {
  /** The page being renamed in place, if any. */
  readonly renaming: string | null
  readonly copied: boolean
  run(id: PageAction["id"], page: PageEntry): void
  finishRename(id: string, title: string | null): void
  /** The confirm dialog, to render once. */
  readonly dialogs: ReactNode
}

export function usePageActions(pages: Pages, artifactId: string): PageActions {
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<PageEntry | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const table: Record<PageAction["id"], (page: PageEntry) => void> = {
    rename: (page) => setRenaming(page.id),
    duplicate: (page) => void pages.duplicate(page.id, m("pageCopy", { name: pageLabel(page) })),
    delete: (page) => pages.pages.length > 1 && setDeleting(page),
    link: (page) => void navigator.clipboard?.writeText(formatRef({ artifact: artifactId, page: page.id })).then(() => setCopied(true), () => {})
  }
  return {
    renaming,
    copied,
    run: (id, page) => table[id](page),
    finishRename: (id, title) => {
      setRenaming(null)
      if (title !== null) pages.rename(id, title)
    },
    dialogs: (
      <ConfirmDialog
        title={m("pageDeleteTitle")}
        body={m("pageDeleteBody", { name: deleting ? pageLabel(deleting) : "" })}
        action={m("pageDelete")}
        cancel={t("common.cancel")}
        isOpen={deleting !== null}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) pages.remove(deleting.id)
          setDeleting(null)
        }}
      />
    )
  }
}
