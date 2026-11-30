// The few pieces every section of part B shares. The rows, groups, notes and confirm dialogs are @zorel/ui's (part A uses the
// same); what is here is only what they leave out: a back button, a status mark, a confirm hook, a failure's words. The look of the
// rest is sections-b.css (tokens only).
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog } from "@zorel/ui"
import { ChevronLeft } from "lucide-react"
import { type ReactNode, useCallback, useState } from "react"
import "./sections-b.css"

export function BackButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Button className="zb-back" variant="ghost" size="sm" onPress={onPress}>
      <ChevronLeft size={16} aria-hidden />
      {label}
    </Button>
  )
}

/** A status: its icon, then its word (never colour alone). */
export function Status({ tone, icon, children }: { tone: "ok" | "warn" | "wait"; icon: ReactNode; children: ReactNode }) {
  return (
    <span className={`zb-status zb-status-${tone}`}>
      {icon}
      {children}
    </span>
  )
}

interface ConfirmSpec {
  title: string
  body: string
  action: string
  onConfirm: () => void
}

/** `const [ask, dialog] = useConfirm()`: `ask(spec)` opens the dialog; render `dialog` once in the section. */
export function useConfirm(): [(spec: ConfirmSpec) => void, ReactNode] {
  const [spec, setSpec] = useState<ConfirmSpec | null>(null)
  const ask = useCallback((next: ConfirmSpec) => setSpec(next), [])
  const close = () => setSpec(null)
  return [
    ask,
    spec && (
      <ConfirmDialog
        title={spec.title}
        body={spec.body}
        action={spec.action}
        cancel={t("common.cancel")}
        isOpen
        onCancel={close}
        onConfirm={() => {
          close()
          spec.onConfirm()
        }}
      />
    )
  ]
}

/** The words of an engine failure for a line under the list. */
export const failureText = (error: unknown): string => (error instanceof Error && error.message ? error.message : String(error))
