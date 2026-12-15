// Chooses what to embed: an artifact of the person (searched), then optionally a part of it (a page or a section of a document),
// or a pasted link. Gives back an `ArtifactRef`: "live" by default (Keep updated is on), "card" (frozen) when it is turned off. The caller stores it.
import type { ArtifactKind, ArtifactMeta, ArtifactRef } from "@zorel/client"
import { Button, CenterSpinner, Dialog, EmptyState, Field, SearchField, Select, Switch } from "@zorel/ui"
import { FileIcon } from "@zorel/icons"
import { useEffect, useMemo, useState } from "react"
import { KIND_ICON } from "../../../screens/artifacts/kind-icons"
import { useArtifacts, useDebounced } from "../../../screens/artifacts/use-artifacts"
import { artifactBytes } from "../../shell/bytes"
import { docTargets, type TargetOption, WHOLE_TARGET } from "./embed-targets"
import { m } from "./messages"
import { refOfLink } from "./ref-address"

export interface EmbedPickerProps {
  isOpen: boolean
  onClose: () => void
  onPick: (ref: ArtifactRef) => void
  /** The artifact being edited: it is left out of the list (an artifact never embeds itself). */
  exclude?: string
}

/** The targets of a picked artifact: only documents have structure for now (a board embeds whole). */
function useTargets(artifact: ArtifactMeta | null): TargetOption[] {
  const [options, setOptions] = useState<TargetOption[]>([])
  useEffect(() => {
    setOptions([])
    if (artifact?.kind !== "document") return
    let live = true
    artifactBytes(artifact.id)
      .then((bytes) => live && setOptions(docTargets(new Uint8Array(bytes))))
      .catch(() => undefined) // no parts to offer: the whole artifact stays
    return () => {
      live = false
    }
  }, [artifact?.id, artifact?.kind])
  return options
}

export function EmbedPicker({ isOpen, onClose, onPick, exclude }: EmbedPickerProps) {
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<ArtifactMeta | null>(null)
  const [targetId, setTargetId] = useState(WHOLE_TARGET)
  const [link, setLink] = useState("")
  const [live, setLive] = useState(true)
  const { state } = useArtifacts(useDebounced(query), false)
  const options = useTargets(picked)
  const pasted = link.trim() ? refOfLink(link, live ? "live" : "card") : null
  const mode = live ? "live" : "card"
  const chosen = options.find((o) => o.id === targetId)?.target
  const result: ArtifactRef | null = pasted ?? (picked ? { artifact: picked.id, ...(chosen && { target: chosen }), mode } : null)
  const items = useMemo(() => (state.kind === "ready" ? state.data.filter((a) => a.id !== exclude) : []), [state, exclude])

  const done = () => result && (onPick(result), onClose())
  return (
    <Dialog title={m("pickerTitle")} isOpen={isOpen} onClose={onClose} size="md">
      <div className="flex flex-col gap-3">
        <SearchField label={m("search")} value={query} onChange={setQuery} size="sm" fill />
        <div className="flex max-h-55 flex-col gap-0.5 overflow-y-auto rounded-block bg-field p-(--inset-card)" role="listbox" aria-label={m("search")}>
          {state.kind === "loading" && <CenterSpinner label={m("loadingList")} />}
          {items.map((a) => {
            const Icon = KIND_ICON[a.kind as ArtifactKind] ?? FileIcon
            return (
              <button key={a.id} type="button" role="option" aria-selected={picked?.id === a.id} className="flex min-h-(--menu-row-h) cursor-pointer items-center gap-2 rounded-[calc(var(--radius-block)-var(--inset-card))] bg-transparent px-2 text-start text-small text-fg outline-none [font:inherit] hover:bg-control focus-visible:bg-control aria-selected:bg-accent-soft [&>svg]:text-(--kind)" data-kind={a.kind} onClick={() => (setPicked(a), setTargetId(WHOLE_TARGET))}>
                <Icon size={16} aria-hidden />
                <span className="truncate">{a.title || m("untitled")}</span>
              </button>
            )
          })}
        </div>
        {state.kind === "ready" && items.length === 0 && <EmptyState compact scene="artifacts" title={m("noResults")} />}
        {options.length > 1 && <Select label={m("whatPart")} size="sm" options={options.map((o) => ({ id: o.id, label: o.label }))} value={targetId} onChange={setTargetId} />}
        <Field label={m("pasteLink")} description={m("pasteHint")} size="sm" value={link} onChange={setLink} error={link.trim() && !pasted ? m("badLink") : undefined} />
        <Switch isSelected={live} onChange={setLive}>{m("keepUpdated")}</Switch>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onPress={onClose}>{m("cancel")}</Button>
          <Button variant="primary" size="sm" isDisabled={!result} onPress={done}>{m("embed")}</Button>
        </div>
      </div>
    </Dialog>
  )
}
