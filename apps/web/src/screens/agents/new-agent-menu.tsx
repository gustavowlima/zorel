// "New agent": one button that opens the New agent modal (spec 042) in place, with the project it was pressed in. The
// modal holds every way in: Do zero, the templates and Import from file. "primary" in a page header ("secondary" beside another blue action), "compact" as a "+".
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useOpenNewAgent } from "./new-agent/new-agent-host"

const q = (params: Record<string, string | null>) => {
  const search = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v ? [[k, v]] : [])))
  return search.size > 0 ? `?${search}` : ""
}
export const newAgentPath = (project: string | null, team: string | null = null) => `/agents/new${q({ project, team })}`

export function NewAgentMenu({ project, style, label = t("nav.newAgent"), size }: { project: string | null; style: "primary" | "secondary" | "compact"; label?: string; size?: "sm" }) {
  const open = useOpenNewAgent()
  const press = () => open(project ? { kind: "project", id: project } : null)
  return style === "compact" ? (
    <IconButton icon={Plus} label={label} variant="secondary" onPress={press} />
  ) : (
    <Button variant={style} {...(size && { size })} onPress={press}><Plus size={16} aria-hidden />{label}</Button>
  )
}
