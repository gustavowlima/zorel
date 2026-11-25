// Recentes (frame 05): a search over the titles, then the conversations this person sees in three cards (waiting on
// you, working, earlier: newest first in each), and the box at the bottom that starts a new one.
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { ChatRow, NewChatBox, PlaceGate, useChats } from "../chats.tsx"
import { Plus } from "../icons.tsx"
import { useLink } from "../link.tsx"
import { NewChannelSheet } from "../new-channel.tsx"
import { PlaceTop } from "../nav.tsx"
import { SearchGlyph } from "../work-glyphs.tsx"
import { groupRecent, type RecentGroup } from "../rows.ts"
import { color, margin, radius, size, space, type } from "../theme.ts"
import { Button, IconButton } from "../ui-buttons.tsx"
import { Empty, Notice, SkeletonRows } from "../ui-feedback.tsx"
import { Card, Section } from "../ui-lists.tsx"
import { styles as ui } from "../ui-styles.ts"
import { T } from "../ui-text.tsx"
import { orderRecent } from "../view.ts"

export default function Recent() {
  return (
    <PlaceGate>
      <RecentList />
    </PlaceGate>
  )
}

// Recentes' section heads, in the order groupRecent gives.
const HEAD: Record<RecentGroup, { title: () => string; counted: boolean }> = {
  waiting: { title: () => t("mobile.recent.waiting"), counted: true },
  working: { title: () => t("mobile.recent.working"), counted: true },
  earlier: { title: () => t("mobile.recent.earlier"), counted: false }
}

function RecentList() {
  const { statuses, agents, problem } = useLink()
  const { chats, failed, reload } = useChats()
  const [query, setQuery] = useState("")
  const [creating, setCreating] = useState(false)
  useFocusEffect(useCallback(() => reload(), [reload]))
  const needle = query.trim().toLocaleLowerCase()
  const rows = orderRecent(chats ?? [], statuses).filter((c) => !needle || (c.title || t("mobile.recent.untitled")).toLocaleLowerCase().includes(needle))
  const groups = groupRecent(rows, statuses)
  return (
    <View style={styles.screen}>
      <PlaceTop
        title={t("mobile.recent.title")}
        actions={
          <IconButton label={t("mobile.channel.new")} onPress={() => setCreating(true)}>
            <Plus size={18} color={color.secondary} />
          </IconButton>
        }
      />
      {problem === "clock" ? (
        <Notice tone="danger" text={t("mobile.connect.error.clock")} />
      ) : failed && chats !== undefined ? (
        <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />
      ) : null}
      <KeyboardAvoidingView style={ui.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {chats === undefined && !failed ? (
          <SkeletonRows count={4} label={t("mobile.recent.loading")} />
        ) : chats === undefined ? (
          <Empty title={t("mobile.recent.failed")}>
            <Button label={t("mobile.recent.retry")} onPress={reload} variant="secondary" />
          </Empty>
        ) : chats.length === 0 ? (
          <Empty title={t("mobile.recent.emptyTitle")} body={t("mobile.recent.emptyBody")} />
        ) : (
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            <View style={styles.search}>
              <SearchGlyph size={16} color={color.dim} />
              <TextInput
                accessibilityLabel={t("mobile.recent.search")}
                placeholder={t("mobile.recent.search")}
                placeholderTextColor={color.dim}
                selectionColor={color.accent}
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                style={[type.lead, styles.searchInput]}
              />
            </View>
            {groups.length === 0 ? (
              <T kind="body" tone="muted" style={styles.none}>
                {t("mobile.recent.noMatch")}
              </T>
            ) : (
              groups.map((g) => (
                <View key={g.id} style={styles.group}>
                  <Section title={HEAD[g.id].title()} count={HEAD[g.id].counted ? g.chats.length : undefined} />
                  <Card divided>
                    {g.chats.map((c) => (
                      <ChatRow key={c.id} chat={c} status={statuses[c.id]} agents={agents} from="recent" />
                    ))}
                  </Card>
                </View>
              ))
            )}
          </ScrollView>
        )}
        <NewChatBox from="recent" />
      </KeyboardAvoidingView>
      <NewChannelSheet open={creating} onClose={() => setCreating(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { gap: space.s + 2, paddingHorizontal: margin.list, paddingBottom: space.l },
  group: { gap: space.s + 2 },
  search: { flexDirection: "row", alignItems: "center", gap: space.s, minHeight: size.touch, paddingHorizontal: space.m + 2, borderRadius: radius.round, backgroundColor: color.fillFaint, borderWidth: 1, borderColor: color.border },
  searchInput: { flex: 1, color: color.text, paddingVertical: space.s },
  none: { paddingHorizontal: space.xs, paddingTop: space.s }
})
