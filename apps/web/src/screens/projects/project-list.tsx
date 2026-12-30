import { t } from "@zorel/i18n"
import { Button, EmptyState, Page, SettingLink, SettingsCard, Skeleton } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { platform } from "../../platform"
import { paths } from "../../shell/navigation"
import { NewProjectDialog } from "../../shell/shell-dialogs"
import { TopBar } from "../../shell/top-bar"
import { m } from "./messages"
import { Faces, Failed, Muted } from "./parts"
import { projectCrew } from "./rules"
import type { Project } from "./types"
import { type ProjectData, useProjectData } from "./use-project-data"

const crewIds = (p: Project, data: ProjectData) => projectCrew(p.id, p.agentIds, data.agents, data.teams).filter((id) => data.agents.some((a) => a.id === id))

/** What a project holds, in a line: its chats, its agents, and its folder where the person can open it (in a browser it is the server's). */
function inside(p: Project, data: ProjectData): string {
  const chats = data.chats.filter((c) => c.projectId === p.id && c.parentId === null).length
  const agents = crewIds(p, data).length
  return [chats > 0 ? t("storage.chatsIn", { count: chats }) : t("project.noChats"), agents > 0 ? t("teams.count", { count: agents }) : "", platform.kind === "web" ? "" : (p.path ?? "")].filter(Boolean).join(" · ")
}

export function ProjectList() {
  const { state, reload } = useProjectData()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  const created = (id: string) => {
    setAdding(false)
    navigate(paths.project(id))
  }
  return (
    <Page className="gap-4!" aria-label={t("nav.projects")}>
      <TopBar title={t("nav.projects")}>
        <Button variant="primary" onPress={() => setAdding(true)}>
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
            <Button variant="secondary" size="sm" onPress={() => setAdding(true)}>{t("nav.newProject")}</Button>
          }
        />
      )}
      {adding && <NewProjectDialog onClose={() => setAdding(false)} onCreated={created} />}
      {state.kind === "ready" && state.data.projects.length > 0 && (
        <SettingsCard className="overflow-hidden">
          {state.data.projects.map((p) => <SettingLink key={p.id} title={p.name} hint={inside(p, state.data)} end={<Faces ids={crewIds(p, state.data)} agents={state.data.agents} max={4} />} onPress={() => navigate(paths.project(p.id))} />)}
        </SettingsCard>
      )}
    </Page>
  )
}
