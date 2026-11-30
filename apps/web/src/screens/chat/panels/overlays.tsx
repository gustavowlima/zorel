// Floating pieces the panels share: a right-click menu, a one-field prompt and a multiple-choice question.
import { t } from "@zorel/i18n"
import { Button, Dialog } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"

export interface ContextItem {
  id: string
  label: string
  danger?: boolean
  separator?: boolean
  run: () => void
}

/** A menu at the pointer (right-click): arrows move, Enter runs, Escape or a press elsewhere closes it. */
export function ContextMenu({ x, y, items, label, onClose }: { x: number; y: number; items: readonly ContextItem[]; label: string; onClose: () => void }) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("button")?.focus()
    const away = (event: Event) => !list.current?.contains(event.target as Node) && onClose()
    window.addEventListener("pointerdown", away)
    window.addEventListener("blur", onClose)
    return () => {
      window.removeEventListener("pointerdown", away)
      window.removeEventListener("blur", onClose)
    }
  }, [onClose])
  const move = (event: React.KeyboardEvent, step: number) => {
    event.preventDefault()
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>("button") ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    buttons[(at + step + buttons.length) % buttons.length]?.focus()
  }
  return (
    <ul
      ref={list}
      role="menu"
      aria-label={label}
      className="zr-popover pn-context"
      style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - items.length * 36 - 16) }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose()
        if (event.key === "ArrowDown") move(event, 1)
        if (event.key === "ArrowUp") move(event, -1)
      }}
    >
      {items.map((item) => (
        <li key={item.id} role="none" className={item.separator ? "pn-context-sep" : undefined}>
          <button
            role="menuitem"
            className={`zr-menu-item pn-context-item${item.danger ? " zr-danger" : ""}`}
            onClick={() => {
              onClose()
              item.run()
            }}
          >
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** One text field in a dialog (new file, rename); Enter confirms an entry the caller accepts. */
export function TextPrompt({ title, description, initial = "", placeholder, confirm, label, accept, onSubmit, onClose }: {
  title: string
  description?: string
  initial?: string
  placeholder?: string
  confirm: string
  label: string
  accept: (value: string) => boolean
  onSubmit: (value: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(initial)
  const ok = accept(value.trim())
  const submit = () => {
    if (!ok) return
    onSubmit(value.trim())
    onClose()
  }
  return (
    <Dialog title={title} isOpen onClose={onClose} width={420}>
      {description && <p className="pn-muted">{description}</p>}
      <input
        className="zr-input"
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
      />
      <div className="pn-actions">
        <Button variant="ghost" onPress={onClose}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" isDisabled={!ok} onPress={submit}>
          {confirm}
        </Button>
      </div>
    </Dialog>
  )
}

export interface Answer {
  label: string
  variant?: "primary" | "secondary" | "ghost" | "danger"
  run?: () => void
}

/** A question with its answers (the last one is usually Cancel); any answer closes it. */
export function Choice({ title, body, answers, onClose }: { title: string; body?: string; answers: readonly Answer[]; onClose: () => void }) {
  return (
    <Dialog title={title} isOpen onClose={onClose} width={440}>
      {body && <p className="pn-muted">{body}</p>}
      <div className="pn-actions">
        {answers.map((answer) => (
          <Button
            key={answer.label}
            variant={answer.variant ?? "secondary"}
            onPress={() => {
              onClose()
              answer.run?.()
            }}
          >
            {answer.label}
          </Button>
        ))}
      </div>
    </Dialog>
  )
}
