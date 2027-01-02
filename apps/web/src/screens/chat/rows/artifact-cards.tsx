// The artifacts an agent made or changed in a reply, as the cards of the Artifacts screen; one opens in a dialog over the
// chat. The reply's steps carry each artifact's id (apps/server turn-tools/tool-effects.ts endArtifactStep); what the card shows is
// read from the engine, so it follows later edits, and one in the trash or no longer shared with the person draws nothing.
import { artifactsOf } from "@zorel/client"
import { formatAge } from "@zorel/i18n"
import { AgentFace, ArtifactCard, PersonAvatar, cx } from "@zorel/ui"
import { shownOf } from "../../../artifacts/shared/shown-title"
import { m } from "../../../artifacts/shell/messages"
import { useWho } from "../../../artifacts/shell/use-who"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { KIND_ICON } from "../../artifacts/kind-icons"
import { Preview } from "../../artifacts/previews"
import { pagesRun } from "../../../components/viewers/page-frame"
import { useChatCtx } from "../chat-context"
import type { Message } from "../types"
import { LivePage } from "./live-page"
import { BARE } from "./parts"

const SIZE = "w-full"

function OneCard({ id, find }: { id: string; find: ReturnType<typeof useWho>["find"] }) {
  const ctx = useChatCtx()
  const { state } = useResource(() => engine.artifacts.get(id), ["artifacts"])
  if (state.kind === "loading") return <div className="h-56.5 w-full rounded-card border border-border bg-surface" aria-hidden />
  if (state.kind === "failed" || state.data.trashedAt !== null) return null
  const a = state.data
  if (a.kind === "html" && pagesRun()) return <LivePage page={a} title={shownOf(a)} onOpen={() => ctx.actions.openArtifact(a.id)} />
  const who = find(a.ownerType, a.ownerId)
  return (
    <ArtifactCard
      className={SIZE}
      id={a.id}
      title={shownOf(a)}
      kind={m(`kind.${a.kind}` as "kind.document")}
      kindIcon={KIND_ICON[a.kind]}
      kindId={a.kind}
      avatar={a.ownerType === "agent" ? <AgentFace name={who.name} color={who.color} size={18} /> : <PersonAvatar name={who.name} color={who.color} size={18} />}
      owner={who.name}
      place={ctx.record?.title ?? ""}
      time={formatAge(a.updatedAt)}
      preview={<Preview artifact={a} />}
      onOpen={() => ctx.actions.openArtifact(a.id)}
    />
  )
}

/** The same as one quiet line: its kind, its title. */
export function ArtifactLine({ id }: { id: string }) {
  const { actions } = useChatCtx()
  const { state } = useResource(() => engine.artifacts.get(id), ["artifacts"])
  if (state.kind !== "ready" || state.data.trashedAt !== null) return null
  const Icon = KIND_ICON[state.data.kind]
  return (
    <button type="button" className={cx(BARE, "flex min-h-(--control-h) w-full items-center gap-2.5 rounded-control bg-control px-3 text-body-sm hover:bg-bg-control-hover touch:min-h-11")} onClick={() => actions.openArtifact(id)}>
      <Icon size={16} className="flex-none text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{shownOf(state.data)}</span>
      <span className="flex-none text-small text-fg-dim">{m(`kind.${state.data.kind}` as "kind.document")}</span>
    </button>
  )
}

function Cards({ ids }: { ids: readonly string[] }) {
  const { find } = useWho()
  return (
    <>
      {ids.map((id) => <OneCard key={id} id={id} find={find} />)}
    </>
  )
}

export function ArtifactCards({ message }: { message: Message }) {
  const { beside } = useChatCtx()
  const ids = artifactsOf(message.steps).filter((id) => id !== beside)
  return ids.length > 0 ? <Cards ids={ids} /> : null
}
