// What the routines screens read around the routines: agents, connectors, the chats that wait, the person's time.
import { useResource, type Resource } from "../../state/resource"
import { engine } from "../../engine"

export type Routine = Awaited<ReturnType<typeof engine.routines.list>>[number]
export type Run = Awaited<ReturnType<typeof engine.routines.history>>[number]
export type Agent = Awaited<ReturnType<typeof engine.agents.list>>[number]
export type Server = Awaited<ReturnType<typeof engine.routines.servers>>[number]
export type Week = Awaited<ReturnType<typeof engine.routines.week>>

export interface Around {
  routines: Routine[]
  agents: Agent[]
  servers: Server[]
  /** Chats with an approval open: a routine in one is waiting for the person. */
  waiting: Set<string>
  /** Minutes after midnight the person's day usually starts. */
  dayStart: number
  quiet: { from: number; to: number } | null
  /** The zone schedules are read in. */
  timeZone?: string
}

const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))

/** Everything the agenda and the week need, loaded together; reloads when routines or agents change. */
export function useAround(): { state: Resource<Around>; reload: () => void } {
  return useResource<Around>(async () => {
    const [routines, agents, servers, waiting, time] = await Promise.all([
      engine.routines.list(),
      engine.agents.list(),
      engine.routines.servers(),
      engine.routines.waitingChats().catch(() => [] as string[]),
      engine.routines.time()
    ])
    return {
      routines: [...routines],
      agents: [...agents],
      servers: [...servers],
      waiting: new Set(waiting),
      dayStart: time.dayStartMinutes,
      timeZone: time.timeZone,
      quiet: time.quietHours ? { from: minutes(time.quietHours.from), to: minutes(time.quietHours.to) } : null
    }
  }, ["routines", "agents"], "routines.overview")
}

export const agentName = (agents: readonly Agent[], id: string) => agents.find((a) => a.id === id)?.name ?? "?"
export const agentLook = (agents: readonly Agent[], id: string) => {
  const i = agents.findIndex((a) => a.id === id)
  return { name: agentName(agents, id), color: agents[i]?.color ?? null, position: Math.max(0, i) }
}
