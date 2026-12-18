// The pages navigation: the "Pages" title with its "+" (new page) on one line, then the list of pages, each expandable to its
// sections.
import type { Heading } from "@zorel/doc-core"
import { Tooltip } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { Button as AriaButton } from "react-aria-components"
import { m } from "../messages"
import { PageList } from "./page-list"
import type { PageActions } from "./use-page-actions"
import type { Pages } from "./use-pages"

export interface PagesNavProps {
  pages: Pages
  actions: PageActions
  canEdit: boolean
  headings: readonly Heading[]
  activeHeading: string | null
  /** Go to a section (block id) of a page: the open page scrolls, another one opens first. */
  onGo: (pageId: string, blockId: string) => void
}

export function PagesNav({ pages, actions, canEdit, headings, activeHeading, onGo }: PagesNavProps) {
  return (
    <div>
      <section className="flex flex-col gap-1" aria-label={m("pages")}>
        <div className="flex items-center justify-between">
          <h2 className="m-0 px-2 py-1 text-label font-semibold text-fg-muted">{m("pages")}</h2>
          {canEdit && (
            <Tooltip text={m("pageNew")}>
              <AriaButton className="zr-tool" aria-label={m("pageNew")} onPress={() => pages.add(m("pageNew"))}>
                <Plus size={16} aria-hidden />
              </AriaButton>
            </Tooltip>
          )}
        </div>
        <PageList pages={pages} actions={actions} canEdit={canEdit} outline={(id) => (id === pages.active?.id ? headings : pages.outline(id))} activeHeading={activeHeading} onGo={onGo} />
      </section>
    </div>
  )
}
