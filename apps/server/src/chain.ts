// Hand-offs between agents (runtime.ts chain): what an agent's reply sets going, decided here as a pure function of
// what the runtime read. The runtime only reads the state, calls planChain / closeRoundPlan and applies the result.
import type { ChainStop } from "@zorel/contracts/events"
import { mentionTitle, sameWork, taskTitle } from "./tasks"

// A reply calls at most MAX_MENTIONS teammates (the rest are named in a "mentions" stop). MAX_STALL rounds in a row
// with no progress stop the chain; so do MAX_CHAIN_TURNS chained turns after a message of yours, an agent repeating
// its own reply SAME_STOP times, or CHAIN_QUIET_MS of chaining without you.
export const MAX_MENTIONS = 3
export const MAX_STALL = 3
export const MAX_CHAIN_TURNS = 30
export const SAME_STOP = 3
export const CHAIN_QUIET_MS = 2 * 60 * 60_000

type Who = { readonly id: string }
type Work = { readonly agentId: string; readonly byAgentId: string | null; readonly title: string }
export type ChainState = { readonly spent: number; readonly stall: number; readonly since: number }

export type ChainInput<A extends Who> = {
  readonly from: A | undefined // the agent that replied (none: the turn failed)
  readonly text: string
  readonly named: ReadonlyArray<A> // the teammates its reply mentions, in order (itself and those it gave a task left out)
  readonly calls: number // @team calls it made (each one routed turn)
  readonly round: { readonly askerId: string | null } | undefined // the round it answered in, while that still waits
  readonly afterMention: (a: A) => string // the words after a's @handle
  readonly open: ReadonlyArray<Work> // open tasks of the chat
  readonly done: ReadonlyArray<Work> // tasks closed as done since your last message
  readonly state: ChainState
  readonly lastReplies: ReadonlyArray<string> // its own last SAME_STOP replies, this one included
  readonly now: number
}

export type ChainPlan<A extends Who> = {
  readonly run: ReadonlyArray<{ readonly agent: A; readonly title: string | undefined }> // title: new work (a task); none: a report back
  readonly repeats: ReadonlyArray<A> // asked again for open or done work: not run
  readonly dropped: ReadonlyArray<A> // named past MAX_MENTIONS: not run
  readonly covers: boolean // it called its round's asker back: that round needs no wrap-up
  readonly opensRound: boolean // a first hand-off (not one made while answering): the asker wraps up when all answered
  readonly newWork: boolean // an answer in a round that opens new work: progress
  readonly stop: ChainStop | undefined // the chain stops here: nothing in run or calls goes
}

// The same words, ignoring case and spacing, every time.
export const repliesRepeat = (replies: ReadonlyArray<string>, times: number) =>
  replies.length >= times && replies.slice(-times).every((r) => sameWork(r, replies.at(-1)!))

export function planChain<A extends Who>(i: ChainInput<A>): ChainPlan<A> {
  const next = i.named.slice(0, MAX_MENTIONS)
  const asker = i.round?.askerId
  const run: Array<{ agent: A; title: string | undefined }> = []
  const repeats: A[] = []
  for (const a of next) {
    if (!i.from || a.id === asker) {
      run.push({ agent: a, title: undefined })
      continue
    }
    const title = mentionTitle(i.afterMention(a)) || taskTitle(i.text)
    const same = (t: Work) => t.agentId === a.id && t.byAgentId === i.from!.id && sameWork(t.title, title)
    if (i.open.some(same) || i.done.some(same)) repeats.push(a)
    else run.push({ agent: a, title })
  }
  const turns = run.length + i.calls
  // The first check that holds is the reason; the order is the order of precedence.
  const checks: ReadonlyArray<readonly [ChainStop, boolean]> = [
    ["stall", run.length > 0 && i.state.stall >= MAX_STALL],
    ["same", !!i.from && repliesRepeat(i.lastReplies, SAME_STOP)],
    ["time", i.state.since > 0 && i.now - i.state.since > CHAIN_QUIET_MS],
    ["budget", i.state.spent + turns > MAX_CHAIN_TURNS]
  ]
  return {
    run,
    repeats,
    dropped: i.named.slice(MAX_MENTIONS),
    covers: !!asker && next.some((a) => a.id === asker),
    opensRound: !i.round && !!i.from && run.length > 0,
    newWork: !!i.round && run.some((r) => r.title !== undefined),
    stop: turns === 0 ? undefined : checks.find(([, hit]) => hit)?.[0]
  }
}

// A goal is open and nobody works (spec 058): its agent is called again, up to MAX_STALL times with nothing new started or
// finished in between.
export const followUpPlan = (state: ChainState): "call" | "stall" => (state.stall >= MAX_STALL ? "stall" : "call")

// The round's last answer came in: it counts once toward MAX_STALL, however many answered; the asker wraps up unless a
// teammate already called it back, and only within the budget.
export function closeRoundPlan(round: { readonly covered: boolean; readonly progress: boolean }, spent: number): { readonly wrapUp: boolean; readonly overBudget: boolean } {
  const wants = !round.covered
  const overBudget = wants && spent + 1 > MAX_CHAIN_TURNS
  return { wrapUp: wants && !overBudget, overBudget }
}
