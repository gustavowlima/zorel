// Rotinas on the phone (the desktop's Rotinas, the first slice): each routine, what starts it, and whether it is on. Turning
// one on or off, and running one now, come with their own confirmations in a later slice.
import type { Routine } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { FlatList, StyleSheet, Switch, View } from "react-native"
import { ConfirmAct } from "./confirm.tsx"
import { PlaceGate } from "./chats.tsx"
import { useLink } from "./link.tsx"
import { PlaceTop } from "./nav.tsx"
import { type DayWords, type ScheduleKind, scheduleOf } from "./routine-schedule.ts"
import { listRoutines, runRoutine, setRoutineEnabled } from "./server.ts"
import { color, margin, radius, space } from "./theme.ts"
import { Button, Empty, Notice, SkeletonRows, T } from "./ui.tsx"

// The catalogue's sentence for each way a routine starts (newRoutine.summary).
const SENTENCE = {
  weekly: "newRoutine.summary.weekly",
  once: "newRoutine.summary.once",
  monthly: "newRoutine.summary.monthly",
  dayStart: "newRoutine.summary.dayStart",
  arrives: "newRoutine.summary.arrives",
  script: "newRoutine.summary.script",
  hand: "newRoutine.summary.hand"
} as const satisfies Record<ScheduleKind, string>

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
  // A switch is one decision: it asks first (the phone's lock), then changes the routine on the server.
  const [toggling, setToggling] = useState<{ routine: Routine; enabled: boolean } | undefined>(undefined)
  // Running now is the routine's own work: it starts without the lock, and says so.
  const [running, setRunning] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<{ tone: "info" | "danger"; text: string } | undefined>(undefined)
  const run = (r: Routine) => {
    if (!device || running) return
    setRunning(r.id)
    setNotice(undefined)
    runRoutine(device, r.id).then(
      () => {
        setRunning(undefined)
        setNotice({ tone: "info", text: t("mobile.routines.started", { name: r.name }) })
      },
      (e: unknown) => {
        setRunning(undefined)
        setNotice({ tone: "danger", text: t("mobile.routines.runFailed") })
        report(e)
      }
    )
  }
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
  const locale = Intl.DateTimeFormat().resolvedOptions().locale
  const words: DayWords = { everyDay: t("newRoutine.everyDayLower"), weekdays: t("newRoutine.weekdaysLower") }
  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.routines.title")} place="routines" count={routines?.length} />
      {failed ? <Notice tone="danger" text={t("mobile.routines.failed")} /> : null}
      {notice ? <Notice tone={notice.tone} text={notice.text} /> : null}
      {routines === undefined && !failed ? (
        <SkeletonRows count={3} label={t("mobile.routines.loading")} />
      ) : routines !== undefined && routines.length === 0 ? (
        <Empty title={t("mobile.routines.emptyTitle")} body={t("mobile.routines.emptyBody")} />
      ) : (
        <FlatList
          data={routines ?? []}
          keyExtractor={(r) => r.id}
          renderItem={({ item }) => {
            const schedule = scheduleOf(item, locale, words)
            const agent = agents.find((a) => a.id === item.agentId)
            return (
              <View style={styles.row}>
                <T kind="lead" strong="semibold" numberOfLines={1}>
                  {item.name}
                </T>
                <T kind="small" tone="muted">
                  {[agent?.name, t(SENTENCE[schedule.kind], schedule.vars)].filter(Boolean).join(" · ")}
                </T>
                <View style={styles.foot}>
                  <T kind="small" strong="medium" tone={item.enabled ? "accentText" : "dim"} style={styles.state}>
                    {item.enabled ? t("mobile.routines.on") : t("mobile.routines.paused")}
                  </T>
                  <Switch
                    value={item.enabled}
                    onValueChange={() => setToggling({ routine: item, enabled: !item.enabled })}
                    accessibilityLabel={t("mobile.routines.toggle", { name: item.name })}
                    trackColor={{ false: color.raised, true: color.accent }}
                    thumbColor={color.onAccent}
                  />
                </View>
                <Button label={t("mobile.routines.run")} onPress={() => run(item)} variant="secondary" compact busy={running === item.id} />
              </View>
            )
          }}
          contentContainerStyle={styles.list}
        />
      )}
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
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingTop: space.m, paddingBottom: space.xl },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.s },
  state: { flex: 1, minWidth: 0 },
  row: {
    marginHorizontal: margin.list,
    marginBottom: space.s,
    padding: margin.card,
    gap: space.xs,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border
  }
})
