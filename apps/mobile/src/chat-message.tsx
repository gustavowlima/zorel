// A conversation's pieces (frame 06, DeskBubble and DeskMessage): the person's blue bubble on the right, as on the desktop; an agent's reply
// with its face, name and time, its Markdown in a quiet bubble and its trace chip
// ("5 etapas · 27 s ›", trace.tsx); the reply being written with a blue cursor; and the crew of the
// top (the chat's faces, overlapped, with the amber or blue dot of what they are doing).
import type { Agent, Message } from "@zorel/contracts"
import type { LiveTurn } from "@zorel/contracts/chat-state"
import { readQuote, report } from "@zorel/contracts/chat-text"
import { formatTime, t } from "@zorel/i18n"
import { type ReactNode, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import type { Device } from "./pairing"
import { Face, type FaceState, toneOf } from "./face"
import { Markdown } from "./markdown-view"
import { PictureThumb, type ShownFile } from "./picture-thumb"
import { color, face, radius, size, space } from "./theme"
import { T } from "./ui-text"
import { TraceChip } from "./trace"
import { MessageActions, QuoteCard, ReplyExtras, TaskCard } from "./reply-parts"
import { chipOf, isPicture, liveChip } from "./view"

const CURSOR = "▍" // the live reply's blue cursor (still: nothing blinks)

// The person's message: a blue bubble on the right, its bottom right corner tighter. Someone else's (a shared channel) is their
// name over the text on the left, behind a thin rule.
// A picture shows as a thumbnail (opens full screen); any other file as a chip with its name.
export function Bubble({ text: sent, message, files, failed = false, onRetry, author, device }: { text: string; message?: Message | undefined; files?: ReadonlyArray<ShownFile> | undefined; failed?: boolean; onRetry?: () => void; author?: string | undefined; device?: Device | undefined }) {
  const { quote, text } = readQuote(sent)
  const [acting, setActing] = useState(false) // a tap shows Reply and Copy, which the desktop shows on hover
  const tone = author === undefined ? "onAccent" : "text"
  return (
    <View style={[styles.mine, author !== undefined && styles.theirs]}>
      {author !== undefined && (
        <T kind="small" strong="medium" tone="secondary" accessibilityLabel={t("mobile.chat.author", { name: author })}>
          {author}
        </T>
      )}
      <Pressable
        disabled={!message}
        accessibilityHint={message && t("mobile.chat.actionsHint")}
        accessibilityState={{ expanded: acting }}
        onPress={() => setActing(!acting)}
        style={[author === undefined ? styles.bubble : styles.ruled, failed && styles.faded]}
      >
        {quote ? <QuoteCard quote={quote} messageId={message?.id} tone={author === undefined ? "onAccent" : "secondary"} /> : null}
        <T kind="body" tone={tone}>
          {text}
        </T>
      </Pressable>
      {files && files.length > 0 && (
        <View style={styles.files}>
          {files.map((file, i) =>
            isPicture(file) ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: a message's files may repeat a name
              <PictureThumb key={i} file={file} device={device} />
            ) : (
              // biome-ignore lint/suspicious/noArrayIndexKey: a message's files may repeat a name
              <View key={i} style={styles.file} accessible accessibilityLabel={t("mobile.box.fileNamed", { name: file.name })}>
                <T kind="small" tone="secondary" numberOfLines={1}>
                  {file.name}
                </T>
              </View>
            )
          )}
        </View>
      )}
      {acting && message ? <MessageActions message={message} /> : null}
      {failed && onRetry && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${t("mobile.chat.notSent")}. ${t("mobile.chat.tryAgain")}`} onPress={onRetry} hitSlop={space.m} style={styles.retry}>
          <T kind="small" tone="danger">
            {t("mobile.chat.notSent")}
          </T>
          <T kind="small" strong="semibold" tone="accentText">
            {t("mobile.chat.tryAgain")}
          </T>
        </Pressable>
      )}
    </View>
  )
}

// DeskMessage: the face, the name and the time; the body under it, indented by the face.
function Shell({ agentId, agents, at, state = "idle", children }: { agentId: string | null; agents: ReadonlyArray<Agent>; at?: number; state?: FaceState; children: ReactNode }) {
  const agent = agents.find((a) => a.id === agentId)
  return (
    <View style={styles.reply}>
      <View style={styles.head}>
        <Face name={agent?.name ?? ""} tone={agent ? toneOf(agent, agents) : 0} size={face.m} state={state} />
        <T kind="body" strong="medium" numberOfLines={1} style={styles.name}>
          {agent?.name ?? t("common.assistant")}
        </T>
        {at ? (
          <T kind="small" tone="muted">
            {formatTime(at)}
          </T>
        ) : null}
      </View>
      <View style={styles.body}>{children}</View>
    </View>
  )
}

// What an agent wrote: a quiet bubble, its top left corner tighter (towards the face).
const Said = ({ children }: { children: ReactNode }) => <View style={styles.said}>{children}</View>

// A reply: its text, the trace chip (its round's when it was one), what it asked the person (children) and how it ended.
export function Reply({ message: m, agents, round, children }: { message: Message; agents: ReadonlyArray<Agent>; round: ReadonlyArray<Message>; children?: ReactNode }) {
  const chip = chipOf(round)
  const found = report(m.text) // a teammate's report on a task shows as its card, in place of the text
  return (
    <Shell agentId={m.agentId} agents={agents} at={m.at}>
      {found ? <TaskCard report={found} /> : m.text ? <Said><Markdown text={m.text} /></Said> : null}
      <ReplyExtras message={m}>{children}</ReplyExtras>
      <View style={styles.tail}>
        {(chip.steps > 0 || m.turnId) && <TraceChip chip={chip} turnId={m.roundOf ?? m.turnId} />}
        {m.text ? <MessageActions message={m} answers={found ? "" : m.text} /> : null}
      </View>
    </Shell>
  )
}

// A reply being written: the author's ring, the live chip (opens the trace as it runs), what it asks (children) and the text
// with a blue cursor.
export function LiveReply({ live, agents, children }: { live: LiveTurn; agents: ReadonlyArray<Agent>; children?: ReactNode }) {
  const waiting = live.steps.some((s) => s.status === "waiting") // on the person: nothing is being written
  return (
    <Shell agentId={live.agentId} agents={agents} state={live.paused ? "idle" : waiting ? "waiting" : "working"}>
      {live.text ? <Said><Markdown text={live.text} live={!live.paused} /></Said> : null}
      <TraceChip chip={liveChip(live.steps)} turnId={live.turnId} />
      {children}
      {live.paused ? (
        <T kind="small" tone="muted">
          {t("activity.paused")}
        </T>
      ) : waiting ? null : (
        <T kind="body" tone="accentText" accessible={false}>
          {CURSOR}
        </T>
      )}
    </Shell>
  )
}

const styles = StyleSheet.create({
  mine: { alignItems: "flex-end", gap: space.xs },
  theirs: { alignItems: "flex-start" }, // another person's message in a shared channel: on the left, named
  bubble: { maxWidth: "92%", paddingHorizontal: space.m + 2, paddingVertical: space.s + 2, backgroundColor: color.accent, borderRadius: radius.bubble, borderBottomRightRadius: radius.bubbleTail },
  ruled: { maxWidth: "92%", paddingLeft: space.m, borderLeftWidth: 2, borderLeftColor: color.borderStrong },
  said: { alignSelf: "flex-start", maxWidth: "100%", paddingHorizontal: space.m + 2, paddingVertical: space.s + 2, backgroundColor: color.surface, borderRadius: radius.bubble, borderTopLeftRadius: radius.bubbleTail },
  faded: { opacity: 0.6 },
  files: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.s, maxWidth: "92%" },
  file: { paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  retry: { flexDirection: "row", gap: space.s, minHeight: size.touch - space.l, alignItems: "center" },
  reply: { gap: space.s },
  head: { flexDirection: "row", alignItems: "center", gap: space.s },
  name: { flexShrink: 1 },
  body: { gap: space.s, paddingLeft: face.m + space.s },
  tail: { flexDirection: "row", alignItems: "center", gap: space.m }
})
