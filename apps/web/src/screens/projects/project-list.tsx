import { t } from "@zorel/i18n"
import { Button, EmptyState, Page, Skeleton } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { paths } from "../../shell/navigation"
import { NewProjectDialog } from "../../shell/shell-dialogs"
import type { Where } from "../../shell/project-form"
import { TopBar } from "../../shell/top-bar"
import { m } from "./messages"
import { Failed, Muted } from "./parts"
import { useProjectData } from "./use-project-data"

export function ProjectList() {
  const { state, reload } = useProjectData()
  const navigate = useNavigate()
  const [adding, setAdding] = useState<Where | null>(null)
  const created = (id: string) => {
    setAdding(null)
    navigate(paths.project(id))
  }
  return (
    <Page className="gap-6" aria-label={t("nav.projects")}>
      <TopBar title={t("nav.projects")}>
        <Button variant="primary" size="sm" onPress={() => setAdding("none")}>
          <Plus size={16} aria-hidden />
          {t("nav.newProject")}
        </Button>
      </TopBar>
      {state.kind === "ready" && state.data.projects.length > 0 && <Muted>{m("projectsSub")}</Muted>}
      {state.kind === "loading" && <Skeleton rows={3} label={t("common.loading")} />}
      {state.kind === "failed" && (
        <Failed>
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Failed>
      )}
      {state.kind === "ready" && state.data.projects.length === 0 && (
        <EmptyState
          scene="projects"
          title={t("nav.emptyProjectsTitle")}
          hint={t("nav.emptyProjectsHint")}
          action={
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onPress={() => setAdding("none")}>{t("nav.newProject")}</Button>
              <Button variant="ghost" size="sm" onPress={() => setAdding("folder")}>{t("nav.fromFolder")}</Button>
            </div>
          }
        />
      )}
      {adding !== null && <NewProjectDialog start={adding} onClose={() => setAdding(null)} onCreated={created} />}
      {state.kind === "ready" && state.data.projects.length > 0 && (
        <ul className="m-0 flex list-none flex-col rounded-block border border-border bg-surface p-2">
          {state.data.projects.map((p) => (
            <li key={p.id}>
              <Link to={p.id} className="flex items-baseline gap-3 rounded-item px-3 py-2.5 text-inherit no-underline hover:bg-hover">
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
