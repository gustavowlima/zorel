// Trabalho (design spec M4–M6 §1.2, board 14): one open screen for what the conversation does in its project's folder,
// in three segments — What changed · Files · Git. The terminal is apart (another kind of risk). Top: back, "Work" with
// "{project} · {branch}" under it. Opened from the conversation's •••, already on the right segment.
import type { Message, Project } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { router, useLocalSearchParams } from "expo-router"
import { useCallback, useEffect, useState } from "react"
import { StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { PlaceGate, useChats } from "../../chats.tsx"
import { useLink } from "../../link.tsx"
import { BackButton } from "../../nav.tsx"
import { gitStatus, listMessages, listProjects } from "../../server.ts"
import { color, margin, size, space } from "../../theme.ts"
import { Empty, Segments, SkeletonRows, T, styles as ui } from "../../ui.tsx"
import { ChangesPane } from "../../work-changes.tsx"
import { FilesPane } from "../../work-files.tsx"
import { GitPane } from "../../work-git.tsx"

export type WorkTab = "changes" | "files" | "git"

export default function Work() {
  return (
    <PlaceGate>
      <Screen />
    </PlaceGate>
  )
}

function Screen() {
  const { chat: id, tab } = useLocalSearchParams<{ chat: string; tab?: string }>()
  const insets = useSafeAreaInsets()
  const { device, report, chatsChanged } = useLink()
  const { chats } = useChats()
  const chat = chats?.find((c) => c.id === id)
  const [project, setProject] = useState<Project | null | undefined>(undefined)
  const [messages, setMessages] = useState<ReadonlyArray<Message> | undefined>(undefined)
  const [branch, setBranch] = useState<string | null>(null)
  const [segment, setSegment] = useState<WorkTab>(tab === "files" || tab === "git" ? tab : "changes")

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when someone changed the list
  useEffect(() => {
    if (!device || !chat) return
    if (!chat.projectId) return setProject(null)
    listProjects(device).then((all) => setProject(all.find((p) => p.id === chat.projectId) ?? null), report)
    listMessages(device, chat.id).then(setMessages, report)
    gitStatus(device, chat.id).then((g) => setBranch(g.branch), () => setBranch(null))
  }, [device, chat?.id, chat?.projectId, report, chatsChanged])

  // "Ask {agent} …": back to the conversation with the box started.
  const askInChat = useCallback((text: string) => {
    if (!id) return
    router.dismissTo({ pathname: "/chat/[id]", params: { id, fill: text } })
  }, [id])

  const title = project ? [project.name, branch].filter(Boolean).join(" · ") : ""
  const top = (
    <View style={[styles.top, { paddingTop: insets.top + space.s }]}>
      <BackButton place={chat?.title || t("mobile.recent.untitled")} />
      <View style={ui.grow} accessible accessibilityRole="header" accessibilityLabel={[t("mobile.work.title"), title].filter(Boolean).join(", ")}>
        <T kind="lead" strong="semibold">
          {t("mobile.work.title")}
        </T>
        {title ? (
          <T kind="small" tone="muted" numberOfLines={1}>
            {title}
          </T>
        ) : null}
      </View>
    </View>
  )

  if (chats === undefined || (chat && project === undefined))
    return (
      <View style={styles.screen}>
        {top}
        <SkeletonRows count={4} label={t("mobile.work.loading")} />
      </View>
    )
  if (!chat || !project?.path)
    return (
      <View style={styles.screen}>
        {top}
        <Empty title={t("mobile.work.noFolderTitle")} body={t("mobile.work.noFolderBody")} />
      </View>
    )
  return (
    <View style={styles.screen}>
      {top}
      <View style={styles.tabs}>
        <Segments
          items={[
            { id: "changes", label: t("mobile.work.changes") },
            { id: "files", label: t("mobile.work.files") },
            { id: "git", label: t("mobile.work.git") }
          ]}
          value={segment}
          onChange={setSegment}
        />
      </View>
      {segment === "changes" ? (
        <ChangesPane chat={chat} messages={messages} onReload={() => device && listMessages(device, chat.id).then(setMessages, report)} onAsk={askInChat} />
      ) : segment === "files" ? (
        <FilesPane chat={chat} projectId={project.id} onAsk={askInChat} />
      ) : (
        <GitPane chat={chat} onBranch={setBranch} onAsk={askInChat} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  top: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.top, paddingHorizontal: margin.list, paddingBottom: space.s },
  tabs: { paddingHorizontal: margin.list, paddingBottom: space.m }
})
