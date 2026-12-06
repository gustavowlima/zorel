// Rotinas on the phone (frame 11): Hoje, Semana or Todas, the routines in the morning, the afternoon and the ones that
// wait for something to happen, each a RoutineRow (time lane, the agent's face, the name over "agent · when · last
// result", its switch). The switch is a decision: it asks the phone's lock first. A row opens a sheet with what starts it
// and Run now, which is work and needs no lock.
import type { Routine } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { View } from "react-native"
import { PlaceGate } from "./chats.tsx"
import { ConfirmAct } from "./confirm.tsx"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { PlaceTop } from "./nav.tsx"
import { PlaceScreen, PlaceScroll } from "./place-scroll.tsx"
import { type DayWords, inRange, type Part, partOf, type Schedule, type ScheduleKind, scheduleOf } from "./routine-schedule.ts"
import { listRoutines, runRoutine, setRoutineEnabled } from "./server.ts"
import { face, space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Segments, Switch } from "./ui-controls.tsx"
import { Empty, Notice, Sheet, SkeletonRows } from "./ui-feedback.tsx"
import { Card, Row, Section } from "./ui-lists.tsx"
import { styles as ui } from "./ui-styles.ts"
import { T } from "./ui-text.tsx"

type Range = "today" | "week" | "all"
const DAY = 86_400_000
// The time lane (09:00) and the text column after it: padding, lane, face and the two gaps.
const LANE = space.xxl + space.l
const INSET = space.l + LANE + space.m + face.s + space.m

// The catalogue's sentence for each way a routine starts (newRoutine.summary), in the sheet.
const SENTENCE = {
  weekly: "newRoutine.summary.weekly",
  once: "newRoutine.summary.once",
  monthly: "newRoutine.summary.monthly",
  dayStart: "newRoutine.summary.dayStart",
  arrives: "newRoutine.summary.arrives",
  script: "newRoutine.summary.script",
  hand: "newRoutine.summary.hand"
} as const satisfies Record<ScheduleKind, string>
// The row's short words for when it runs; a weekly one says its days.
const WHEN = {
  once: "mobile.routines.when.once",
  monthly: "mobile.routines.when.monthly",
  dayStart: "mobile.routines.when.dayStart",
  arrives: "mobile.routines.when.arrives",
  script: "mobile.routines.when.script",
  hand: "mobile.routines.when.hand"
} as const satisfies Record<Exclude<ScheduleKind, "weekly">, string>
const PARTS = [
  { id: "morning", title: "mobile.routines.morning" },
  { id: "afternoon", title: "mobile.routines.afternoon" },
  { id: "event", title: "mobile.routines.event" }
] as const satisfies ReadonlyArray<{ id: Part; title: string }>

// The range of a tab: today, or the week around it; Todas has none.
function bounds(range: Range, now = new Date()): readonly [number, number] | undefined {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (range === "today") return [start, start + DAY]
  if (range === "week") return [start - 6 * DAY, start + 7 * DAY]
  return undefined
}

const whenText = (s: Schedule) => (s.kind === "weekly" ? s.vars?.days : t(WHEN[s.kind], s.vars))

// The last result: off, failed (when), or when it last ran.
function lastText(r: Routine): string | undefined {
  if (!r.enabled) return t("mobile.routines.off")
  if (!r.lastRunAt) return undefined
  return r.lastStatus === "failed" ? t("mobile.routines.failedAt", { age: formatAge(r.lastRunAt) }) : formatAge(r.lastRunAt)
}

export default function RoutinesScreen() {
  return (
    <PlaceGate>
      <RoutineList />
    </PlaceGate>
  )
}

