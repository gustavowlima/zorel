// Agenda (spec 031 US6; Doop "Mobile · Agenda"): the person's own day. A week strip picks the day; today shows "A seguir"
// (the next meeting with Entrar), "Mais tarde" and "Mais cedo". A meeting opens as a page (A9). Without a calendar
// account it says how to connect one; the routines still list.
import type { AgendaItem } from "@zorel/contracts"
import { formatDuration, formatTime, t } from "@zorel/i18n"
import { router, useFocusEffect } from "expo-router"
import { useCallback, useMemo, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import { formatDay, nextDay, onDay, rememberItem, splitDay, startOfDay, weekOf } from "../agenda"
import { PlaceGate } from "../chats"
import { useLink } from "../link"
import { PlaceTop } from "../nav"
import { openLink } from "../open-link"
import { PlaceScreen, PlaceScroll } from "../place-scroll"
import { getAgenda } from "../server"
import { color, radius, space } from "../theme"
import { Button } from "../ui-buttons"
import { Empty, Notice, SkeletonRows } from "../ui-feedback"
import { Card, Section } from "../ui-lists"
import { T } from "../ui-text"
import { useLoad } from "../use-load"

export default function AgendaScreen() {
  return (
    <PlaceGate>
      <Days />
    </PlaceGate>
  )
}

const hm = (ms: number) => formatTime(ms, ms)

function Days() {
  const today = startOfDay()
  const [day, setDay] = useState(today)
  const week = useMemo(() => weekOf(day), [day])
  const [monday, , , , , , sunday] = week
  const { data: agenda, failed, reload } = useLoad((d) => getAgenda(d, monday, nextDay(sunday)), [monday, sunday], { focus: true })
  const items = (agenda?.items ?? []).filter((item) => item.kind !== "googleTask")
  const list = onDay(items, day)
  const meetings = list.filter((i) => i.kind === "meeting").length
  const dayName = formatDay(day, { weekday: "long", day: "numeric", month: "long" })
  const account = agenda?.account
  const { live } = useLink()
  const googleCalendar = account?.tasks !== undefined
  useFocusEffect(useCallback(() => {
    const stop = live?.changes((event) => {
      if (event.list === "agenda") reload()
    })
    const timer = googleCalendar ? setInterval(reload, 60_000) : undefined
    return () => {
      stop?.()
      if (timer !== undefined) clearInterval(timer)
    }
  }, [live, reload, googleCalendar]))

  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.agenda.title")} />
      <PlaceScroll>
        <T kind="small" tone="muted">
          {t("mobile.agenda.sub", { day: dayName.charAt(0).toUpperCase() + dayName.slice(1), count: meetings })}
        </T>
        <View style={styles.week}>
          {week.map((d) => (
            <DayChip key={d} day={d} on={d === day} dot={onDay(items, d).length > 0} onPress={() => setDay(d)} />
          ))}
        </View>
        {failed ? (
          <Empty scene="offline" title={t("mobile.agenda.loadFailed")} />
        ) : agenda === undefined ? (
          <SkeletonRows count={3} label={t("common.loading")} />
        ) : (
          <>
            {account === null && <Connect />}
            {account?.error && <Notice tone="danger" text={t("mobile.agenda.failed", { error: account.error })} />}
            <DayList list={list} today={day === today} />
            {account && !account.error && (
              <T kind="small" tone="dim">
                {t("mobile.agenda.source", { connector: account.connector })}
              </T>
            )}
          </>
        )}
      </PlaceScroll>
    </PlaceScreen>
  )
}

function DayChip({ day, on, dot, onPress }: { day: number; on: boolean; dot: boolean; onPress: () => void }) {
  const name = formatDay(day, { weekday: "short" }).replace(".", "")
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={formatDay(day, { dateStyle: "full" })} accessibilityState={{ selected: on }} onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <T kind="label" tone={on ? "onPrimary" : "muted"}>
        {name}
      </T>
      <T kind="title" strong="semibold" tone={on ? "onPrimary" : "text"}>
        {new Date(day).getDate()}
      </T>
      <View style={[styles.dot, { backgroundColor: dot ? (on ? color.onPrimary : color.accentText) : "transparent" }]} />
    </Pressable>
  )
}

