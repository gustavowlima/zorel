// What the three views share: the memories, and the names of whoever owns them (spec 036). The shell reads them once and
// each view reads them from here, so a fact changed in one view is changed in the others.
import { createContext, useContext } from "react"
import { engine } from "../../engine"
import { type ListName, useResource } from "../../state/resource"
import { type Memory, noOwners, type Owners } from "./types"

interface MemoryData {
  memories: readonly Memory[]
  /** The first read has not answered yet. */
  loading: boolean
  /** The read failed (the facts shown, if any, are the last that came). */
  failed: boolean
  reload: () => void
  owners: Owners
}

export const MemoryContext = createContext<MemoryData | null>(null)

export function useMemoryData(): MemoryData {
  const data = useContext(MemoryContext)
  if (!data) throw new Error("useMemoryData outside the memory screen")
  return data
}

const OWNER_LISTS: readonly ListName[] = ["agents", "projects", "chats"]

/** Reads the memories and the owners' names; the screen's shell provides the result. */
export function useLoadedMemory(): MemoryData {
  const memories = useResource(() => engine.memory.list(), ["memories"], "memory.facts")
  const owners = useResource(
    async (): Promise<Owners> => {
      const [agents, projects, chats] = await Promise.all([engine.memory.agents(), engine.memory.projects(), engine.memory.chats()])
      return { agents, projects, chats }
    },
    OWNER_LISTS,
    "memory.owners"
  )
  return {
    memories: memories.state.kind === "ready" ? memories.state.data : [],
    loading: memories.state.kind === "loading",
    failed: memories.state.kind === "failed",
    reload: memories.reload,
    // Without names a scope reads "Removed" or its id: the screen still works.
    owners: owners.state.kind === "ready" ? owners.state.data : noOwners
  }
}
