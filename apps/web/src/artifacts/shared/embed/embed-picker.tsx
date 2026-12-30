// Chooses what to embed: an artifact of the person (searched), then optionally a part of it (a page or a section of a document),
// or a link pasted in the same field. Gives back an `ArtifactRef`: "live" by default (Keep updated is on), "card" (frozen) when it is turned off. The caller stores it.
import type { ArtifactKind, ArtifactMeta, ArtifactRef } from "@zorel/client"
import { Button, CenterSpinner, Dialog, DialogActions, EmptyRow, MenuList, MenuRow, SearchField, SelectField, SettingRow, SettingsCard, Switch } from "@zorel/ui"
import { FileIcon } from "@zorel/icons"
import { formatAge } from "@zorel/i18n"
import { useEffect, useMemo, useState } from "react"
import { FadeScroll } from "../../../components/fade-scroll"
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

/** An address typed in the search field is a link, not a name. */
const isLink = (text: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(text.trim())

export function EmbedPicker({ isOpen, onClose, onPick, exclude }: EmbedPickerProps) {
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<ArtifactMeta | null>(null)
  const [targetId, setTargetId] = useState(WHOLE_TARGET)
  const [live, setLive] = useState(true)
  const { state } = useArtifacts(useDebounced(isLink(query) ? "" : query), false)
  const options = useTargets(picked)
  const mode = live ? "live" : "card"
  const linked = isLink(query)
  const pasted = linked ? refOfLink(query, mode) : null
  const chosen = options.find((o) => o.id === targetId)?.target
  const result: ArtifactRef | null = linked ? pasted : (picked ? { artifact: picked.id, ...(chosen && { target: chosen }), mode } : null)
  const items = useMemo(() => (state.kind === "ready" ? state.data.filter((a) => a.id !== exclude) : []), [state, exclude])

  const done = () => result && (onPick(result), onClose())
  return (
    <Dialog title={m("pickerTitle")} isOpen={isOpen} onClose={onClose} size="md">
      <div className="flex flex-col gap-4">
        <SearchField label={m("search")} value={query} onChange={setQuery} fill autoFocus />
        {linked ? <EmptyRow title={pasted ? m("goodLink") : m("badLink")} /> : state.kind === "ready" && items.length === 0 ? <EmptyRow title={m("noResults")} /> : (
          <FadeScroll className="max-h-64 rounded-block border border-border bg-surface p-(--inset-card)">
            {state.kind === "loading" && <CenterSpinner label={m("loadingList")} />}
            <MenuList label={m("search")} role="listbox">
              {items.map((a) => (
                <MenuRow key={a.id} role="option" icon={KIND_ICON[a.kind as ArtifactKind] ?? FileIcon} kindId={a.kind} label={a.title || m("untitled")} trailing={formatAge(a.updatedAt)} checked={picked?.id === a.id}
                  active={picked?.id === a.id} onPress={() => (setPicked(a), setTargetId(WHOLE_TARGET))} />
              ))}
            </MenuList>
          </FadeScroll>
        )}
        {!linked && options.length > 1 && <SelectField label={m("whatPart")} options={options.map((o) => ({ id: o.id, label: o.label }))} value={targetId} onChange={setTargetId} />}
        <SettingsCard><SettingRow title={m("keepUpdated")} hint={m("keepUpdatedHint")} control={<Switch aria-label={m("keepUpdated")} isSelected={live} onChange={setLive}>{""}</Switch>} /></SettingsCard>
        <DialogActions>
          <Button onPress={onClose}>{m("cancel")}</Button>
          <Button variant="primary" isDisabled={!result} onPress={done}>{m("embed")}</Button>
        </DialogActions>
      </div>
    </Dialog>
  )
}
