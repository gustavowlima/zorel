// Agents an agent proposes to create, as the desktop's card: one row each (face, name, role, what it does), and tied under it the
// facts with Discard and Create, which asks the phone's lock. The pencil opens what can be changed first; the edits go signed
// with the decision. Nothing is created until the person approves.
import type { AgentOverride, Approval, ProposedAgent } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { Pencil } from "@zorel/icons/native"
import { modelName, providerLabel, splitModel } from "@zorel/ui/model-picker"
import { useState } from "react"
import { Modal, Platform, ScrollView, StyleSheet, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useDecision } from "./decision"
import { Face, hueAt } from "./face"
import { useLink } from "./link"
import { listModels } from "./server"
import { color, face, margin, radius, space } from "./theme"
import { Button, IconButton } from "./ui-buttons"
import { Field, Switch } from "./ui-controls"
import { Notice } from "./ui-feedback"
import { Card, Row, Section } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"
import { useLoad } from "./use-load"
import { agentName, mayCreate, overrideOf, powersOf } from "./view"

const ACCESS = [
  ["workspace", "access.workspace", "access.workspaceHint"],
  ["ask", "access.ask", "access.askHint"],
  ["full", "access.full", "access.fullHint"]
] as const
const accessWord = (access: ProposedAgent["access"]) => t(ACCESS.find(([id]) => id === access)![1])

export function ProposalCard({ approval: a, drafts, chatTitle }: { approval: Approval; drafts: ReadonlyArray<ProposedAgent>; chatTitle?: string | undefined }) {
  const { agents: team } = useLink()
  const { send, busy, problem, gone } = useDecision(a)
  const [edits, setEdits] = useState<ReadonlyArray<ProposedAgent | undefined>>([])
  const [editing, setEditing] = useState<number | undefined>(undefined)
  const models = useLoad(listModels, []).data ?? []
  const agents = drafts.map((d, i) => edits[i] ?? d)
  const crew = agents.length > 1
  const facts = (d: ProposedAgent) => {
    const powers = powersOf(d.permissions)
    return [modelName(d.model, models), accessWord(d.access), powers > 0 ? t("builder.powerCount", { count: powers }) : ""].filter(Boolean).join(" · ")
  }
  const create = () => {
    const overrides: ReadonlyArray<AgentOverride> = drafts.map((d, i) => overrideOf(d, edits[i]))
    void send("approved", overrides.some((o) => Object.keys(o).length > 0) ? overrides : undefined)
  }
  const off = busy !== undefined || gone
  const open = editing === undefined ? undefined : agents[editing]
  return (
    <View style={styles.card} accessibilityLabel={t("builder.proposal")}>
      {chatTitle !== undefined && (
        <T kind="small" tone="muted" numberOfLines={1} style={styles.where}>
          {[t("builder.proposedBy", { name: agentName(team, a.agentId) }), chatTitle, formatAge(a.createdAt)].join(" · ")}
        </T>
      )}
      {agents.map((d, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: drafts are positional: edits and the face's colour go by i
        <View key={i} style={[styles.agent, (i > 0 || chatTitle !== undefined) && styles.next]}>
          <Face name={d.name} tone={hueAt(team.length + i)} size={face.l} />
          <View style={ui.grow}>
            <T kind="body" strong="semibold" numberOfLines={1}>
              {d.name}
            </T>
            {d.title ? (
              <T kind="small" tone="muted" numberOfLines={1}>
                {d.title}
              </T>
            ) : null}
            {d.description ? (
              <T kind="body" tone="secondary" numberOfLines={3} style={styles.about}>
                {d.description}
              </T>
            ) : null}
            {crew ? (
              <T kind="small" tone="muted" style={styles.about}>
                {facts(d)}
              </T>
            ) : null}
          </View>
          <IconButton label={`${t("builder.editFirst")}: ${d.name}`} disabled={off} onPress={() => setEditing(i)}>
            <Pencil size={16} color={color.muted} />
          </IconButton>
        </View>
      ))}
      <View style={styles.foot}>
        <T kind="small" tone="muted">
          {crew ? t("builder.teamHint") : agents[0] ? facts(agents[0]) : ""}
        </T>
        {problem && (
          <T kind="small" tone={gone ? "muted" : "danger"} accessibilityLiveRegion="polite">
            {problem}
          </T>
        )}
        <View style={styles.actions}>
          <Button compact variant="secondary" label={t("builder.discard")} busy={busy === "denied"} disabled={off} onPress={() => void send("denied")} />
          <Button
            compact
            grow
            label={crew ? t("builder.createAll", { count: agents.length }) : t("builder.createNamed", { name: agents[0]?.name.trim() ?? "" })}
            hint={t("mobile.pending.approveHint")}
            busy={busy === "approved"}
            disabled={off || agents.length === 0 || !agents.every(mayCreate)}
            onPress={create}
          />
        </View>
      </View>
      {open && editing !== undefined && (
        <Editor agent={open} models={models} onChange={(next) => setEdits((now) => Object.assign([...now], { [editing]: next }))} onClose={() => setEditing(undefined)} />
      )}
    </View>
  )
}

