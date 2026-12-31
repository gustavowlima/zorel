// The Steps and Results tabs. Steps: each request the team split into parts, as a timeline (a line opens the part beside the
// chat, what it asks is answered from its button), with the results under it: what the replies made or changed. Artifacts: only the artifacts among them.
// Both read the chat's own state, so they say what the conversation says.
import { artifactsOf } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { Check, ChevronRight, Diff, type ZIcon } from "@zorel/icons"
import { cx, iconTileStyles } from "@zorel/ui"
import { shownOf } from "../../../artifacts/shared/shown-title"
import { m as artifactText } from "../../../artifacts/shell/messages"
import { useWho } from "../../../artifacts/shell/use-who"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { KIND_ICON } from "../../artifacts/kind-icons"
import { useChatCtx } from "../chat-context"
import { m as chatText } from "../messages"
import { agentName } from "../model/labels"
import { type Part, tookOf, type Work } from "../model/works"
import { AnswerButton } from "../rows/answer-dialog"
import { Elapsed, PartState, spent } from "../rows/work-card"
import { m } from "./messages"
import type { Message } from "../types"
import type { ChangedTurn } from "./types"
import { Delta, Text } from "./ui"

const RING = "grid size-4.5 place-items-center rounded-full border-[1.5px]"

function Mark({ state }: { state: Part["state"] }) {
  if (state === "ready") {
    return (
      <span className="grid size-4.5 place-items-center rounded-full bg-success-soft text-success" aria-hidden>
        <Check size={12} />
      </span>
    )
  }
  const tone = state === "needs" ? "border-warning" : state === "working" ? "border-success" : "border-fg-dim"
  return (
    <span className={cx(RING, tone)} aria-hidden>
      {(state === "needs" || state === "working") && <span className={cx("size-1.5 rounded-full", state === "needs" ? "bg-warning" : "bg-success")} />}
    </span>
  )
}

const STATE_TONE: Partial<Record<Part["state"], string>> = { needs: "text-warning", failed: "text-danger", blocked: "text-danger" }

function Step({ part }: { part: Part }) {
  const { agents, actions } = useChatCtx()
  const { task, state, approval } = part
  const names = part.agentIds.map((id) => agentName(agents, id)).join(", ")
  // A part that is done says how long it took in place of the word (a review says its verdict).
  const took = tookOf(part)
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0 after:absolute after:top-6.5 after:bottom-1 after:left-2.25 after:w-px after:bg-border last:after:hidden">
      <span className="mt-0.5 flex-none">
        <Mark state={state} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <button type="button" className="-mx-2 -my-1 flex w-[calc(100%+1rem)] cursor-default flex-col rounded-control bg-transparent px-2 py-1 text-left [font:inherit] hover:bg-hover active:bg-select touch:min-h-11" onClick={() => actions.openPart(task.id)}>
          <span className="text-body-sm font-medium text-fg">{task.title}</span>
          <span className="flex max-w-full min-w-0 items-baseline gap-1 text-small text-fg-muted tabular-nums">
            <span className="min-w-0 truncate">{names}</span>
            <span aria-hidden>·</span>
            {took ? (
              <>
                <span className="sr-only">{chatText("part_ready")}</span>
                <span className="flex-none">{spent(took)}</span>
              </>
            ) : (
              <span className={cx("flex min-w-0", STATE_TONE[state])}>
                <PartState part={part} />
              </span>
            )}
            {state === "working" && (
              <>
                <span aria-hidden>·</span>
                <Elapsed since={task.createdAt} />
              </>
            )}
          </span>
        </button>
        {approval ? <AnswerButton approval={approval} about={task.title} onPress={() => actions.answer(approval.id)} /> : null}
      </div>
    </li>
  )
}

