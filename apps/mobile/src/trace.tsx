import type { ColorValue } from "react-native"
// The turn trace on the phone (spec 035; Doop "Mobile · Rastreamento", "… · Detalhe", "… · Estados"): the chip under a
// reply ("5 etapas · 27 s", the whole round when it was one), the sheet it opens (totals that scroll sideways, a group
// per agent turn, rows with a thin bar on the round's one time axis, a tap pushes the row's detail), a pass's quiet
// line, and the card where agents stopped handing work on ("Continuar" sends "@a @b continuem").
import type { Agent, Trace, TraceRow, TraceRowKind, TraceTurn } from "@zorel/contracts"
import { formatCompact, formatCost, formatNumber, formatStepDuration, formatPercent, formatTime, type MessageKey, t } from "@zorel/i18n"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { Face, toneOf } from "./face"
import { BubbleGlyph, Chevron, ClockGlyph, Close, Dot, GearGlyph, PauseGlyph } from "./icons"
import { useLink } from "./link"
import { turnTrace } from "./server"
import { color, face, radius, size, space } from "./theme"
import { Button } from "./ui-buttons"
import { Empty, Sheet, SkeletonRows } from "./ui-feedback"
import { styles as ui } from "./ui-styles"
import { T, type Tone } from "./ui-text"
import { agentName, barOf, type Chip, chipLabel, modelName, rowKey, rowTitle, type Stop, whyText } from "./view"

const CHIP_H = 28
const BAR_H = 4
const ICON = 26
const LIVE_MS = 2000 // refresh while a turn of the round still runs

const CHIP_DOT: Partial<Record<Chip["state"], ColorValue>> = { live: color.success, failed: color.danger }

// TraceChip: a pill under the reply; a tap opens the trace of its turn.
export function TraceChip({ chip, turnId }: { chip: Chip; turnId: string | null }) {
  const [open, setOpen] = useState(false)
  const { label, tail, failed } = chipLabel(chip)
  const dot = CHIP_DOT[chip.state]
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[label, tail, failed].filter(Boolean).join(", ")}
        accessibilityHint={t("mobile.trace.open")}
        accessibilityState={{ busy: chip.state === "live", disabled: !turnId }}
        disabled={!turnId}
        onPress={() => setOpen(true)}
        hitSlop={(size.touch - CHIP_H) / 2}
        style={({ pressed }) => [ui.pill, styles.chip, pressed && { backgroundColor: color.fill }]}
      >
        {dot && <Dot size={6} color={dot} />}
        <T kind="small" strong="medium" tone={chip.state === "stopped" ? "muted" : "secondary"} numberOfLines={1} style={styles.shrink}>
          {label}
          {tail ? <T kind="small" tone="muted">{`  ${tail}`}</T> : null}
          {failed ? <T kind="small" tone="danger">{`  ${failed}`}</T> : null}
        </T>
        {turnId && <Chevron direction="right" size={space.s + 2} color={color.muted} />}
      </Pressable>
      {turnId && open && <TraceSheet turnId={turnId} onClose={() => setOpen(false)} />}
    </>
  )
}

// "{Nome} não tinha nada a acrescentar": a pass, with no bubble and no chip.
export function PassLine({ agentId, agents }: { agentId: string | null; agents: ReadonlyArray<Agent> }) {
  const agent = agents.find((a) => a.id === agentId)
  return (
    <View style={styles.pass}>
      <Face name={agent?.name ?? ""} tone={agent ? toneOf(agent, agents) : 0} size={face.s} />
      <T kind="small" tone="muted" style={ui.grow}>
        {t("mobile.trace.passed", { name: agentName(agents, agentId) })}
      </T>
    </View>
  )
}

type Load = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; trace: Trace }
const running = (trace: Trace) => trace.turns.some((x) => x.state === "running" || x.state === "queued")

