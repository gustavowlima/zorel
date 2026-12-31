// The editable part of a share, used by the artifact's share dialog and by the folder's: a level for the workspace, one for other
// agents, a row per person or agent, and (read-only) what reaches it through the folder it is in. The draft lives with the caller.
import type { ArtifactShare } from "@zorel/client"
import { AgentFace, PersonAvatar, Select } from "@zorel/ui"
import { m } from "./messages"
import { ShareCard, ShareGroup, ShareHeading, ShareName, ShareRow, ShareWho } from "./share-parts"
import { levelOptions, withRow, type Level, type Row } from "./share-draft"
import { useWho, type Who } from "./use-who"

type Candidate = Who & { subject: Row["subject"] }

const Face = ({ who, subject, size }: { who: Who; subject: Row["subject"]; size: 20 | 24 }) => (subject === "agent" ? <AgentFace name={who.name} color={who.color} size={size} /> : <PersonAvatar name={who.name} color={who.color} size={size} />)

function Person({ who, subject }: { who: Who; subject: Row["subject"] }) {
  return (
    <ShareWho>
      <Face who={who} subject={subject} size={24} />
      <ShareName>{who.name}</ShareName>
      <span className="text-label text-fg-dim">{subject === "agent" ? m("kindAgent") : m("kindPerson")}</span>
    </ShareWho>
  )
}


const LEVEL_WORD: Readonly<Record<Level, "levelNone" | "levelView" | "levelComment" | "levelEdit">> = { none: "levelNone", view: "levelView", comment: "levelComment", edit: "levelEdit" }

export function ShareEditor({ draft, onChange }: { draft: ArtifactShare; onChange: (next: ArtifactShare) => void }) {
  const who = useWho()
  const setDraft = onChange
  const options = levelOptions()
  const candidates: Candidate[] = [...who.people.map((p) => ({ ...p, subject: "person" as const })), ...who.agents.map((a) => ({ ...a, subject: "agent" as const }))].filter((c) => !draft.rows.some((r) => r.subject === c.subject && r.id === c.id))
  const nameOf = (g: NonNullable<ArtifactShare["inherited"]>[number]) => (g.subject === "workspace" ? m("shareWorkspace") : g.subject === "agents" ? m("shareAgents") : who.find(g.subject, g.id ?? "").name)
  return (
    <>
      <ShareGroup aria-label={m("shareGeneral")}>
      <ShareHeading>{m("shareGeneral")}</ShareHeading>
      <ShareCard>
      <ShareRow>
        <ShareName>{m("shareWorkspace")}</ShareName>
        <Select label={m("shareWorkspace")} options={options} value={draft.workspace} onChange={(id) => setDraft({ ...draft, workspace: id as Level })} lead="icon" />
      </ShareRow>
      <ShareRow>
        <ShareName>{m("shareAgents")}</ShareName>
        <Select label={m("shareAgents")} options={options} value={draft.agents} onChange={(id) => setDraft({ ...draft, agents: id as Level })} lead="icon" />
      </ShareRow>
      </ShareCard>
      </ShareGroup>
      <ShareGroup aria-label={m("sharePeople")}>
      <ShareHeading>{m("sharePeople")}</ShareHeading>
      {draft.rows.length > 0 && <ShareCard as="ul">
        {draft.rows.map((row) => {
          const found = who.find(row.subject, row.id)
          return (
            <ShareRow key={`${row.subject}:${row.id}`} as="li">
              <Person who={found} subject={row.subject} />
              <Select label={m("rowLevel", { name: found.name })} options={options} value={row.level} onChange={(id) => setDraft({ ...draft, rows: withRow(draft.rows, row, id as Level) })} lead="icon" />
            </ShareRow>
          )
        })}
      </ShareCard>}
      {candidates.length > 0 && (
        <div className="[&>*]:w-full [&_button]:w-full">
        <Select
          label={m("addLabel")}
          placeholder={m("addPlaceholder")}
          options={candidates.map((c) => ({ id: `${c.subject}:${c.id}`, label: c.name, mark: <Face who={c} subject={c.subject} size={20} />, group: m(c.subject === "agent" ? "groupAgents" : "groupPeople") }))}
          value={null}
          onChange={(key) => {
            const [subject, ...id] = key.split(":")
            setDraft({ ...draft, rows: withRow(draft.rows, { subject: subject as Row["subject"], id: id.join(":") }, "view") })
          }}
        />
        </div>
      )}
      </ShareGroup>
      {draft.inherited && draft.inherited.length > 0 && (
        <ShareGroup aria-label={m("shareInherited")}>
          <ShareHeading>{m("shareInherited")}</ShareHeading>
          <ShareCard as="ul">
            {draft.inherited.map((g) => (
              <ShareRow key={`${g.folderId}:${g.subject}:${g.id ?? ""}`} as="li">
                <ShareWho><ShareName>{nameOf(g)}</ShareName><span className="truncate text-label text-fg-dim">{m("inheritedFrom", { folder: g.from })}</span></ShareWho>
                <span className="flex-none text-small text-fg-muted">{m(LEVEL_WORD[g.level])}</span>
              </ShareRow>
            ))}
          </ShareCard>
        </ShareGroup>
      )}
    </>
  )
}
