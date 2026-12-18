// Which artifacts a reply made or changed: the ids its artifact steps carry as `{"artifact": id}`, once each, in order.
import type { Step } from "../types"

const WRITES = /^zorel_(artifact|doc|sheet|board|table)_/

function idOf(step: Step): string | undefined {
  if (step.status !== "ok" || !WRITES.test(step.tool)) return undefined
  try {
    const id = (JSON.parse(step.args) as { artifact?: unknown } | null)?.artifact
    return typeof id === "string" && id !== "" ? id : undefined
  } catch {
    return undefined // a step recovered after a restart keeps its args cut short: no card
  }
}

export const artifactsOf = (steps: ReadonlyArray<Step>): string[] => [...new Set(steps.flatMap((s) => idOf(s) ?? []))]