function TraceSheet({ turnId, onClose }: { turnId: string; onClose: () => void }) {
  const { device, agents, report } = useLink()
  const [load, setLoad] = useState<Load>({ kind: "loading" })
  const [picked, setPicked] = useState<string | undefined>(undefined)
  const read = useCallback(() => {
    if (!device) return
    turnTrace(device, turnId).then(
      (trace) => setLoad({ kind: "ready", trace }),
      (e: unknown) => {
        report(e)
        setLoad((l) => (l.kind === "ready" ? l : { kind: "failed" })) // a failed refresh keeps what was shown
      }
    )
  }, [device, turnId, report])
  useEffect(read, [read])
  const live = load.kind === "ready" && running(load.trace)
  useEffect(() => {
    if (!live) return
    const timer = setInterval(read, LIVE_MS)
    return () => clearInterval(timer)
  }, [live, read])

  const view = load.kind === "ready" ? load.trace : undefined
  const row = view?.turns.flatMap((turn) => turn.rows.map((r, i) => ({ r, turn, key: rowKey(turn, i) }))).find((x) => x.key === picked)
  return (
    <Sheet open onClose={onClose} title={t("mobile.trace.title")} closeLabel={t("mobile.trace.close")} leading={{ label: t("common.close"), onPress: onClose }}>
      {load.kind === "loading" ? (
        <SkeletonRows count={3} label={t("mobile.trace.loading")} />
      ) : load.kind === "failed" || !view ? (
        <Empty scene="offline" title={t("mobile.trace.failed")} body={t("mobile.trace.failedHint")}>
          <Button
            compact
            variant="secondary"
            label={t("common.retry")}
            onPress={() => {
              setLoad({ kind: "loading" })
              read()
            }}
          />
        </Empty>
      ) : row ? (
        <RowDetail row={row.r} turn={row.turn} agents={agents} onBack={() => setPicked(undefined)} />
      ) : (
        <ScrollView style={styles.body} contentContainerStyle={styles.list}>
          <T kind="small" tone="muted">
            {view.turns.length > 1 ? t("mobile.trace.subtitle", { count: view.turns.length, time: formatTime(view.from) }) : formatTime(view.from)}
          </T>
          <Totals trace={view} />
          {view.turns.map((turn) => (
            <Group key={turn.id} turn={turn} at={view.at} agents={agents}>
              {turn.rows.map((r, i) => (
                <Row key={rowKey(turn, i)} row={r} title={rowTitle(r, turn)} bar={barOf(r, view.from, view.to)} onPress={() => setPicked(rowKey(turn, i))} />
              ))}
            </Group>
          ))}
        </ScrollView>
      )}
    </Sheet>
  )
}

function Totals({ trace }: { trace: Trace }) {
  const stats: Array<{ key: string; label: MessageKey; value: string; tone?: Tone }> = [
    { key: "d", label: "mobile.trace.duration", value: formatStepDuration(trace.durationMs) },
    { key: "c", label: "mobile.trace.cost", value: formatCost(trace.cost) },
    { key: "t", label: "mobile.trace.tokens", value: formatCompact(trace.inputTokens + trace.outputTokens) },
    { key: "e", label: "mobile.trace.errors", value: formatNumber(trace.errors), tone: trace.errors > 0 ? "danger" : "text" },
    { key: "m", label: "mobile.trace.calls", value: formatNumber(trace.modelCalls + trace.toolCalls) }
  ]
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.totals}>
      {stats.map((s) => (
        <View key={s.key} style={styles.stat} accessible accessibilityLabel={`${t(s.label)}: ${s.value}`}>
          <T kind="small" tone="muted">
            {t(s.label)}
          </T>
          <T kind="title" strong="semibold" tone={s.tone ?? "text"}>
            {s.value}
          </T>
        </View>
      ))}
    </ScrollView>
  )
}

function Group({ turn, at, agents, children }: { turn: TraceTurn; at: number; agents: ReadonlyArray<Agent>; children: ReactNode }) {
  const agent = agents.find((a) => a.id === turn.agentId)
  return (
    <View style={styles.group}>
      <View style={styles.groupHead}>
        <Face name={agent?.name ?? ""} tone={agent ? toneOf(agent, agents) : 0} size={face.s} state={turn.state === "running" ? "working" : "idle"} />
        <View style={ui.grow}>
          <T kind="row" strong="semibold" numberOfLines={1}>
            {agentName(agents, turn.agentId)}
          </T>
          <T kind="small" tone="muted" numberOfLines={2}>
            {turn.goesOn ? t("mobile.trace.whyGoesOn") : whyText(turn.why, agents)}
          </T>
        </View>
        <T kind="small" tone="muted">
          {formatStepDuration((turn.endedAt ?? at) - (turn.startedAt ?? at))}
        </T>
      </View>
      {children}
    </View>
  )
}

