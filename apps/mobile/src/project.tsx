// A project (designer spec §4): its brief, the channels in it (those at work under "Trabalhando agora"), a "+" for a new
// channel, and the box that starts a conversation in it. A project that's gone says so, with a way back.
import { t } from "@zorel/i18n"
import { router, useFocusEffect, useLocalSearchParams } from "expo-router"
import { useCallback, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from "react-native"
import { ChatRow, NewChatBox, PlaceGate, useChats, WorkingRow } from "./chats"
import { Plus } from "./icons"
import { useLink } from "./link"
import { BackTop } from "./nav"
import { NewChannelSheet } from "./new-channel"
import { PlaceScreen } from "./place-scroll"
import { color, margin, space } from "./theme"
import { Button, IconButton } from "./ui-buttons"
import { Notice, SkeletonRows } from "./ui-feedback"
import { Card, Section } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import { useProjects } from "./use-load"
import { orderRecent, workingNow } from "./view"

export default function ProjectScreen() {
  return (
    <PlaceGate>
      <ProjectPage />
    </PlaceGate>
  )
}

// The last folder of a path ("/Users/me/zero" → "zero"): what a project's line says of its folder.
const folderName = (path: string | null) => path?.split(/[\\/]/).filter(Boolean).pop()

function ProjectPage() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { statuses, agents } = useLink()
  const { chats, reload } = useChats()
  const projects = useProjects()
  const [creating, setCreating] = useState(false)
  const [briefOpen, setBriefOpen] = useState(false)
  useFocusEffect(useCallback(() => reload(), [reload]))
  const project = projects.data?.find((p) => p.id === id)
  const name = project?.name ?? ""
  const channels = orderRecent((chats ?? []).filter((c) => c.projectId === id), statuses)
  const working = workingNow(channels, statuses)
  const idle = channels.filter((c) => statuses[c.id]?.state !== "running")
  const gone = projects.data !== undefined && project === undefined
  const brief = project?.brief.trim() ?? ""

  return (
    <PlaceScreen>
      <BackTop
        place={t("mobile.projects.title")}
        title={name || undefined}
        sub={project ? (folderName(project.path) ?? t("mobile.channel.noFolder")) : undefined}
        actions={
          project ? (
            <IconButton label={t("mobile.project.newChannel", { name })} onPress={() => setCreating(true)}>
              <Plus size={18} color={color.secondary} />
            </IconButton>
          ) : undefined
        }
      />
      {gone ? (
        <>
          <Notice tone="danger" text={t("mobile.project.gone")} />
          <Button label={t("nav.back")} onPress={() => router.back()} variant="secondary" />
        </>
      ) : projects.data === undefined && projects.failed ? (
        <Notice tone="danger" text={t("mobile.recent.failed")} action={{ label: t("mobile.recent.retry"), onPress: projects.reload }} />
      ) : projects.data === undefined ? (
        <SkeletonRows count={3} label={t("mobile.recent.loading")} />
      ) : (
        <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {brief ? (
              <T kind="small" tone="muted" numberOfLines={briefOpen ? undefined : 2} onPress={() => setBriefOpen((open) => !open)} style={styles.brief}>
                {brief}
              </T>
            ) : null}
            {working.length > 0 && (
              <>
                <Section title={t("mobile.home.working")} count={working.length} />
                <Card divided>
                  {working.map((c) => (
                    <WorkingRow key={c.id} chat={c} status={statuses[c.id]} from="projects" />
                  ))}
                </Card>
              </>
            )}
            <Section title={t("mobile.recent.title")} />
            {idle.length > 0 ? (
              <Card divided>
                {idle.map((c) => (
                  <ChatRow key={c.id} chat={c} status={statuses[c.id]} agents={agents} from="projects" />
                ))}
              </Card>
            ) : (
              <T kind="small" tone="muted" style={styles.first}>
                {t("mobile.project.first", { name })}
              </T>
            )}
          </ScrollView>
          <NewChatBox
            from="projects"
            projectId={id}
            projectAgentIds={project?.agentIds ?? []}
            placeholder={t("mobile.project.composer", { name })}
          />
        </KeyboardAvoidingView>
      )}
      <NewChannelSheet open={creating} onClose={() => setCreating(false)} projectId={id} />
    </PlaceScreen>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: margin.list, paddingTop: space.xs, paddingBottom: space.l, gap: space.m },
  brief: { paddingHorizontal: space.xs },
  first: { paddingHorizontal: space.xs }
})
