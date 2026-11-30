// What the first run keeps on this computer: the name the person gave, whether they skipped, and the choices only the
// desktop shell can apply (open at login). HACK: the GPUI client kept these in its prefs file; until the shell slice owns the
// app's preferences they live in localStorage under these keys, and the shell reads them.
const KEYS = { name: "zorel.personName", skipped: "zorel.firstRunSkipped", login: "zorel.openAtLogin" } as const

import { read, write } from "../../platform/local-store"

export const personName = (): string => read(KEYS.name) ?? ""
export const savePersonName = (name: string) => write(KEYS.name, name)
export const firstRunSkipped = (): boolean => read(KEYS.skipped) === "1"
export const saveFirstRunSkipped = () => write(KEYS.skipped, "1")
export const saveOpenAtLogin = (on: boolean) => write(KEYS.login, on ? "1" : "0")
