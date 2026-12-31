// Gives a conversation to an agent: who it is with (someone who wrote, or the phone's contacts), which agent, and whether it asks first.
import type { WhatsAppNumber } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, Note, SearchField, SelectField, Spinner, Switch } from "@zorel/ui"
import { useState } from "react"
import { agentOptions } from "../../components/agent-options"
import { engine } from "../../engine"
import { DialogForm } from "../../shell/dialog-form"
import { useShell } from "../../shell/store"
import { useResource } from "../../state/resource"
import { isTeammate } from "../agents/rules"
import { m } from "./messages"
import { candidates, channelOf, phoneText, type Talk } from "./rules"

const SHOWN = 40

interface BringProps { numbers: readonly WhatsAppNumber[]; /** The connection it opens on. */ first: string; talks: readonly Talk[]; onClose: () => void; onGiven: (id: string) => void }

export function BringDialog({ numbers, first, talks, onClose, onGiven }: BringProps) {
  const { agents } = useShell()
  const team = agents.filter(isTeammate)
  const [numberId, setNumberId] = useState(first)
  const contacts = useResource(() => engine.whatsapp.contacts(numberId), [], `whatsapp:contacts:${numberId}`)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<string>()
  const [agentId, setAgentId] = useState(team[0]?.id ?? "")
  const [alone, setAlone] = useState(false)
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle")
  const found = candidates(talks.filter((x) => x.number.id === numberId).map((x) => x.conversation), contacts.state.kind === "ready" ? contacts.state.data : [], query)
  const who = found.find((c) => c.key === picked)

  const give = async () => {
    if (!who || !agentId || state === "busy") return
    setState("busy")
    try {
      const id = who.conversationId ?? (await engine.whatsapp.start(numberId, who.key)).id
      await engine.whatsapp.give(id, agentId, alone)
      onGiven(id)
    } catch (e) {
      console.warn("the conversation was not given", e)
      setState("failed")
    }
  }

  return (
    <Dialog title={m("bring")} isOpen onClose={onClose}>
      <DialogForm onSubmit={(e) => (e.preventDefault(), void give())}>
        <p className="m-0 text-body-sm leading-small text-fg-muted">{m("bringLead")}</p>
        {numbers.length > 1 && <SelectField label={m("connection")} options={numbers.map((n) => ({ id: n.id, label: channelOf(n) }))} value={numberId} onChange={(id) => (setNumberId(id), setPicked(undefined))} />}
        <DialogForm.Group>
          <span className="zr-field-label">{m("person")}</span>
          <SearchField fill label={m("personSearch")} placeholder={m("personSearch")} value={query} onChange={setQuery} autoFocus />
          <div role="radiogroup" aria-label={m("person")} className="flex max-h-60 min-h-24 flex-col gap-0.5 overflow-y-auto">
            {contacts.state.kind === "loading" && <span className="flex items-center gap-2 px-2.5 py-2 text-small text-fg-muted"><Spinner label={t("common.loading")} />{t("common.loading")}</span>}
            {found.slice(0, SHOWN).map((c) => (
              <label key={c.key} className="flex min-h-9 cursor-default items-center gap-3 rounded-row px-2.5 text-body-sm hover:bg-hover has-checked:bg-select touch:min-h-11">
                <input type="radio" name="person" className="sr-only" checked={picked === c.key} onChange={() => setPicked(c.key)} />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {c.phone && !c.name.startsWith("+") && <span className="flex-none text-small text-fg-dim tabular-nums">{phoneText(c.phone)}</span>}
              </label>
            ))}
            {found.length > SHOWN && <span className="px-2.5 py-1.5 text-small text-fg-muted">{m("more", { count: found.length - SHOWN })}</span>}
            {found.length === 0 && contacts.state.kind !== "loading" && <span className="px-2.5 py-2 text-small text-fg-muted">{m("personNone")}</span>}
          </div>
          {contacts.state.kind === "failed" && <p className="zr-field-hint">{m("contactsFailed")}</p>}
        </DialogForm.Group>
        <SelectField label={m("agent")} options={agentOptions(team, agents)} value={agentId} onChange={setAgentId} />
        <DialogForm.Group>
          <Switch className="justify-between text-body-sm [&>.zr-switch-track]:order-last" isSelected={alone} onChange={setAlone}>{m("aloneTitle")}</Switch>
          <p className="zr-field-hint">{m("aloneHint")}</p>
        </DialogForm.Group>
        {state === "failed" && <Note tone="danger">{m("couldnt")}</Note>}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!who || !agentId || state === "busy"}>{m("give")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
