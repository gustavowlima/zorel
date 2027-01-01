// WhatsApp among the connectors (spec 065): the linked numbers, each with its state, its limits and the way out; and linking one, by the
// QR code the phone scans. For owners and admins: for anyone else the server refuses the list, and it isn't offered.
import type { WhatsAppNumber, WhatsAppProblem } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Check, Clock, Headset, More, Warning } from "@zorel/icons"
import { Button, Dialog, DialogActions, DialogBody, DialogForm, Field, IconButton, Menu, Note, SettingRow, SettingsGroup, Spinner } from "@zorel/ui"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { paths } from "../../../shell/navigation"
import { defineMessages } from "../../../state/messages"
import { useResource } from "../../../state/resource"
import { phoneText } from "../../desk/rules"
import { QrTile } from "./phone"
import { WHATSAPP } from "./rules/connectors"
import type { OwnConnector } from "./telegram"
import { Status, useConfirm } from "./ui"

const m = defineMessages({
  en: {
    intro: "Your agents answer the conversations you give them. The others stay only on your phone.", link: "Link a number", linkHint: "You scan a QR code with the phone, as in WhatsApp Web.",
    missing: "This Zorel came without the WhatsApp program, so numbers can't be linked here yet.", connected: "Connected", connecting: "Connecting", linking: "Waiting for the phone", stopped: "Disconnected",
    today: "{sent} of {max} messages today", again: "Link again", limits: "Limits", open: "Open the conversations", remove: "Unlink", failed: "It didn't work. Try again.",
    warnTitle: "Before you link", warnBody: "WhatsApp doesn't support this kind of connection and can block a number for it. Use a number that isn't your personal one. Zorel sends slowly, with daily limits, and never in bulk.",
    name: "Name of the number", namePlaceholder: "Shop", next: "Show the QR code", scan: "On the phone, open WhatsApp › Linked devices › Link a device, and point it at the code.", qrAlt: "QR code to link WhatsApp", preparing: "Preparing the code", done: "{name} is connected", doneHint: "Now choose which conversations your agents answer.", choose: "Choose conversations",
    perDay: "Messages a day", newPerDay: "New people a day", pause: "Minutes the agent waits after you answer", limitsHint: "They hold for what the agents send. What you write doesn't count.", range: "From {min} to {max}",
    removeTitle: "Unlink {name}?", removeBody: "The agents stop answering, and the conversations kept here are erased. On the phone nothing changes.", untold: "WhatsApp wasn't reached. On the phone, open Linked devices and remove Zorel.",
    logged_out: "It was unlinked on the phone.", replaced: "The same link was opened somewhere else.", temp_banned: "WhatsApp blocked this number for a while. Wait before linking again.", client_outdated: "Zorel needs an update to talk to WhatsApp.",
    connect_failed: "WhatsApp refused the connection.", qr_timeout: "Nobody scanned the code in time.", pair_failed: "The phone didn't finish linking.", passkey_needed: "The phone asks for a passkey, which this link doesn't support.", taken: "This phone is already linked here.", crashed: "The WhatsApp program stopped."
  },
  "pt-BR": {
    intro: "Seus agentes atendem as conversas que você entregar a eles. As outras ficam só no seu celular.", link: "Conectar número", linkHint: "Você lê um QR code com o celular, como no WhatsApp Web.",
    missing: "Este Zorel veio sem o programa do WhatsApp, então ainda não dá para conectar números aqui.", connected: "Conectado", connecting: "Conectando", linking: "Esperando o celular", stopped: "Desconectado",
    today: "{sent} de {max} mensagens hoje", again: "Conectar de novo", limits: "Limites", open: "Abrir as conversas", remove: "Desconectar", failed: "Não deu certo. Tente de novo.",
    warnTitle: "Antes de conectar", warnBody: "O WhatsApp não oferece suporte a esse tipo de conexão e pode bloquear o número. Use um que não seja o seu pessoal. O Zorel envia devagar, com limites por dia, e nunca em massa.",
    name: "Nome do número", namePlaceholder: "Loja", next: "Mostrar o QR code", scan: "No celular, abra WhatsApp › Dispositivos conectados › Conectar dispositivo e aponte para o código.", qrAlt: "QR code para conectar o WhatsApp", preparing: "Preparando o código", done: "{name} está conectado", doneHint: "Agora escolha quais conversas seus agentes atendem.", choose: "Escolher conversas",
    perDay: "Mensagens por dia", newPerDay: "Pessoas novas por dia", pause: "Minutos que o agente espera depois que você responde", limitsHint: "Valem para o que os agentes enviam. O que você escreve não conta.", range: "De {min} a {max}",
    removeTitle: "Desconectar {name}?", removeBody: "Os agentes param de responder e as conversas guardadas aqui são apagadas. No celular nada muda.", untold: "Não deu para avisar o WhatsApp. No celular, abra Dispositivos conectados e remova o Zorel.",
    logged_out: "Foi desconectado pelo celular.", replaced: "A mesma conexão foi aberta em outro lugar.", temp_banned: "O WhatsApp bloqueou este número por um tempo. Espere antes de conectar de novo.", client_outdated: "O Zorel precisa de uma atualização para falar com o WhatsApp.",
    connect_failed: "O WhatsApp recusou a conexão.", qr_timeout: "Ninguém leu o código a tempo.", pair_failed: "O celular não terminou a conexão.", passkey_needed: "O celular pede uma chave de acesso, que esta conexão não aceita.", taken: "Este celular já está conectado aqui.", crashed: "O programa do WhatsApp parou."
  }
})
const why = (problem: WhatsAppProblem) => m(problem)

