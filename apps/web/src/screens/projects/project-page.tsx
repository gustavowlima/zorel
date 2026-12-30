// A project's page: its tabs (Overview, Agents, Tools) under its name. Overview: who works here (faces, each opens its
// agent), the project's chats (each opens), and what the project is (name, folder, brief: the context every turn here
// receives), saved when changed. Agents: the agents that live only in this project, the global ones it adds (up to 8;
// removing one leaves it on the Agents screen), and building one for it. Tools: the connectors only this project's chats get.
// On a team server, Overview also has who belongs and whether the agents' browser sign-ins are shared.
import { t } from "@zorel/i18n"
import { Button, IconButton, Menu, Page, Segmented, Skeleton, cx } from "@zorel/ui"
import { More, Plus } from "@zorel/icons"
import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { m } from "./messages"
import { Failed, Muted } from "./parts"
import { lifted } from "../../shell/order"
import { Crumbs } from "../../shell/crumbs"
import { usePhone } from "../../shell/phone-nav"
import { DeleteProjectDialog } from "../../shell/shell-dialogs"
import { TopBar } from "../../shell/top-bar"
import { AgentsTab } from "./agents-tab"
import { Overview } from "./overview"
import { MemoryTab } from "./memory-tab"
import { ToolsTab } from "./tools-tab"
import { useChatStatuses, useProjectData } from "./use-project-data"

const TITLE = "m-0 text-metric leading-metric font-semibold [overflow-wrap:anywhere]"

type Tab = "overview" | "agents" | "tools" | "memory"

export function ProjectPage() {
  const { projectId = "" } = useParams()
  const { state, reload } = useProjectData()
  const statuses = useChatStatuses()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>("overview")
  const [deleting, setDeleting] = useState(false)
  const phone = usePhone()
  // Another project is the same page with its own tab.
  useEffect(() => { setTab("overview") }, [projectId])

  if (state.kind === "loading") return <Page className="gap-6"><Skeleton rows={4} label={t("common.loading")} /></Page>
  if (state.kind === "failed") {
    return (
      <Page className="gap-6">
        <Failed>
          <span>{t("common.loadFailed")}</span>
          <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
        </Failed>
      </Page>
    )
  }
  const { data } = state
  const project = data.projects.find((p) => p.id === projectId)
  if (!project) {
    return (
      <Page className="gap-6">
        <h1 className={TITLE}>{t("notFound.title")}</h1>
        <Muted>{t("notFound.body")}</Muted>
        <Link to="/projects">{t("nav.projects")}</Link>
      </Page>
    )
  }
  // A task's "waiting for you" counts on the chat it belongs to (the task itself is not listed).
  const shown = Object.fromEntries(lifted(data.chats, new Map(Object.entries(statuses))))
  const waiting = data.chats.filter((c) => c.projectId === project.id && c.parentId === null && ["waiting", "failed"].includes(shown[c.id]?.state ?? "")).length
  return (
    <Page className="gap-6" aria-label={project.name}>
      <TopBar title={`${t("nav.projects")} / ${project.name}`} crumbs={<Crumbs><Crumbs.Link onPress={() => navigate("/projects")}>{t("nav.projects")}</Crumbs.Link><Crumbs.Current as="span">{project.name}</Crumbs.Current></Crumbs>}>
        {/* biome-ignore lint/a11y/useValidAriaRole: "role" is the Segmented component prop that picks the tabs layout, not a DOM ARIA role */}
        <Segmented
          role="tabs"
          label={t("project.overview")}
          value={tab}
          onChange={(id) => setTab(id as Tab)}
          options={[{ id: "overview", label: t("project.overview") }, { id: "agents", label: t("project.agents") }, { id: "tools", label: t("project.tools") }, { id: "memory", label: m("memoryTab") }]}
        />
        <Button variant="primary" onPress={() => navigate(`/?project=${encodeURIComponent(project.id)}`)}><Plus size={16} aria-hidden />{t("nav.newChat")}</Button>
        {/* On a wider window this is in the sidebar's menu of the project. */}
        {phone && <Menu trigger={<IconButton icon={More} label={t("nav.moreFor", { name: project.name })} />} items={[{ id: "delete", label: t("project.deleteAction"), danger: true }]} onAction={() => setDeleting(true)} />}
      </TopBar>
      {deleting && <DeleteProjectDialog project={project} onClose={() => setDeleting(false)} onDelete={() => navigate("/projects")} />}
      <header className="flex items-center gap-2 phone:contents">
        <h1 className={cx(TITLE, "phone:sr-only")}>{project.name}</h1>
        {waiting > 0 && <span className="inline-flex items-center gap-1.5 text-small text-fg-muted before:size-2 before:rounded-full before:bg-accent before:content-['']" role="status">{m("needsDot", { count: waiting })}</span>}
      </header>
      {tab === "overview" && <Overview project={project} data={data} statuses={shown} onSaved={reload} onMoreAgents={() => setTab("agents")} />}
      {tab === "agents" && <AgentsTab project={project} data={data} onChanged={reload} />}
      {tab === "tools" && <ToolsTab project={project} />}
      {tab === "memory" && <MemoryTab project={project} />}
    </Page>
  )
}
