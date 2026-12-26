// "Invite agents": the one way to bring agents that already exist into a place (a project, a chat). It lists who is not
// there yet, with their faces and roles; ticked ones join together.
import { t } from "@zorel/i18n"
import { AgentFace, Button, CheckList, Dialog, DialogActions, Note, SearchField } from "@zorel/ui"
import { useState } from "react"
import { defineMessages } from "../../state/messages"
import { matches } from "../chat/panels/rules"

interface Invitee {
  id: string
  name: string
  title: string
  color?: string | null | undefined
}

/** Past this many agents the list gets a search field. */
const SEARCH_AT = 8

const m = defineMessages({
  en: { title: "Invite agents", invite: "Invite", failed: "Couldn't invite. Try again.", full: "No more agents fit here." },
  "pt-BR": { title: "Convidar agentes", invite: "Convidar", failed: "Não foi possível convidar. Tente de novo.", full: "Não cabem mais agentes aqui." }
})

interface InviteAgentsDialogProps {
  /** Every agent: a face's colour comes from its place in this list. */
  agents: readonly Invitee[]
  /** Who can be invited. */
  candidates: readonly Invitee[]
  /** How many more fit. */
  room: number
  /** What else inviting these does, said before it is done. */
  note?: (ids: readonly string[]) => string | undefined
  /** Brings them in; a text it answers with is why it did not. */
  onInvite: (ids: string[]) => Promise<string | undefined>
  onClose: () => void
}

export function InviteAgentsDialog({ agents, candidates, room, note, onInvite, onClose }: InviteAgentsDialogProps) {
  const [picked, setPicked] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const shown = candidates.filter((a) => matches(query, a.name, [a.title]))
  const said = note?.(picked)

  const invite = async () => {
    setBusy(true)
    try {
      const refusal = await onInvite(picked)
      if (refusal === undefined) return onClose()
      setProblem(refusal)
    } catch (failure) {
      console.error("invite agents:", failure)
      setProblem(m("failed"))
    }
    setBusy(false)
  }

  return (
    <Dialog title={m("title")} isOpen onClose={onClose} size="md">
      {candidates.length > SEARCH_AT && <SearchField fill label={t("agents.search")} placeholder={t("agents.search")} value={query} onChange={setQuery} />}
      {shown.length === 0 ? (
        <p className="m-0 text-small text-fg-muted">{t("agents.noMatch")}</p>
      ) : (
        <CheckList
          label={m("title")}
          className="max-h-80"
          options={shown.map((a) => ({ id: a.id, name: a.name, ...(a.title && { hint: a.title }), lead: <AgentFace name={a.name} color={a.color} position={agents.findIndex((x) => x.id === a.id)} size={32} /> }))}
          value={picked}
          onChange={(next) => next.length <= room && (setPicked(next), setProblem(undefined))}
        />
      )}
      {picked.length >= room && candidates.length > room && <p className="m-0 text-small text-fg-muted">{m("full")}</p>}
      {said && <p className="m-0 text-small text-fg-muted">{said}</p>}
      {problem && <Note tone="danger">{problem}</Note>}
      <DialogActions>
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={busy || picked.length === 0} onPress={() => void invite()}>{m("invite")}</Button>
      </DialogActions>
    </Dialog>
  )
}
