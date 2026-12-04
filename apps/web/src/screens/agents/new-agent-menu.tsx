// "New agent" as one menu: Build with AI, Blank agent and Import from file. The header's split button goes straight to the
// Builder and its chevron keeps the blank form and the import; a project's "+" and its Agents tab show the menu alone.
import { t } from "@zorel/i18n"
import { Button, IconButton, Menu } from "@zorel/ui"
import { ChevronDown, Plus } from "lucide-react"
import { useNavigate } from "react-router"
import { useAgentImport } from "./transfer.tsx"

type NewStyle = "split" | "compact" | "full"

const q = (params: Record<string, string | null>) => {
  const search = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v ? [[k, v]] : [])))
  return search.size > 0 ? `?${search}` : ""
}
export const builderPath = (project: string | null) => `/agents/builder${q({ project })}`
export const newAgentPath = (project: string | null, team: string | null = null) => `/agents/new${q({ project, team })}`

export function NewAgentMenu({ project, style, label = t("nav.newAgent") }: { project: string | null; style: NewStyle; label?: string }) {
  const navigate = useNavigate()
  const importer = useAgentImport(project)
  const items = [
    ...(style === "split" ? [] : [{ id: "build", label: t("agents.withAi") }]),
    { id: "blank", label: t("agents.blank") },
    { id: "import", label: t("agents.importFile") }
  ]
  const onAction = (id: string) => (id === "build" ? navigate(builderPath(project)) : id === "blank" ? navigate(newAgentPath(project)) : importer.open())
  const menu = (trigger: React.ReactNode) => <Menu trigger={trigger} items={items} onAction={onAction} />
  return (
    <>
      {style === "full" && menu(<Button size="sm"><Plus size={14} aria-hidden />{label}<ChevronDown size={14} aria-hidden /></Button>)}
      {style === "compact" && menu(<IconButton icon={Plus} label={label} variant="secondary" />)}
      {style === "split" && (
        <span className="ag-split">
          <Button variant="primary" onPress={() => navigate(builderPath(project))}><Plus size={14} aria-hidden />{label}</Button>
          {menu(<IconButton icon={ChevronDown} label={label} variant="secondary" size="md" />)}
        </span>
      )}
      {importer.element}
    </>
  )
}
