// A new conversation about the artifact before its first message: only the box. Sending makes the chat, then sends the
// message with the artifact as context; until then nothing exists, so nothing shows in the sidebar.
import type { SelectionContext } from "@zorel/client"
import { Spinner } from "@zorel/ui"
import { type ReactNode, useState } from "react"
import { engine } from "../../engine"
import { MessageBox, type Draft, type MessageBoxHandle } from "../../screens/chat/composer"
import { uploadFile } from "../../screens/chat/composer/upload"
import { SetupNotice, useMissing } from "../../shell/setup-notice"
import { useShell } from "../../shell/store"
import { m } from "./chat-panel-messages"
import { useRef } from "react"

export interface DraftChatProps {
  context: SelectionContext
  bar: ReactNode
  /** Makes the chat; null when no agent could be found. */
  create: () => Promise<string | null>
  /** The chat exists and the message is sent: show it. */
  onSent: (chatId: string) => void
}

export function DraftChat({ context, bar, create, onSent }: DraftChatProps) {
  const shell = useShell()
  const missing = useMissing()
  const box = useRef<MessageBoxHandle>(null)
  const [busy, setBusy] = useState(false)
  const submit = (draft: Draft) => {
    setBusy(true)
    void (async () => {
      const id = await create()
      if (!id) throw new Error(m("newFailed"))
      const attachmentIds: string[] = []
      for (const file of draft.files) attachmentIds.push(await uploadFile(id, file))
      await engine.composer.send({ chatId: id, clientId: crypto.randomUUID(), text: draft.text, attachmentIds, artifact: context })
      return id
    })().then(
      (id) => (shell.reloadChats(), onSent(id)),
      (e: Error) => (setBusy(false), box.current?.restore(draft, e.message)) // the message and files are back in the box
    )
  }
  // A conversation not yet sent: the chips on top, the empty space, the box at the bottom.
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-2 px-3 pb-3">
      {bar}
      <MessageBox ref={box} autoFocus placeholder={m("draftPlaceholder")} blocked={() => (missing ? "" : null)} onSubmit={submit} notice={missing && <SetupNotice missing={missing} />} />
      {busy && <Spinner label={m("sending")} />}
    </div>
  )
}
