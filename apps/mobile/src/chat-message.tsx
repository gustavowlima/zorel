// A conversation's pieces (frame 06, DeskBubble and DeskMessage): the person's bubble on the right; an agent's reply
// with its face, name and time, a thin line in its hue down the side, its Markdown in text-2 and its work folded into
// one line ("› 3 steps · 9s") that opens the list; the reply being written with a blue cursor; and the crew of the
// top (the chat's faces, overlapped, with the amber or blue dot of what they are doing).
import type { Agent, Message } from "@zorel/contracts"
import type { LiveTurn } from "@zorel/contracts/chat-state"
import type { WorkStep } from "@zorel/contracts/events"
import { formatDuration, formatTime, type MessageKey, t } from "@zorel/i18n"
import { type ReactNode, useState } from "react"
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native"
import { Face, type FaceState, toneOf } from "./face.tsx"
import { Chevron, Dot } from "./icons.tsx"
import { Markdown } from "./markdown.tsx"
import { useReducedMotion } from "./motion.ts"
import { agentHues, color, face, radius, size, space } from "./theme.ts"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"
import { endingOf, liveLine, savedLine, savedTitle } from "./view.ts"

const CURSOR = "▍" // the live reply's blue cursor (still: nothing blinks)
const FOLD_H = 28
const LINE_W = 2

const hueOf = (agentId: string | null, agents: ReadonlyArray<Agent>) => {
  const agent = agents.find((a) => a.id === agentId)
  return agentHues[(agent ? toneOf(agent, agents) : 0) % agentHues.length]
}

