// The connectors marketplace: every connector not connected yet, searchable and by category, in a dialog.
import { t } from "@zorel/i18n"
import { Button, Dialog, SearchField, Segmented } from "@zorel/ui"
import { useState } from "react"
import { m } from "./connector-messages"
import { Mark } from "./connector-dialogs"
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
      <div className="zb-market">
        {shown.length === 0 && <p className="zb-muted">{m("none", { query })}</p>}
        <div className="zb-grid">
          {shown.map((c) => (
            <div key={c.id} className="zb-conn-card">
              <span className="zb-conn-top">
                <Mark name={c.name} id={c.id} />
                <Button size="sm" onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`}>{t("connectors.connect")}</Button>
              </span>
              <span className="zb-conn-name">{c.name}</span>
              <span className="zb-row-hint">{t(`connectors.about.${c.id}` as never)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="zr-dialog-actions"><Button variant="ghost" onPress={onClose}>{m("close")}</Button></div>
    </Dialog>
  )
}
