// The phone's own lock before a decision (design spec §5.6, decision 8): Face ID, a fingerprint or the phone's
// passcode, whatever the person set up. Approving needs it; declining doesn't.
import * as LocalAuthentication from "expo-local-authentication"

export type Unlock = "face" | "fingerprint" | "passcode" | "none"

// What the phone can confirm with, to name the button ("Approve with Face ID").
export async function unlockKind(): Promise<Unlock> {
  const level = await LocalAuthentication.getEnrolledLevelAsync()
  if (level === LocalAuthentication.SecurityLevel.NONE) return "none"
  const enrolled = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync())
  if (!enrolled) return "passcode"
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync()
  if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return "face"
  if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return "fingerprint"
  return "passcode"
}

// Asks the system to confirm it's the person; the passcode stays as the fallback.
export async function confirmIdentity(prompt: string, cancel: string): Promise<"ok" | "failed" | "none"> {
  if ((await unlockKind()) === "none") return "none"
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: prompt, cancelLabel: cancel, disableDeviceFallback: false })
  return result.success ? "ok" : "failed"
}