function State({ number: n }: { number: WhatsAppNumber }) {
  if (n.state === "connected") return <Status tone="ok" icon={<Check size={14} aria-hidden />}>{m("connected")}</Status>
  if (n.state === "stopped") return <Status tone="warn" icon={<Warning size={14} aria-hidden />}>{m("stopped")}</Status>
  return <Status tone="wait" icon={<Clock size={14} aria-hidden />}>{m(n.state)}</Status>
}

export function useWhatsApp(): OwnConnector {
  const { state, reload } = useResource(engine.whatsapp.overview, ["whatsapp"], "whatsapp")
  const navigate = useNavigate()
  const [ask, confirm] = useConfirm()
  /** The dialog open: a new number (null until it has an id), one being linked again, or a number's limits. */
  const [dialog, setDialog] = useState<{ kind: "link"; id: string | null } | { kind: "limits"; id: string }>()
  const [note, setNote] = useState<string>()
  const { available, numbers } = state.kind === "ready" ? state.data : { available: false, numbers: [] }
  const failed = (e: unknown) => (console.warn("whatsapp", e), setNote(m("failed")))
  const again = (id: string) => engine.whatsapp.linkAgain(id).then(() => (setNote(undefined), reload(), setDialog({ kind: "link", id })), failed)
  const remove = (n: WhatsAppNumber) =>
    ask({ title: m("removeTitle", { name: n.name }), body: m("removeBody"), action: m("remove"), onConfirm: () => void engine.whatsapp.removeNumber(n.id).then(({ told }) => (setNote(told ? undefined : m("untold")), reload()), failed) })
  const onDialog = dialog && numbers.find((n) => n.id === dialog.id)
  return {
    offered: state.kind === "loading" ? undefined : available || numbers.length > 0,
    connected: numbers.length > 0,
    connect: () => setDialog({ kind: "link", id: null }),
    group: numbers.length > 0 && (
      <SettingsGroup title={WHATSAPP.name} hint={m("intro")}>
        {numbers.map((n) => (
          <SettingRow
            key={n.id}
            title={n.name}
            hint={[n.phone && phoneText(n.phone), n.problem ? why(n.problem) : n.state === "connected" && m("today", { sent: n.messagesToday, max: n.dailyMessages })].filter(Boolean).join(" · ")}
            control={
              <>
                <State number={n} />
                {n.state === "stopped" && available && <Button size="sm" onPress={() => void again(n.id)}>{m("again")}</Button>}
                <Menu
                  trigger={<IconButton icon={More} label={`${t("common.more")}: ${n.name}`} />}
                  items={[...(n.phone ? [{ id: "open", label: m("open") }] : []), { id: "limits", label: m("limits") }, { type: "separator" as const }, { id: "remove", label: m("remove"), danger: true }]}
                  onAction={(id) => (id === "open" ? navigate(paths.desk()) : id === "limits" ? setDialog({ kind: "limits", id: n.id }) : remove(n))}
                />
              </>
            }
          />
        ))}
        <SettingRow
          title={m("link")}
          hint={m(available ? "linkHint" : "missing")}
          control={<Button size="sm" isDisabled={!available} onPress={() => setDialog({ kind: "link", id: null })}>{m("link")}</Button>}
        />
      </SettingsGroup>
    ),
    overlays: (
      <>
        {note && <Note tone="danger">{note}</Note>}
        {dialog?.kind === "link" && <LinkDialog number={onDialog} onMade={(id) => (setDialog({ kind: "link", id }), reload())} onAgain={again} onClose={() => setDialog(undefined)} onChoose={() => navigate(paths.desk())} />}
        {dialog?.kind === "limits" && onDialog && <LimitsDialog number={onDialog} onClose={() => setDialog(undefined)} onSaved={() => (setDialog(undefined), reload())} />}
        {confirm}
      </>
    )
  }
}