// Each kind's mark and colours: never an AI glyph for a model call (a speech bubble).
const KIND: Record<TraceRowKind, { icon: () => ReactNode; bar: ColorValue; tile: ColorValue }> = {
  model: { icon: () => <BubbleGlyph size={14} />, bar: color.dim, tile: color.fillFaint },
  estimated: { icon: () => <BubbleGlyph size={14} />, bar: color.dim, tile: color.fillFaint },
  tool: { icon: () => <GearGlyph size={14} />, bar: color.dim, tile: color.fillFaint },
  wait: { icon: () => <ClockGlyph size={14} color={color.warning} />, bar: color.warning, tile: color.warningSoft },
  failed: { icon: () => <Close size={12} color={color.danger} />, bar: color.danger, tile: color.dangerSoft },
  switch: { icon: () => <T kind="small" tone="muted">{"⇄"}</T>, bar: color.dim, tile: color.fillFaint },
  pass: { icon: () => <T kind="small" tone="muted">{"–"}</T>, bar: color.dim, tile: color.fillFaint }
}

function rowTime(row: TraceRow): { text: string; tone: Tone } {
  const time = formatStepDuration(row.endedAt - row.startedAt)
  if (row.kind === "failed") return { text: t("mobile.trace.failedRow", { time }), tone: "danger" }
  if (row.slowest) return { text: t("mobile.trace.slowest", { time }), tone: "warning" }
  return { text: row.kind === "estimated" ? `~${time}` : time, tone: "muted" }
}

