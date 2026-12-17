// Disconnecting this phone: it asks first (the team is named), then forgets this phone and goes to pairing. The menu and
// Settings › Phone both ask the same way.
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { Alert } from "react-native"

export const confirmDisconnect = (team: string, forget: () => Promise<void>, onConfirmed?: () => void) =>
  Alert.alert(t("mobile.menu.disconnectTitle"), t("mobile.menu.disconnectBody", { team }), [
    { text: t("mobile.cancel"), style: "cancel" },
    {
      text: t("mobile.menu.disconnectConfirm"),
      style: "destructive",
      onPress: () => {
        onConfirmed?.()
        forget().then(() => router.replace("/pair"))
      }
    }
  ])
