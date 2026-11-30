// Agent page › Memory and skills (the web app's agent-memory.tsx): whether the agent learns from its chats, where what it
// keeps goes (each place opens its tab in Memory), its access to Pages, and the skills it uses. Learning, access and a
// skill's agents are written at once; a failed skill change keeps the list as it was and offers to try it again.
import { t } from "@zorel/i18n"
import { Button, Section, Segmented, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { ChevronRight, Plus } from "lucide-react"
import { useState } from "react"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { enabledFiles, notLearning, sees, skillAct, type SkillAct, usedBy } from "./rules.ts"
import type { Agent, Chat, FileSkill, Knowledge, Memory } from "./types.ts"
import { refusal } from "./ui.tsx"
import { Failed, Loaded } from "../../components/loaded"

/** One change to who sees a skill, kept so a failed one can be tried again. */
type SkillChange = { kind: "memory"; id: string; agents: string[] } | { kind: "file"; path: string; agents: string[] }

/** "All agents", "No agent", "Only X", "X +N": who uses a skill. */
function usedByText(ids: readonly string[], team: readonly Agent[]): { text: string; all: string } {
  const u = usedBy(ids, team)
  if (u.kind === "all") return { text: t("usedBy.all"), all: t("usedBy.all") }
  if (u.kind === "none") return { text: t("usedBy.none"), all: t("usedBy.none") }
  const [first = "", ...rest] = u.names
  return { text: rest.length === 0 ? t("usedBy.only", { name: first }) : t("usedBy.some", { name: first, count: rest.length }), all: u.names.join(", ") }
}

const firstLine = (text: string) => text.split("\n").find((l) => l.trim() !== "") ?? ""

export function MemoryTab({ agent, team, chats }: { agent: Agent; team: readonly Agent[]; chats: readonly Chat[] }) {
  const navigate = useNavigate()
  const memories = useResource(() => engine.agents.memories(), ["memories"])
  const files = useResource(() => engine.agents.fileSkills())
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const [failed, setFailed] = useState<SkillChange | null>(null)
  const [error, setError] = useState<string | null>(null)
  const learns = agent.memory !== "read"
  const patch = (changes: Parameters<typeof engine.agents.update>[1]) => engine.agents.update(agent.id, changes).then(() => setError(null), (e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
  const blocker = notLearning(agent.id, team, chats)
  const all: Memory[] = memories.state.kind === "ready" ? [...memories.state.data] : []
  const live = all.filter((m) => m.state === "active")
  const count = (scope: string) => live.filter((m) => m.scope === scope && m.kind === "fact").length
  const own = `agent:${agent.id}`
  const project = projects.state.kind === "ready" ? projects.state.data.find((p) => p.id === agent.projectId) : undefined
  const places = [
    { scope: "user", title: t("memory.aboutYou"), hint: t("agent.mem.seenByAll") },
    ...(project ? [{ scope: `project:${project.id}`, title: project.name, hint: t("agent.mem.seenByProject", { name: project.name }) }] : [])
  ]
  const memoryLink = (scope: string) => `/memory?owner=${encodeURIComponent(scope)}`

  const change = async (c: SkillChange) => {
    setFailed(null)
    try {
      if (c.kind === "memory") await engine.agents.patchMemory(c.id, { agents: c.agents })
      else await engine.agents.setFileSkill(c.path, c.agents)
      memories.reload()
      files.reload()
    } catch {
      setFailed(c)
    }
  }

  const skillButton = (act: SkillAct, c: (agents: string[]) => SkillChange) => {
    if (act.kind === "edit") return <Button variant="ghost" size="sm" onPress={() => navigate("/settings")}>{t("agent.skillsTab.edit")}</Button>
    return <Button variant="ghost" size="sm" onPress={() => void change(c(act.agents))}>{act.kind === "use" ? t("agent.skillsTab.use") : t("agent.skillsTab.stop")}</Button>
  }
  const skillRow = (key: string, title: string, hint: string, ids: readonly string[], act: SkillAct, c: (agents: string[]) => SkillChange) => {
    const by = usedByText(ids, team)
    return (
      <li key={key} className="ag-skill" id={`skill-row-${key}`}>
        <div className="ag-skill-text">
          <span className="ag-skill-title"><span>{title}</span><span className="ag-tag" title={by.all}>{by.text}</span></span>
          <span className="ag-row-line">{hint}</span>
          {act.kind === "edit" && <span className="ag-row-line">{t("agent.skillsTab.onlyOne", { name: agent.name })}</span>}
        </div>
        {skillButton(act, c)}
      </li>
    )
  }

  const skills = live.filter((m) => m.kind === "skill")
  const ownSkills = skills.filter((m) => m.scope === own)
  const shared = skills.filter((m) => m.scope === "user" || m.scope === (agent.projectId ? `project:${agent.projectId}` : ""))
  const fileList: FileSkill[] = files.state.kind === "ready" ? enabledFiles(files.state.data) : []
  const seen = (ids: readonly string[] | undefined) => Number(sees(ids ?? [], agent.id))
  const total = ownSkills.length + shared.length + fileList.length
  const inUse = ownSkills.length + shared.reduce((n, m) => n + seen(m.agents), 0) + fileList.reduce((n, f) => n + seen(f.agents), 0)
  const nothing = ownSkills.length === 0 && shared.length === 0 && files.state.kind === "ready" && fileList.length === 0

  return (
    <div className="ag-page" style={{ padding: 0 }}>
      <Section title={t("agent.mem.title")} note={t("agent.mem.cardNote", { name: agent.name })}>
        <SettingsGroup>
          <SettingRow title={t("agent.mem.learns")} hint={learns ? t("agent.mem.learnsUndo") : t("agent.mem.readHint")} control={<Switch isSelected={learns} onChange={(on) => void patch({ memory: on ? "ask" : "read" })}>{t("agent.mem.learns")}</Switch>} />
          {learns && blocker && (
            <div className="ag-notice"><strong>{t("agent.mem.sharedTitle")}</strong><span>{t("agent.mem.sharedRead", { other: blocker.name, name: agent.name })}</span></div>
          )}
          <SettingRow title={t("agent.mem.notes", { name: agent.name })} hint={t("agent.mem.notesHint", { name: agent.name })} control={<span className="ag-chips">
              <span className="ag-hint">{t("agent.mem.notesCount", { count: count(own) })}</span>
              <Link to={memoryLink(own)} className="zr-button zr-button-ghost zr-size-sm">{t("agent.mem.notesLink")}</Link>
            </span>} />
          <SettingRow title={t("agent.know.title")} hint={t(`agent.know.${agent.knowledge}Hint`)} control={<Segmented label={t("agent.know.label")} value={agent.knowledge} options={[{ id: "none", label: t("agent.know.none") }, { id: "read", label: t("agent.know.read") }, { id: "write", label: t("agent.know.write") }]} onChange={(k) => void patch({ knowledge: k as Knowledge })} />} />
        </SettingsGroup>
        {error && <p className="ag-error" role="alert">{error}</p>}
      </Section>
      <Section title={t("agent.mem.whereTitle")} note={t("agent.mem.whereNote")}>
        <ul className="ag-list">
          {places.map((p) => (
            <li key={p.scope}>
              <div className="ag-row">
                <Link to={memoryLink(p.scope)} className="ag-row-main">
                  <span className="ag-row-text"><span className="ag-row-name">{p.title}</span><span className="ag-row-line">{p.hint}</span></span>
                  <span className="ag-hint">{t("agent.mem.notesCount", { count: count(p.scope) })}</span>
                  <ChevronRight size={16} aria-hidden />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title={t("agent.skillsTab.title")}
        note={t("agent.skillsTab.inUse", { n: inUse, total })}
        action={<Link to="/settings" className="zr-button zr-button-ghost zr-size-sm"><Plus size={14} aria-hidden />{t("skills.new")}</Link>}
      >
        {failed && (
          <div className="ag-notice" role="alert">
            <strong>{t("agent.skillsTab.errorTitle")}</strong><span>{t("agent.skillsTab.errorBody")}</span>
            <div><Button size="sm" onPress={() => void change(failed)}>{t("common.retry")}</Button></div>
          </div>
        )}
        {ownSkills.length > 0 && (
          <>
            <h3 className="ag-section-title">{t("agent.skillsTab.own", { name: agent.name })}</h3>
            <ul className="ag-list">
              {ownSkills.map((m) => (
                <li key={m.id} className="ag-skill" id={`skill-row-${m.id}`}>
                  <div className="ag-skill-text"><span className="ag-skill-title"><span>{m.title}</span></span><span className="ag-row-line">{firstLine(m.text)}</span></div>
                  <Button variant="ghost" size="sm" onPress={() => void engine.agents.patchMemory(m.id, { state: "forgotten" }).then(memories.reload, (e: unknown) => setError(refusal(e, t("agent.skillsTab.errorBody"))))}>{t("agent.skillsTab.remove")}</Button>
                </li>
              ))}
            </ul>
          </>
        )}
        {shared.length > 0 && (
          <>
            <h3 className="ag-section-title">{t("agent.skillsTab.shared")}</h3>
            <ul className="ag-list">{shared.map((m) => skillRow(m.id, m.title, firstLine(m.text), m.agents ?? [], skillAct(agent.id, m.agents ?? [], team, m.scope), (agents) => ({ kind: "memory", id: m.id, agents })))}</ul>
          </>
        )}
        <Loaded resource={files.state} reload={files.reload}>
          {() =>
            fileList.length === 0 ? null : (
              <>
                <h3 className="ag-section-title">{t("agent.skillsTab.machine")}</h3>
                <ul className="ag-list">{fileList.map((f) => skillRow(f.path, f.name, f.description, f.agents ?? [], skillAct(agent.id, f.agents ?? [], team, null), (agents) => ({ kind: "file", path: f.path, agents })))}</ul>
              </>
            )
          }
        </Loaded>
        {memories.state.kind === "failed" ? (
          <Failed onRetry={memories.reload} />
        ) : (
          nothing && (
            <SettingsGroup>
              <SettingRow title={t("agent.skillsTab.empty", { name: agent.name })} hint={t("agent.skillsTab.emptyHint", { name: agent.name })} control={<Link to="/settings" className="zr-button zr-button-secondary zr-size-sm">{t("agent.skillsTab.openKnowledge")}</Link>} />
            </SettingsGroup>
          )
        )}
        {(shared.length > 0 || fileList.length > 0) && <p className="ag-hint">{t("agent.skillsTab.limitsNote", { name: agent.name })}</p>}
        <div className="ag-notice"><strong>{t("agent.skillsTab.nativeTitle")}</strong><span>{t("agent.skillsTab.nativeBody")}</span></div>
      </Section>
    </div>
  )
}
