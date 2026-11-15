// The paired server's chats, with each one's live state (spec 021 M1). No pairing: go pair. Paired but not yet
// confirmed: say so and ask the server again every few seconds.
import type { Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { formatAge, t } from "@zorel/i18n"
import { Redirect, Stack, useFocusEffect, useTheme } from "expo-router"
import { useCallback, useEffect, useState } from "react"
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native"
import { forgetDevice, loadDevice } from "../device-store.ts"
import type { Device } from "../pairing.ts"
import { dropSession, listChats, session, watchStatus } from "../server.ts"
import { Button, Message } from "../ui.tsx"

type View_ = "loading" | "waiting" | "failed" | "ready"
const STATE_LABEL = { running: "mobile.state.running", waiting: "mobile.state.waiting", failed: "mobile.state.failed" } as const

export default function Chats() {
  const { colors } = useTheme()
  const [device, setDevice] = useState<Device | null>() // undefined: reading the keychain; null: not paired
  const [view, setView] = useState<View_>("loading")
  const [token, setToken] = useState<string>()
  const [chats, setChats] = useState<ReadonlyArray<Chat>>([])
  const [status, setStatus] = useState<Readonly<Record<string, ChatStatus>>>({})
  const [refreshing, setRefreshing] = useState(false)

  useFocusEffect(
    useCallback(() => {
      void loadDevice().then((d) => setDevice(d ?? null))
    }, [])
  )

  const load = useCallback(async (d: Device) => {
    try {
      const s = await session(d)
      if (s === "waiting") return setView("waiting")
      setToken(s.token)
      setChats(await listChats(d, s.token))
      setView("ready")
    } catch (e) {
      console.warn("zorel: loading chats failed", e)
      setView("failed")
    }
  }, [])

  useEffect(() => {
    if (device) void load(device)
  }, [device, load])
  useEffect(() => {
    if (view !== "waiting" || !device) return
    const id = setInterval(() => void load(device), 3000)
    return () => clearInterval(id)
  }, [view, device, load])
  useEffect(() => (device && token ? watchStatus(device, token, (s) => setStatus((m) => ({ ...m, [s.chatId]: s }))) : undefined), [device, token])

  const unpair = async () => {
    await forgetDevice()
    dropSession()
    setDevice(null)
  }
  const confirmUnpair = (d: Device) =>
    Alert.alert(t("mobile.chats.unpairTitle"), t("mobile.chats.unpairBody", { server: new URL(d.server).host }), [
      { text: t("mobile.cancel"), style: "cancel" },
      { text: t("mobile.chats.unpair"), style: "destructive", onPress: () => void unpair() }
    ])

  if (device === null) return <Redirect href="/pair" />
  const header = (
    <Stack.Screen
      options={{
        title: t("mobile.chats.title"),
        headerRight: () =>
          device ? (
            <Pressable accessibilityRole="button" hitSlop={12} onPress={() => confirmUnpair(device)}>
              <Text style={{ color: colors.primary, fontSize: 17 }}>{t("mobile.chats.unpair")}</Text>
            </Pressable>
          ) : null
      }}
    />
  )
  if (view === "waiting" && device)
    return (
      <>
        {header}
        <Message title={t("mobile.waiting.title")} body={t("mobile.waiting.body", { name: device.name })}>
          <Button onPress={() => void unpair()}>{t("mobile.waiting.again")}</Button>
        </Message>
      </>
    )
  if (view === "failed" && device)
    return (
      <>
        {header}
        <Message title={t("mobile.chats.failed")}>
          <Button onPress={() => void load(device)}>{t("mobile.chats.retry")}</Button>
        </Message>
      </>
    )
  return (
    <>
      {header}
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={chats}
        keyExtractor={(c) => c.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              if (!device) return
              setRefreshing(true)
              void load(device).finally(() => setRefreshing(false))
            }}
          />
        }
        ListEmptyComponent={view === "ready" ? <Text style={[styles.empty, { color: colors.text }]}>{t("mobile.chats.empty")}</Text> : undefined}
        ItemSeparatorComponent={() => <View style={[styles.separator, { backgroundColor: colors.border }]} />}
        renderItem={({ item }) => {
          const live = status[item.id]?.state
          return (
            <View style={styles.row}>
              <View style={styles.line}>
                <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
                  {item.title || t("mobile.chats.untitled")}
                </Text>
                <Text style={[styles.meta, { color: colors.text }]}>{item.lastAt ? formatAge(item.lastAt) : ""}</Text>
              </View>
              {live && live !== "idle" ? <Text style={[styles.state, { color: live === "failed" ? colors.notification : colors.primary }]}>{t(STATE_LABEL[live])}</Text> : null}
              {item.preview ? (
                <Text numberOfLines={2} style={[styles.preview, { color: colors.text }]}>
                  {item.preview}
                </Text>
              ) : null}
            </View>
          )
        }}
      />
    </>
  )
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
  line: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  title: { flex: 1, fontSize: 17, fontWeight: "600" },
  meta: { fontSize: 14, opacity: 0.5 },
  state: { fontSize: 14, fontWeight: "500" },
  preview: { fontSize: 15, opacity: 0.7 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  empty: { padding: 24, textAlign: "center", opacity: 0.6 }
})
