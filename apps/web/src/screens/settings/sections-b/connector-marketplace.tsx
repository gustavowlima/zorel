// The connectors marketplace: every connector not connected yet, searchable, in a dialog. No categories: the list is short
// enough to scan, and the search also reads the descriptions.
import { t } from "@zorel/i18n"
import { Button, Dialog, EmptyState, SearchField } from "@zorel/ui"
import { useState } from "react"
import { m } from "./connector-messages"
import { Mark } from "./connector-dialogs"
import { RowHint } from "./ui"
import { marketplaceList, type CatalogEntry } from "./rules/connectors"

const about = (id: string) => t(`connectors.about.${id}` as never)

export function Marketplace({ available, onConnect, onClose }: { available: readonly CatalogEntry[]; onConnect: (c: CatalogEntry) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const shown = marketplaceList(available, query, "all", about)
  return (
    <Dialog title={m("title")} isOpen onClose={onClose} width={760}>
      <SearchField fill autoFocus label={m("search")} value={query} onChange={setQuery} />
      {/* The list ends in a fade, so a card cut by the scroll reads as "more below". */}
      <div className="-mx-1 mt-3 max-h-[min(60vh,--spacing(110))] overflow-y-auto p-1 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
        {shown.length === 0 && <EmptyState scene="settings" compact title={m("none", { query })} hint={m("noneHint")} />}
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 max-[640px]:grid-cols-1">
          {shown.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 rounded-block border border-border bg-surface p-4 transition-[border-color] duration-(--dur-fast) hover:border-border-strong">
              <span className="mb-2 flex items-start justify-between">
                <Mark name={c.name} id={c.id} />
                <Button size="sm" aria-label={m("connectName", { name: c.name })} onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`}>{t("connectors.connect")}</Button>
              </span>
              <span className="text-body leading-5 font-semibold">{c.name}</span>
              <RowHint>{about(c.id)}</RowHint>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  )
}
