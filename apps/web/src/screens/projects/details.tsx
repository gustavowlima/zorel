// The Details tab: what the project is (instructions, folder, name: the context every turn here receives), who belongs to it
// (team servers) and the last 30 days of use.
import { EngineError } from "@zorel/client"
import { formatCompact, formatCost, t } from "@zorel/i18n"
import { Button, Field, ListGroup, Section, StatStrip, buttonStyles, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { Link } from "react-router"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { People } from "./people"
import { BAR_END, ErrorText, Muted } from "./parts"
import { folderRefusalKey, usageOf } from "./rules"
import type { Project } from "./types"

export function Details({ project, onSaved }: { project: Project; onSaved: () => void }) {
  return (
    <>
      <About key={project.id} project={project} onSaved={onSaved} />
      <People project={project} />
      <Usage project={project} />
    </>
  )
}

/** The project's use over the last 30 days, from the usage the engine counts; the Usage screen has the rest. */
function Usage({ project }: { project: Project }) {
  const { state } = useResource(() => engine.usage.days(), ["chats"])
  if (state.kind !== "ready") return null
  const use = usageOf(state.data, project.id, Date.now())
  return (
    <Section title={m("usageHead")} action={<Link to="/usage" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), BAR_END)}>{m("usageOpen")}</Link>}>
      {use.turns === 0 ? <Muted className="text-small">{m("usageNone")}</Muted> : (
        <StatStrip label={m("usageHead")} items={[
          { label: m("usageReplies"), value: use.turns },
          { label: m("usageTokens"), value: formatCompact(use.tokens) },
          ...(use.cost === null ? [] : [{ label: m("usageCost"), value: formatCost(use.cost) }])
        ]} />
      )}
    </Section>
  )
}

/** The project's instructions, folder and name: read first; editing saves what changed, and a folder the engine refuses says why. */
function About({ project, onSaved }: { project: Project; onSaved: () => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(project.name)
  const [path, setPath] = useState(project.path ?? "")
  const [brief, setBrief] = useState(project.brief)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { state: followed } = useResource(() => engine.projects.repository(project.id))
  const repository = followed.kind === "ready" ? followed.data.url : null
  // In a browser the folder is the server's: with a repository to show, it says nothing.
  const showFolder = !(repository && platform.kind === "web")
  const reset = () => {
    setName(project.name)
    setPath(project.path ?? "")
    setBrief(project.brief)
    setError(null)
  }
  // The fields hold what is saved: a change made elsewhere fills them again.
  useEffect(reset, [project.name, project.path, project.brief])
  const dirty = name.trim() !== project.name || path.trim() !== (project.path ?? "") || brief !== project.brief

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed === "" || saving) return
    setSaving(true)
    try {
      await engine.projects.update(project.id, { name: trimmed, brief, path: path.trim() === "" ? null : path.trim() })
      setError(null)
      setEditing(false)
      onSaved()
    } catch (failure) {
      const body = failure instanceof EngineError ? failure.body : undefined
      const key = folderRefusalKey(body)
      const message = typeof body === "object" && body !== null ? (body as { message?: unknown }).message : undefined
      setError(key ? t(key) : typeof message === "string" ? message : t("knowledge.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const link = repository && <a className="w-fit text-fg underline decoration-fg-muted underline-offset-2 hover:decoration-fg" href={repository} target="_blank" rel="noreferrer noopener">{repository.replace("https://", "")}</a>
  return (
    <ListGroup title={t("project.about")} action={!editing && <Button variant="ghost" size="sm" className={BAR_END} onPress={() => setEditing(true)}>{m("edit")}</Button>}>
      {editing ? (
        <form className="flex max-w-186 flex-col gap-4 px-(--page-pad) py-4 phone:px-0" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <Field label={t("project.name")} value={name} onChange={setName} />
          {showFolder && <Field label={t("workspace.folder")} description={t("workspace.folderHint")} placeholder={t("workspace.folderPlaceholder")} value={path} onChange={setPath} />}
          <Field label={t("project.brief")} description={t("project.briefHint")} multiline value={brief} onChange={setBrief} />
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex flex-wrap items-center gap-3">
            {dirty && <Button type="submit" isDisabled={saving || name.trim() === ""}>{t("common.save")}</Button>}
            <Button variant="ghost" onPress={() => { reset(); setEditing(false) }}>{dirty ? t("common.cancel") : m("done")}</Button>
            {dirty && <span className="text-small text-fg-muted">{t("project.unsaved")}</span>}
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 px-(--page-pad) py-4 select-text phone:px-0">
          {project.brief.trim() ? <p className="m-0 max-w-[68ch] whitespace-pre-wrap [overflow-wrap:anywhere]">{project.brief}</p> : <Muted>{m("briefEmpty")}</Muted>}
          <Muted className="text-small">{m("briefRead")}</Muted>
          {link && <Muted className="text-small">{t("project.follows")}: {link}</Muted>}
          {showFolder && project.path && <Muted className="text-small [overflow-wrap:anywhere]">{m("folder")}: <span className="font-mono">{project.path}</span></Muted>}
        </div>
      )}
    </ListGroup>
  )
}
