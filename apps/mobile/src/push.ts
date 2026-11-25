// Spec 030 D15: the phone gives its computer an Expo push token so Precisa de você and Sua vez can reach it with the app
// closed. Called after pairing and at each start. Every step that can't happen (no permission, no project id, a build without the native
// module, a computer reached without the relay) is logged and skipped: pairing never depends on it.
import Constants from "expo-constants"
import { Platform } from "react-native"
import { sameSentPush, savePushSent } from "./device-store.ts"
import type { Device } from "./pairing.ts"
import { pushBlocker, relayCall } from "./relay.ts"

const BLOCKED = { noProjectId: "no EAS project id in the app config (run `eas init`)", notRelay: "the computer is not reached through the relay" } as const

// Hands the computer this token, once per device and token (the last one sent is kept on the phone).
async function send(d: Device, token: string): Promise<void> {
  if (await sameSentPush(d.deviceId, token)) return
  const res = await relayCall(d, `${d.server.replace(/\/$/, "")}/relay/push-token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) })
  if (!res.ok) return console.warn("zorel: the computer refused the push token", res.status)
  await savePushSent(d.deviceId, token)
}

// Called after pairing and on every start while paired. Returns a stop function for the token-change listener
// (the OS can rotate the token: the computer gets the new one).
export async function registerPush(d: Device): Promise<() => void> {
  let stop = () => {}
  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId
    const blocked = pushBlocker(d, projectId)
    if (blocked || !projectId) {
      console.warn(`zorel: push skipped, ${BLOCKED[blocked ?? "noProjectId"]}`)
      return stop
    }
    // expo-notifications is a native module: a dev client built before it was added has none, and the app still pairs.
    const Notifications = require("expo-notifications") as typeof import("expo-notifications")
    if (Platform.OS === "android") await Notifications.setNotificationChannelAsync("default", { name: "Zorel", importance: Notifications.AndroidImportance.DEFAULT })
    let { status } = await Notifications.getPermissionsAsync()
    if (status !== "granted") ({ status } = await Notifications.requestPermissionsAsync())
    if (status !== "granted") {
      console.warn("zorel: push skipped, notifications not allowed")
      return stop
    }
    const sub = Notifications.addPushTokenListener(() => {
      Notifications.getExpoPushTokenAsync({ projectId })
        .then(({ data }) => send(d, data))
        .catch((e) => console.warn("zorel: re-registering the push token failed", e))
    })
    stop = () => sub.remove()
    await send(d, (await Notifications.getExpoPushTokenAsync({ projectId })).data)
  } catch (e) {
    console.warn("zorel: registering for push failed", e)
  }
  return stop
}
