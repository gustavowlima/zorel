// The engine's approvals, and what waits on the person beside them (spec 036 phase 2, shell and inbox slice): the open
// and the expired requests, the decision, the tasks in "Your turn" and the routine steps that may have gone out.
import { DiaryEntry, Task } from "@zorel/contracts"
import { Approval } from "@zorel/contracts/events"
import { Schema } from "effect"
import type { Client } from "../client"

const UncertainStep = Schema.Struct({
  routineId: Schema.String,
  runId: Schema.String,
  stepId: Schema.String,
  nodeId: Schema.String,
  at: Schema.Number
})

type DecideOutcome = "approved" | "always" | "denied"

export const approvalsApi = (client: Client) => ({
  /** The open approvals and questions of every chat the person sees (RPC `approvals`). */
  open: () => client.rpc("approvals", undefined, Schema.Array(Approval)),
  /** The requests that ended unanswered in the last day (RPC `expiredApprovals`). */
  expired: () => client.rpc("expiredApprovals", undefined, Schema.Array(Approval)),
  /** Decides one request; `reason` is a question's answer or an "Ask me" step's edited text. */
  decide: (approvalId: string, outcome: DecideOutcome, reason?: string, actionHash?: string | null) =>
    client.rpc("decide", { approvalId, outcome, ...(reason !== undefined && { reason }), ...(actionHash && { actionHash }) }, Schema.Unknown).then(() => undefined),
  /** Tasks not closed yet: those the agent reported done are "Your turn". */
  openTasks: () => client.get("/api/tasks?open=1", Schema.Array(Task)),
  /** Marks a task done (the person reviewed what the agent reported). */
  closeTask: (id: string) => client.patch(`/api/tasks/${id}`, { closed: "done" }, Task),
  /** The latest closed tasks, newest first (the history). */
  closedTasks: () => client.get("/api/tasks?open=0&limit=100", Schema.Array(Task)),
  /** What happened to the person's agents in the last days, newest first (spec 059). */
  diary: () => client.get("/api/diary", Schema.Array(DiaryEntry)),
  /** Routine steps that may have sent something when the engine stopped: a "Check" card each. */
  uncertainSteps: () => client.get("/api/routine-steps/uncertain", Schema.Array(UncertainStep))
})
