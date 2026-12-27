// What hangs in a message besides its text, as on the desktop (apps/web screens/chat/rows): the message it answers, a teammate's
// report, the files it changed with Undo, the artifacts it made, the agent's browser, how it ended with the ways out, and
// Reply and Copy. What they do comes from the conversation (`ReplyCtx`).
import { artifactsOf, browserUse, isFrom, type Quote, type Report } from "@zorel/contracts/chat-text"
import type { Message, Step } from "@zorel/contracts"
import { type MessageKey, t } from "@zorel/i18n"
import { Copy as CopyIcon, CornerUpLeft, ErrorIcon, FileIcon, Globe, PanelRight, Refresh } from "@zorel/icons/native"
import { modelName, providerLabel, splitModel } from "@zorel/ui/model-picker"
import { ending } from "@zorel/ui/reply-ending"
import * as Clipboard from "expo-clipboard"
import { router } from "expo-router"
import { createContext, type ReactNode, useContext, useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { getArtifact } from "./artifacts-api"
import { ArtifactCard } from "./artifact-card"
import { openChat } from "./chats"
import { Check, Dot } from "./icons"
import { useLink } from "./link"
import { Markdown } from "./markdown-view"
import { listModels } from "./server"
import { color, radius, size, space } from "./theme"
import { Button, IconButton } from "./ui-buttons"
import { Notice, Sheet, SkeletonRows } from "./ui-feedback"
import { Card, Row } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import { useLoad } from "./use-load"
import { agentName } from "./view"
import { UndoReply } from "./work-changes"

export type ReplyActions = {
  readonly chatId: string
  readonly messages: ReadonlyArray<Message>
  readonly last: string | undefined // the reply that can be tried again: the newest one, once nothing runs
  readonly retry: (messageId: string) => Promise<void>
  readonly retryWith: (model: string, messageId: string) => Promise<void>
  readonly reply: (m: Message) => void
  readonly goTo: (messageId: string) => void
  readonly changed: () => void // a reply's files went back: read the messages again
}
export const ReplyCtx = createContext<ReplyActions | null>(null)
const useReply = (): ReplyActions => {
  const v = useContext(ReplyCtx)
  if (!v) throw new Error("useReply outside a conversation")
  return v
}

// ---------- the message it answers ----------

export function QuoteText({ quote, tone = "secondary" }: { quote: Quote; tone?: "secondary" | "onAccent" }) {
  return (
    <View style={[styles.quoteText, { borderLeftColor: color[tone] }]}>
      {quote.who ? (
        <T kind="small" strong="semibold" tone={tone} numberOfLines={1}>
          {quote.who}
        </T>
      ) : null}
      <T kind="small" tone={tone} numberOfLines={2}>
        {quote.text}
      </T>
    </View>
  )
}

const QUOTE_FILL = { secondary: color.surface, onAccent: "rgba(255, 255, 255, 0.12)" } as const

// The quote of a sent message; a tap goes to the message, when this chat has it.
export function QuoteCard({ quote, messageId, tone }: { quote: Quote; messageId: string | undefined; tone: "secondary" | "onAccent" }) {
  const { messages, goTo } = useReply()
  const at = messages.findIndex((x) => x.id === messageId)
  const original = [...(at < 0 ? messages : messages.slice(0, at))].reverse().find((x) => isFrom(quote, x.text))
  return (
    <Pressable
      accessibilityRole={original ? "button" : "text"}
      accessibilityLabel={[quote.who, quote.text].filter(Boolean).join(": ")}
      accessibilityHint={original && t("mobile.chat.goToQuoted")}
      disabled={!original}
      onPress={() => original && goTo(original.id)}
      style={[styles.quote, { backgroundColor: QUOTE_FILL[tone] }]}
    >
      <QuoteText quote={quote} tone={tone} />
    </Pressable>
  )
}

// Reply and Copy, quiet, at the end of a message.
export function MessageActions({ message, answers = message.text }: { message: Message; answers?: string }) {
  const { reply } = useReply()
  const [copied, setCopied] = useState(false)
  return (
    <View style={styles.actions}>
      {answers ? (
        <IconButton label={t("mobile.chat.reply")} onPress={() => reply(message)}>
          <CornerUpLeft size={16} color={color.muted} />
        </IconButton>
      ) : null}
      <IconButton label={t(copied ? "common.copied" : "common.copy")} onPress={() => void Clipboard.setStringAsync(message.text).then(() => setCopied(true), () => {})}>
        {copied ? <Check size={16} /> : <CopyIcon size={16} color={color.muted} />}
      </IconButton>
    </View>
  )
}

// ---------- a teammate's report on a task ----------

const REPORT_TONE = { done: "success", partial: "warning", blocked: "danger" } as const

export function TaskCard({ report }: { report: Report }) {
  const tone = REPORT_TONE[report.status]
  return (
    <View style={styles.card}>
      <View style={styles.line}>
        <Dot size={6} color={color[tone]} />
        <T kind="body" strong="medium" tone={tone}>
          {t(`task.status.${report.status}`)}
        </T>
      </View>
      <Markdown text={report.result} />
      {report.evidence ? (
        <View>
          <T kind="small" tone="dim">
            {t("task.evidence")}
          </T>
          <T kind="body" tone="secondary" selectable>
            {report.evidence}
          </T>
        </View>
      ) : null}
      <View style={styles.start}>
        <Button compact variant="secondary" icon={<PanelRight size={16} color={color.text} />} label={t("task.open")} onPress={() => openChat(report.task, "recent")} />
      </View>
    </View>
  )
}

// ---------- the files it changed ----------

export function TurnChanges({ message: m }: { message: Message }) {
  const { chatId, changed } = useReply()
  const [undoing, setUndoing] = useState(false)
  const [conflict, setConflict] = useState<ReadonlyArray<string> | undefined>(undefined)
  if (!m.turnId || m.changes.length === 0) return null
  const sum = (key: "added" | "removed") => m.changes.reduce((n, c) => n + c[key], 0)
  return (
    <View style={styles.stack}>
      <View style={styles.changes}>
        <FileIcon size={16} color={color.muted} />
        <T kind="body" tone="secondary">
          {t("workspace.filesChanged", { count: m.changes.length })}
        </T>
        <T kind="body" tone="success">{`+${sum("added")}`}</T>
        <T kind="body" tone="danger">{`−${sum("removed")}`}</T>
        {m.revertedAt !== null ? (
          <T kind="body" tone="muted">{`· ${t("workspace.undone")}`}</T>
        ) : (
          <>
            <TextButton label={t("workspace.viewDiff")} onPress={() => router.push({ pathname: "/work/[chat]", params: { chat: chatId, tab: "changes" } })} />
            <TextButton label={t("workspace.undo")} onPress={() => setUndoing(true)} />
          </>
        )}
      </View>
      {conflict && (
        <T kind="small" tone="danger" accessibilityLiveRegion="polite">
          {t("workspace.undoConflict", { files: conflict.join(", ") })}
        </T>
      )}
      <UndoReply reply={undoing ? { turnId: m.turnId, at: m.at, paths: m.changes.map((c) => c.path) } : undefined} onClose={() => setUndoing(false)} onDone={changed} onConflict={setConflict} />
    </View>
  )
}

const TextButton = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={space.m} style={({ pressed }) => [styles.textButton, pressed && { backgroundColor: color.fillFaint }]}>
    <T kind="body" strong="medium" tone="secondary">
      {label}
    </T>
  </Pressable>
)

