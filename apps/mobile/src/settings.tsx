// Ajustes on the phone (the desktop's Ajustes, the first slice): this phone, the team's devices, and disconnecting this one.
// The other settings come with their own slices.
import type { DeviceSummary } from "@zorel/contracts/routes"
import { t } from "@zorel/i18n"
import { useFocusEffect } from "expo-router"
import { useCallback, useState } from "react"
import { FlatList, StyleSheet, View } from "react-native"
import { PlaceGate } from "./chats.tsx"
import { confirmDisconnect } from "./disconnect.ts"
import { useLink } from "./link.tsx"
import { PlaceTop } from "./nav.tsx"
import { listDevices } from "./server.ts"
import { color, margin, radius, space } from "./theme.ts"
import { Button, Notice, SkeletonRows, T } from "./ui.tsx"

export default function SettingsScreen() {
  return (
    <PlaceGate>
      <SettingsList />
    </PlaceGate>
  )
}

function SettingsList() {
  const { device, team, forget, report } = useLink()
  const [devices, setDevices] = useState<ReadonlyArray<DeviceSummary> | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const reload = useCallback(() => {
    if (!device) return
    listDevices(device).then(
      (list) => {
        setDevices(list)
        setFailed(false)
      },
      (e: unknown) => {
        report(e)
        setFailed(true)
      }
    )
  }, [device, report])
  useFocusEffect(useCallback(() => reload(), [reload]))
  return (
    <View style={styles.screen}>
      <PlaceTop title={t("mobile.settings.title")} place="settings" />
      {failed ? <Notice tone="danger" text={t("mobile.settings.failed")} /> : null}
      <FlatList
        data={devices ?? []}
        keyExtractor={(d) => d.id}
        ListHeaderComponent={
          <View style={styles.section}>
            <T kind="label" strong="semibold" tone="muted">
              {t("mobile.settings.phone")}
            </T>
            <View style={styles.card}>
              <T kind="lead" strong="semibold" numberOfLines={1}>
                {device?.name ?? ""}
              </T>
              <T kind="small" tone="muted">
                {team ? t("mobile.settings.thisPhoneOf", { team }) : t("mobile.settings.thisPhone")}
              </T>
              <Button label={t("mobile.menu.disconnect")} onPress={() => confirmDisconnect(team, forget)} variant="secondary" compact />
            </View>
            {devices !== undefined ? (
              <T kind="label" strong="semibold" tone="muted" style={styles.heading}>
                {t("mobile.settings.devices")}
              </T>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <T kind="lead" strong="semibold" numberOfLines={1}>
              {item.name}
            </T>
            <T kind="small" tone="muted">
              {[
                item.kind === "phone" ? t("mobile.settings.kindPhone") : t("mobile.settings.kindComputer"),
                item.state === "active" ? t("mobile.settings.active") : t("mobile.settings.revoked"),
                item.id === device?.deviceId ? t("mobile.settings.thisDevice") : undefined
              ]
                .filter(Boolean)
                .join(" · ")}
            </T>
          </View>
        )}
        ListEmptyComponent={devices === undefined && !failed ? <SkeletonRows count={2} label={t("mobile.settings.loading")} /> : undefined}
        contentContainerStyle={styles.list}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.canvas },
  list: { paddingTop: space.m, paddingBottom: space.xl },
  section: { gap: space.s },
  heading: { marginTop: space.m, marginBottom: space.xs },
  card: {
    marginHorizontal: margin.list,
    marginBottom: space.s,
    padding: margin.card,
    gap: space.xs,
    borderRadius: radius.card,
    backgroundColor: color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border
  }
})
