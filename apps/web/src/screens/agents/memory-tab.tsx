// Agent page › Memory and skills (the web app's agent-memory.tsx): whether the agent learns from its chats, where what it
// keeps goes (each place opens its tab in Memory), its access to Pages, and the skills it uses. Learning, access and a
// skill's agents are written at once; a failed skill change keeps the list as it was and offers to try it again.
import { t } from "@zorel/i18n"
import { Button, Section, Segmented, SettingRow, SettingsGroup, Switch, buttonStyles } from "@zorel/ui"
import { ChevronRight, Plus } from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { Link, useNavigate } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { enabledFiles, notLearning, sees, skillAct, type SkillAct, usedBy, usedByLabel } from "./rules.ts"
import type { Agent, Chat, FileSkill, Knowledge, Memory } from "./types.ts"
import { List, Row } from "./rows.tsx"
import { Notice } from "./setting.tsx"
import { Chips, ErrorText, Hint, Tag, refusal } from "./ui.tsx"
import { Failed, Loaded } from "../../components/loaded"

/** One change to who sees a skill, kept so a failed one can be tried again. */
type SkillChange = { kind: "memory"; id: string; agents: string[] } | { kind: "file"; path: string; agents: string[] }

/** "All agents", "No agent", "Only X", "X +N": who uses a skill. */
function usedByText(ids: readonly string[], team: readonly Agent[]): { text: string; all: string } {
  const u = usedBy(ids, team)
  const label = usedByLabel(u)
  const text = t(label.key, label.vars)
  return { text, all: u.kind === "some" ? u.names.join(", ") : text }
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
  // The projects it was added to (spec 041): their memory reaches it in their chats.
  const homes = projects.state.kind === "ready" ? projects.state.data.filter((p) => p.agentIds.includes(agent.id)) : []
  const places = [
    { scope: "user", title: t("memory.aboutYou"), hint: t("agent.mem.seenByAll") },
    ...homes.map((p) => ({ scope: `project:${p.id}`, title: p.name, hint: t("agent.mem.seenByProject", { name: p.name }) }))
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
      <List.Item key={key} id={`skill-row-${key}`}>
        <SkillRow action={skillButton(act, c)}>
          <SkillTitle title={title}><Tag hint={by.all}>{by.text}</Tag></SkillTitle>
          <Row.Line>{hint}</Row.Line>
          {act.kind === "edit" && <Row.Line>{t("agent.skillsTab.onlyOne", { name: agent.name })}</Row.Line>}
        </SkillRow>
      </List.Item>
    )
  }

  const skills = live.filter((m) => m.kind === "skill")
  const ownSkills = skills.filter((m) => m.scope === own)
  const shared = skills.filter((m) => m.scope === "user" || homes.some((p) => m.scope === `project:${p.id}`))
  const fileList: FileSkill[] = files.state.kind === "ready" ? enabledFiles(files.state.data) : []
  const seen = (ids: readonly string[] | undefined) => Number(sees(ids ?? [], agent.id))
  const total = ownSkills.length + shared.length + fileList.length
  const inUse = ownSkills.length + shared.reduce((n, m) => n + seen(m.agents), 0) + fileList.reduce((n, f) => n + seen(f.agents), 0)
  const nothing = ownSkills.length === 0 && shared.length === 0 && files.state.kind === "ready" && fileList.length === 0

  return (
    <>
      <Section title={t("agent.mem.title")} note={t("agent.mem.cardNote", { name: agent.name })}>
        <SettingsGroup>
          <SettingRow title={t("agent.mem.learns")} hint={learns ? t("agent.mem.learnsUndo") : t("agent.mem.readHint")} control={<Switch isSelected={learns} onChange={(on) => void patch({ memory: on ? "ask" : "read" })} aria-label={t("agent.mem.learns")}>{""}</Switch>} />
          {learns && blocker && (
            <Notice title={t("agent.mem.sharedTitle")}>{t("agent.mem.sharedRead", { other: blocker.name, name: agent.name })}</Notice>
          )}
          <SettingRow title={t("agent.mem.notes", { name: agent.name })} hint={t("agent.mem.notesHint", { name: agent.name })} control={<Chips>
              <Hint as="span">{t("agent.mem.notesCount", { count: count(own) })}</Hint>
              <Link to={memoryLink(own)} className={buttonStyles({ variant: "ghost", size: "sm" })}>{t("agent.mem.notesLink")}</Link>
            </Chips>} />
          <SettingRow title={t("agent.know.title")} hint={t(`agent.know.${agent.knowledge}Hint`)} control={<Segmented label={t("agent.know.label")} value={agent.knowledge} options={[{ id: "none", label: t("agent.know.none") }, { id: "read", label: t("agent.know.read") }, { id: "write", label: t("agent.know.write") }]} onChange={(k) => void patch({ knowledge: k as Knowledge })} />} />
        </SettingsGroup>
        {error && <ErrorText role="alert">{error}</ErrorText>}
      </Section>
      <Section title={t("agent.mem.whereTitle")} note={t("agent.mem.whereNote")}>
        <List>
          {places.map((p) => (
            <List.Item key={p.scope}>
              <Row>
                <Row.Main to={memoryLink(p.scope)}>
                  <Row.Text><Row.Name>{p.title}</Row.Name><Row.Line>{p.hint}</Row.Line></Row.Text>
                  <Hint as="span">{t("agent.mem.notesCount", { count: count(p.scope) })}</Hint>
                  <ChevronRight size={16} aria-hidden />
                </Row.Main>
              </Row>
            </List.Item>
          ))}
        </List>
      </Section>
      <Section
        title={t("agent.skillsTab.title")}
        {...(total > 0 ? { note: t("agent.skillsTab.inUse", { n: inUse, total }) } : {})}
        action={<Link to="/settings" className={buttonStyles({ variant: "ghost", size: "sm" })}><Plus size={16} aria-hidden />{t("skills.new")}</Link>}
      >
        {failed && (
          <div role="alert">
            <Notice title={t("agent.skillsTab.errorTitle")} action={<Button size="sm" onPress={() => void change(failed)}>{t("common.retry")}</Button>}>{t("agent.skillsTab.errorBody")}</Notice>
          </div>
        )}
        {ownSkills.length > 0 && (
          <>
            <SkillHeading>{t("agent.skillsTab.own", { name: agent.name })}</SkillHeading>
            <List>
              {ownSkills.map((m) => (
                <List.Item key={m.id} id={`skill-row-${m.id}`}>
                  <SkillRow action={<Button variant="ghost" size="sm" onPress={() => void engine.agents.patchMemory(m.id, { state: "forgotten" }).then(memories.reload, (e: unknown) => setError(refusal(e, t("agent.skillsTab.errorBody"))))}>{t("agent.skillsTab.remove")}</Button>}>
                    <SkillTitle title={m.title} /><Row.Line>{firstLine(m.text)}</Row.Line>
                  </SkillRow>
                </List.Item>
              ))}
            </List>
          </>
        )}
        {shared.length > 0 && (
          <>
            <SkillHeading>{t("agent.skillsTab.shared")}</SkillHeading>
            <List>{shared.map((m) => skillRow(m.id, m.title, firstLine(m.text), m.agents ?? [], skillAct(agent.id, m.agents ?? [], team), (agents) => ({ kind: "memory", id: m.id, agents })))}</List>
          </>
        )}
        <Loaded resource={files.state} reload={files.reload}>
          {() =>
            fileList.length === 0 ? null : (
              <>
                <SkillHeading>{t("agent.skillsTab.machine")}</SkillHeading>
                <List>{fileList.map((f) => skillRow(f.path, f.name, f.description, f.agents ?? [], skillAct(agent.id, f.agents ?? [], team), (agents) => ({ kind: "file", path: f.path, agents })))}</List>
              </>
            )
          }
        </Loaded>
        {memories.state.kind === "failed" ? (
          <Failed onRetry={memories.reload} />
        ) : (
          nothing && (
            <SettingsGroup>
              <SettingRow title={t("agent.skillsTab.empty", { name: agent.name })} hint={t("agent.skillsTab.emptyHint", { name: agent.name })} control={<Link to="/settings" className={buttonStyles({ variant: "secondary", size: "sm" })}>{t("agent.skillsTab.openKnowledge")}</Link>} />
            </SettingsGroup>
          )
        )}
        {(shared.length > 0 || fileList.length > 0) && <Hint>{t("agent.skillsTab.limitsNote", { name: agent.name })}</Hint>}
        <Hint><strong>{t("agent.skillsTab.nativeTitle")}.</strong> {t("agent.skillsTab.nativeBody")}</Hint>
      </Section>
    </>
  )
}

/** A skill's row: its lines on the left, its one action on the right. */
function SkillRow({ action, children }: { action: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <Row.Text className="gap-0">{children}</Row.Text>
      {action}
    </div>
  )
}

/** A skill's name, with what follows it (who uses it) after. */
function SkillTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <span className="flex items-center gap-2 font-medium"><span className="truncate">{title}</span>{children}</span>
}

/** A small heading over a list of skills. */
function SkillHeading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-small font-semibold text-fg-secondary">{children}</h3>
}
