// This phone's pairing, kept in the system keychain (iOS Keychain / Android Keystore-encrypted storage), readable only
// while the phone is unlocked and never copied to backups or another phone. The device key is a software P-256 key
// stored here for now; spec 021 moves it into the Secure Enclave / StrongBox with a native module (M5).
import { getRandomBytes } from "expo-crypto"
import * as SecureStore from "expo-secure-store"
import type { Device } from "./pairing.ts"

const KEY = "zorel.device"
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }

export async function loadDevice(): Promise<Device | undefined> {
  const text = await SecureStore.getItemAsync(KEY, OPTIONS)
  if (!text) return undefined
  try {
    return JSON.parse(text) as Device
  } catch (e) {
    console.warn("zorel: stored pairing unreadable, pairing again", e)
    return undefined
  }
}

export const saveDevice = (d: Device) => SecureStore.setItemAsync(KEY, JSON.stringify(d), OPTIONS)
export const forgetDevice = () => SecureStore.deleteItemAsync(KEY, OPTIONS)

// The last push token this phone handed its computer (per device id), so each start sends it again only when it changed.
const PUSH_KEY = "zorel.push"
export const sameSentPush = async (deviceId: string, token: string): Promise<boolean> => (await SecureStore.getItemAsync(PUSH_KEY, OPTIONS)) === `${deviceId} ${token}`
export const savePushSent = (deviceId: string, token: string) => SecureStore.setItemAsync(PUSH_KEY, `${deviceId} ${token}`, OPTIONS)

// This app install's id (spec 030): sent when pairing so the computer replaces the same phone's older pairing instead of
// listing it twice. Made once and kept in the keychain (it survives forgetting a computer).
const INSTALL_KEY = "zorel.installation"
export async function installationId(): Promise<string> {
  const kept = await SecureStore.getItemAsync(INSTALL_KEY, OPTIONS)
  if (kept) return kept
  const made = [...getRandomBytes(16)].map((b) => b.toString(16).padStart(2, "0")).join("")
  await SecureStore.setItemAsync(INSTALL_KEY, made, OPTIONS)
  return made
}
