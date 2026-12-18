// What the agent's latest run changed, from the saved versions (plan 3.3, 3.6): the room cuts a version at the start and at
// the end of every run, both carrying the run id. The card shows only while the newest version still belongs to that run
// (a person's edit afterwards moves on), and "Undo all" restores the start version.
import type { ArtifactVersion } from "@zorel/client"

export interface RunChange {
  /** Versions the run saved after its first: 1 for a plain edit. */
  readonly count: number
  /** The version before the run's changes: what "Undo all" restores. */
  readonly startVersion: number
}

export function runChange(versions: readonly ArtifactVersion[]): RunChange | null {
  const newest = versions.reduce<ArtifactVersion | null>((a, v) => (a && a.n > v.n ? a : v), null)
  if (!newest || newest.authorType !== "agent" || !newest.runId) return null
  const run = versions.filter((v) => v.runId === newest.runId).sort((a, b) => a.n - b.n)
  const start = run[0]!
  if (start.n === newest.n || start.sha256 === newest.sha256) return null // nothing changed (yet)
  return { count: run.length - 1, startVersion: start.n }
}
