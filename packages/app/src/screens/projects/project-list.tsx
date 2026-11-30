import { t } from "@zorel/i18n"
import { Button, Card } from "@zorel/ui"
import { Link } from "react-router"
import { m } from "./messages"
import { useProjectData } from "./use-project-data"
import "./projects.css"

export function ProjectList() {
  const { state, reload } = useProjectData()
  return (
    <section className="zr-projects" aria-label={t("nav.projects")}>
      <header>
        <h1 className="zr-projects-title">{t("nav.projects")}</h1>
        <p className="zr-projects-muted">{m("projectsSub")}</p>
      </header>
      {state.kind === "loading" && <Card aria-busy>{t("common.loading")}</Card>}
      {state.kind === "failed" && (
        <Card className="zr-projects-failed" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Card>
      )}
      {state.kind === "ready" && state.data.projects.length === 0 && <Card className="zr-projects-muted">{t("nav.emptyProjects")}</Card>}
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
