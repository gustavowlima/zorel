import { read, write } from "../../platform/local-store"

/** Who last signed in from this browser: greeted by name, asked only for the password. "Switch" forgets them. */
export interface LastPerson {
  name: string
  email: string
}

const KEY = "zorel.last-person"

export function lastPerson(): LastPerson | undefined {
  try {
    const saved = JSON.parse(read(KEY) ?? "null") as Partial<LastPerson> | null
    return typeof saved?.name === "string" && saved.name && typeof saved.email === "string" && saved.email ? { name: saved.name, email: saved.email } : undefined
  } catch {
    return undefined
  }
}

export const keepPerson = (person: LastPerson | undefined) => write(KEY, person ? JSON.stringify(person) : null)