// ---------- the artifacts it made or changed ----------

function OneArtifact({ id }: { id: string }) {
  const { data } = useLoad((d) => getArtifact(d, id), [id])
  return data && data.trashedAt === null ? <ArtifactCard artifact={data} width={ARTIFACT_W} /> : null
}
const ARTIFACT_W = 216

export function ArtifactCards({ steps }: { steps: ReadonlyArray<Step> }) {
  const ids = artifactsOf(steps)
  if (ids.length === 0) return null
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.artifacts}>
      {ids.map((id) => (
        <OneArtifact key={id} id={id} />
      ))}
    </ScrollView>
  )
}

// ---------- the browser it used ----------

export function BrowserCard({ message: m }: { message: Message }) {
  const { agents } = useLink()
  const { chatId } = useReply()
  const used = browserUse(m.steps)
  if (!used) return null
  return (
    <View style={[styles.card, styles.browser]}>
      <View style={styles.browserHead}>
        <Globe size={16} color={color.muted} />
        <T kind="body" strong="medium" numberOfLines={1} style={ui.grow}>
          {t("browser.card.title", { name: agentName(agents, m.agentId) })}
          <T kind="body" tone="muted">{` · ${t(`browser.card.did.${used.did}` as MessageKey).toLowerCase()}`}</T>
        </T>
        <TextButton label={t("mobile.md.open")} onPress={() => router.push({ pathname: "/browser/[chat]", params: { chat: chatId } })} />
      </View>
      {used.host ? (
        <View style={styles.address}>
          <Globe size={14} color={color.muted} />
          <T kind="small" tone="muted" numberOfLines={1} style={styles.shrink}>
            {used.host}
          </T>
        </View>
      ) : null}
    </View>
  )
}

// ---------- how it ended ----------

