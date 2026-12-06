// The Zorel menu page (spec 030 D14; Doop "Mobile · Menu do Zorel (página)"): back, the large Zorel mark, "Zorel" and the
// connection line, then "Agora" (Notificações with the one count, Tarefas, Canais, Novo canal) and "Lugares" (Início,
// Agentes, Rotinas, Navegador, Memória, Ajustes). Each row says its live state in one short line. The header folds into
// a compact pinned bar when the list scrolls up (CollapsingPage).
import { t } from "@zorel/i18n"
import { type Href, router } from "expo-router"
import type { ComponentType } from "react"
import { StyleSheet, View } from "react-native"
import { PlaceGate, useChats } from "../chats.tsx"
import { AgentGlyph, BubbleGlyph, CalendarGlyph, Chevron, ClockGlyph, CompassGlyph, FolderGlyph, GearGlyph, HomeGlyph, InboxGlyph, MemoryGlyph, Plus } from "../icons.tsx"
import { useLink } from "../link.tsx"
import { Logo } from "../logo.tsx"
import { CollapsingPage, Count } from "../nav.tsx"
import { usePending } from "../pending.tsx"
import { useTasks, useWaitingCount } from "../tasks-live.tsx"
import { m as artifactText } from "../artifacts-messages.ts"
import { useProjects, useRoutines } from "../use-load.ts"
import { color, space } from "../theme.ts"
import { Card, Row, Section } from "../ui-lists.tsx"
import { T } from "../ui-text.tsx"

type Glyph = ComponentType<{ size?: number; color?: string }>
type Item = { readonly id: string; readonly href: Href; readonly label: string; readonly line: string; readonly Glyph: Glyph; readonly count?: number }

export default function Menu() {
  return (
    <PlaceGate>
      <MenuPage />
    </PlaceGate>
  )
}

function MenuPage() {
  const { team, state, agents, statuses } = useLink()
  const { chats } = useChats()
  const pending = usePending()
  const tasks = useTasks().open
  const count = useWaitingCount()
  const { data: routines } = useRoutines()
  const { data: projects } = useProjects()

  const live = state === "live"
  const working = Object.values(statuses).filter((s) => s.state === "running").length
  const reviews = pending.memories.length
  const now: Item[] = [
    {
      id: "pending",
      href: "/pending",
      label: t("mobile.menu.pending"),
      line: count ? t("mobile.menu.line.waiting", { count: count }) : t("mobile.menu.line.nothingWaiting"),
      Glyph: InboxGlyph,
      count: count
    },
    { id: "tasks", href: "/tasks", label: t("mobile.menu.tasks"), line: tasks.length ? t("mobile.menu.line.tasks", { count: tasks.length }) : t("mobile.menu.line.noTasks"), Glyph: ClockGlyph },
    {
      id: "recent",
      href: "/recent",
      label: t("mobile.menu.recent"),
      line: working ? t("mobile.menu.line.working", { count: working }) : t("mobile.menu.line.channels", { count: chats?.length ?? 0 }),
      Glyph: BubbleGlyph
    },
    { id: "newTask", href: "/new-task", label: t("mobile.menu.newTask"), line: t("mobile.menu.line.newTask"), Glyph: Plus },
    { id: "new", href: "/recent", label: t("mobile.menu.newChannel"), line: t("mobile.menu.line.newChannel"), Glyph: Plus }
  ]
  const on = routines?.filter((r) => r.enabled).length
  const places: Item[] = [
    { id: "home", href: "/", label: t("mobile.menu.home"), line: t("mobile.menu.line.home"), Glyph: HomeGlyph },
    { id: "projects", href: "/projects", label: t("mobile.menu.projects"), line: projects === undefined ? "" : projects.length ? t("mobile.menu.line.projects", { count: projects.length }) : t("mobile.menu.line.noProjects"), Glyph: FolderGlyph },
    { id: "artifacts", href: "/artifacts", label: artifactText("title"), line: artifactText("menuLine"), Glyph: FolderGlyph },
    { id: "agents", href: "/agents", label: t("mobile.menu.agents"), line: t("mobile.menu.line.agents", { count: agents.length }), Glyph: AgentGlyph },
    { id: "agenda", href: "/agenda", label: t("mobile.menu.agenda"), line: t("mobile.menu.line.agenda"), Glyph: CalendarGlyph },
    { id: "routines", href: "/routines", label: t("mobile.menu.routines"), line: on === undefined ? "" : t("mobile.menu.line.routines", { count: on }), Glyph: ClockGlyph },
    { id: "browser", href: "/browser", label: t("mobile.menu.browser"), line: t("mobile.menu.line.browser"), Glyph: CompassGlyph },
    { id: "memory", href: "/memory", label: t("mobile.menu.memory"), line: reviews ? t("mobile.menu.line.memory", { count: reviews }) : t("mobile.menu.line.memoryNone"), Glyph: MemoryGlyph },
    { id: "settings", href: "/settings", label: t("mobile.menu.settings"), line: team.name, Glyph: GearGlyph }
  ]
  const status = live ? t("mobile.menu.connectedTo", { team: team.name }) : t("mobile.menu.reconnectingTo", { team: team.name })
  return (
    <CollapsingPage
      back={t("mobile.home.title")}
      title="Zorel"
      mark={(size) => (
        <View>
          <Logo size={size} />
          {size > 30 && count > 0 && (
            <View style={styles.markCount}>
              <Count n={count} />
            </View>
          )}
        </View>
      )}
      sub={
        <View accessible accessibilityLabel={status} style={styles.status}>
          <View style={[styles.dot, { backgroundColor: live ? color.success : color.warning }]} />
          <T kind="small" tone="muted" numberOfLines={1}>
            {status}
          </T>
        </View>
      }
    >
      <Group title={t("mobile.menu.now")} items={now} />
      <Group title={t("mobile.menu.places")} items={places} />
    </CollapsingPage>
  )
}

function Group({ title, items }: { title: string; items: ReadonlyArray<Item> }) {
  return (
    <View style={styles.group}>
      <Section title={title} />
      <Card divided>
        {items.map(({ id, href, label, line, Glyph, count }) => (
          <Row
            key={id}
            title={label}
            sub={line || undefined}
            lead={
              <View style={styles.glyph}>
                <Glyph size={18} color={color.secondary} />
              </View>
            }
            trailing={
              <>
                {count ? <Count n={count} /> : null}
                <Chevron direction="right" size={14} color={color.dim} />
              </>
            }
            onPress={() => router.push(href)}
          />
        ))}
      </Card>
    </View>
  )
}

const styles = StyleSheet.create({
  group: { gap: space.s + 2 },
  glyph: { width: 30, alignItems: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: space.s },
  dot: { width: 8, height: 8, borderRadius: 4 },
  markCount: { position: "absolute", top: -4, right: -10 }
})
