// What the first run keeps on this computer: the name the person gave, whether they skipped, and the choices only the
// desktop shell can apply (open at login). HACK: the GPUI client kept these in its prefs file; until the shell slice owns the
// app's preferences they live in localStorage under these keys, and the shell reads them.
const KEYS = { name: "zorel.personName", skipped: "zorel.firstRunSkipped", login: "zorel.openAtLogin" } as const

const read = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null // storage blocked
  }
}
const write = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch (error) {
    console.error("onboarding prefs:", error)
  }
}

export const personName = (): string => read(KEYS.name) ?? ""
export const savePersonName = (name: string) => write(KEYS.name, name)
export const firstRunSkipped = (): boolean => read(KEYS.skipped) === "1"
export const saveFirstRunSkipped = () => write(KEYS.skipped, "1")
export const saveOpenAtLogin = (on: boolean) => write(KEYS.login, on ? "1" : "0")