/** Name and warning, then the code, then what comes next. The number itself says where it is. */
function LinkDialog({ number: n, onMade, onAgain, onClose, onChoose }: { number: WhatsAppNumber | undefined; onMade: (id: string) => void; onAgain: (id: string) => void; onClose: () => void; onChoose: () => void }) {
  const [name, setName] = useState("")
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle")
  if (!n) {
    const make = () => {
      if (!name.trim() || state === "busy") return
      setState("busy")
      engine.whatsapp.addNumber(name.trim()).then((made) => onMade(made.id), (e: unknown) => (console.warn("whatsapp", e), setState("failed")))
    }
    return (
      <Dialog title={m("warnTitle")} isOpen onClose={onClose} size="sm">
        <DialogForm onSubmit={(e) => (e.preventDefault(), make())}>
          <DialogBody>{m("warnBody")}</DialogBody>
          <Field label={m("name")} placeholder={m("namePlaceholder")} value={name} onChange={setName} autoFocus />
          {state === "failed" && <Note tone="danger">{m("failed")}</Note>}
          <DialogActions>
            <Button onPress={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary" isDisabled={!name.trim() || state === "busy"}>{m("next")}</Button>
          </DialogActions>
        </DialogForm>
      </Dialog>
    )
  }
  if (n.state === "connected") {
    return (
      <Dialog title={m("done", { name: n.name })} isOpen onClose={onClose} size="sm">
        <DialogBody>{m("doneHint")}</DialogBody>
        <DialogActions>
          <Button onPress={onClose}>{t("common.close")}</Button>
          <Button variant="primary" onPress={onChoose}><Headset size={16} aria-hidden />{m("choose")}</Button>
        </DialogActions>
      </Dialog>
    )
  }
  return (
    <Dialog title={m("link")} isOpen onClose={onClose} size="sm">
      {n.problem ? <Note tone="warning">{why(n.problem)}</Note> : <DialogBody>{m("scan")}</DialogBody>}
      {!n.problem && (
        <div className="flex min-h-55 items-center justify-center">
          {n.qr ? <QrTile text={n.qr.code} label={m("qrAlt")} className="size-55" /> : <span className="flex items-center gap-2 text-small text-fg-muted" role="status"><Spinner label={m("preparing")} />{m("preparing")}</span>}
        </div>
      )}
      <DialogActions>
        <Button onPress={onClose}>{t("common.close")}</Button>
        {n.problem && <Button variant="primary" onPress={() => onAgain(n.id)}>{m("again")}</Button>}
      </DialogActions>
    </Dialog>
  )
}

/** The same bounds as the server's. */
const BOUNDS = { dailyMessages: [1, 500], dailyContacts: [0, 50], pauseMinutes: [5, 1440] } as const
type Limit = keyof typeof BOUNDS
const LIMITS: readonly (readonly [Limit, "perDay" | "newPerDay" | "pause"])[] = [["dailyMessages", "perDay"], ["dailyContacts", "newPerDay"], ["pauseMinutes", "pause"]]

function LimitsDialog({ number: n, onClose, onSaved }: { number: WhatsAppNumber; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState<Record<Limit, string>>({ dailyMessages: String(n.dailyMessages), dailyContacts: String(n.dailyContacts), pauseMinutes: String(n.pauseMinutes) })
  const [failed, setFailed] = useState(false)
  const right = (id: Limit) => /^\d+$/.test(text[id].trim()) && Number(text[id]) >= BOUNDS[id][0] && Number(text[id]) <= BOUNDS[id][1]
  const ok = LIMITS.every(([id]) => right(id))
  const save = () => {
    if (!ok) return
    engine.whatsapp.updateNumber(n.id, { dailyMessages: Number(text.dailyMessages), dailyContacts: Number(text.dailyContacts), pauseMinutes: Number(text.pauseMinutes) }).then(onSaved, (e: unknown) => (console.warn("whatsapp", e), setFailed(true)))
  }
  return (
    <Dialog title={`${m("limits")} · ${n.name}`} isOpen onClose={onClose} size="sm">
      <DialogForm onSubmit={(e) => (e.preventDefault(), save())}>
        <DialogBody>{m("limitsHint")}</DialogBody>
        {LIMITS.map(([id, label]) => (
          <Field key={id} label={m(label)} inputMode="numeric" value={text[id]} onChange={(value) => setText({ ...text, [id]: value })} {...(!right(id) && { error: m("range", { min: BOUNDS[id][0], max: BOUNDS[id][1] }) })} />
        ))}
        {failed && <Note tone="danger">{m("failed")}</Note>}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ok}>{t("common.save")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
