// Nova tarefa (spec 030 US10, FR-012): a full page, by hand. Título, Detalhe, Agente and Canal (pick lists), and "Começar
// agora" (on): started, it opens the task's chat; off, it stays planned in Tarefas until Iniciar. Opened from a channel
// (`chat`), that channel is the default.
import { t } from "@zorel/i18n"
import { router, useLocalSearchParams } from "expo-router"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import { openChat, PlaceGate, useChats } from "../chats.tsx"
import { Check } from "../icons.tsx"
import { useLink } from "../link.tsx"
import { BackTop } from "../nav.tsx"
import { PlaceScreen, PlaceScroll } from "../place-scroll.tsx"
import { createTask } from "../server.ts"
import { draftDefaults, newTaskOf, TITLE_MAX } from "../tasks.ts"
import { useTasks } from "../tasks-live.tsx"
import { color, space } from "../theme.ts"
import { Button } from "../ui-buttons.tsx"
import { Field, Switch } from "../ui-controls.tsx"
import { Notice } from "../ui-feedback.tsx"
import { Card, Row, Section } from "../ui-lists.tsx"
import { T } from "../ui-text.tsx"
import { newChatChoices } from "../view.ts"

export default function NewTask() {
  return (
    <PlaceGate>
      <Page />
    </PlaceGate>
  )
}

const Tick = ({ on }: { on: boolean }) => <View style={[styles.box, on && styles.boxOn]}>{on && <Check size={12} color={color.onAccent} />}</View>

function Page() {
  const { chat } = useLocalSearchParams<{ chat?: string }>()
  const { device, agents, report } = useLink()
  const { chats } = useChats()
  const tasks = useTasks()
  const choices = newChatChoices(chats ?? [], agents)
  const [draft, setDraft] = useState(() => draftDefaults(choices, chats ?? [], chat))
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const set = (over: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...over }))
  // The lists may arrive after the page opens: until the person picks, the defaults fill in.
  const filled = { ...draft, agentId: draft.agentId ?? choices[0]?.id, chatId: draft.chatId ?? chats?.[0]?.id }
  const body = newTaskOf(filled)

  const save = async () => {
    if (!device || !body || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const task = await createTask(device, body)
      tasks.reload()
      if (body.start && task.taskChatId) openChat(task.taskChatId, "tasks")
      else router.back()
    } catch (e) {
      setFailed(true)
      report(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <PlaceScreen>
      <BackTop place={t("mobile.tasks.title")} title={t("mobile.tasks.new")} />
      <PlaceScroll>
        {failed && <Notice tone="danger" text={t("mobile.tasks.createFailed")} />}
        {choices.length === 0 && <Notice tone="info" text={t("mobile.tasks.noAgent")} />}
        <Field label={t("mobile.tasks.fieldTitle")} value={draft.title} onChangeText={(title) => set({ title })} maxLength={TITLE_MAX} returnKeyType="next" />
        <Field label={t("mobile.tasks.fieldDetail")} value={draft.detail} onChangeText={(detail) => set({ detail })} multiline textAlignVertical="top" />
        <Section title={t("mobile.tasks.fieldAgent")} />
        <Card divided>
          {choices.map((a) => (
            <Row key={a.id} title={a.name} selected={filled.agentId === a.id} onPress={() => set({ agentId: a.id })} trailing={<Tick on={filled.agentId === a.id} />} />
          ))}
        </Card>
        <Section title={t("mobile.tasks.fieldChannel")} />
        <Card divided>
          {(chats ?? []).map((c) => (
            <Row key={c.id} title={c.title || t("mobile.recent.untitled")} selected={filled.chatId === c.id} onPress={() => set({ chatId: c.id })} trailing={<Tick on={filled.chatId === c.id} />} />
          ))}
        </Card>
        <View style={styles.start}>
          <View style={styles.grow}>
            <T kind="row" strong="semibold">
              {t("mobile.tasks.startNow")}
            </T>
            <T kind="small" tone="muted">
              {t("mobile.tasks.startNowHint")}
            </T>
          </View>
          <Switch value={draft.start} onValueChange={(start) => set({ start })} label={t("mobile.tasks.startNow")} />
        </View>
        <Button label={t("mobile.tasks.create")} onPress={save} busy={busy} disabled={!body} />
      </PlaceScroll>
    </PlaceScreen>
  )
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  start: { flexDirection: "row", alignItems: "center", gap: space.m, paddingVertical: space.s },
  box: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.borderStrong, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: color.accent, borderColor: color.accent }
})
