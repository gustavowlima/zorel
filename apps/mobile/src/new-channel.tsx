// Novo canal (spec 030 D2, D3; Doop "Mobile · Novo canal"): a name, then "Quem participa?" (Só eu / Adicionar membros)
// and the team's people to check. The question and the list show only on a team server (the link knows who I am); on one computer a
// channel is private. The lead is the agent used last, as in the new-chat box.
import { t } from "@zorel/i18n"
import { useState } from "react"
import { Pressable, ScrollView, StyleSheet, View } from "react-native"
import { openChat, useChats } from "./chats.tsx"
import { Check } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { createChat, renameChat } from "./server.ts"
import { color, radius, space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Field } from "./ui-controls.tsx"
import { Notice, Sheet } from "./ui-feedback.tsx"
import { Card, Row, Section } from "./ui-lists.tsx"
import { T } from "./ui-text.tsx"
import { newChatChoices } from "./view.ts"

type Who = "me" | "members"
const OPTIONS: ReadonlyArray<{ id: Who; title: () => string; hint: () => string }> = [
  { id: "me", title: () => t("mobile.channel.newOnlyMe"), hint: () => t("mobile.channel.newOnlyMeHint") },
  { id: "members", title: () => t("mobile.channel.newMembers"), hint: () => t("mobile.channel.newMembersHint") }
]

export function NewChannelSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { device, agents, team, report } = useLink()
  const { chats, reload } = useChats()
  const [name, setName] = useState("")
  const [who, setWho] = useState<Who>("me")
  const [checked, setChecked] = useState<ReadonlyArray<string>>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const lead = newChatChoices(chats ?? [], agents)[0]
  const shared = team.me !== undefined // a team server: channels may be shared
  const others = team.people.filter((p) => p.userId !== team.me)
  const toggle = (id: string) => setChecked((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]))

  const create = async () => {
    if (!device || !lead || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const chat = await createChat(device, { agent: lead, people: shared && who === "members" ? checked : undefined })
      const title = name.trim()
      if (title) await renameChat(device, chat.id, title).catch(report)
      reload()
      setBusy(false)
      setName("")
      setWho("me")
      setChecked([])
      onClose()
      openChat(chat.id, "recent")
    } catch (e) {
      setBusy(false)
      setFailed(true)
      report(e)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.channel.new")} closeLabel={t("common.cancel")} leading={{ label: t("common.cancel"), onPress: onClose }}>
      {!lead ? <Notice tone="info" text={t("mobile.channel.newNoAgent")} /> : null}
      {failed && <Notice tone="danger" text={t("mobile.channel.newFailed")} />}
      <Field label={t("mobile.channel.newName")} value={name} onChangeText={setName} maxLength={80} autoCorrect={false} returnKeyType="done" />
      {shared && (
        <ScrollView contentContainerStyle={styles.who} keyboardShouldPersistTaps="handled">
          <Section title={t("mobile.channel.newWho")} />
          {OPTIONS.map((o) => {
            const on = who === o.id
            return (
              <Pressable key={o.id} accessibilityRole="radio" accessibilityLabel={`${o.title()}. ${o.hint()}`} accessibilityState={{ selected: on }} onPress={() => setWho(o.id)} style={[styles.option, on && styles.optionOn]}>
                <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
                <View style={styles.grow}>
                  <T kind="row" strong="semibold">
                    {o.title()}
                  </T>
                  <T kind="small" tone="muted">
                    {o.hint()}
                  </T>
                </View>
              </Pressable>
            )
          })}
          {who === "members" && (
            <>
              <Section title={t("mobile.channel.newPeople")} count={t("mobile.channel.newChosen", { count: checked.length })} />
              <Card divided>
                {others.map((p) => {
                  const on = checked.includes(p.userId)
                  return (
                    <Row
                      key={p.userId}
                      title={p.name}
                      onPress={() => toggle(p.userId)}
                      selected={on}
                      trailing={<View style={[styles.box, on && styles.boxOn]}>{on && <Check size={12} color={color.onAccent} />}</View>}
                    />
                  )
                })}
              </Card>
            </>
          )}
        </ScrollView>
      )}
      <Button label={t("mobile.channel.newCreate")} onPress={create} busy={busy} disabled={!lead || (who === "members" && checked.length === 0)} />
    </Sheet>
  )
}

const styles = StyleSheet.create({
  who: { gap: space.s + 2 },
  grow: { flex: 1 },
  option: { flexDirection: "row", alignItems: "center", gap: space.m, padding: space.m + 2, borderRadius: radius.card, backgroundColor: color.surface, borderWidth: 1, borderColor: color.border },
  optionOn: { borderColor: color.accent },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: color.borderStrong, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: color.accent },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.accent },
  box: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.borderStrong, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: color.accent, borderColor: color.accent }
})
