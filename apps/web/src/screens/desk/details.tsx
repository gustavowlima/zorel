// Beside a conversation: who it is with, who answers and how, and the way out of Zorel.
import type { WhatsAppConversation, WhatsAppNumber } from "@zorel/client"
import { t } from "@zorel/i18n"
import { ArrowUpRight, Close, Headset, Unlink } from "@zorel/icons"
import { ConfirmDialog, IconButton, Note, SelectField, SideGroup, SidePanel, Switch, sideRowStyles } from "@zorel/ui"
import { useState } from "react"
import { useNavigate } from "react-router"
import { agentOptions } from "../../components/agent-options"
import { engine } from "../../engine"
import { paths } from "../../shell/navigation"
import { useShell } from "../../shell/store"
import { isTeammate } from "../agents/rules"
import { ContactFace } from "./bubble"
import { m } from "./messages"
import { channelOf, nameOf, phoneText } from "./rules"

export function Details({ conversation: c, number, turn, onChanged, onClose }: { conversation: WhatsAppConversation; number: WhatsAppNumber; /** On a phone, where the bar has no room: who answers now. */ turn?: { label: string; onPress: () => void }; onChanged: () => void; onClose: () => void }) {
  const { agents } = useShell()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const name = nameOf(c)
  const give = (agentId: string | null, alone: boolean) =>
    engine.whatsapp.give(c.id, agentId, alone).then(
      () => (setFailed(false), onChanged(), agentId === null && navigate(paths.desk())),
      (e: unknown) => (console.warn("the conversation was not changed", e), setFailed(true))
    )
  return (
    <SidePanel className="w-80 overflow-y-auto" aria-label={m("details")}>
      <div className="flex flex-none items-center gap-3 border-b border-border p-4">
        <ContactFace conversation={c} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-lead leading-lead font-semibold">{name}</h2>
          {c.phone && c.name && <span className="block truncate text-small text-fg-muted select-text">{phoneText(c.phone)}</span>}
          <span className="block truncate text-small text-fg-muted">{channelOf(number)}</span>
        </div>
        <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
      </div>
      <SideGroup title={m("who")}>
        <SelectField label={m("agent")} options={agentOptions(agents.filter(isTeammate), agents)} value={c.agentId ?? ""} onChange={(id) => void give(id, false)} />
        <Switch className="mt-3 justify-between text-body-sm [&>.zr-switch-track]:order-last" isSelected={c.alone} onChange={(alone) => void give(c.agentId, alone)}>{m("aloneTitle")}</Switch>
        <p className="m-0 text-small leading-small text-fg-muted">{m("aloneHint")}</p>
        {failed && <Note tone="danger">{m("couldnt")}</Note>}
      </SideGroup>
      <SideGroup title={t("common.more")}>
        {turn && <button type="button" className={sideRowStyles.press} onClick={() => (turn.onPress(), onClose())}><Headset size={16} aria-hidden className="text-fg-muted" />{turn.label}</button>}
        {c.chatId && <button type="button" className={sideRowStyles.press} onClick={() => navigate(`${paths.chat(c.chatId!)}?work`)}><ArrowUpRight size={16} aria-hidden className="text-fg-muted" />{m("agentChat")}</button>}
        <button type="button" className={sideRowStyles.press} onClick={() => setLeaving(true)}><Unlink size={16} aria-hidden className="text-fg-muted" />{m("remove")}</button>
      </SideGroup>
      <ConfirmDialog isOpen={leaving} title={m("removeTitle", { name })} body={m("removeBody")} action={m("removeAction")} cancel={t("common.cancel")} onCancel={() => setLeaving(false)} onConfirm={() => (setLeaving(false), void give(null, false))} />
    </SidePanel>
  )
}
