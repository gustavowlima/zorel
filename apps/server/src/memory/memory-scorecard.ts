// The memory scorecard: did the facts a reply carried hold up? Only active facts go into a prompt, so a fact a reply
// carried that is forgotten now was taken out after it was there. A fact replaced by a newer one is a correction (the
// person changed their mind); any other forgotten fact is one the person removed. Both are friction: the memory
// answered something the person didn't want kept. No text is read here: ids and states only.

export interface ScorecardReply {
  readonly memoryIds: ReadonlyArray<string> // the facts the reply's prompt carried
}

export interface ScorecardFact {
  readonly id: string
  readonly state: "pending" | "active" | "forgotten"
  readonly replaces: string | null // the older fact this one corrected
}

export interface MemoryScorecard {
  readonly replies: number // assistant replies that carried at least one fact
  readonly factsPerReply: number // mean facts carried, over those replies
  readonly facts: number // distinct facts carried
  readonly removed: number // carried, now forgotten, not replaced: the person took them out
  readonly corrected: number // carried, now forgotten, replaced by a newer fact
  readonly friction: number // (removed + corrected) / facts, 0 when no fact was carried
}

export function memoryScorecard(replies: ReadonlyArray<ScorecardReply>, facts: ReadonlyArray<ScorecardFact>): MemoryScorecard {
  const carried = replies.filter((r) => r.memoryIds.length > 0)
  const shown = new Set(carried.flatMap((r) => r.memoryIds))
  const replacedBy = new Set(facts.flatMap((f) => (f.replaces ? [f.replaces] : [])))
  const byId = new Map(facts.map((f) => [f.id, f]))
  let removed = 0
  let corrected = 0
  for (const id of shown) {
    if (byId.get(id)?.state !== "forgotten") continue
    if (replacedBy.has(id)) corrected++
    else removed++
  }
  const total = carried.reduce((n, r) => n + r.memoryIds.length, 0)
  return {
    replies: carried.length,
    factsPerReply: carried.length ? total / carried.length : 0,
    facts: shown.size,
    removed,
    corrected,
    friction: shown.size ? (removed + corrected) / shown.size : 0
  }
}
