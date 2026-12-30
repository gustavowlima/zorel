// Where a fact goes when it is moved: the owners it can have (you, the projects, the agents), searched by name.
import { t } from "@zorel/i18n"
import { Dialog, MenuList, MenuRow, MenuSection, SearchField } from "@zorel/ui"
import { Fragment, useState } from "react"
import { fold } from "../chat/panels/rules"
import { destinations, ownerName } from "./rules"
import type { Owners } from "./types"

export function MoveDialog({ from, owners, onPick, onClose }: { from: string; owners: Owners; onPick: (scope: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const shown = destinations(from, owners).filter((scope) => fold(ownerName(scope, owners)).includes(fold(query.trim())))
  const sections = [
    { prefix: "user", heading: null },
    { prefix: "project:", heading: t("nav.projects") },
    { prefix: "agent:", heading: t("nav.agents") }
  ]
    .map((section) => ({ ...section, scopes: shown.filter((scope) => scope.startsWith(section.prefix)) }))
    .filter((section) => section.scopes.length > 0)
  return (
    <Dialog title={t("memory.moveTo")} isOpen onClose={onClose} size="sm" closeLabel={t("common.close")}>
      <SearchField label={t("common.search")} value={query} onChange={setQuery} fill autoFocus />
      <MenuList label={t("memory.moveTo")} role="listbox" className="max-h-80">
        {sections.map((section) => (
          <Fragment key={section.prefix}>
            {section.heading && <MenuSection>{section.heading}</MenuSection>}
            {section.scopes.map((scope) => (
              <MenuRow key={scope} role="option" lead="check" label={ownerName(scope, owners)} onPress={() => onPick(scope)} />
            ))}
          </Fragment>
        ))}
      </MenuList>
      {sections.length === 0 && <p className="m-0 text-small text-fg-muted">{t("memory.noMatch", { query: query.trim() })}</p>}
    </Dialog>
  )
}