// MTraceRow: icon, title up to two lines, time on the right; the bar always under it, placed on the round's axis.
function Row({ row, title, bar, onPress }: { row: TraceRow; title: string; bar: { left: number; width: number }; onPress: () => void }) {
  const kind = KIND[row.kind]
  const time = rowTime(row)
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${time.text}`} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.fillFaint }]}>
      <View style={[styles.icon, { backgroundColor: kind.tile }]}>{kind.icon()}</View>
      <View style={[ui.grow, styles.rowBody]}>
        <View style={styles.rowHead}>
          <T kind="body" tone="secondary" numberOfLines={2} style={ui.grow}>
            {title}
          </T>
          <T kind="small" tone={time.tone}>
            {time.text}
          </T>
        </View>
        <View style={styles.track}>
          <View style={[styles.bar, { left: `${bar.left * 100}%`, width: `${bar.width * 100}%`, backgroundColor: kind.bar }, row.kind === "estimated" && styles.dashed]} />
        </View>
      </View>
    </Pressable>
  )
}

// The pushed detail of one row: what it took, its tokens and cost (a model call), why this agent, a model switch.
function RowDetail({ row, turn, agents, onBack }: { row: TraceRow; turn: TraceTurn; agents: ReadonlyArray<Agent>; onBack: () => void }) {
  const call = row.call?.data
  const step = turn.steps.find((s) => s.id === row.stepId)
  const time = rowTime(row)
  const facts: Array<[string, string, Tone?]> = [[t("mobile.trace.duration"), time.text, time.tone === "muted" ? "text" : time.tone]]
  if (call) {
    if (call.firstTokenAt) facts.push([t("mobile.trace.firstToken"), formatStepDuration(call.firstTokenAt - call.startedAt)])
    facts.push([t("mobile.trace.input"), formatNumber(call.inputTokens)])
    if (call.inputTokens > 0) facts.push([t("mobile.trace.cached"), `${formatNumber(call.cachedTokens)} · ${formatPercent(call.cachedTokens / call.inputTokens)}`])
    facts.push([t("mobile.trace.output"), formatNumber(call.outputTokens)])
    if (call.cost !== null) facts.push([t("mobile.trace.cost"), formatCost(call.cost)])
  }
  const sw = row.switch
  const agent = agents.find((a) => a.id === turn.agentId)
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.list}>
      <Pressable accessibilityRole="button" accessibilityLabel={t("mobile.trace.title")} onPress={onBack} hitSlop={space.m} style={styles.back}>
        <Chevron size={space.m} color={color.secondary} />
        <T kind="body" tone="secondary">
          {t("mobile.trace.title")}
        </T>
      </Pressable>
      <View style={styles.pass}>
        <Face name={agent?.name ?? ""} tone={agent ? toneOf(agent, agents) : 0} size={face.s} />
        <T kind="small" tone="muted" style={ui.grow}>
          {[agentName(agents, turn.agentId), row.call ? t("mobile.trace.callOf", { n: row.call.seq, of: row.call.of }) : undefined].filter(Boolean).join(" · ")}
        </T>
      </View>
      <View style={ui.field}>
        <T kind="title" strong="semibold" accessibilityRole="header">
          {rowTitle(row, turn)}
        </T>
        {call && (
          <T kind="small" tone="muted">
            {modelName(call.model)}
          </T>
        )}
      </View>
      <View>
        {facts.map(([label, value, tone]) => (
          <View key={label} style={styles.fact}>
            <T kind="body" tone="muted" style={ui.grow}>
              {label}
            </T>
            <T kind="body" tone={tone ?? "text"}>
              {value}
            </T>
          </View>
        ))}
      </View>
      {step?.detail ? <Note label={t("mobile.trace.command")} text={step.detail} /> : null}
      {step?.output ? <Note label={t("mobile.trace.result")} text={step.output} /> : null}
      <Note label={t("mobile.trace.why")} text={turn.goesOn ? t("mobile.trace.whyGoesOn") : whyText(turn.why, agents)} />
      {sw && <Note label={t("mobile.trace.switch")} text={t("failover.switched", { from: modelName(sw.fromModel), why: t(`failover.why.${sw.reason}` as MessageKey, { time: sw.until ? formatTime(sw.until) : "" }), to: modelName(sw.toModel) })} />}
    </ScrollView>
  )
}

function Note({ label, text }: { label: string; text: string }) {
  return (
    <View style={styles.note}>
      <T kind="small" tone="muted">
        {label}
      </T>
      <T kind="body" selectable numberOfLines={8}>
        {text}
      </T>
    </View>
  )
}

// ContinueCard: why the chain stopped, who waits, and "Continuar" (same size while sending; an inline error to retry).
// Done once a person's message follows ("Você continuou · 10:32"); nobody waiting: the text only.
export function ContinueCard({ stop, onContinue }: { stop: Stop; onContinue: (text: string) => Promise<boolean> }) {
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle")
  const go = (text: string) => {
    setState("sending")
    onContinue(text).then((ok) => setState(ok ? "idle" : "failed"))
  }
  const sub = stop.continuedAt ? t("mobile.trace.continued", { time: formatTime(stop.continuedAt) }) : stop.waiting.length ? t("mobile.trace.waitingOn", { names: stop.waiting.join(", ") }) : t("mobile.trace.nobody")
  return (
    <View style={styles.card}>
      <View style={styles.cardIcon}>
        <PauseGlyph />
      </View>
      <View style={[ui.grow, styles.cardText]}>
        <T kind="body">{stop.text}</T>
        <T kind="small" tone="muted">
          {sub}
        </T>
        {state === "failed" && (
          <T kind="small" tone="danger" accessibilityLiveRegion="polite">
            {t("mobile.trace.sendFailed")}
          </T>
        )}
      </View>
      {stop.send && !stop.continuedAt && (
        <Button compact variant="secondary" label={state === "failed" ? t("common.retry") : t("chat.continue")} busy={state === "sending"} onPress={() => stop.send && go(stop.send)} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  chip: { alignSelf: "flex-start", maxWidth: "100%", marginTop: space.xs },
  shrink: { flexShrink: 1 },
  pass: { flexDirection: "row", alignItems: "center", gap: space.s },
  body: { maxHeight: 560 },
  list: { gap: space.l, paddingBottom: space.l },
  totals: { gap: space.s },
  stat: { minWidth: 96, gap: 2, paddingHorizontal: space.m, paddingVertical: space.s + 2, borderRadius: radius.control, backgroundColor: color.surface },
  group: { gap: space.xs, paddingTop: space.m, borderTopWidth: 1, borderTopColor: color.border },
  groupHead: { flexDirection: "row", alignItems: "center", gap: space.s, paddingBottom: space.xs },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.m, paddingVertical: space.s, borderRadius: radius.control },
  icon: { width: ICON, height: ICON, borderRadius: space.s, alignItems: "center", justifyContent: "center" },
  rowBody: { gap: space.s },
  rowHead: { flexDirection: "row", alignItems: "flex-start", gap: space.s },
  track: { height: BAR_H, borderRadius: BAR_H / 2, backgroundColor: color.fillFaint, overflow: "hidden" },
  bar: { position: "absolute", top: 0, bottom: 0, borderRadius: BAR_H / 2 },
  dashed: { backgroundColor: "transparent", borderWidth: 1, borderStyle: "dashed", borderColor: color.dim },
  back: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.touch - space.m },
  fact: { flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: space.m, borderBottomWidth: 1, borderBottomColor: color.border },
  note: { gap: space.xs },
  card: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.l, borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface },
  cardIcon: { width: ICON, height: ICON, borderRadius: ICON / 2, alignItems: "center", justifyContent: "center", backgroundColor: color.fillFaint },
  cardText: { gap: space.xs }
})