function Editor({ agent: d, models, onChange, onClose }: { agent: ProposedAgent; models: Awaited<ReturnType<typeof listModels>>; onChange: (d: ProposedAgent) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const [choosing, setChoosing] = useState(false)
  const set = (patch: Partial<ProposedAgent>) => onChange({ ...d, ...patch })
  const provider = (id: string) => providerLabel(splitModel(id)[0])
  const ready = models.filter((m) => m.available && !m.id.endsWith("…"))
  return (
    <Modal visible animationType="slide" presentationStyle={Platform.OS === "ios" ? "pageSheet" : "fullScreen"} onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingBottom: insets.bottom + space.l }]}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <T kind="title" strong="semibold" accessibilityRole="header">
            {t("newAgent.review.title")}
          </T>
          <T kind="body" tone="secondary">
            {d.reason || t("newAgent.review.hint")}
          </T>
          <Field label={t("newAgent.form.name")} value={d.name} maxLength={80} onChangeText={(name) => set({ name })} />
          <Field label={t("newAgent.form.title")} value={d.title} maxLength={60} onChangeText={(title) => set({ title })} />
          <Field label={t("newAgent.form.description")} value={d.description} maxLength={300} multiline onChangeText={(description) => set({ description })} />
          <Field label={t("newAgent.form.instructions")} hint={t("newAgent.instructionsHint")} value={d.instructions} maxLength={8000} multiline scrollEnabled={false} onChangeText={(instructions) => set({ instructions })} />
          <Section title={t("newAgent.form.access")} />
          <Card divided inset={space.l}>
            {ACCESS.map(([id, title, hint]) => (
              <Row key={id} title={t(title)} sub={t(hint)} lines={3} selected={d.access === id} onPress={() => set({ access: id })} />
            ))}
          </Card>
          <Card divided inset={space.l}>
            {(["web", "browser"] as const).map((id) => (
              <Row key={id} title={t(`newAgent.form.${id}`)} trailing={<Switch label={t(`newAgent.form.${id}`)} value={d.permissions[id]} onValueChange={(on) => set({ permissions: { ...d.permissions, [id]: on } })} />} />
            ))}
          </Card>
          <Section title={t("newAgent.form.model")} />
          <Card divided inset={space.l}>
            <Row title={modelName(d.model, models)} sub={provider(d.model)} selected onPress={() => setChoosing(!choosing)} />
            {choosing ? ready.filter((m) => m.id !== d.model).map((m) => <Row key={m.id} title={modelName(m.id, models)} sub={provider(m.id)} onPress={() => (set({ model: m.id }), setChoosing(false))} />) : null}
          </Card>
          {mayCreate(d) ? null : <Notice tone="warning" text={t("mobile.proposal.needs")} />}
        </ScrollView>
        <View style={styles.done}>
          <Button label={t("builder.done")} onPress={onClose} />
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: color.border, backgroundColor: color.surface, overflow: "hidden" },
  where: { paddingHorizontal: space.l, paddingVertical: space.m },
  agent: { flexDirection: "row", alignItems: "flex-start", gap: space.m, padding: space.l, paddingRight: space.s },
  next: { borderTopWidth: 1, borderTopColor: color.border },
  about: { marginTop: space.s },
  foot: { gap: space.m, paddingHorizontal: space.l, paddingVertical: space.m, borderTopWidth: 1, borderTopColor: color.border, backgroundColor: color.field },
  actions: { flexDirection: "row", gap: space.s },
  sheet: { flex: 1, backgroundColor: color.raised },
  form: { gap: space.l, padding: margin.list, paddingTop: space.xl },
  done: { paddingHorizontal: margin.list, paddingTop: space.m }
})
