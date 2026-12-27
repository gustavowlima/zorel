// A conversation's pieces (frame 06, DeskBubble and DeskMessage): the person's bubble on the right; an agent's reply
// with its face, name and time, a thin line in its hue down the side, its Markdown in text-2 and its trace chip
// ("5 etapas · 27 s ›", trace.tsx); the reply being written with a blue cursor; and the crew of the
// top (the chat's faces, overlapped, with the amber or blue dot of what they are doing).
import type { Agent, Message } from "@zorel/contracts"
import type { LiveTurn } from "@zorel/contracts/chat-state"
import { formatTime, type MessageKey, t } from "@zorel/i18n"
import type { ReactNode } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import type { Device } from "./pairing"
import { Face, type FaceState, toneOf } from "./face"
import { Markdown } from "./markdown-view"
import { PictureThumb, type ShownFile } from "./picture-thumb"
import { agentHues, color, face, radius, size, space } from "./theme"
import { T } from "./ui-text"
import { TraceChip } from "./trace"
import { chipOf, endingOf, isPicture, liveChip } from "./view"

const CURSOR = "▍" // the live reply's blue cursor (still: nothing blinks)
const LINE_W = 2

const hueOf = (agentId: string | null, agents: ReadonlyArray<Agent>) => {
  const agent = agents.find((a) => a.id === agentId)
  return agent ? toneOf(agent, agents) : agentHues[0]
}

// The person's message: a raised bubble on the right (never blue), its bottom right corner tighter.
// A picture shows as a thumbnail (opens full screen); any other file as a chip with its name.
export function Bubble({ text, files, failed = false, onRetry, author, device }: { text: string; files?: ReadonlyArray<ShownFile> | undefined; failed?: boolean; onRetry?: () => void; author?: string | undefined; device?: Device | undefined }) {
  return (
    <View style={[styles.mine, author !== undefined && styles.theirs]}>
      {author !== undefined && (
        <T kind="small" strong="medium" tone="secondary" accessibilityLabel={t("mobile.chat.author", { name: author })}>
          {author}
        </T>
      )}
      <View style={[styles.bubble, failed && styles.faded]}>
        <T kind="body" selectable>
          {text}
        </T>
      </View>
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

// DeskMessage: face 26, the name and the time; the body under it, indented, with the agent's line down the side.
function Shell({ agentId, agents, at, state = "idle", children }: { agentId: string | null; agents: ReadonlyArray<Agent>; at?: number; state?: FaceState; children: ReactNode }) {
  const agent = agents.find((a) => a.id === agentId)
  return (
    <View style={styles.reply}>
      <View style={[styles.line, { backgroundColor: hueOf(agentId, agents) }]} />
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

const ENDING: Record<NonNullable<ReturnType<typeof endingOf>>, MessageKey> = { interrupted: "chat.interrupted", cancelled: "chat.cancelled", failed: "chat.failed" }

// A reply: its text, the trace chip (its round's when it was one), what it asked the person (children) and how it ended.
export function Reply({ message: m, agents, round, children }: { message: Message; agents: ReadonlyArray<Agent>; round: ReadonlyArray<Message>; children?: ReactNode }) {
  const ending = endingOf(m)
  const chip = chipOf(round)
  return (
    <Shell agentId={m.agentId} agents={agents} at={m.at}>
      {m.text ? <Markdown text={m.text} /> : null}
      {(chip.steps > 0 || m.turnId) && <TraceChip chip={chip} turnId={m.roundOf ?? m.turnId} />}
      {children}
      {ending && (
        <T kind="small" tone={ending === "failed" ? "danger" : "muted"}>
          {t(ENDING[ending])}
        </T>
      )}
    </Shell>
  )
}

// A reply being written: the author's ring, the live chip (opens the trace as it runs), what it asks (children) and the text
// with a blue cursor.
export function LiveReply({ live, agents, children }: { live: LiveTurn; agents: ReadonlyArray<Agent>; children?: ReactNode }) {
  const waiting = live.steps.some((s) => s.status === "waiting") // on the person: nothing is being written
  return (
    <Shell agentId={live.agentId} agents={agents} state={live.paused ? "idle" : waiting ? "waiting" : "working"}>
      {live.text ? <Markdown text={live.text} live={!live.paused} /> : null}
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
  bubble: { maxWidth: "92%", paddingHorizontal: space.m + 2, paddingVertical: space.s + 2, backgroundColor: color.controlActive, borderRadius: radius.bubble, borderBottomRightRadius: radius.bubbleTail },
  faded: { opacity: 0.6 },
  files: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.s, maxWidth: "92%" },
  file: { paddingHorizontal: space.m, paddingVertical: space.xs, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  retry: { flexDirection: "row", gap: space.s, minHeight: size.touch - space.l, alignItems: "center" },
  reply: { gap: space.s },
  // The hue line starts under the face (36 from the top) and runs to the reply's end, centred on the face.
  line: { position: "absolute", left: face.m / 2 - LINE_W / 2, top: face.m + space.s + 2, bottom: 2, width: LINE_W, borderRadius: radius.round, opacity: 0.55 },
  head: { flexDirection: "row", alignItems: "center", gap: space.s },
  name: { flexShrink: 1 },
  body: { gap: space.s, paddingLeft: face.m + space.s }
})
