// The customer chats (route "desk/*", spec 065): the WhatsApp conversations agents answer, and the person's part in them. The list stands
// in the column beside the rail, and a conversation is always open beside it; on a phone the list is the page, and a conversation is a step inside it.
import type { WhatsAppNumber } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Plus } from "@zorel/icons"
import { Button, EmptyState, IconButton, Page } from "@zorel/ui"
import { useEffect, useState } from "react"
import { useNavigate, useParams, Route, Routes } from "react-router"
import { Loaded } from "../../components/loaded"
import { engine } from "../../engine"
import { paths } from "../../shell/navigation"
import { usePhone } from "../../shell/phone-nav"
import { SideColumn } from "../../shell/side-column"
import { useShell } from "../../shell/store"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { BringDialog } from "./bring-dialog"
import { Conversation } from "./conversation"
import { DeskList } from "./list"
import { m } from "./messages"
import { firstOf, type Talk } from "./rules"

/** The conversations of every connection, together. */
const load = (numbers: readonly WhatsAppNumber[]) =>
  Promise.all(numbers.map((number) => engine.whatsapp.conversations(number.id).then((all) => all.map((conversation): Talk => ({ conversation, number }))))).then((x) => x.flat())

export default function DeskScreen() {
  const { desk } = useShell()
  const navigate = useNavigate()
  if (desk.numbers.length === 0) {
    return (
      <Page className="min-h-full">
        <TopBar title={t("nav.desk")} />
        {desk.asked && <EmptyState scene="chat" className="my-auto" title={m("noNumberTitle")} hint={m("noNumberHint")} action={<Button variant="primary" size="sm" onPress={() => navigate(paths.connect("whatsapp"))}>{m("connect")}</Button>} />}
      </Page>
    )
  }
  const at = <Desk numbers={desk.numbers} />
  return <Routes><Route index element={at} /><Route path=":conversationId" element={at} /></Routes>
}

function Desk({ numbers }: { numbers: readonly WhatsAppNumber[] }) {
  const { approvals } = useShell()
  const { conversationId } = useParams()
  const navigate = useNavigate()
  const phone = usePhone()
  const [bringing, setBringing] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const number = numbers.find((n) => n.id === chosen) ?? null
  const talks = useResource(() => load(numbers), ["whatsapp"], `whatsapp:of:${numbers.map((n) => n.id).join()}`)
  const all = talks.state.kind === "ready" ? talks.state.data : []
  const open = all.find((x) => x.conversation.id === conversationId && x.conversation.agentId !== null)
  // Chosen once, by address: what arrives later never changes the conversation under who is writing.
  const first = phone || conversationId ? undefined : firstOf(all, new Set(approvals.map((a) => a.chatId)))
  useEffect(() => {
    if (first) navigate(paths.desk(first), { replace: true })
  }, [first])
  const list = (
    <Loaded resource={talks.state} reload={talks.reload}>
      {(rows) => <DeskList numbers={numbers} number={number} onNumber={setChosen} talks={number ? rows.filter((x) => x.number.id === number.id) : rows} open={open?.conversation.id} onBring={() => setBringing(true)} head={!phone} />}
    </Loaded>
  )
  return (
    <>
      <SideColumn>{list}</SideColumn>
      {open ? (
        // The number as the shell has it now: its state changes more often than the list is read.
        <Conversation key={open.conversation.id} conversation={open.conversation} number={numbers.find((n) => n.id === open.number.id) ?? open.number} onChanged={talks.reload} />
      ) : (
        <Page className="min-h-full">
          <TopBar title={t("nav.desk")}>{phone && <IconButton icon={Plus} label={m("bring")} onPress={() => setBringing(true)} />}</TopBar>
          {phone ? list : conversationId && talks.state.kind === "ready" && <p className="m-auto text-body-sm text-fg-muted">{m("pickTitle")}</p>}
        </Page>
      )}
      {bringing && <BringDialog numbers={numbers} first={(number ?? numbers[0]!).id} talks={all} onClose={() => setBringing(false)} onGiven={(id) => (setBringing(false), talks.reload(), navigate(paths.desk(id)))} />}
    </>
  )
}
