// A project's page, one centred column under its tabs. Overview: the project's chats, open tasks and latest files. Agents: the
// agents that live only in this project, the global ones it adds (up to 8; removing one leaves it on the Agents screen), and
// building one for it. Tools: the connectors only this project's chats get. Memory: what its agents kept. Details: what the
// project is (name, folder, brief), who belongs and whether the browser sign-ins are shared (team servers), and its use.
import { t } from "@zorel/i18n"
import { Button, IconButton, Menu, Page, Segmented, Skeleton } from "@zorel/ui"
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
import { Details } from "./details"
import { MemoryTab } from "./memory-tab"
import { ToolsTab } from "./tools-tab"
import { useChatStatuses, useProjectData } from "./use-project-data"

const TITLE = "m-0 text-headline leading-headline font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]"

type Tab = "overview" | "agents" | "tools" | "memory" | "details"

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

  if (state.kind === "loading") return <><TopBar title={t("nav.projects")} /><Page><Skeleton rows={4} label={t("common.loading")} /></Page></>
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
  const newChat = <Button variant="primary" onPress={() => navigate(`/?project=${encodeURIComponent(project.id)}`)}><Plus size={16} aria-hidden />{t("nav.newChat")}</Button>
  const tabs = (
    // biome-ignore lint/a11y/useValidAriaRole: "role" is the Segmented component prop that picks the tabs layout, not a DOM ARIA role
    <Segmented
      role="tabs"
      label={t("project.overview")}
      value={tab}
      onChange={(id) => setTab(id as Tab)}
      options={[{ id: "overview", label: t("project.overview") }, { id: "agents", label: t("project.agents") }, { id: "tools", label: t("project.tools") }, { id: "memory", label: m("memoryTab") }, { id: "details", label: m("detailsTab") }]}
    />
  )
  return (
    <section className="h-full" aria-label={project.name}>
      <TopBar title={phone ? `${t("nav.projects")} / ${project.name}` : project.name} {...(phone && { crumbs: <Crumbs><Crumbs.Link onPress={() => navigate("/projects")}>{t("nav.projects")}</Crumbs.Link><Crumbs.Current as="span">{project.name}</Crumbs.Current></Crumbs> })}>
        {tabs}
        {newChat}
        {/* On a wider window this is in the sidebar's menu of the project. */}
        {phone && <Menu trigger={<IconButton icon={More} label={t("nav.moreFor", { name: project.name })} />} items={[{ id: "delete", label: t("project.deleteAction"), danger: true }]} onAction={() => setDeleting(true)} />}
      </TopBar>
      {phone && <h1 className="sr-only">{project.name}</h1>}
      {deleting && <DeleteProjectDialog project={project} onClose={() => setDeleting(false)} onDelete={() => navigate("/projects")} />}
      <div className="zr-fade-end h-full overflow-y-auto">
        <Page list>
          {waiting > 0 && <span className="inline-flex items-center gap-2 py-2.5 text-small text-fg-muted before:size-2 before:rounded-full before:bg-warning before:content-['']" role="status">{m("needsDot", { count: waiting })}</span>}
          {tab === "overview" && <Overview project={project} data={data} statuses={shown} />}
          {tab === "agents" && <AgentsTab project={project} data={data} onChanged={reload} />}
          {tab === "tools" && <ToolsTab project={project} />}
          {tab === "memory" && <MemoryTab project={project} />}
          {tab === "details" && <Details project={project} onSaved={reload} />}
        </Page>
      </div>
    </section>
  )
}
