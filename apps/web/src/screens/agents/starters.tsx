// The first-use picks on an empty Agents list: three templates of the catalog. Picking one opens the New agent modal
// already on its form (`?template=`, read by the browse step).
import { t, type MessageKey } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { useMemo } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { catalogGridStyles } from "../../components/catalog"
import { useOpenNewAgent } from "./new-agent/new-agent-host"
import { TEMPLATE_PARAM, templateViews } from "./new-agent/browse"
import { TemplateCard } from "./new-agent/template-card"
import "./new-agent/new-agent.css"

const PICKS: ReadonlyArray<readonly [string, MessageKey]> = [
  ["researcher", "agents.exampleResearcher"],
  ["support", "agents.exampleSupport"],
  ["chief-of-staff", "agents.exampleChief"]
]

export function Starters() {
  const views = useMemo(templateViews, [])
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const openNewAgent = useOpenNewAgent()
  // One navigation with both parameters: two writes to the address would overwrite each other.
  const pick = (id: string) => {
    const next = new URLSearchParams(params)
    next.set("newAgent", "1")
    next.set(TEMPLATE_PARAM, id)
    navigate({ search: `?${next}` })
  }
  return (
    <section aria-labelledby="agent-starters" className="mx-auto flex w-full max-w-(--page-w) flex-col gap-3">
      <h2 id="agent-starters" className="m-0 text-lead font-semibold">{t("agents.starterTitle")}</h2>
      <div className={catalogGridStyles}>
        {PICKS.map(([id, example]) => {
          const view = views.find((v) => v.tpl.id === id)
          return view && (
            <div key={id} className="flex flex-col gap-1.5 [&>[data-catalog-card]]:flex-1">
              <TemplateCard view={view} query="" active onOpen={() => pick(id)} />
              <p className="m-0 text-small text-fg-muted">{t(example)}</p>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onPress={() => openNewAgent(null)}>{t("agents.starterAll")}</Button>
        <Button variant="ghost" onPress={() => navigate("/agents/new")}>{t("agents.starterScratch")}</Button>
      </div>
    </section>
  )
}
