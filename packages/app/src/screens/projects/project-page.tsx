// A project's page: its tabs (Overview, Agents, Tools) under its name. Overview: who works here (faces, each opens its
// agent), the project's chats (each opens), and what the project is (name, folder, brief: the context every turn here
// receives), saved when changed. Agents: the agents that live only in this project, the global ones it adds (up to 8;
// removing one leaves it on the Agents screen), and building one for it. Tools: the connectors only this project's chats get.
// On a team server, Overview also has who belongs and whether the agents' browser sign-ins are shared.
import { t } from "@zorel/i18n"
import { Button, Card, Segmented } from "@zorel/ui"
import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { AgentsTab } from "./agents-tab"
import { Overview } from "./overview"
import { ToolsTab } from "./tools-tab"
import { useChatStatuses, useProjectData } from "./use-project-data"
import "./projects.css"

type Tab = "overview" | "agents" | "tools"

export function ProjectPage() {
  const { projectId = "" } = useParams()
  const { state, reload } = useProjectData()
  const statuses = useChatStatuses()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>("overview")
  // Another project is the same page with its own tab.
  useEffect(() => setTab("overview"), [projectId])

  if (state.kind === "loading") return <section className="zr-projects"><Card aria-busy>{t("common.loading")}</Card></section>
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
  return (
    <section className="zr-projects" aria-label={project.name}>
      <header className="zr-projects-head">
        <h1 className="zr-projects-title">{project.name}</h1>
        <Button variant="primary" size="sm" onPress={() => navigate(`/?project=${encodeURIComponent(project.id)}`)}>{t("nav.newChat")}</Button>
      </header>
      <Segmented
        label={t("project.overview")}
        value={tab}
        onChange={(id) => setTab(id as Tab)}
        options={[{ id: "overview", label: t("project.overview") }, { id: "agents", label: t("project.agents") }, { id: "tools", label: t("project.tools") }]}
      />
      {tab === "overview" && <Overview project={project} data={data} statuses={statuses} onSaved={reload} onMoreAgents={() => setTab("agents")} />}
      {tab === "agents" && <AgentsTab project={project} data={data} onChanged={reload} />}
      {tab === "tools" && <ToolsTab project={project} />}
    </section>
  )
}
