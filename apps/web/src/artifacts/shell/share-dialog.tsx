// Who may see and edit an artifact (or a folder, through ShareFrame): a level for the workspace, one for other agents, and a row per person or agent.
// Save sends the whole list (the engine checks who may change it); Cancel throws the draft away.
import type { ArtifactMeta, ArtifactShare } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, CenterSpinner, Dialog } from "@zorel/ui"
import { Link } from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { ShareEditor } from "./share-editor"
import { ShareError, ShareForm } from "./share-parts"
import { ShareLinks } from "./share-links"
import { sameShare, shareError } from "./share-draft"

interface FrameProps {
  title: string
  load: () => Promise<ArtifactShare>
  save: (share: ArtifactShare) => Promise<unknown>
  onClose: () => void
  /** Under the editor (public links), and a button at the start of the actions (copy link). */
  below?: ReactNode
  lead?: ReactNode
}

function Body({ initial, save, onClose, below, lead }: Pick<FrameProps, "save" | "onClose" | "below" | "lead"> & { initial: ArtifactShare }) {
  const [draft, setDraft] = useState<ArtifactShare>(initial)
  const [error, setError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const submit = () => {
    setSaving(true)
    save(draft).then(onClose, (e: unknown) => {
      setError(shareError(e))
      setSaving(false)
    })
  }
  return (
    <ShareForm>
      <ShareEditor draft={draft} onChange={setDraft} />
      {error && <ShareError>{error}</ShareError>}
      {below}
      <div className="zr-dialog-actions mt-2">
        {lead}
        <span className="flex-1" />
        <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={saving || sameShare(draft, initial)} onPress={submit}>{t("common.save")}</Button>
      </div>
    </ShareForm>
  )
}

/** The share dialog of anything that has a share (an artifact, a folder): load it, edit the draft, save the whole list. */
export function ShareFrame({ title, load, save, onClose, below, lead }: FrameProps) {
  const { state, reload } = useResource(load)
  return (
    <Dialog title={title} isOpen onClose={onClose} size="md">
      {state.kind === "loading" && <CenterSpinner label={m("loading")} />}
      {state.kind === "failed" && <Failed onRetry={reload} text={m("shareFailed")} detail={state.message} />}
      {state.kind === "ready" && <Body initial={state.data} save={save} onClose={onClose} below={below} lead={lead} />}
    </Dialog>
  )
}

export function ShareDialog({ artifact, onClose }: { artifact: ArtifactMeta; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  // The address of the artifact in the app: it opens for anyone who already has access (public links are made below).
  const copyLink = () => void navigator.clipboard.writeText(`${location.origin}${location.pathname}#/artifacts/${artifact.id}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) })
  return (
    <ShareFrame
      title={m("shareTitle", { title: artifact.title })}
      load={() => engine.artifacts.share(artifact.id)}
      save={(share) => engine.artifacts.setShare(artifact.id, share)}
      onClose={onClose}
      below={<ShareLinks artifact={artifact} />}
      lead={<Button variant="ghost" onPress={copyLink}><Link size={16} aria-hidden />{copied ? m("linkCopied") : m("linkCopy")}</Button>}
    />
  )
}
