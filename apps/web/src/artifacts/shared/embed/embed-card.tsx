// The card an embedded reference is drawn as, in every state (specs/044-artifacts/embedded-references.md section 6).
// `EmbedCard` resolves its reference itself; `EmbedCardView` takes a state already resolved (the board canvas and the doc own
// their batching); `EmbedCard.Root` + parts let a host compose its own layout. Tokens only; loading is the shared centred spinner.
import type { ArtifactKind, ArtifactRef, ResolvedRef } from "@zorel/client"
import { CenterSpinner, IconButton, cx } from "@zorel/ui"
import { CloudOff, ExternalLink, FileIcon, FileX, Globe, Link, Lock, Refresh, RotateRight, Trash, Unlink, type ZIcon } from "@zorel/icons"
import { createContext, type ReactNode, useContext, useEffect, useState } from "react"
import { platform } from "../../../platform"
import { KIND_ICON } from "../../../screens/artifacts/kind-icons"
import { m } from "./messages"
import { agoOf, linkOfRef, routeOfRef } from "./ref-address"
import { type EmbedState, useResolvedRef } from "./use-resolved-refs"

export interface EmbedCardViewProps {
  reference: ArtifactRef
  state: EmbedState
  resolved?: ResolvedRef
  /** Whether the person may change the embedding artifact: Unlink shows only then. */
  editable: boolean
  size?: "sm" | "md"
  onUnlink?: () => void
  /** Open the source; the default goes to the artifact's route with the target. */
  onOpen?: () => void
  onRetry?: () => void
  /** Asks the source again now (the Refresh button, for a card that is frozen or one that seems behind). */
  onRefresh?: () => void
}

const Ctx = createContext<EmbedCardViewProps | null>(null)
const useCard = (): EmbedCardViewProps => {
  const card = useContext(Ctx)
  if (!card) throw new Error("EmbedCard parts must be inside EmbedCard.Root")
  return card
}

const PROBLEM: Record<Exclude<EmbedState, "loading" | "ok">, { icon: ZIcon; text: Parameters<typeof m>[0] }> = {
  denied: { icon: Lock, text: "denied" },
  not_found: { icon: FileX, text: "notFound" },
  unreachable: { icon: CloudOff, text: "unreachable" },
  unsupported_origin: { icon: Globe, text: "unsupportedOrigin" }
}
const problemOf = (card: EmbedCardViewProps) => (card.state === "not_found" && card.resolved?.inTrash ? { icon: Trash, text: "inTrash" as const } : PROBLEM[card.state as keyof typeof PROBLEM])

/** The preview image through the platform (the page cannot hold the engine's secret), as an object URL; the card keeps its box meanwhile. */
function usePreviewUrl(url: string | undefined, etag: string | undefined): string | undefined {
  const [made, setMade] = useState<string>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `etag` is not read inside; a new etag means a changed preview, so it is downloaded again.
  useEffect(() => {
    if (!url) return
    let live = true
    let object: string | undefined
    platform
      .call<ArrayBuffer | number[]>("engine_download", { path: url })
      .then((raw) => {
        const bytes = new Uint8Array(raw)
        const type = bytes[0] === 0x52 ? "image/webp" : "image/svg+xml" // RIFF = WebP, else the engine's SVG
        object = URL.createObjectURL(new Blob([bytes], { type }))
        if (live) setMade(object)
      })
      .catch(() => undefined) // the kind icon stays: a preview is a nicety
    return () => {
      live = false
      if (object) URL.revokeObjectURL(object)
      setMade(undefined)
    }
  }, [url, etag])
  return made
}

// The preview's box: concentric with the card (its radius minus the card's inset); the small size is a shorter box.
const PREVIEW = "relative flex max-h-65 min-h-30 items-center justify-center overflow-hidden rounded-[calc(var(--radius-card)-var(--inset-card))] bg-field text-fg-muted group-data-[size=sm]/emb:max-h-30 group-data-[size=sm]/emb:min-h-18"

function Root({ children, ...card }: EmbedCardViewProps & { children: ReactNode }) {
  const name = card.state === "ok" && card.resolved?.title ? m("group", { title: card.resolved.title }) : m("groupPlain")
  return (
    <Ctx.Provider value={card}>
      {/* biome-ignore lint/a11y/useSemanticElements: a card wrapper; a fieldset's border, padding and min-width would change the layout. */}
      <div role="group" aria-label={name} aria-busy={card.state === "loading"} className="group/emb flex w-full flex-col gap-2 rounded-card border border-border bg-surface p-(--inset-card)" data-state={card.state} data-size={card.size ?? "md"}>
        {children}
      </div>
    </Ctx.Provider>
  )
}

