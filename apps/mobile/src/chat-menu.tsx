// A channel's options button (spec 030 D14): the top's last icon, opening the channel's options page (app/channel/[id].tsx).
// An amber dot on it when something in this channel waits on the person.
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { StyleSheet, View } from "react-native"
import { Dots } from "./icons.tsx"
import { color } from "./theme.ts"
import { IconButton } from "./ui-buttons.tsx"

export function ChannelOptionsButton({ chatId, waiting }: { chatId: string; waiting: boolean }) {
  return (
    <IconButton label={waiting ? t("mobile.channel.optionsWaiting") : t("mobile.channel.options")} onPress={() => router.push({ pathname: "/channel/[id]", params: { id: chatId } })}>
      <Dots size={18} color={color.secondary} />
      {waiting && <View style={styles.dot} />}
    </IconButton>
  )
}

const styles = StyleSheet.create({
  dot: { position: "absolute", top: 5, right: 5, width: 8, height: 8, borderRadius: 4, backgroundColor: color.warning, borderWidth: 1.5, borderColor: color.canvas }
})
