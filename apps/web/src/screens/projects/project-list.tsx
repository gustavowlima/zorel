import { t } from "@zorel/i18n"
import { Button, Card, EmptyState, Skeleton } from "@zorel/ui"
import { FolderOpen } from "lucide-react"
import { Link } from "react-router"
import { TopBar } from "../../shell/top-bar"
import { m } from "./messages"
import { useProjectData } from "./use-project-data"
import "./projects.css"

export function ProjectList() {
  const { state, reload } = useProjectData()
  return (
    <section className="zr-projects" aria-label={t("nav.projects")}>
      <TopBar title={t("nav.projects")} />
      <p className="zr-projects-muted">{m("projectsSub")}</p>
      {state.kind === "loading" && <Skeleton rows={3} label={t("common.loading")} />}
      {state.kind === "failed" && (
        <Card className="zr-projects-failed" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Card>
      )}
      {state.kind === "ready" && state.data.projects.length === 0 && <EmptyState icon={FolderOpen} title={t("nav.emptyProjects")} />}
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
    </section>
  )
}
