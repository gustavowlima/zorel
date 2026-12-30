// The last artifact that changed, leading the library: its kind, title, who and when, and a large live preview.
import { Preview } from "./previews"
import { m } from "./messages"
import { m as shell } from "../../artifacts/shell/messages"
import { shownOf } from "../../artifacts/shared/shown-title"
import type { ArtifactMeta } from "@zorel/client"
import { ago, dragOf, faceOf, type ArtifactContext } from "./artifact-list"
import { KIND_ICON } from "./kind-icons"

export function LeadCard({ artifact: a, selectedId, whoOf, placeOf, onOpen, onMenu, draggable }: ArtifactContext & { artifact: ArtifactMeta }) {
  const who = whoOf(a.ownerType, a.ownerId)
  const place = placeOf(a)
  const Kind = KIND_ICON[a.kind]
  return (
    <button
      type="button"
      {...dragOf(a, draggable)}
      data-artifact={a.id}
      data-kind={a.kind}
      aria-pressed={a.id === selectedId}
      className="zr-art-lead group grid w-full flex-none cursor-default grid-cols-2 overflow-hidden rounded-panel border border-border bg-surface p-0 text-left text-fg outline-none transition-colors duration-(--dur-fast) [font-family:inherit] hover:bg-hover active:bg-select aria-pressed:bg-select phone:grid-cols-1 motion-reduce:transition-none"
      onClick={(e) => onOpen(a, e.metaKey || e.ctrlKey)}
      onContextMenu={(e) => { e.preventDefault(); onMenu(a, e.clientX, e.clientY) }}
      onKeyDown={(e) => {
        if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return
        e.preventDefault()
        const box = e.currentTarget.getBoundingClientRect()
        onMenu(a, box.left + 16, box.top + 16)
      }}
    >
      <span className="flex min-w-0 flex-col items-start justify-center px-9 py-8 phone:px-4 phone:py-5">
        <span className="flex items-center gap-2 text-small leading-small text-fg-muted">
          <Kind size={16} strokeWidth={1.6} className="text-(color:--kind)" aria-hidden data-drag-icon="" />
          {shell(`kind.${a.kind}` as "kind.document")}
        </span>
        <span className="mt-2.5 line-clamp-2 text-headline leading-headline font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">{shownOf(a)}</span>
        <span className="zr-art-foot mt-5 mb-6 flex max-w-full min-w-0 items-center gap-2.5 text-small leading-small" title={`${who.name} · ${place ?? m("noPlace")}`}>
          <span className="inline-flex flex-none" aria-hidden>{faceOf(a, who, 24)}</span>
          <span className="min-w-0 truncate">
            <b className="font-semibold">{who.name}</b>
            <span className="text-fg-muted"> · {m("changed", { when: ago(a.updatedAt) })}{place && ` · ${place}`}</span>
          </span>
        </span>
        <span className="inline-flex h-9 items-center rounded-control bg-control px-4 text-body-sm font-medium group-hover:bg-(--color-bg-control-hover) phone:h-11">{m("resume")}</span>
      </span>
      <span className="block h-66 overflow-hidden bg-[color-mix(in_srgb,var(--kind)_9%,var(--color-bg-canvas))] px-10 pt-7 phone:order-first phone:h-48 phone:px-5 phone:pt-4.5" aria-hidden>
        <span className="zr-art-paper block h-full overflow-hidden rounded-t-item border border-b-0 border-border bg-raised shadow-paper [&>*]:size-full">
          <Preview artifact={a} />
        </span>
      </span>
    </button>
  )
}