function Connect() {
  return (
    <Card>
      <View style={styles.connect}>
        <T kind="row" strong="semibold">
          {t("mobile.agenda.connectTitle")}
        </T>
        <T kind="small" tone="muted">
          {t("mobile.agenda.connectBody")}
        </T>
      </View>
    </Card>
  )
}

function DayList({ list, today }: { list: ReadonlyArray<AgendaItem>; today: boolean }) {
  if (list.length === 0) return <Empty scene="agenda" title={t("mobile.agenda.empty")} />
  if (!today) return <Group title={t("mobile.agenda.all")} items={list} />
  const { next, later, earlier } = splitDay(list, Date.now())
  return (
    <>
      {next && <NextCard item={next} />}
      {later.length > 0 && <Group title={t("mobile.agenda.later")} items={later} />}
      {earlier.length > 0 && <Group title={t("mobile.agenda.earlier")} items={earlier} past />}
    </>
  )
}

const open = (item: AgendaItem) => {
  rememberItem(item)
  router.push({ pathname: "/agenda/[id]", params: { id: item.id } })
}

function NextCard({ item }: { item: AgendaItem }) {
  const { link } = item
  const left = item.start - Date.now()
  const when = left > 0 ? t("mobile.agenda.in", { time: formatDuration(left) }) : t("mobile.agenda.now")
  return (
    <View style={styles.group}>
      <Section title={t("mobile.agenda.next")} count={when} />
      <Card>
        <Entry item={item} />
        {link ? (
          <View style={styles.enter}>
            <Button label={t("mobile.agenda.join")} onPress={() => void openLink(link)} />
          </View>
        ) : null}
      </Card>
    </View>
  )
}

function Group({ title, items, past = false }: { title: string; items: ReadonlyArray<AgendaItem>; past?: boolean }) {
  return (
    <View style={styles.group}>
      <Section title={title} />
      <Card divided>
        {items.map((i) => (
          <Entry key={i.id} item={i} dim={past || i.kind === "routine"} />
        ))}
      </Card>
    </View>
  )
}

// One entry: the start over the end, a bar (blue for a meeting, grey for a routine), the title and who or where.
function Entry({ item, dim = false }: { item: AgendaItem; dim?: boolean }) {
  const meeting = item.kind === "meeting"
  const sub = item.kind === "googleTask" ? item.calendarName ?? "Google Tasks" : meeting ? (item.people?.length ? item.people.map((p) => p.name ?? p.email).join(", ") : item.link ? new URL(item.link, "https://x").hostname : "") : t("mobile.agenda.routine")
  const body = (
    <View style={styles.entry}>
      <View style={styles.times}>
        <T kind="row" strong={dim ? "regular" : "semibold"} tone={dim ? "muted" : "text"}>
          {item.dateRange ? "—" : hm(item.start)}
        </T>
        {meeting && !item.dateRange && (
          <T kind="small" tone="dim">
            {hm(item.end)}
          </T>
        )}
      </View>
      <View style={[styles.bar, { backgroundColor: meeting ? color.accent : color.borderStrong }]} />
      <View style={styles.grow}>
        <T kind="row" strong={dim ? "regular" : "semibold"} tone={dim ? "muted" : "text"} numberOfLines={1}>
          {item.title}
        </T>
        {sub ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {sub}
          </T>
        ) : null}
      </View>
    </View>
  )
  if (!meeting || item.dateRange) return body
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${hm(item.start)}, ${item.title}`} onPress={() => open(item)} style={({ pressed }) => pressed && { backgroundColor: color.fillFaint }}>
      {body}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  week: { flexDirection: "row", justifyContent: "space-between" },
  chip: { flex: 1, alignItems: "center", gap: 2, paddingVertical: space.s, borderRadius: radius.control },
  chipOn: { backgroundColor: color.primary },
  dot: { width: 4, height: 4, borderRadius: 2 },
  group: { gap: space.s + 2 },
  connect: { padding: space.l, gap: space.xs },
  enter: { paddingHorizontal: space.m, paddingBottom: space.m },
  entry: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.m },
  times: { width: 48 },
  bar: { width: 2, alignSelf: "stretch", borderRadius: 1 },
  grow: { flex: 1 }
})
