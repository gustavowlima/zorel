// The new comment, floating where it was started (a pin and a one-line field that grows when typed in). It lives apart from the
// comments panel: placing a comment does not open the panel (that is the Comments button's job).
import type { ArtifactShare } from "@zorel/client"
import { FloatingPanel } from "@zorel/ui"
import { useMemo } from "react"
import type { Who } from "../shell/use-who"
import { anchorUi } from "./anchor-ui"
import { Composer } from "./composer"
import { type MentionTarget, mentionTargets } from "./mention-targets"
import { m } from "./messages"
import type { CommentsHost } from "./use-comments"

interface Props {
  host: CommentsHost
  find: (kind: "person" | "agent", id: string) => Who
  people: readonly Who[]
  agents: readonly Who[]
  share: ArtifactShare | undefined
  ownerType: "person" | "agent"
  ownerId: string
  onShare?: (() => void) | undefined
}

export function DraftBox({ host, find, people, agents, share, ownerType, ownerId, onShare }: Props) {
  const targets = useMemo<MentionTarget[]>(() => mentionTargets({ ownerType, ownerId }, share, people, agents), [ownerType, ownerId, share, people, agents])
  if (!host.draft || !host.canComment) return null
  const quote = anchorUi(host.draft.kind)?.quote(host.draft, host.editor())
  return (
    <FloatingPanel
      anchor={host.draftAt ?? { x: window.innerWidth / 2, y: window.innerHeight / 3 }}
      placement="bottom-start"
      gap={-14}
      bare
      closeOnBlur={false}
      onDismiss={host.cancelDraft}
      className="flex w-96 max-w-[90vw] items-start gap-2"
      role="dialog"
      aria-label={quote ? m("composeNew", { quote }) : m("composeNewNoQuote")}
    >
      {/* The pin: the comment's marker, where the box was opened. */}
      <span className="mt-1 size-8 flex-none rounded-t-full rounded-br-full bg-accent shadow-float" aria-hidden />
      <div className="min-w-0 flex-1">
        <Composer
          pill
          label={m("composeNewNoQuote")}
          placeholder={m("pillPlaceholder")}
          submitLabel={m("send")}
          targets={targets}
          find={find}
          autoFocus
          onShare={onShare}
          onCancel={host.cancelDraft}
          onSubmit={(text) => host.store.add(host.draft!, text, host.me).then(() => host.cancelDraft())}
        />
      </div>
    </FloatingPanel>
  )
}