function RoutineList() {
  const { device, agents, report } = useLink()
  const [routines, setRoutines] = useState<ReadonlyArray<Routine> | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [range, setRange] = useState<Range>("today")
  const [toggling, setToggling] = useState<{ routine: Routine; enabled: boolean } | undefined>(undefined)
  const [opened, setOpened] = useState<Routine | undefined>(undefined)
  const [running, setRunning] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<{ tone: "info" | "danger"; text: string } | undefined>(undefined)
  const reload = useCallback(() => {
    if (!device) return
    listRoutines(device).then(
      (list) => {
        setRoutines(list)
        setFailed(false)
      },
      (e: unknown) => {
        report(e)
        setFailed(true)
      }
    )
  }, [device, report])
  useFocusEffect(useCallback(() => reload(), [reload]))
  const run = (r: Routine) => {
    if (!device || running) return
    setRunning(r.id)
    setNotice(undefined)
    runRoutine(device, r.id).then(
      () => {
        setRunning(undefined)
        setOpened(undefined)
        setNotice({ tone: "info", text: t("mobile.routines.started", { name: r.name }) })
      },
      (e: unknown) => {
        setRunning(undefined)
        setOpened(undefined)
        setNotice({ tone: "danger", text: t("mobile.routines.runFailed") })
        report(e)
      }
    )
  }
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const words: DayWords = { everyDay: t("newRoutine.everyDayLower"), weekdays: t("newRoutine.weekdaysLower") }
  const span = bounds(range)
  const shown = (routines ?? [])
    .map((r) => ({ r, s: scheduleOf(r, locale, words) }))
    .filter(({ r, s }) => !span || inRange(r, s, span[0], span[1]))
    .sort((a, b) => (a.s.vars?.time ?? "").localeCompare(b.s.vars?.time ?? ""))
  const opening = opened ? scheduleOf(opened, locale, words) : undefined
  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.routines.title")} />
      {failed ? <Notice tone="danger" text={t("mobile.routines.failed")} /> : null}
      {notice ? <Notice tone={notice.tone} text={notice.text} /> : null}
      {routines === undefined && !failed ? (
        <SkeletonRows count={3} label={t("mobile.routines.loading")} />
      ) : routines !== undefined && routines.length === 0 ? (
        <Empty title={t("mobile.routines.emptyTitle")} body={t("mobile.routines.emptyBody")} />
      ) : (
        <PlaceScroll>
          <Segments
            items={[
              { id: "today", label: t("mobile.routines.today") },
              { id: "week", label: t("mobile.routines.week") },
              { id: "all", label: t("mobile.routines.all") }
            ]}
            value={range}
            onChange={setRange}
          />
          {shown.length === 0 ? (
            <T kind="body" tone="muted" style={ui.center}>
              {t("mobile.routines.emptyRange")}
            </T>
          ) : null}
          {PARTS.map(({ id, title }) => {
            const rows = shown.filter(({ s }) => partOf(s) === id)
            if (rows.length === 0) return null
            return (
              <View key={id} style={{ gap: space.m }}>
                <Section title={t(title)} count={rows.length} />
                <Card divided inset={INSET}>
                  {rows.map(({ r, s }) => {
                    const agent = agents.find((a) => a.id === r.agentId)
                    return (
                      <RoutineRow
                        key={r.id}
                        routine={r}
                        time={s.vars?.time}
                        tone={agent ? toneOf(agent, agents) : 0}
                        agentName={agent?.name ?? ""}
                        line={[agent?.name, whenText(s), lastText(r)].filter(Boolean).join(" · ")}
                        onOpen={() => setOpened(r)}
                        onToggle={() => setToggling({ routine: r, enabled: !r.enabled })}
                      />
                    )
                  })}
                </Card>
              </View>
            )
          })}
        </PlaceScroll>
      )}
      <Sheet open={opened !== undefined} onClose={() => setOpened(undefined)} title={opened?.name ?? ""} closeLabel={t("mobile.routines.close")}>
        {opening ? (
          <T kind="body" tone="muted">
            {t(SENTENCE[opening.kind], opening.vars)}
          </T>
        ) : null}
        {opened ? <Button label={t("mobile.routines.run")} onPress={() => run(opened)} busy={running === opened.id} /> : null}
        <Button label={t("mobile.routines.close")} onPress={() => setOpened(undefined)} variant="ghost" />
      </Sheet>
      <ConfirmAct
        open={toggling !== undefined}
        title={toggling ? t(toggling.enabled ? "mobile.routines.onTitle" : "mobile.routines.offTitle", { name: toggling.routine.name }) : ""}
        consequence={t(toggling?.enabled ? "mobile.routines.onBody" : "mobile.routines.offBody")}
        verb={t(toggling?.enabled ? "mobile.routines.onVerb" : "mobile.routines.offVerb")}
        onConfirm={async (c) => {
          const x = toggling
          if (!x || !device) return
          await setRoutineEnabled(device, x.routine.id, x.enabled, c)
          setRoutines((list) => list?.map((r) => (r.id === x.routine.id ? { ...r, enabled: x.enabled } : r)))
        }}
        onClose={() => setToggling(undefined)}
      />
    </PlaceScreen>
  )
}

// RoutineRow (canvas c4545ld46y): the time lane, the agent's face (faded when off), the name over its line, the switch.
function RoutineRow({ routine: r, time, tone, agentName, line, onOpen, onToggle }: { routine: Routine; time: string | undefined; tone: number; agentName: string; line: string; onOpen: () => void; onToggle: () => void }) {
  return (
    <Row
      title={r.name}
      sub={line}
      lead={
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
          <T kind="section" strong="medium" tone={r.enabled ? "secondary" : "muted"} style={{ width: LANE, fontVariant: ["tabular-nums"] }}>
            {time ?? ""}
          </T>
          <View style={{ opacity: r.enabled ? 1 : 0.5 }}>
            <Face name={agentName} tone={tone} size={face.s} />
          </View>
        </View>
      }
      trailing={<Switch value={r.enabled} onValueChange={onToggle} label={t("mobile.routines.toggle", { name: r.name })} />}
      onPress={onOpen}
    />
  )
}