function Preview() {
  const card = useCard()
  const preview = card.resolved?.preview
  const src = usePreviewUrl(card.state === "ok" ? preview?.url : undefined, card.resolved?.etag)
  const Kind = KIND_ICON[card.resolved?.kind as ArtifactKind] ?? FileIcon
  if (card.state === "loading") return <div className={PREVIEW}><CenterSpinner label={m("loading")} size={20} /></div>
  if (card.state === "ok")
    return (
      <div className={cx(PREVIEW, "group/preview")} data-kind={card.resolved?.kind} style={preview ? { aspectRatio: `${preview.w} / ${preview.h}` } : undefined}>
        {src ? <img src={src} alt="" className="block size-full object-contain" /> : <Kind size={28} aria-hidden className="text-fg-dim group-data-[kind]/preview:text-(--kind)" />}
      </div>
    )
  const { icon: Icon, text } = problemOf(card)!
  return (
    <div className={cx(PREVIEW, "flex-col gap-2 p-4 text-center text-small leading-small")} role={card.state === "unreachable" ? "alert" : "status"}>
      <Icon size={22} aria-hidden />
      <span>{m(text)}</span>
    </div>
  )
}

function Title() {
  const card = useCard()
  if (card.state !== "ok") return null
  return <span className="truncate text-small font-medium text-fg">{card.resolved?.title || m("untitled")}</span>
}

function Meta() {
  const card = useCard()
  if (card.state !== "ok") return null
  const Kind = KIND_ICON[card.resolved?.kind as ArtifactKind] ?? FileIcon
  const at = card.resolved?.updatedAt
  return (
    <span className="inline-flex items-center gap-1 text-label text-fg-muted [&>svg]:text-(--kind)" data-kind={card.resolved?.kind}>
      <Kind size={13} aria-hidden />
      {at !== undefined && <span>{m("updated", { when: agoOf(at) })}</span>}
    </span>
  )
}

function Actions() {
  const card = useCard()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])
  const open =
    card.onOpen ??
    (() => {
      window.location.hash = `#${routeOfRef(card.reference)}`
    })
  const copy = () => void navigator.clipboard?.writeText(linkOfRef(card.reference)).then(() => setCopied(true), () => undefined)
  const ok = card.state === "ok"
  return (
    <span className="ml-auto inline-flex flex-none items-center gap-0.5" role="toolbar" aria-label={m("groupPlain")}>
      {ok && <IconButton icon={ExternalLink} label={m("openSource")} onPress={open} />}
      {ok && card.onRefresh && <IconButton icon={Refresh} label={m("refresh")} onPress={card.onRefresh} />}
      {ok && <IconButton icon={Link} label={copied ? m("copied") : m("copyLink")} onPress={copy} />}
      {card.state === "unreachable" && <IconButton icon={RotateRight} label={m("retry")} onPress={card.onRetry} />}
      {card.editable && card.onUnlink && <IconButton icon={Unlink} label={m("unlink")} onPress={card.onUnlink} />}
      <span className="zr-visually-hidden" aria-live="polite">{copied ? m("copied") : ""}</span>
    </span>
  )
}

/** The default layout: preview, then title and meta beside the actions. */
export function EmbedCardView(props: EmbedCardViewProps) {
  return (
    <Root {...props}>
      <Preview />
      <div className="flex min-h-(--control-h-sm) items-center justify-between gap-2 pl-1.5">
        <span className="flex min-w-0 flex-col">
          <Title />
          <Meta />
        </span>
        <Actions />
      </div>
    </Root>
  )
}

export interface EmbedCardProps extends Omit<EmbedCardViewProps, "reference" | "state" | "resolved" | "onRetry" | "onRefresh"> {
  /** What to embed. (Named `reference`: `ref` is React's own prop.) */
  reference: ArtifactRef
  /** Compose your own layout from the parts; absent = the default one. */
  children?: ReactNode
}

/** A reference resolved through the shared batching store, drawn as a card. */
function EmbedCardBase({ reference, children, ...rest }: EmbedCardProps) {
  const { state, resolved, retry, refresh } = useResolvedRef(reference)
  const view = { ...rest, reference, state, resolved, onRetry: retry, onRefresh: refresh }
  return children ? <Root {...view}>{children}</Root> : <EmbedCardView {...view} />
}

export const EmbedCard = Object.assign(EmbedCardBase, { Root, Preview, Title, Meta, Actions })
