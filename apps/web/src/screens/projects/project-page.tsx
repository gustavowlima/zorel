// A project's page: its tabs (Overview, Agents, Tools) under its name. Overview: who works here (faces, each opens its
// agent), the project's chats (each opens), and what the project is (name, folder, brief: the context every turn here
// receives), saved when changed. Agents: the agents that live only in this project, the global ones it adds (up to 8;
// removing one leaves it on the Agents screen), and building one for it. Tools: the connectors only this project's chats get.
// On a team server, Overview also has who belongs and whether the agents' browser sign-ins are shared.
import { t } from "@zorel/i18n"
import { Button, Card, Segmented, Skeleton } from "@zorel/ui"
import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { m } from "./messages"
import { lifted } from "../../shell/order"
import { TopBar } from "../../shell/top-bar"
import { AgentsTab } from "./agents-tab"
import { Overview } from "./overview"
import { MemoryTab } from "./memory-tab"
import { ToolsTab } from "./tools-tab"
import { useChatStatuses, useProjectData } from "./use-project-data"
import "./projects.css"

type Tab = "overview" | "agents" | "tools" | "memory"

export function ProjectPage() {
  const { projectId = "" } = useParams()
  const { state, reload } = useProjectData()
  const statuses = useChatStatuses()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>("overview")
  // Another project is the same page with its own tab.
  useEffect(() => { setTab("overview") }, [projectId])

  if (state.kind === "loading") return <section className="zr-projects"><Skeleton rows={4} label={t("common.loading")} /></section>
  if (state.kind === "failed") {
    return (
      <section className="zr-projects">
        <Card className="zr-projects-failed" role="alert">
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Card>
      </section>
    )
  }
  const { data } = state
  const project = data.projects.find((p) => p.id === projectId)
  if (!project) {
    return (
      <section className="zr-projects">
        <h1 className="zr-projects-title">{t("notFound.title")}</h1>
        <p className="zr-projects-muted">{t("notFound.body")}</p>
        <Link to="/projects">{t("nav.projects")}</Link>
      </section>
    )
  }
  // A task's "waiting for you" counts on the chat it belongs to (the task itself is not listed).
  const shown = Object.fromEntries(lifted(data.chats, new Map(Object.entries(statuses))))
  const waiting = data.chats.filter((c) => c.projectId === project.id && c.parentId === null && ["waiting", "failed"].includes(shown[c.id]?.state ?? "")).length
  return (
    <section className="zr-projects" aria-label={project.name}>
      <TopBar title={`${t("nav.projects")} / ${project.name}`}>
        <Button variant="primary" size="sm" onPress={() => navigate(`/?project=${encodeURIComponent(project.id)}`)}>{t("nav.newChat")}</Button>
      </TopBar>
      <header className="zr-projects-head">
        <h1 className="zr-projects-title">{project.name}</h1>
        {waiting > 0 && <span className="zr-projects-attention" role="status">{m("needsDot", { count: waiting })}</span>}
      </header>
      <Segmented
        label={t("project.overview")}
        value={tab}
        onChange={(id) => setTab(id as Tab)}
        options={[{ id: "overview", label: t("project.overview") }, { id: "agents", label: t("project.agents") }, { id: "tools", label: t("project.tools") }, { id: "memory", label: m("memoryTab") }]}
      />
      {tab === "overview" && <Overview project={project} data={data} statuses={shown} onSaved={reload} onMoreAgents={() => setTab("agents")} />}
      {tab === "agents" && <AgentsTab project={project} data={data} onChanged={reload} />}
      {tab === "tools" && <ToolsTab project={project} />}
      {tab === "memory" && <MemoryTab project={project} />}
    </section>
  )
}