// A failed reply's other way out: the models ready on the other providers (the one that failed would likely fail again).
function OtherModel({ message }: { message: Message }) {
  const { retryWith } = useReply()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button compact variant="secondary" label={t("chat.useOtherModel")} hint={t("chat.useOtherModelHint")} onPress={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={t("chat.useOtherModel")} closeLabel={t("mobile.cancel")}>
        {open && <OtherModels failed={message.model} onPick={(model) => (setOpen(false), void retryWith(model, message.id))} />}
      </Sheet>
    </>
  )
}

function OtherModels({ failed, onPick }: { failed: string | null; onPick: (model: string) => void }) {
  const { data, failed: unread, reload } = useLoad(listModels, [])
  if (!data) return unread ? <Notice tone="danger" text={t("common.loadFailed")} action={{ label: t("common.retry"), onPress: reload }} /> : <SkeletonRows count={3} label={t("common.loading")} />
  const provider = failed ? splitModel(failed)[0] : undefined
  const ids = [...new Set(data.filter((m) => m.available && !m.id.endsWith("…") && splitModel(m.id)[0] !== provider).map((m) => m.id))].slice(0, 8)
  if (ids.length === 0)
    return (
      <T kind="body" tone="muted">
        {t("mobile.chat.noOtherModel")}
      </T>
    )
  return (
    <Card divided inset={space.l}>
      {ids.map((id) => (
        <Row key={id} title={modelName(id, data)} sub={providerLabel(splitModel(id)[0])} onPress={() => onPick(id)} />
      ))}
    </Card>
  )
}

export function ReplyEnding({ message: m }: { message: Message }) {
  const { agents } = useLink()
  const { last, retry } = useReply()
  const [busy, setBusy] = useState(false)
  const end = ending(m.error, agents.find((a) => a.id === m.agentId)?.budgetPeriod)
  if (!end) return null
  const again = last === m.id && (
    <Button
      compact
      variant="secondary"
      busy={busy}
      icon={<Refresh size={16} color={color.text} />}
      label={t(m.error === "reply_limit" ? "chat.continue" : "chat.retry")}
      onPress={() => {
        setBusy(true)
        void retry(m.id).finally(() => setBusy(false))
      }}
    />
  )
  if (end.tone === "warning")
    return (
      <View style={styles.stack}>
        <T kind="body" tone="warning">
          {end.text}
        </T>
        {again ? <View style={styles.start}>{again}</View> : null}
      </View>
    )
  return (
    <View style={styles.card} accessibilityRole="alert">
      <View style={styles.failed}>
        <View style={styles.failedMark}>
          <ErrorIcon size={16} color={color.danger} />
        </View>
        <View style={ui.grow}>
          <T kind="body" strong="medium">
            {t("chat.failed")}
          </T>
          <T kind="body" tone="secondary" selectable>
            {end.text}
          </T>
        </View>
      </View>
      {again ? (
        <View style={styles.ways}>
          {again}
          <OtherModel message={m} />
        </View>
      ) : null}
    </View>
  )
}

export const ReplyExtras = ({ message, children }: { message: Message; children?: ReactNode }) => (
  <>
    <TurnChanges message={message} />
    <ArtifactCards steps={message.steps} />
    <BrowserCard message={message} />
    {children}
    <ReplyEnding message={message} />
  </>
)

const styles = StyleSheet.create({
  quote: { borderRadius: radius.control, paddingHorizontal: space.s + 2, paddingVertical: space.s - 2, marginBottom: space.s },
  quoteText: { flexShrink: 1, borderLeftWidth: 2, paddingLeft: space.s + 2 },
  actions: { flexDirection: "row", marginLeft: -(size.send - 16) / 2 },
  stack: { gap: space.s },
  card: { gap: space.m, padding: space.l, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  line: { flexDirection: "row", alignItems: "center", gap: space.s },
  start: { alignSelf: "flex-start" },
  changes: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", alignContent: "center", alignSelf: "flex-start", gap: space.s, minHeight: size.cardButton, paddingLeft: space.m, paddingRight: space.xs, borderRadius: radius.card, borderWidth: 1, borderColor: color.border },
  textButton: { minHeight: 32, justifyContent: "center", paddingHorizontal: space.s, borderRadius: radius.control },
  artifacts: { gap: space.m },
  browser: { padding: 0, gap: 0, overflow: "hidden" },
  browserHead: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.touch, paddingLeft: space.m, paddingRight: space.xs, borderBottomWidth: 1, borderBottomColor: color.border },
  address: { flexDirection: "row", alignItems: "center", gap: space.s, margin: space.m, height: 32, paddingHorizontal: space.m, borderRadius: radius.round, backgroundColor: color.control },
  shrink: { flexShrink: 1 },
  failed: { flexDirection: "row", gap: space.m },
  failedMark: { height: 21, justifyContent: "center" },
  ways: { gap: space.s }
})
