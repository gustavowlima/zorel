import { t } from "@zorel/i18n"
import { Button, EmptyState, Page, Skeleton } from "@zorel/ui"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { paths } from "../../shell/navigation"
import { NewProjectDialog } from "../../shell/shell-dialogs"
import { TopBar } from "../../shell/top-bar"
import { m } from "./messages"
import { Failed, Muted } from "./parts"
import { useProjectData } from "./use-project-data"

export function ProjectList() {
  const { state, reload } = useProjectData()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const created = (id: string) => {
    setAdding(false)
    navigate(paths.project(id))
  }
  return (
    <Page className="gap-6" aria-label={t("nav.projects")}>
      <TopBar title={t("nav.projects")} />
      <Muted>{m("projectsSub")}</Muted>
      {state.kind === "loading" && <Skeleton rows={3} label={t("common.loading")} />}
      {state.kind === "failed" && (
        <Failed>
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Failed>
      )}
      {state.kind === "ready" && state.data.projects.length === 0 && (
        <EmptyState scene="projects" title={t("nav.emptyProjects")} action={<Button variant="primary" size="sm" onPress={() => setAdding(true)}>{t("nav.newProject")}</Button>} />
      )}
      {adding && <NewProjectDialog onClose={() => setAdding(false)} onCreated={created} />}
      {state.kind === "ready" && state.data.projects.length > 0 && (
        <ul className="m-0 flex list-none flex-col rounded-card border border-border bg-surface p-2">
          {state.data.projects.map((p) => (
            <li key={p.id}>
              <Link to={p.id} className="flex items-baseline gap-3 rounded-menu px-3 py-2.5 text-inherit no-underline hover:bg-hover">
                <span className="font-medium">{p.name}</span>
                <span className="truncate text-fg-muted">{p.path ?? ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}
