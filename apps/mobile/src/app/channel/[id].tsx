// A channel's options page (spec 030 D14; Doop "Mobile · Canal · Opções do canal"): the large # mark, the channel's name
// and its kind, then "Neste canal": Tarefas, Navegador, Membros, Alterações, Arquivos, Terminal. Only screens this
// version has are links; Membros shows its state only, and Alterações / Arquivos need the project's folder. The header
// folds into a compact bar on scroll (CollapsingPage).
import type { Project } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { type Href, router, useLocalSearchParams } from "expo-router"
import { useEffect, useState } from "react"
import { StyleSheet, View } from "react-native"
import { PlaceGate, useChats } from "../../chats.tsx"
import { Chevron } from "../../icons.tsx"
import { useLink } from "../../link.tsx"
import { CollapsingPage } from "../../nav.tsx"
import { useTasks } from "../../tasks-live.tsx"
import { useDevTools } from "../../prefs.ts"
import { listProjects } from "../../server.ts"
import { color, radius, space } from "../../theme.ts"
import { Card, Row, Section } from "../../ui-lists.tsx"
import { T } from "../../ui-text.tsx"
import { memberNames, membersOf, names } from "../../view.ts"

type Item = { readonly id: string; readonly title: string; readonly line?: string | undefined; readonly href?: Href | undefined }

export default function ChannelOptions() {
  return (
    <PlaceGate>
      <Options />
    </PlaceGate>
  )
}

// The channel's mark: a # in a rounded square, sized like the Zorel mark it stands beside.
function Hash({ size }: { size: number }) {
  return (
    <View style={[styles.hash, { width: size, height: size, borderRadius: size > 30 ? radius.control + 4 : radius.control / 2 }]}>
      <T kind={size > 30 ? "display" : "section"} strong="bold" tone="secondary">
        #
      </T>
    </View>
  )
}

function Options() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { device, agents, team } = useLink()
  const { chats } = useChats()
  const { open: tasks } = useTasks()
  const [devTools] = useDevTools()
  const chat = chats?.find((c) => c.id === id)
  const [project, setProject] = useState<Project | undefined>(undefined)
  useEffect(() => {
    if (!device || !chat?.projectId) return setProject(undefined)
    listProjects(device).then(
      (all) => setProject(all.find((p) => p.id === chat.projectId)),
      () => setProject(undefined)
    )
  }, [device, chat?.projectId])

  const folder = !!project?.path
  const open = tasks.filter((x) => x.chatId === id || x.taskChatId === id).length
  const work = (tab: string): Href | undefined => (folder ? { pathname: "/work/[chat]", params: { chat: id, tab } } : undefined)
  const items: Item[] = [
    { id: "tasks", title: t("mobile.channel.tasks"), line: open ? t("mobile.menu.line.tasks", { count: open }) : t("mobile.menu.line.noTasks"), href: { pathname: "/tasks", params: { chat: id } } },
    { id: "browser", title: t("mobile.channel.browser"), line: t("mobile.menu.line.browser"), href: { pathname: "/browser/[chat]", params: { chat: id } } },
    { id: "members", title: t("mobile.channel.members"), line: chat ? names(memberNames(chat, team.people, membersOf(chat, agents).map((a) => a.name))) : undefined },
    { id: "changes", title: t("mobile.channel.changes"), line: folder ? project?.name : t("mobile.channel.noFolder"), href: work("changes") },
    { id: "files", title: t("mobile.channel.files"), line: folder ? project?.name : t("mobile.channel.noFolder"), href: work("files") },
    // The terminal, only with the dev tools on (as on the desktop).
    ...(folder && devTools ? [{ id: "terminal", title: t("mobile.channel.terminal"), href: { pathname: "/terminal/[chat]", params: { chat: id } } as Href }] : [])
  ]
  const kind = chat?.visibility === "shared" ? t("mobile.channel.shared") : t("mobile.channel.private")
  return (
    <CollapsingPage
      back={chat?.title || t("mobile.recent.untitled")}
      title={chat?.title || t("mobile.recent.untitled")}
      mark={(size) => <Hash size={size} />}
      sub={
        <View style={styles.tag}>
          <T kind="label" strong="semibold" tone="secondary">
            {project ? `${kind} · ${project.name}` : kind}
          </T>
        </View>
      }
    >
      <View style={styles.group}>
        <Section title={t("mobile.channel.here")} />
        <Card divided inset={space.l}>
          {items.map((r) => (
            <Row
              key={r.id}
              title={r.title}
              sub={r.line}
              onPress={r.href ? () => router.push(r.href!) : undefined}
              trailing={r.href ? <Chevron direction="right" size={14} color={color.dim} /> : undefined}
            />
          ))}
        </Card>
      </View>
    </CollapsingPage>
  )
}

const styles = StyleSheet.create({
  group: { gap: space.s + 2 },
  hash: { alignItems: "center", justifyContent: "center", backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  tag: { alignSelf: "flex-start", paddingHorizontal: space.s + 2, paddingVertical: 2, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border }
})
