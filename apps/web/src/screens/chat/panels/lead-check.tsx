// The lead's check (spec 058): at the hour the person picks, the chat's lead looks at the team's open work and moves what is
// stuck. Off until chosen. It is a routine like any other, that runs in this chat: Routines shows it and its runs.
import { Button, Dialog, DialogActions, MenuRow, Note, SelectField, TimeField } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useState, type ReactNode } from "react"
import { engine } from "../../../engine"
import { defineMessages } from "../../../state/messages"
import { useResource } from "../../../state/resource"
import { cronOfCheck, checkOfCron, type CheckTime } from "./rules"

const PROMPT = "Check the team's open work in this chat (zorel_task list). Move on what stopped: start the next part, send back what fell short, ask the user only for what only they can decide. Then say in a few lines what you moved and what waits for the user."

const m = defineMessages({
  en: {
    name: "Lead's check", off: "Off", days: "When", weekdays: "Weekdays", daily: "Every day", hourly: "Every hour, 9 to 18, weekdays", hours: "Every hour", other: "Set in Routines",
    what: "At that time {lead} looks at the team's open work and moves what is stuck. With nothing to do, it writes nothing.", failed: "Couldn't save. Try again."
  },
  "pt-BR": {
    name: "Ronda do líder", off: "Desligada", days: "Quando", weekdays: "Dias úteis", daily: "Todos os dias", hourly: "De hora em hora, das 9h às 18h, em dias úteis", hours: "De hora em hora", other: "Definida em Rotinas",
    what: "Nesse horário, {lead} confere o que está aberto na equipe e destrava o que parou. Se não houver nada a fazer, não escreve nada.", failed: "Não foi possível salvar. Tente de novo."
  }
})

interface Lead {
  id: string
  name: string
}

/** The chat's check, if it has one, and how to keep it with whoever leads. */
export function useLeadCheck(chatId: string) {
  const { state } = useResource(() => engine.routines.list(), ["routines"], "routines")
  const routine = (state.kind === "ready" ? state.data : []).find((r) => r.runIn === "chat" && r.runChatId === chatId && r.prompt === PROMPT)
  const save = async (lead: Lead, cron: string | null) => {
    if (routine && cron && routine.agentId === lead.id) return void (await engine.routines.update(routine.id, { cron, enabled: true }))
    // A routine keeps its agent, so another lead gets a new one: made before the old one goes.
    if (cron) await engine.routines.create({ agentId: lead.id, name: m("name"), prompt: PROMPT, cron, webhook: false, runIn: "chat", runChatId: chatId })
    if (routine) await engine.routines.remove(routine.id)
  }
  const cron = routine?.enabled ? routine.cron : null
  return { cron, save, follow: async (lead: Lead) => (routine && routine.agentId !== lead.id && cron ? save(lead, cron) : undefined) }
}
export type LeadCheck = ReturnType<typeof useLeadCheck>

const words = (cron: string | null): string => {
  if (!cron) return m("off")
  const at = checkOfCron(cron)
  return !at ? m("other") : at.days === "hourly" ? m("hours") : `${m(at.days)}, ${at.time}`
}

export const LeadCheckRow = ({ mark, check, onPress }: { mark: ReactNode; check: LeadCheck; onPress: () => void }) => <MenuRow className="gap-2.5" mark={mark} label={m("name")} trailing={words(check.cron)} onPress={onPress} />

const OFF = "off"
export function LeadCheckDialog({ lead, check, onClose }: { lead: Lead; check: LeadCheck; onClose: () => void }) {
  const now = check.cron ? checkOfCron(check.cron) : undefined
  const [days, setDays] = useState<CheckTime["days"] | typeof OFF>(now?.days ?? OFF)
  const [time, setTime] = useState(now?.time ?? "09:00")
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const save = async () => {
    setBusy(true)
    setProblem(false)
    try {
      await check.save(lead, days === OFF ? null : cronOfCheck({ days, time }))
      return onClose()
    } catch (failure) {
      console.error("lead's check:", failure)
      setProblem(true)
    }
    setBusy(false)
  }
  return (
    <Dialog title={m("name")} isOpen onClose={onClose} size="sm">
      <p className="m-0 text-small text-fg-muted">{m("what", { lead: lead.name })}</p>
      <SelectField label={m("days")} value={days} onChange={(v) => setDays(v as typeof days)} options={[{ id: OFF, label: m("off") }, ...(["weekdays", "daily", "hourly"] as const).map((id) => ({ id, label: m(id) }))]} />
      {(days === "weekdays" || days === "daily") && <TimeField label={t("flows.panel.time")} value={time} onChange={setTime} />}
      {problem && <Note tone="danger">{m("failed")}</Note>}
      <DialogActions>
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>{t("common.save")}</Button>
      </DialogActions>
    </Dialog>
  )
}
