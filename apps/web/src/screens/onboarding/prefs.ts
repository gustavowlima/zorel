// What the first run keeps on this computer: the name the person gave and whether the guide is over.
import { read, write } from "../../platform/local-store"

const KEYS = { name: "zorel.personName", done: "zorel.firstRunDone" } as const

// On a team server the name is kept per account, so another one signing in on this browser never sees it. Without an
// account id (this computer's own engine) there is one name. Each server is its own origin, with its own storage.
const nameKey = (accountId?: string) => (accountId ? `${KEYS.name}.${accountId}` : KEYS.name)
export const personName = (accountId?: string): string => read(nameKey(accountId)) ?? ""
export const savePersonName = (name: string, accountId?: string) => write(nameKey(accountId), name)
/** Skipped or finished here: it doesn't open by itself again. */
export const firstRunDone = (): boolean => read(KEYS.done) === "1"
export const saveFirstRunDone = () => write(KEYS.done, "1")

/** The answers so far, kept while the person is away on the providers' page. For this tab only, and read once. */
const DRAFT = "zorel.firstRunDraft"
export const keepDraft = (draft: unknown) => write(DRAFT, JSON.stringify(draft), sessionStorage)
export const dropDraft = () => write(DRAFT, null, sessionStorage)
export function readDraft<T>(): T | null {
  try {
    return JSON.parse(read(DRAFT, sessionStorage) ?? "null") as T | null
  } catch {
    return null
  }
}
