// Who may see and edit an artifact: a level for the workspace, one for other agents, and a row per person or agent.
// Save sends the whole list (the engine checks who may change it); Cancel throws the draft away.
import type { ArtifactMeta, ArtifactShare } from "@zorel/client"
import { t } from "@zorel/i18n"
import { AgentFace, Button, Dialog, PersonAvatar, Select } from "@zorel/ui"
import { useState } from "react"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { ShareLinks } from "./share-links"
import { levelOptions, sameShare, shareError, withRow, type Level, type Row } from "./share-draft"
import { useWho, type Who } from "./use-who"

type Candidate = Who & { subject: Row["subject"] }

function Person({ who, subject }: { who: Who; subject: Row["subject"] }) {
  return (
    <span className="ash-who">
      {subject === "agent" ? <AgentFace name={who.name} color={who.color} size={24} /> : <PersonAvatar name={who.name} color={who.color} size={24} />}
      <span className="ash-who-name">{who.name}</span>
      <span className="ash-who-kind">{subject === "agent" ? m("kindAgent") : m("kindPerson")}</span>
    </span>
  )
}

function Body({ artifact, initial, onClose }: { artifact: ArtifactMeta; initial: ArtifactShare; onClose: () => void }) {
  const who = useWho()
  const [draft, setDraft] = useState<ArtifactShare>(initial)
  const [error, setError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const options = levelOptions()
  const candidates: Candidate[] = [...who.people.map((p) => ({ ...p, subject: "person" as const })), ...who.agents.map((a) => ({ ...a, subject: "agent" as const }))].filter((c) => !draft.rows.some((r) => r.subject === c.subject && r.id === c.id))
  const save = () => {
    setSaving(true)
    engine.artifacts.setShare(artifact.id, draft).then(onClose, (e: unknown) => {
      setError(shareError(e))
      setSaving(false)
    })
  }
  return (
    <div className="ash-form">
      <div className="ash-share-row">
        <span className="ash-who-name">{m("shareWorkspace")}</span>
        <Select label={m("shareWorkspace")} options={options} value={draft.workspace} onChange={(id) => setDraft({ ...draft, workspace: id as Level })} size="sm" />
      </div>
      <div className="ash-share-row">
        <span className="ash-who-name">{m("shareAgents")}</span>
        <Select label={m("shareAgents")} options={options} value={draft.agents} onChange={(id) => setDraft({ ...draft, agents: id as Level })} size="sm" />
      </div>
      <ul className="ash-share-rows">
        {draft.rows.map((row) => {
          const found = who.find(row.subject, row.id)
          return (
            <li key={`${row.subject}:${row.id}`} className="ash-share-row">
              <Person who={found} subject={row.subject} />
              <Select label={m("rowLevel", { name: found.name })} options={options} value={row.level} onChange={(id) => setDraft({ ...draft, rows: withRow(draft.rows, row, id as Level) })} size="sm" />
            </li>
          )
        })}
      </ul>
      {candidates.length > 0 && (
        <Select
          label={m("addLabel")}
          placeholder={m("addPlaceholder")}
          options={candidates.map((c) => ({ id: `${c.subject}:${c.id}`, label: c.name }))}
          value={null}
          onChange={(key) => {
            const [subject, ...id] = key.split(":")
            setDraft({ ...draft, rows: withRow(draft.rows, { subject: subject as Row["subject"], id: id.join(":") }, "view") })
          }}
        />
      )}
      {error && <p role="alert" className="ash-error">{error}</p>}
      <ShareLinks artifact={artifact} />
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={saving || sameShare(draft, initial)} onPress={save}>{t("common.save")}</Button>
      </div>
    </div>
  )
}

export function ShareDialog({ artifact, onClose }: { artifact: ArtifactMeta; onClose: () => void }) {
  const { state, reload } = useResource(() => engine.artifacts.share(artifact.id))
  return (
    <Dialog title={m("shareTitle", { title: artifact.title })} isOpen onClose={onClose} width={520}>
      {state.kind === "loading" && <Loading />}
      {state.kind === "failed" && <Failed onRetry={reload} text={m("shareFailed")} detail={state.message} />}
      {state.kind === "ready" && <Body artifact={artifact} initial={state.data} onClose={onClose} />}
    </Dialog>
  )
}
