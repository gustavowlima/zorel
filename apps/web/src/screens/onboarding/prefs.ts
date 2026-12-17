// What the first run keeps on this computer: the name the person gave and whether the guide is over.
import { read, write } from "../../platform/local-store"

const KEYS = { name: "zorel.personName", done: "zorel.firstRunDone" } as const

export const personName = (): string => read(KEYS.name) ?? ""
export const savePersonName = (name: string) => write(KEYS.name, name)
/** Skipped or finished here: it doesn't open by itself again. */
export const firstRunDone = (): boolean => read(KEYS.done) === "1"
export const saveFirstRunDone = () => write(KEYS.done, "1")