/** One request and its parts. A finished one that is not the latest starts folded. */
function Plan({ work, latest }: { work: Work; latest: boolean }) {
  return (
    <details className="group" open={latest || !work.ended}>
      <summary className="-mx-2 flex cursor-default list-none flex-col rounded-control px-2 py-1 hover:bg-hover [&::-webkit-details-marker]:hidden">
        <h2 className="m-0 text-body leading-body font-semibold text-fg">{work.title}</h2>
        <span className="text-small text-fg-muted tabular-nums">
          {m("stepsReady", { ready: work.ready, total: work.total })} · {formatAge(work.startedAt)}
        </span>
      </summary>
      <ol className="m-0 mt-4 list-none p-0">
        {work.parts.map((part) => (
          <Step key={part.task.id} part={part} />
        ))}
      </ol>
    </details>
  )
}

interface ResultsProps {
  turns: readonly ChangedTurn[]
  onShowChanges: () => void
}

export function StepsTab(props: ResultsProps) {
  const { works } = useChatCtx()
  const newest = [...works].reverse()
  return (
    <div className="flex flex-col gap-7 px-4 py-4">
      {newest.length === 0 ? <Text className="text-small">{m("noSteps")}</Text> : newest.map((work, i) => <Plan key={work.id} work={work} latest={i === 0} />)}
      <section className="flex flex-col gap-2" aria-label={m("results")}>
        <h2 className="m-0 text-small font-medium text-fg-muted">{m("results")}</h2>
        <Results {...props} />
      </section>
    </div>
  )
}

/** The artifacts the replies made, the latest first. */
const madeIn = (messages: readonly Message[]) => [...new Set([...messages].reverse().flatMap((message) => artifactsOf(message.steps)))]

export function ArtifactsTab() {
  const { chat } = useChatCtx()
  const ids = madeIn(chat.messages)
  return (
    <div className="px-4 py-2">
      {ids.length === 0 ? <Text className="py-2 text-small">{m("noArtifacts")}</Text> : <ul className="m-0 flex list-none flex-col p-0">{ids.map((id) => <Made key={id} id={id} />)}</ul>}
    </div>
  )
}

function Results({ turns, onShowChanges }: ResultsProps) {
  const { chat } = useChatCtx()
  const ids = madeIn(chat.messages)
  const live = turns.filter((turn) => turn.revertedAt === null)
  const changes = live.flatMap((turn) => turn.changes)
  if (ids.length === 0 && changes.length === 0) return <Text className="text-small">{m("noResults")}</Text>
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {ids.map((id) => (
        <Made key={id} id={id} />
      ))}
      {changes.length > 0 && (
        <Row icon={Diff} title={m("fileChanges")} onPress={onShowChanges}>
          {t("workspace.filesChanged", { count: new Set(changes.map((c) => c.path)).size })}
          <span aria-hidden>·</span>
          <Delta added={changes.reduce((sum, c) => sum + c.added, 0)} removed={changes.reduce((sum, c) => sum + c.removed, 0)} />
        </Row>
      )}
    </ul>
  )
}

/** One artifact: what the chat's card shows, as a line. One in the trash, or no longer shared with the person, draws nothing. */
function Made({ id }: { id: string }) {
  const { actions } = useChatCtx()
  const { find } = useWho()
  const { state } = useResource(() => engine.artifacts.get(id), ["artifacts"])
  if (state.kind !== "ready" || state.data.trashedAt !== null) return null
  const a = state.data
  return (
    <Row icon={KIND_ICON[a.kind]} kind={a.kind} title={shownOf(a)} onPress={() => actions.openArtifact(a.id)}>
      <span className="min-w-0 truncate">
        {artifactText(`kind.${a.kind}` as "kind.document")} · {find(a.ownerType, a.ownerId).name}
      </span>
    </Row>
  )
}

function Row({ icon: Icon, kind, title, onPress, children }: { icon: ZIcon; kind?: string; title: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] cursor-default items-center gap-3.5 rounded-control bg-transparent px-2 py-1.5 text-left [font:inherit] hover:bg-hover active:bg-select" onClick={onPress}>
        <span data-kind={kind} className={iconTileStyles}>
          <Icon size={16} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body-sm font-medium text-fg">{title}</span>
          <span className="flex min-w-0 items-baseline gap-1 text-small text-fg-muted">{children}</span>
        </span>
        <ChevronRight size={16} aria-hidden className="flex-none text-fg-muted" />
      </button>
    </li>
  )
}
