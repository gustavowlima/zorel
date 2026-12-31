// Settings › Skills (ported from apps/desktop/src/screens/settings/{skills,skill_edit}.rs): the procedures agents follow.
// On top the switch that lets Claude Code and Codex use their own skills; then a search over both lists, Zorel's own (in use,
// then the archived ones, restorable) and the SKILL.md files already on this computer, each turned on or off for Zorel's
// agents. A row opens its skill in the section's place: Zorel's with its steps, Edit, its earlier versions and Archive or
// Restore; a file's with where it comes from, its switch, who uses it and the file itself.
import { EngineError } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { Button, Collapse, Dialog, Field, Switch, SettingsGroup, Note, SettingLink, SettingRow, SearchField, cx, DialogActions, SelectField } from "@zorel/ui"
import { Archive, ChevronRight, Pencil, Plus, Undo } from "@zorel/icons"
import { type ReactNode, useEffect, useState } from "react"
import Markdown from "react-markdown"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../../engine"
import { type Resource, useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { PageControls } from "../../../shell/top-bar"
import { dayMonth } from "./format"
import { fileCounts, lineDiff, scopeParts, SEARCH_FROM, skillLists, stripFrontMatter, titleOf } from "./rules/skills"
import { shell } from "./shell"
import type { Agent, FileSkill, Memory, MemoryVersion, Project } from "./types"
import { MONO } from "../parts"
import { Column, ErrorLine, FieldBlock, LinkButton, Muted, Panel, RowHint, RowText, RowTitle } from "./ui"
import { UsedByBadge, UsedByField, useUsedBy } from "./used-by"
import { Failed } from "../../../components/loaded"
import { isTeammate, usedBy, usedByLabel } from "../../agents/rules"

type Page = { kind: "list" } | { kind: "zorel"; id: string } | { kind: "file"; path: string }

const OPEN_ROW = "flex w-full items-center gap-3 py-2.5 text-left text-inherit [font:inherit]"
/** A skill's markdown on a panel: long words wrap, code blocks scroll. */
const MARKDOWN = "wrap-anywhere [&_pre]:overflow-auto [&_pre]:rounded-block [&_pre]:bg-code [&_pre]:p-3 [&_code]:font-mono"
const DIFF_TONE = { context: "", added: "bg-diff-add", removed: "bg-diff-del" } as const
const DIFF_NUMBER = "w-[3ch] flex-none text-right text-fg-dim"

/** A skill page's head: what it is, its name, then whatever says more. */
function PageHead({ kind, title, children }: { kind: string; title: string; children?: ReactNode }) {
  return (
    <div className="-mb-6 flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere] phone:-mb-4">
      <h2 className="m-0 text-title leading-title font-semibold">{title}</h2>
      <Muted>{kind}</Muted>
      {children}
    </div>
  )
}

const sourceOf = (f: FileSkill) => t(`skills.source.${f.source}` as const)

export default function Skills() {
  // The open skill is in the address, so the top bar has the way back.
  const [params, setParams] = useSearchParams()
  const skill = params.get("skill")
  const path = params.get("file")
  const page: Page = skill ? { kind: "zorel", id: skill } : path ? { kind: "file", path } : { kind: "list" }
  const setPage = (p: Page) => setParams(p.kind === "zorel" ? { skill: p.id } : p.kind === "file" ? { file: p.path } : {})
  const memories = useResource(engine.settingsB.memories, ["memories"])
  const files = useResource(engine.settingsB.fileSkills)
  const agents = useResource(engine.agents.list, ["agents"])
  const projects = useResource(engine.settingsB.projects, ["projects"])
  const team: Agent[] = agents.state.kind === "ready" ? [...agents.state.data] : []
  const back = () => setParams({}, { replace: true })
  const ctx = {
    team,
    projects: projects.state.kind === "ready" ? projects.state.data : [],
    scopeLabel: (scope: string) => {
      const { kind, id } = scopeParts(scope)
      if (kind === "project") return projects.state.kind === "ready" ? (projects.state.data.find((p) => p.id === id)?.name ?? id) : id
      if (kind === "agent") return team.find((a) => a.id === id)?.name ?? t("scope.unknown")
      return t("scope.user")
    }
  }
  return (
    <Column>
      <Loaded resource={memories.state} reload={memories.reload}>
        {(all) => {
          if (page.kind === "zorel") {
            const m = all.find((x) => x.id === page.id)
            if (m) return <ZorelSkill key={m.id} memory={m} ctx={ctx} onBack={back} onChanged={memories.reload} />
          }
          if (page.kind === "file") {
            const f = files.state.kind === "ready" ? files.state.data.find((x) => x.path === page.path) : undefined
            if (f) return <FileSkillPage key={f.path} file={f} team={team} onChanged={files.reload} />
          }
          return <SkillsList memories={all} files={files} ctx={ctx} onOpen={setPage} onCreated={memories.reload} />
        }}
      </Loaded>
    </Column>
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
  const [openSources, setOpenSources] = useState<Record<string, boolean>>({}) // a source's skills, folded until asked for (or searched)
  const [creating, setCreating] = useState(false)
  // The switch of a file skill answers at once; the list is read again behind it.
  const [override, setOverride] = useState<Record<string, boolean>>({})
  const list = files.state.kind === "ready" ? files.state.data : []
  const shownFiles = list.map((f) => (f.path in override ? { ...f, enabled: override[f.path]! } : f))
  const lists = skillLists(memories, shownFiles, query)
  const total = lists.active.length + lists.archived.length + lists.files.length
  const { used, off } = fileCounts(lists.files)
  const bySource = new Map<string, FileSkill[]>()
  for (const f of lists.files) bySource.set(f.source, [...(bySource.get(f.source) ?? []), f])
  const sources = [...bySource].map(([source, items]) => ({ source, label: sourceOf(items[0]!), items }))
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

  // Where it applies; a skill kept to some agents says who and where in one phrase, so the two never seem to disagree.
  const reachOf = (m: Memory) => {
    if (!m.agents?.length) return ctx.scopeLabel(m.scope)
    const { key, vars } = usedByLabel(usedBy(m.agents, ctx.team))
    const who = t(key, vars)
    return scopeParts(m.scope).kind === "project" ? t("skills.onlyInProject", { who, name: ctx.scopeLabel(m.scope) }) : t("skills.onlyInChats", { who })
  }
  const zorelRow = (m: Memory) => (
    <SettingLink
      key={m.id}
      title={titleOf(m)}
      hint={`${m.origin === "auto" ? t("skills.fromChat") : t("skills.added")} · ${reachOf(m)}`}
      {...(m.agents?.length && usedBy(m.agents, ctx.team).kind === "none" && { tone: "warning" as const })}
      onPress={() => onOpen({ kind: "zorel", id: m.id })}
      data-testid={`skill-${m.id}`}
    />
  )

  return (
    <>
      <PageControls>
        <Button variant="primary" onPress={() => setCreating(true)}><Plus size={16} aria-hidden />{t("skills.new")}</Button>
      </PageControls>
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
        <SearchField fill label={t("common.search")} value={query} onChange={setQuery} />
      )}
      {query !== "" && total === 0 && files.state.kind === "ready" && <Note>{t("skills.noMatch")}</Note>}
      <SettingsGroup
        title={t("skills.zorelHead")}
        hint={t("skills.inUseCount", { n: lists.active.length })}
      >
        {lists.active.length === 0 ? <Note>{t("skills.noneYetHint")}</Note> : lists.active.map(zorelRow)}
      </SettingsGroup>
      {files.state.kind === "failed" && <Failed onRetry={files.reload} />}
      {files.state.kind === "loading" && <Note>{t("common.loading")}</Note>}
      {lists.files.length > 0 && (
        <SettingsGroup title={t("skills.onComputer")} hint={used === 0 ? t("skills.offCount", { n: lists.files.length }) : t("skills.usedOff", { used, off })}>
          {sources.map(({ source, label, items }) => {
            const open = query !== "" || openSources[source] === true
            const on = items.filter((f) => f.enabled).length
            return (
              <div key={source} data-testid={`skill-source-${source}`}>
                <button type="button" aria-expanded={open} className={cx(OPEN_ROW, "cursor-default border-0 bg-transparent")} onClick={() => setOpenSources((o) => ({ ...o, [source]: !open }))}>
                  <ChevronRight size={16} aria-hidden className={cx("flex-none text-fg-muted transition-transform duration-(--dur-fast) motion-reduce:transition-none", open && "rotate-90")} />
                  <RowText>
                    <RowTitle>{label}</RowTitle>
                  </RowText>
                  <Muted>{on === 0 ? t("skills.offCount", { n: items.length }) : t("skills.usedOff", { used: on, off: items.length - on })}</Muted>
                </button>
                <Collapse open={open}>
                  {items.map((f) => (
                    <div key={f.path} className={cx(OPEN_ROW, "pl-7")} data-testid={`file-skill-row-${f.path}`}>
                      <button type="button" className="flex min-w-0 flex-1 cursor-default border-0 bg-transparent p-0 text-left text-inherit [font:inherit]" onClick={() => onOpen({ kind: "file", path: f.path })}>
                        <RowText>
                          <RowTitle>{f.name}</RowTitle>
                          {f.description !== "" && <RowHint className="truncate">{f.description}</RowHint>}
                        </RowText>
                      </button>
                      {f.enabled && <UsedByBadge ids={f.agents ?? []} team={ctx.team} />}
                      <Switch isSelected={f.enabled} onChange={(on) => pick(f.path, on)} aria-label={t("skills.use", { name: f.name })}>
                        {""}
                      </Switch>
                    </div>
                  ))}
                </Collapse>
              </div>
            )
          })}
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
    <Dialog title={t("knowledge.newSkill")} isOpen onClose={onClose} size="lg">
      <FieldBlock className="gap-4">
        <SelectField label={t("knowledge.scope")} options={options} value={scope} onChange={setScope} />
        <Field autoFocus label={t("knowledge.titleField")} value={title} onChange={setTitle} />
        <Field multiline inputClassName="min-h-56" label={t("knowledge.steps")} value={steps} onChange={setSteps} />
        {forAgents && <UsedByField state={used} team={ctx.team} />}
        {error && <ErrorLine>{error}</ErrorLine>}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" isDisabled={!ready} onPress={create}>{t("common.create")}</Button>
        </DialogActions>
      </FieldBlock>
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
      {!editing && (
        <PageControls>
          {active && <Button variant="ghost" onPress={() => setState("forgotten")}><Archive size={16} aria-hidden />{t("settings.archive")}</Button>}
          {forgotten && <Button onPress={() => setState("active")}><Undo size={16} aria-hidden />{t("knowledge.restore")}</Button>}
          {!forgotten && <Button onPress={() => setEditing(true)} data-testid="skill-edit"><Pencil size={16} aria-hidden />{t("common.edit")}</Button>}
        </PageControls>
      )}
      <PageHead kind={meta} title={titleOf(m)}>
        {((limitable && !editing) || chat) && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {limitable && !editing && <UsedByBadge ids={m.agents ?? []} team={ctx.team} />}
            {chat && <LinkButton className="text-left text-small" onClick={() => navigate(`/chat/${chat.id}`)}>{t("knowledge.fromChat", { chat: chat.title })}</LinkButton>}
          </div>
        )}
      </PageHead>
      {forgotten && <Note>{t("knowledge.state.forgotten")}</Note>}
      {editing ? (
        <EditForm memory={m} limitable={limitable} team={ctx.team} onCancel={() => setEditing(false)} onSaved={() => (setEditing(false), onChanged())} />
      ) : (
        <Panel className={MARKDOWN}><Markdown>{m.text}</Markdown></Panel>
      )}
      {error && <ErrorLine>{error}</ErrorLine>}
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
    <FieldBlock className="gap-4">
      <Field label={t("knowledge.titleField")} value={title} onChange={setTitle} />
      <Field multiline inputClassName="min-h-56" label={t("knowledge.steps")} value={steps} onChange={setSteps} />
      {limitable && <UsedByField state={used} team={team} />}
      {error && <ErrorLine>{error}</ErrorLine>}
      <div className="flex justify-end gap-2">
        <Button onPress={onCancel}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={!ready} onPress={save} data-testid="skill-save">{t("common.save")}</Button>
      </div>
    </FieldBlock>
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
    <SettingsGroup title={t("knowledge.versions")}>
      {list.map((v) => {
        const shown = open === v.id
        return (
          <div key={v.id}>
            <div className="flex items-center gap-3">
              <button type="button" aria-expanded={shown} className={cx(OPEN_ROW, "min-w-0 flex-1 cursor-default border-0 bg-transparent")} onClick={() => setOpen(shown ? undefined : v.id)} data-testid={`version-open-${v.id}`}>
                <ChevronRight size={16} aria-hidden className={cx("flex-none text-fg-muted transition-transform duration-(--dur-fast) motion-reduce:transition-none", shown && "rotate-90")} />
                <RowTitle>{v.by === "you" ? t("agent.byYou") : v.by}</RowTitle>
                <Muted>{`${dayMonth(v.at)} · ${formatAge(v.at)}`}</Muted>
              </button>
              <Button variant="ghost" size="sm" onPress={() => restore(v.id)}><Undo size={16} aria-hidden />{t("agent.restore")}</Button>
            </div>
            {shown && (
              <pre className={cx("m-0 mb-3 overflow-auto rounded-item bg-code text-small", MONO)} data-testid="version-diff">
                {lineDiff(v.text, m.text).map((l, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: diff lines have no id and repeat; the list is read-only
                  <div key={i} className={cx("flex gap-2 px-2 whitespace-pre-wrap", DIFF_TONE[l.kind])}>
                    <span className={DIFF_NUMBER}>{l.old ?? ""}</span>
                    <span className={DIFF_NUMBER}>{l.new ?? ""}</span>
                    <span>{`${l.kind === "added" ? "+" : l.kind === "removed" ? "-" : " "} ${l.text}`}</span>
                  </div>
                ))}
              </pre>
            )}
          </div>
        )
      })}
    </SettingsGroup>
  )
}

/** A skill on this computer: where it comes from and its file, whether Zorel's agents use it and who among them, and the file itself. */
function FileSkillPage({ file: f, team, onChanged }: { file: FileSkill; team: Agent[]; onChanged: () => void }) {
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
      <PageHead kind={sourceOf(f)} title={f.name}>
        <Muted className={MONO}>{f.path}</Muted>
      </PageHead>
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
      {error && <ErrorLine>{error}</ErrorLine>}
      <Panel className={MARKDOWN}>
        {text === undefined ? t("common.loading") : text === null ? t("common.loadFailed") : <Markdown>{text}</Markdown>}
      </Panel>
    </>
  )
}
