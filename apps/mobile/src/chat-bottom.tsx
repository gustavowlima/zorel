// What waits over the message box, as on the desktop: the notice that every route hit its limit and the chat goes on by itself,
// the teammates an agent waits on, the copies agents worked in (Merge or Discard, both asking the phone's lock) and the
// message being answered.
import { type Agent, type Chat } from "@zorel/contracts"
import { workingAgents } from "@zorel/contracts/chat-state"
import { type Copy, type Quote, shownCopies } from "@zorel/contracts/chat-text"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatTime, t } from "@zorel/i18n"
import { Branch } from "@zorel/icons/native"
import { type ReactNode, useState } from "react"
import { StyleSheet, View } from "react-native"
import { openChat } from "./chats"
import { ConfirmAct } from "./confirm"
import { ClockGlyph, Close } from "./icons"
import { useLink } from "./link"
import { QuoteText } from "./reply-parts"
import { cancelResume, discardAgentCopy, mergeAgentCopy } from "./server"
import { color, radius, size, space } from "./theme"
import { Button, IconButton } from "./ui-buttons"
import { styles as ui } from "./ui-styles"
import { MONO, T } from "./ui-text"
import { agentName, names } from "./view"

const Bar = ({ mark, text, children }: { mark: ReactNode; text: string; children?: ReactNode }) => (
  <View style={styles.bar} accessibilityLiveRegion="polite">
    {mark}
    <T kind="body" tone="secondary" style={ui.grow}>
      {text}
    </T>
    {children}
  </View>
)

// A merge or a discard refused by git keeps its own words.
const refusal = (e: unknown): string | undefined => ((e as { _tag?: string } | null)?._tag === "GitFailed" ? (e as { message: string }).message : undefined)

const ACTS = {
  merge: { run: mergeAgentCopy, title: "mobile.copies.mergeTitle", body: "mobile.copies.mergeBody", verb: "copies.merge" },
  discard: { run: discardAgentCopy, title: "copies.discardTitle", body: "mobile.copies.discardBody", verb: "copies.discard" }
} as const

function CopyRow({ chatId, copy, onChanged }: { chatId: string; copy: Copy; onChanged: () => void }) {
  const { device } = useLink()
  const [act, setAct] = useState<keyof typeof ACTS>("merge")
  const [asking, setAsking] = useState(false)
  const [refused, setRefused] = useState<string | undefined>(undefined)
  const ask = (next: keyof typeof ACTS) => {
    setAct(next)
    setRefused(undefined)
    setAsking(true)
  }
  const { run, title, body, verb } = ACTS[act]
  return (
    <View style={styles.copy}>
      <View style={styles.copyHead}>
        <Branch size={16} color={color.muted} />
        <View style={ui.grow}>
          <T kind="body">{t("copies.line", { agent: copy.name })}</T>
          <T kind="small" tone="muted" numberOfLines={1} ellipsizeMode="middle" style={styles.mono}>
            {copy.branch}
          </T>
        </View>
      </View>
      <View style={styles.acts}>
        <Button compact grow variant="secondary" label={t("copies.discard")} onPress={() => ask("discard")} />
        <Button compact grow variant="secondary" label={t("copies.merge")} onPress={() => ask("merge")} />
      </View>
      {refused !== undefined && (
        <T kind="small" tone="danger" accessibilityLiveRegion="polite">
          {refused}
        </T>
      )}
      <ConfirmAct
        open={asking}
        title={t(title, { agent: copy.name })}
        consequence={t(body)}
        verb={t(verb)}
        onConfirm={async (c) => {
          if (!device) return
          try {
            await run(device, chatId, copy.agentId, c)
            onChanged()
          } catch (e) {
            const words = refusal(e)
            if (words === undefined) throw e
            setRefused(words)
          }
        }}
        onClose={() => setAsking(false)}
      />
    </View>
  )
}

export function ChatBottom({ chat, status, agents, quote, onQuoteClose, onChanged }: { chat: Chat; status: ChatStatus | null; agents: ReadonlyArray<Agent>; quote: Quote | undefined; onQuoteClose: () => void; onChanged: () => void }) {
  const { device, report } = useLink()
  const nameOf = (id: string) => agentName(agents, id)
  const waits = status?.waits ?? []
  const copies = shownCopies(chat.agentWorktrees, workingAgents(status), nameOf)
  if (!chat.resumeAt && waits.length === 0 && copies.length === 0 && !quote) return null
  return (
    <View style={styles.bottom}>
      {chat.resumeAt ? (
        <Bar mark={<ClockGlyph size={16} color={color.warning} />} text={t("chat.resumesAt", { time: formatTime(chat.resumeAt) })}>
          <Button compact variant="ghost" label={t("common.cancel")} onPress={() => device && cancelResume(device, chat.id).then(onChanged, report)} />
        </Bar>
      ) : null}
      {waits.map((w) => (
        <Bar key={w.agentId} mark={<ClockGlyph size={16} color={color.muted} />} text={t("status.waitsFor", { agent: nameOf(w.agentId), other: names(w.on.map(nameOf)) })}>
          {w.taskChatId ? <Button compact variant="ghost" label={t("status.openTask")} onPress={() => openChat(w.taskChatId!, "recent")} /> : null}
        </Bar>
      ))}
      {copies.map((copy) => (
        <CopyRow key={copy.agentId} chatId={chat.id} copy={copy} onChanged={onChanged} />
      ))}
      {quote && (
        <View style={styles.quote}>
          <QuoteText quote={quote} />
          <View style={ui.grow} />
          <IconButton label={t("mobile.chat.dropQuote")} onPress={onQuoteClose}>
            <Close size={16} color={color.muted} />
          </IconButton>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  bottom: { gap: space.s, paddingHorizontal: space.m, paddingBottom: space.s },
  bar: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.touch, paddingVertical: space.xs, paddingLeft: space.m, paddingRight: space.xs, borderRadius: radius.card, borderWidth: 1, borderColor: color.border },
  copy: { gap: space.m, padding: space.m, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  copyHead: { flexDirection: "row", alignItems: "center", gap: space.m },
  acts: { flexDirection: "row", gap: space.s },
  mono: { fontFamily: MONO },
  quote: { flexDirection: "row", alignItems: "center", paddingVertical: space.s, paddingLeft: space.m, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface }
})
