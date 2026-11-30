// Settings › Skills (ported from apps/desktop/src/screens/settings/{skills,skill_edit}.rs): the procedures agents follow.
// On top the switch that lets Claude Code and Codex use their own skills; then a search over both lists, Zorel's own (in use,
// then the archived ones, restorable) and the SKILL.md files already on this computer, each turned on or off for Zorel's
// agents. A row opens its skill in the section's place: Zorel's with its steps, Edit, its earlier versions and Archive or
// Restore; a file's with where it comes from, its switch, who uses it and the file itself.
import { EngineError } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { Button, Dialog, Field, Select, Switch, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { Archive, ChevronRight, Pencil, Plus, Undo2 } from "lucide-react"
import { useEffect, useState } from "react"
import Markdown from "react-markdown"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { type Resource, useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { dayMonth } from "./format"
import { fileCounts, lineDiff, scopeParts, SEARCH_FROM, skillLists, stripFrontMatter, titleOf } from "./rules/skills"
import { shell } from "./shell"
import type { Agent, FileSkill, Memory, MemoryVersion, Project } from "./types"
import { UsedByBadge, UsedByField, useUsedBy } from "./used-by"
import { BackButton, useConfirm } from "./ui"
import { Failed } from "../../../components/loaded"
import { isTeammate } from "../../agents/rules"

type Page = { kind: "list" } | { kind: "zorel"; id: string } | { kind: "file"; path: string }

const sourceOf = (f: FileSkill) => t(`skills.source.${f.source}` as const)

export default function Skills() {
  const [page, setPage] = useState<Page>({ kind: "list" })
  const memories = useResource(engine.settingsB.memories, ["memories"])
  const files = useResource(engine.settingsB.fileSkills)
  const agents = useResource(engine.agents.list, ["agents"])
  const projects = useResource(engine.settingsB.projects, ["projects"])
  const team: Agent[] = agents.state.kind === "ready" ? [...agents.state.data] : []
  const back = () => setPage({ kind: "list" })
  const ctx = {
    team,
    projects: projects.state.kind === "ready" ? projects.state.data : [],
    scopeLabel: (scope: string) => {
      const { kind, id } = scopeParts(scope)
      if (kind === "project") return projects.state.kind === "ready" ? (projects.state.data.find((p) => p.id === id)?.name ?? id) : id
      if (kind === "agent") return team.find((a) => a.id === id)?.name ?? t("scope.unknown")
      return t("agents.global")
    }
  }
  return (
    <div className="zb-section">
      <Loaded resource={memories.state} reload={memories.reload}>
        {(all) => {
          if (page.kind === "zorel") {
            const m = all.find((x) => x.id === page.id)
            if (m) return <ZorelSkill key={m.id} memory={m} ctx={ctx} onBack={back} onChanged={memories.reload} />
          }
          if (page.kind === "file") {
            const f = files.state.kind === "ready" ? files.state.data.find((x) => x.path === page.path) : undefined
            if (f) return <FileSkillPage key={f.path} file={f} team={team} onBack={back} onChanged={files.reload} />
          }
          return <SkillsList memories={all} files={files} ctx={ctx} onOpen={setPage} onCreated={memories.reload} />
        }}
      </Loaded>
    </div>
  )
}

interface Ctx {
  team: Agent[]
  projects: readonly Project[]
  scopeLabel: (scope: string) => string
}

function SkillsList({ memories, files, ctx, onOpen, onCreated }: { memories: readonly Memory[]; files: { state: Resource<readonly FileSkill[]>; reload: () => void }; ctx: Ctx; onOpen: (p: Page) => void; onCreated: () => void }) {
  const prefs = useResource(() => engine.settings.preferences())
  const [query, setQuery] = useState("")
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  // The switch of a file skill answers at once; the list is read again behind it.
  const [override, setOverride] = useState<Record<string, boolean>>({})
  const list = files.state.kind === "ready" ? files.state.data : []
  const shownFiles = list.map((f) => (f.path in override ? { ...f, enabled: override[f.path]! } : f))
  const lists = skillLists(memories, shownFiles, query)
  const total = lists.active.length + lists.archived.length + lists.files.length
  const { used, off } = fileCounts(lists.files)
  const native = prefs.state.kind === "ready" && prefs.state.data.nativeSkills

  const pick = (path: string, on: boolean) => {
    setOverride((o) => ({ ...o, [path]: on }))
    engine.settingsB.pickFileSkill(path, on).then(
      () => {
        files.reload()
        setOverride((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== path)))
      },
      () => {
        setOverride((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== path)))
        files.reload()
      }
    )
  }

  const zorelRow = (m: Memory) => (
    <button key={m.id} type="button" className="zb-open-row" onClick={() => onOpen({ kind: "zorel", id: m.id })} data-testid={`skill-${m.id}`}>
      <span className="zb-row-text">
        <span className="zb-row-title">{titleOf(m)}</span>
        <span className="zb-row-hint">{`${m.origin === "auto" ? t("skills.fromChat") : t("skills.added")} · ${ctx.scopeLabel(m.scope)}`}</span>
      </span>
      <UsedByBadge ids={m.agents ?? []} team={ctx.team} />
      <ChevronRight size={16} aria-hidden />
    </button>
  )

  return (
    <>
      <SettingsGroup>
        <SettingRow
          title={t("skills.native")}
          hint={t("skills.nativeHint")}
          control={
            <Switch
              isSelected={native}
              isDisabled={prefs.state.kind !== "ready"}
              onChange={(on) => void engine.settingsB.setNativeSkills(on).then(prefs.reload, prefs.reload)}
              aria-label={t("skills.native")}
            >
              {""}
            </Switch>
          }
        />
      </SettingsGroup>
      {(total > SEARCH_FROM || query !== "") && (
        <input className="zr-input" type="search" aria-label={t("common.search")} placeholder={t("common.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
      )}
      {query !== "" && total === 0 && files.state.kind === "ready" && <Note>{t("skills.noMatch")}</Note>}
      <SettingsGroup
        title={t("skills.zorelHead")}
        hint={t("skills.inUseCount", { n: lists.active.length })}
        action={
          <Button variant="ghost" size="sm" onPress={() => setCreating(true)}>
            <Plus size={16} aria-hidden />
            {t("skills.new")}
          </Button>
        }
      >
        {lists.active.length === 0 ? <Note>{t("skills.noneYetHint")}</Note> : lists.active.map(zorelRow)}
      </SettingsGroup>
      {files.state.kind === "failed" && <Failed onRetry={files.reload} />}
      {files.state.kind === "loading" && <Note>{t("common.loading")}</Note>}
      {lists.files.length > 0 && (
        <SettingsGroup title={t("skills.onComputer")} hint={used === 0 ? t("skills.offCount", { n: lists.files.length }) : t("skills.usedOff", { used, off })}>
          {lists.files.map((f) => (
            <div key={f.path} className="zb-open-row" data-testid={`file-skill-row-${f.path}`}>
              <button type="button" className="zb-open-main" onClick={() => onOpen({ kind: "file", path: f.path })}>
                <span className="zb-row-text">
                  <span className="zb-row-title">{f.name}</span>
                  <span className="zb-row-hint">{f.description === "" ? sourceOf(f) : f.description}</span>
                </span>
              </button>
              {f.enabled && <UsedByBadge ids={f.agents ?? []} team={ctx.team} />}
              <span className="zb-badge">{sourceOf(f)}</span>
              <Switch isSelected={f.enabled} onChange={(on) => pick(f.path, on)} aria-label={t("skills.use", { name: f.name })}>
                {""}
              </Switch>
            </div>
          ))}
        </SettingsGroup>
      )}
      {lists.archived.length > 0 && (
        <SettingsGroup>
          <SettingRow
            lead={<Archive size={16} aria-hidden />}
            title={t("skills.archivedCount", { n: lists.archived.length })}
            hint={t("skills.archivedHint")}
            control={
              <Button variant="ghost" size="sm" onPress={() => setArchivedOpen(!archivedOpen)} data-testid="skills-archived-toggle">
                {archivedOpen ? t("skills.hide") : t("skills.show")}
              </Button>
            }
          />
          {archivedOpen && lists.archived.map(zorelRow)}
        </SettingsGroup>
      )}
      {creating && <NewSkillDialog ctx={ctx} onClose={() => setCreating(false)} onCreated={onCreated} />}
    </>
  )
}

/** "New skill": where it applies, its title and its steps, and who sees it when it isn't an agent's own. */
function NewSkillDialog({ ctx, onClose, onCreated }: { ctx: Ctx; onClose: () => void; onCreated: () => void }) {
  const [scope, setScope] = useState("user")
  const [title, setTitle] = useState("")
  const [steps, setSteps] = useState("")
  const [error, setError] = useState<string | undefined>()
  const used = useUsedBy([], ctx.team)
  const forAgents = !scope.startsWith("agent:")
  const options = [
    { id: "user", label: t("scope.user") },
    ...ctx.projects.map((p) => ({ id: `project:${p.id}`, label: t("scope.project", { name: p.name }) })),
    ...ctx.team.filter(isTeammate).map((a) => ({ id: `agent:${a.id}`, label: t("scope.agent", { name: a.name }) }))
  ]
  const ready = title.trim() !== "" && steps.trim() !== "" && (!forAgents || used.valid)
  const create = () => {
    if (!ready) return
    engine.settingsB.createSkill({ scope, title: title.trim(), text: steps.trim(), agents: forAgents ? used.value : [] }).then(
      () => {
        onClose()
        onCreated()
      },
      () => setError(t("knowledge.saveFailed"))
    )
  }
  return (
    <Dialog title={t("knowledge.newSkill")} isOpen onClose={onClose} width={640}>
      <div className="zb-field-block" style={{ gap: 16 }}>
        <div className="zb-field-block">
          <span className="zb-row-title">{t("knowledge.scope")}</span>
          <Select label={t("knowledge.scope")} options={options} value={scope} onChange={setScope} />
        </div>
        <Field autoFocus label={t("knowledge.titleField")} value={title} onChange={setTitle} />
        <Field multiline label={t("knowledge.steps")} value={steps} onChange={setSteps} />
        {forAgents && <UsedByField state={used} team={ctx.team} />}
        {error && <span className="zb-error" role="alert">{error}</span>}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" isDisabled={!ready} onPress={create}>{t("common.create")}</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** A Zorel skill's page: its steps (or the edit form), who sees it, its versions and Archive or Restore. */
function ZorelSkill({ memory: m, ctx, onBack, onChanged }: { memory: Memory; ctx: Ctx; onBack: () => void; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const navigate = useNavigate()
  const limitable = !m.scope.startsWith("agent:")
  const forgotten = m.state === "forgotten"
  const active = m.state === "active"
  const chats = useResource(engine.settingsB.chats, ["chats"])
  const chat = m.chatId && chats.state.kind === "ready" ? chats.state.data.find((c) => c.id === m.chatId) : undefined
  const meta = `${ctx.scopeLabel(m.scope)} · ${m.origin === "auto" ? t("knowledge.learned") : t("knowledge.added")} · ${dayMonth(m.createdAt)}`
  // Archive (forgotten) or restore (active): the list is read again and the page goes back to it.
  const setState = (state: "active" | "forgotten") =>
    void engine.settingsB.patchSkill(m.id, { state }).then(
      () => {
        onChanged()
        onBack()
      },
      () => setError(t("knowledge.saveFailed"))
    )
  return (
    <>
      <BackButton label={t("settings.skills")} onPress={onBack} />
      <div className="zb-page-head">
        <span className="zb-page-kind">{t("knowledge.skill")}</span>
        <h2 className="zb-page-title">{titleOf(m)}</h2>
        <span className="zb-muted">{meta}</span>
        {chat && (
          <Button className="zb-back" variant="ghost" size="sm" onPress={() => navigate(`/chat/${chat.id}`)}>
            {t("knowledge.fromChat", { chat: chat.title })}
          </Button>
        )}
      </div>
      {limitable && !editing && <div><UsedByBadge ids={m.agents ?? []} team={ctx.team} /></div>}
      {forgotten && <Note>{t("knowledge.state.forgotten")}</Note>}
      {editing ? (
        <EditForm memory={m} limitable={limitable} team={ctx.team} onCancel={() => setEditing(false)} onSaved={() => (setEditing(false), onChanged())} />
      ) : (
        <div className="zb-panel zb-md"><Markdown>{m.text}</Markdown></div>
      )}
      {error && <span className="zb-error" role="alert">{error}</span>}
      {!editing && (
        <div className="zb-actions">
          {!forgotten && <Button size="sm" onPress={() => setEditing(true)} data-testid="skill-edit"><Pencil size={14} aria-hidden />{t("common.edit")}</Button>}
          {active && <Button variant="ghost" size="sm" onPress={() => setState("forgotten")}>{t("settings.archive")}</Button>}
          {forgotten && <Button size="sm" onPress={() => setState("active")}>{t("knowledge.restore")}</Button>}
        </div>
      )}
      {active && !editing && <Versions key={m.text} memory={m} onRestored={onChanged} />}
    </>
  )
}

function EditForm({ memory: m, limitable, team, onCancel, onSaved }: { memory: Memory; limitable: boolean; team: Agent[]; onCancel: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(m.title)
  const [steps, setSteps] = useState(m.text)
  const [error, setError] = useState<string | undefined>()
  const used = useUsedBy(m.agents ?? [], team)
  const ready = title.trim() !== "" && steps.trim() !== "" && (!limitable || used.valid)
  const save = () => {
    // Who sees it is sent only when it changed.
    const patch = { title: title.trim(), text: steps.trim(), ...(limitable && used.changed ? { agents: used.value } : {}) }
    setError(undefined)
    engine.settingsB.patchSkill(m.id, patch).then(onSaved, (e: unknown) => {
      // A conflict means another memory already says the same; the form stays open.
      const conflict = e instanceof EngineError && (e.body as { _tag?: string } | undefined)?._tag === "Conflict"
      setError(conflict ? t("knowledge.sameText") : t("knowledge.saveFailed"))
    })
  }
  return (
    <div className="zb-field-block" style={{ gap: 16 }}>
      <Field label={t("knowledge.titleField")} value={title} onChange={setTitle} />
      <Field multiline label={t("knowledge.steps")} value={steps} onChange={setSteps} />
      {limitable && <UsedByField state={used} team={team} />}
      {error && <span className="zb-error" role="alert">{error}</span>}
      <div className="zb-actions">
        <Button variant="primary" size="sm" isDisabled={!ready} onPress={save} data-testid="skill-save">{t("common.save")}</Button>
        <Button variant="ghost" size="sm" onPress={onCancel}>{t("common.cancel")}</Button>
      </div>
    </div>
  )
}

/** The earlier versions, newest first: each one's author and date, a row opens what changed against the text now, and Restore brings it back. */
function Versions({ memory: m, onRestored }: { memory: Memory; onRestored: () => void }) {
  const versions = useResource(() => engine.settingsB.skillVersions(m.id), [])
  const [open, setOpen] = useState<string | undefined>()
  const { reload } = versions
  if (versions.state.kind === "loading") return <Note>{t("common.loading")}</Note>
  if (versions.state.kind === "failed") return <Failed onRetry={reload} />
  const list: readonly MemoryVersion[] = versions.state.data
  if (list.length === 0) return null
  const restore = (id: string) => void engine.settingsB.restoreSkillVersion(m.id, id).then(() => (onRestored(), reload()), () => {})
  return (
    <section className="zb-field-block" style={{ gap: 12, borderTop: "1px solid var(--color-border)", paddingTop: 20 }}>
      <h3 className="zb-title">{t("knowledge.versions")}</h3>
      {list.map((v) => {
        const shown = open === v.id
        return (
          <div key={v.id} className="zb-field-block">
            <div className="zb-actions" style={{ justifyContent: "space-between" }}>
              <Button variant="ghost" size="sm" onPress={() => setOpen(shown ? undefined : v.id)} data-testid={`version-open-${v.id}`}>
                {`${v.by === "you" ? t("agent.byYou") : v.by} · ${dayMonth(v.at)} ${formatAge(v.at)}`}
              </Button>
              <Button variant="ghost" size="sm" onPress={() => restore(v.id)}><Undo2 size={14} aria-hidden />{t("agent.restore")}</Button>
            </div>
            {shown && (
              <pre className="zb-diff" data-testid="version-diff">
                {lineDiff(v.text, m.text).map((l, i) => (
                  <div key={i} className={`zb-diff-line zb-diff-${l.kind}`}>
                    <span className="zb-diff-n">{l.old ?? ""}</span>
                    <span className="zb-diff-n">{l.new ?? ""}</span>
                    <span>{`${l.kind === "added" ? "+" : l.kind === "removed" ? "-" : " "} ${l.text}`}</span>
                  </div>
                ))}
              </pre>
            )}
          </div>
        )
      })}
    </section>
  )
}

/** A skill on this computer: where it comes from and its file, whether Zorel's agents use it and who among them, and the file itself. */
function FileSkillPage({ file: f, team, onBack, onChanged }: { file: FileSkill; team: Agent[]; onBack: () => void; onChanged: () => void }) {
  const used = useUsedBy(f.agents ?? [], team)
  const [error, setError] = useState<string | undefined>()
  // The SKILL.md is read from this computer when it opens (undefined while reading, null when it couldn't be read).
  const [text, setText] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    shell.readFile(f.path).then(
      (body) => live && setText(stripFrontMatter(body)),
      () => live && setText(null)
    )
    return () => {
      live = false
    }
  }, [f.path])
  const toggle = (on: boolean) => void engine.settingsB.pickFileSkill(f.path, on).then(onChanged, onChanged)
  const save = () => {
    setError(undefined)
    engine.settingsB.pickFileSkill(f.path, true, used.value).then(onChanged, () => setError(t("knowledge.saveFailed")))
  }
  return (
    <>
      <BackButton label={t("settings.skills")} onPress={onBack} />
      <div className="zb-page-head">
        <span className="zb-page-kind">{sourceOf(f)}</span>
        <h2 className="zb-page-title">{f.name}</h2>
        <span className="zb-muted zb-mono">{f.path}</span>
      </div>
      {f.description !== "" && <p>{f.description}</p>}
      <SettingsGroup>
        <SettingRow
          title={t("skills.useHere")}
          hint={t("skills.useHereHint")}
          control={<Switch isSelected={f.enabled} onChange={toggle} aria-label={t("skills.useHere")}>{""}</Switch>}
        />
      </SettingsGroup>
      {f.enabled && <UsedByField state={used} team={team} />}
      {f.enabled && used.changed && <div><Button variant="primary" size="sm" isDisabled={!used.valid} onPress={save}>{t("common.save")}</Button></div>}
      {error && <span className="zb-error" role="alert">{error}</span>}
      <div className="zb-panel zb-md">
        {text === undefined ? t("common.loading") : text === null ? t("common.loadFailed") : <Markdown>{text}</Markdown>}
      </div>
    </>
  )
}
