import type { ReactNode } from "react"
import { Button } from "./button.tsx"
import { Dialog } from "./dialog.tsx"

/** A titled group of setting rows on one opaque card, a hairline between rows (DESIGN: SettingRow). */
export function SettingsGroup({ title, hint, action, children, id }: { title?: string; hint?: string; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="zr-set-group" data-anchor={id ?? title}>
      {title && (
        <header className="zr-set-head">
          <div className="zr-set-title">
            <h2>{title}</h2>
            {action}
          </div>
          {hint && <p>{hint}</p>}
        </header>
      )}
      <div className="zr-set-card">{children}</div>
    </section>
  )
}

/** One setting: its title and hint on the left, its control on the right; `actions` sit on a quiet line under the hint. */
export function SettingRow({ title, hint, control, actions, lead, tone, anchor }: { title: ReactNode; hint?: ReactNode; control?: ReactNode; actions?: ReactNode; lead?: ReactNode; tone?: "warning"; anchor?: string }) {
  return (
    <div className="zr-set-row" data-anchor={anchor ?? (typeof title === "string" ? title : undefined)}>
      <div className="zr-set-text">
        {lead && <span className="zr-set-lead">{lead}</span>}
        <div className="zr-set-body">
          <div className="zr-set-name">{title}</div>
          {hint ? <div className={`zr-set-hint${tone === "warning" ? " zr-set-warn" : ""}`}>{hint}</div> : null}
          {actions && <div className="zr-set-actions">{actions}</div>}
        </div>
      </div>
      {control && <div className="zr-set-control">{control}</div>}
    </div>
  )
}

/** A titled block of a page (a title with an action at its end, a note under them) over whatever the caller lays out. */
export function Section({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="zr-section">
      <div className="zr-section-head">
        <h2 className="zr-section-title">{title}</h2>
        {action && <div className="zr-section-action">{action}</div>}
        {note ? <p className="zr-section-note">{note}</p> : null}
      </div>
      {children}
    </section>
  )
}

/** A line of text inside a card or under a control: an empty list, a refusal. */
export function Note({ children, tone }: { children: ReactNode; tone?: "danger" | "warning" }) {
  return (
    <p className={`zr-note${tone ? ` zr-note-${tone}` : ""}`} role={tone === "danger" ? "alert" : undefined}>
      {children}
    </p>
  )
}

/** Asks before a change that cannot be taken back: Cancel first, the destructive action second. */
export function ConfirmDialog({ title, body, action, cancel, isOpen, onCancel, onConfirm }: { title: string; body: string; action: string; /** The word for Cancel: this package has no catalog. */ cancel: string; isOpen: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={title} isOpen={isOpen} onClose={onCancel} width={420}>
      <p className="zr-dialog-body">{body}</p>
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onCancel}>{cancel}</Button>
        <Button variant="danger" autoFocus onPress={onConfirm}>{action}</Button>
      </div>
    </Dialog>
  )
}