// The person's message: a raised bubble on the right (never blue), its bottom right corner tighter.
export function Bubble({ text, files, failed = false, onRetry }: { text: string; files?: ReadonlyArray<string> | undefined; failed?: boolean; onRetry?: () => void }) {
  return (
    <View style={styles.mine}>
      <View style={[styles.bubble, failed && styles.faded]}>
        <T kind="body" selectable>
          {text}
        </T>
      </View>
      {files && files.length > 0 && (
        <View style={styles.files}>
          {files.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a message's files may repeat a name
            <View key={i} style={styles.file} accessible accessibilityLabel={t("mobile.box.fileNamed", { name })}>
              <T kind="small" tone="secondary" numberOfLines={1}>
                {name}
              </T>
            </View>
          ))}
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
function Shell({ agentId, agents, at, working = false, children }: { agentId: string | null; agents: ReadonlyArray<Agent>; at?: number; working?: boolean; children: ReactNode }) {
  const agent = agents.find((a) => a.id === agentId)
  return (
    <View style={styles.reply}>
      <View style={[styles.line, { backgroundColor: hueOf(agentId, agents) }]} />
      <View style={styles.head}>
        <Face tone={agent ? toneOf(agent, agents) : 0} size={face.m} state={working ? "working" : "idle"} />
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

export function Reply({ message: m, agents }: { message: Message; agents: ReadonlyArray<Agent> }) {
  const line = savedLine(m)
  const ending = endingOf(m)
  return (
    <Shell agentId={m.agentId} agents={agents} at={m.at}>
      {m.text ? <Markdown text={m.text} /> : null}
      {line && (
        <Fold
          label={t("mobile.chat.steps", { count: line.count })}
          tail={m.durationMs ? formatDuration(m.durationMs) : undefined}
          failed={line.kind === "done" && line.failed > 0 ? t("activity.errors", { count: line.failed }) : undefined}
          rows={savedRows(m)}
        />
      )}
      {ending && (
        <T kind="small" tone={ending === "failed" ? "danger" : "muted"}>
          {t(ENDING[ending])}
        </T>
      )}
    </Shell>
  )
}

// A reply being written: the author's ring, the step under way and the text with a blue cursor.
export function LiveReply({ live, agents }: { live: LiveTurn; agents: ReadonlyArray<Agent> }) {
  const line = liveLine(live.steps)
  return (
    <Shell agentId={live.agentId} agents={agents} working>
      {live.text ? <Markdown text={live.text} live /> : null}
      {line?.kind === "working" && <Fold label={line.title} tail={t("mobile.chat.steps", { count: line.count })} working rows={liveRows(live.steps)} />}
      <T kind="body" tone="accentText" accessible={false}>
        {CURSOR}
      </T>
    </Shell>
  )
}

type StepRow = { key: string; title: string; status: string }
const liveRows = (steps: ReadonlyArray<WorkStep>): StepRow[] => steps.map((s) => ({ key: s.id, title: s.title || s.detail, status: s.status }))
const savedRows = (m: Pick<Message, "steps">): StepRow[] =>
  m.steps.flatMap((s, i) => (s.tool === "thought" || s.tool === "reply" ? [] : [{ key: String(i), title: savedTitle(s), status: s.status }]))
const ROW_DOT: Record<string, string> = { error: color.danger, running: color.accentText, waiting: color.accentText }

// The work folded into one line: a chevron, what it adds up to and a muted tail; a tap opens the steps.
function Fold({ label, tail, failed, working = false, rows }: { label: string; tail?: string | undefined; failed?: string | undefined; working?: boolean; rows: ReadonlyArray<StepRow> }) {
  const [open, setOpen] = useState(false)
  const reduced = useReducedMotion()
  return (
    <View style={styles.foldWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, tail, failed].filter(Boolean).join(", ")}
        accessibilityHint={open ? t("mobile.chat.closeSteps") : t("mobile.chat.openSteps")}
        accessibilityState={{ expanded: open, busy: working }}
        onPress={() => setOpen(!open)}
        hitSlop={(size.touch - FOLD_H) / 2}
        style={({ pressed }) => [styles.fold, pressed && { backgroundColor: color.fillFaint }]}
      >
        {working ? reduced ? <Dot size={space.s} color={color.accentText} /> : <ActivityIndicator size="small" color={color.accentText} /> : <Chevron direction={open ? "down" : "right"} size={space.m} color={color.secondary} />}
        <T kind="small" strong="medium" tone={working ? "accentText" : "secondary"} numberOfLines={1} style={styles.shrink}>
          {label}
          {tail ? <T kind="small" tone="muted">{` · ${tail}`}</T> : null}
          {failed ? <T kind="small" tone="danger">{` · ${failed}`}</T> : null}
        </T>
      </Pressable>
      {open && (
        <View style={styles.steps}>
          {rows.map((r) => (
            <View key={r.key} style={styles.step} accessible accessibilityLabel={`${r.title}${r.status === "error" ? `, ${t("activity.failedStep")}` : ""}`}>
              <Dot size={6} color={ROW_DOT[r.status] ?? color.dim} />
              <T kind="small" tone={r.status === "error" ? "danger" : "muted"} numberOfLines={2} style={ui.grow}>
                {r.title}
              </T>
            </View>
          ))}
        </View>
      )}
    </View>
  )
}

// The top's crew: the chat's faces overlapped, with an amber dot when someone waits on the person and a blue one while
// someone works. The screen reader hears who and what.
const CREW_DOT: Record<Exclude<FaceState, "done">, string | undefined> = { idle: undefined, working: color.accent, waiting: color.warning }
const CREW_MAX = 3
export function Crew({ members, agents, state }: { members: ReadonlyArray<Agent>; agents: ReadonlyArray<Agent>; state: "idle" | "working" | "waiting" }) {
  if (!members.length) return null
  const dot = CREW_DOT[state]
  const word = state === "idle" ? "" : `, ${t(state === "waiting" ? "mobile.chat.waitingYou" : "activity.working")}`
  return (
    <View style={styles.crew} accessible accessibilityLabel={`${members.map((a) => a.name).join(", ")}${word}`}>
      {members.slice(0, CREW_MAX).map((a, i) => (
        <View key={a.id} style={[styles.crewFace, i > 0 && styles.crewOverlap]}>
          <Face tone={toneOf(a, agents)} size={face.m} />
        </View>
      ))}
      {dot && <View style={[styles.crewDot, { backgroundColor: dot }]} />}
    </View>
  )
}

const RING = 1.5
const DOT = 9
const styles = StyleSheet.create({
  mine: { alignItems: "flex-end", gap: space.xs },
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
  body: { gap: space.s, paddingLeft: face.m + space.s },
  shrink: { flexShrink: 1 },
  foldWrap: { gap: space.s, alignItems: "flex-start", marginTop: space.xs },
  fold: { flexDirection: "row", alignItems: "center", gap: 6, height: FOLD_H, maxWidth: "100%", paddingLeft: space.s, paddingRight: space.s + 2, marginLeft: -space.s, borderRadius: radius.round },
  steps: { gap: space.xs, paddingLeft: space.m, paddingVertical: space.xs, borderLeftWidth: 1, borderLeftColor: color.borderStrong, marginLeft: space.xs },
  step: { flexDirection: "row", alignItems: "center", gap: space.s },
  crew: { flexDirection: "row", alignItems: "center", height: size.touch, paddingHorizontal: 6 },
  crewFace: { borderRadius: radius.round, borderWidth: RING, borderColor: color.canvas },
  crewOverlap: { marginLeft: -space.s },
  crewDot: { position: "absolute", left: face.m - space.xs, top: space.s, width: DOT, height: DOT, borderRadius: DOT / 2, borderWidth: 2, borderColor: color.canvas }
})
