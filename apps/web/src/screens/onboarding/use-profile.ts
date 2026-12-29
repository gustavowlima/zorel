// Who the first run is talking to: the name already saved for this account, else the account's own name as a suggestion.
import { useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { personName, savePersonName } from "./prefs"

interface Profile {
  accountId?: string
  suggestion: string
}

async function loadProfile(): Promise<Profile | null> {
  try {
    const team = await engine.panels.team()
    if (!team) return { suggestion: personName() }
    const accountId = team.me.id
    return { accountId, suggestion: personName(accountId) || (team.members.find((m) => m.userId === accountId)?.name ?? "") }
  } catch (error) {
    // Who is signed in is unknown: suggest nothing and keep nothing, rather than risk someone else's name.
    console.warn("first run: the account wasn't read", error)
    return null
  }
}

export function useProfile() {
  const [typed, setTyped] = useState<string>() // undefined until the person types: a late answer never replaces their words
  const [suggestion, setSuggestion] = useState("")
  const profile = useRef<Promise<Profile | null>>(null)
  useEffect(() => {
    let live = true
    profile.current = loadProfile()
    void profile.current.then((p) => live && p && setSuggestion(p.suggestion))
    return () => {
      live = false
    }
  }, [])
  /** Keeps the name for this account; an empty one is not kept. */
  const save = () => {
    void profile.current?.then((p) => {
      const value = (typed ?? p?.suggestion ?? "").trim()
      if (p && value !== "") savePersonName(value, p.accountId)
    })
  }
  return { name: typed ?? suggestion, setName: setTyped, save }
}
