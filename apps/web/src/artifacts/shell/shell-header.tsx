// The frame's header: where you are, who is here, whether it is saved (said once), and the artifact's actions.
import type { ArtifactMeta } from "@zorel/client"
import { formatAge, t } from "@zorel/i18n"
import { AvatarStack, Button, IconButton, Menu, type Participant } from "@zorel/ui"
import { ChevronLeft, Ellipsis, Maximize2, X } from "lucide-react"
import { dropdownItems, headerMenu } from "./menus"
import { m } from "./messages"

interface Props {
  artifact: ArtifactMeta
  mode: "page" | "panel"
  participants: readonly Participant[]
  onBack?: (() => void) | undefined
  onExpand?: (() => void) | undefined
  onClose?: (() => void) | undefined
  onShare: () => void
  onAvatars: (x: number, y: number) => void
  /** Present only when a chat panel exists (W9); the button is absent otherwise. */
  onChat?: (() => void) | undefined
  chatOpen: boolean
  onMenu: (id: string) => void
}

export function ShellHeader({ artifact, mode, participants, onBack, onExpand, onClose, onShare, onAvatars, onChat, chatOpen, onMenu }: Props) {
  const canShare = artifact.access === "edit"
  return (
    <header className="ash-head">
      <nav className="ash-crumb" aria-label={m("crumb")}>
        {mode === "page" && onBack && (
          <Button variant="ghost" size="sm" onPress={onBack}>
            <ChevronLeft size={14} aria-hidden />
            {m("crumb")}
          </Button>
        )}
        <h2 className="ash-title">{artifact.title}</h2>
        {artifact.access !== "edit" && <span className="ash-badge">{m("viewOnly")}</span>}
        {/* Saved is said here and nowhere else: the editors do not repeat it. */}
        <span className="ash-saved">{artifact.currentVersion > 0 ? m("savedAt", { time: formatAge(artifact.updatedAt) }) : m("saved")}</span>
      </nav>
      <div className="ash-actions">
        {participants.length > 0 && (
          <button
            type="button"
            className="ash-stack"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              onAvatars(box.left, box.bottom + 4)
            }}
          >
            <AvatarStack people={participants} label={m("participants")} size={24} />
          </button>
        )}
        {canShare && <Button size="sm" onPress={onShare}>{m("share")}</Button>}
        {onChat && <Button size="sm" variant={chatOpen ? "primary" : "secondary"} aria-pressed={chatOpen} onPress={onChat}>{m("chat")}</Button>}
        {mode === "panel" && onExpand && <IconButton icon={Maximize2} label={m("expand")} onPress={onExpand} />}
        <Menu trigger={<IconButton icon={Ellipsis} label={t("common.more")} />} items={dropdownItems(headerMenu(artifact))} onAction={onMenu} />
        {mode === "panel" && onClose && <IconButton icon={X} label={m("closePanel")} onPress={onClose} />}
      </div>
    </header>
  )
}
