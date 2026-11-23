// Agentes on the phone (the desktop's Agentes, first slice): the team, and a conversation with one of them. The row's
// face is a list's, so it has no halo.
import type { Agent } from "@zorel/contracts"
import { t } from "@zorel/i18n"
import { useState } from "react"
import { FlatList, Pressable, StyleSheet, View } from "react-native"
import { type From, openChat, PlaceGate } from "./chats.tsx"
import { teamAgents } from "./agents-list.ts"
import { Face, toneOf } from "./face.tsx"
import { useLink } from "./link.tsx"
import { PlaceTop } from "./nav.tsx"
import { createChat } from "./server.ts"
import { color, face, margin, radius, space } from "./theme.ts"
import { Empty, Notice, T } from "./ui.tsx"

const FROM: From = "agents"

export default function AgentsScreen() {
  return (
    <PlaceGate>
      <AgentList />
    </PlaceGate>
  )
}

function AgentList() {
  const { device, agents, report } = useLink()
  const [starting, setStarting] = useState<string | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const team = teamAgents(agents)
  // Talking to an agent starts its conversation, as the box on Recentes does, and opens it.
  const talk = (agent: Agent) => {
    if (!device || starting) return
    setStarting(agent.id)
    setFailed(false)
    createChat(device, agent).then(
      (chat) => {
        setStarting(undefined)
        openChat(chat.id, FROM)
      },
      (e: unknown) => {
        setStarting(undefined)
        setFailed(true)
        report(e)
      }
    )
  }
  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.agents.title")} place="agents" count={team.length} />
      {failed ? <Notice tone="danger" text={t("mobile.agents.failed")} /> : null}
      {team.length === 0 ? (
        <Empty title={t("mobile.agents.emptyTitle")} body={t("mobile.agents.emptyBody")} />
      ) : (
        <FlatList
          data={team}
          keyExtractor={(a) => a.id}
          renderItem={({ item }) => <AgentRow agent={item} tone={toneOf(item, agents)} busy={starting === item.id} onTalk={() => talk(item)} />}
          contentContainerStyle={styles.list}
        />
      )}
    </View>
  )
}

function AgentRow({ agent, tone, busy, onTalk }: { agent: Agent; tone: number; busy: boolean; onTalk: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("mobile.agents.talkWith", { name: agent.name })}
      disabled={busy}
      onPress={onTalk}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}
    >
      <Face tone={tone} size={face.l} />
      <View style={styles.text}>
        <T kind="lead" strong="semibold" numberOfLines={1}>
          {agent.name}
        </T>
        <T kind="small" tone="muted" numberOfLines={1}>
          {agent.title}
        </T>
      </View>
      <T kind="small" strong="medium" tone="accentText">
        {busy ? t("mobile.agents.starting") : t("mobile.agents.talk")}
      </T>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingTop: space.m, paddingBottom: space.xl },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    marginHorizontal: margin.list,
    marginBottom: space.s,
    padding: margin.card,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border
  },
  text: { flex: 1, minWidth: 0, gap: 2 }
})
