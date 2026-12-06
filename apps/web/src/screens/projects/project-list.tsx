import { t } from "@zorel/i18n"
import { Button, Card, EmptyState, Page, Skeleton } from "@zorel/ui"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { paths } from "../../shell/navigation"
import { NewProjectDialog } from "../../shell/shell-dialogs"
import { TopBar } from "../../shell/top-bar"
import { m } from "./messages"
import { useProjectData } from "./use-project-data"
import "./projects.css"

export function ProjectList() {
  const { state, reload } = useProjectData()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const created = (id: string) => {
    setAdding(false)
    navigate(paths.project(id))
  }
  return (
    <Page className="zr-projects" aria-label={t("nav.projects")}>
      <TopBar title={t("nav.projects")} />
      <p className="zr-projects-muted">{m("projectsSub")}</p>
      {state.kind === "loading" && <Skeleton rows={3} label={t("common.loading")} />}
      {state.kind === "failed" && (
        <Card className="zr-projects-failed" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Card>
      )}
      {state.kind === "ready" && state.data.projects.length === 0 && (
        <EmptyState scene="projects" title={t("nav.emptyProjects")} action={<Button variant="primary" size="sm" onPress={() => setAdding(true)}>{t("nav.newProject")}</Button>} />
      )}
      {adding && <NewProjectDialog onClose={() => setAdding(false)} onCreated={created} />}
      {state.kind === "ready" && state.data.projects.length > 0 && (
        <ul className="zr-card zr-projects-list">
          {state.data.projects.map((p) => (
            <li key={p.id}>
              <Link to={p.id} className="zr-projects-row">
                <span className="zr-projects-strong">{p.name}</span>
                <span className="zr-projects-muted zr-projects-path">{p.path ?? ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  )
}
