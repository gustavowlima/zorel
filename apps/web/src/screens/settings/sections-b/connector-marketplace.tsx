// The connectors marketplace: every connector not connected yet, searchable and by category, in a dialog.
import { t } from "@zorel/i18n"
import { Button, Dialog, SearchField, Segmented } from "@zorel/ui"
import { useState } from "react"
import { m } from "./connector-messages"
import { Mark } from "./connector-dialogs"
import { Muted, RowHint } from "./ui"
import { CATEGORIES, marketplaceList, type CatalogEntry, type Category } from "./rules/connectors"

export function Marketplace({ available, onConnect, onClose }: { available: readonly CatalogEntry[]; onConnect: (c: CatalogEntry) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const [category, setCategory] = useState<Category | "all">("all")
  const shown = marketplaceList(available, query, category)
  return (
    <Dialog title={m("title")} isOpen onClose={onClose} width={760}>
      <SearchField fill label={m("search")} value={query} onChange={setQuery} />
      <Segmented
        label={m("title")}
        value={category}
        onChange={(id) => setCategory(id as Category | "all")}
        options={[{ id: "all", label: m("all") }, ...CATEGORIES.map((id) => ({ id, label: m(id) }))]}
      />
      <div className="-mx-1 mt-3 h-90 overflow-y-auto p-1">
        {shown.length === 0 && <Muted className="block">{m("none", { query })}</Muted>}
        <div className="grid grid-cols-2 gap-2.5 max-[640px]:grid-cols-1">
          {shown.map((c) => (
            <div key={c.id} className="flex flex-col gap-1 rounded-card border border-border bg-surface p-4 transition-[border-color] duration-(--dur-fast) hover:border-border-strong">
              <span className="mb-2 flex items-start justify-between">
                <Mark name={c.name} id={c.id} />
                <Button size="sm" onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`}>{t("connectors.connect")}</Button>
              </span>
              <span className="text-body leading-5 font-semibold">{c.name}</span>
              <RowHint>{t(`connectors.about.${c.id}` as never)}</RowHint>
            </div>
          ))}
        </div>
      </div>
      <div className="zr-dialog-actions"><Button onPress={onClose}>{m("close")}</Button></div>
    </Dialog>
  )
}
