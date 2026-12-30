import { Check, Copy } from "@zorel/icons"
import { t } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import { type ComponentProps, useEffect, useState } from "react"

/** Logs a refused or failed call (never swallowed silently): `.catch(logFailure("what"))`. */
export const logFailure = (what: string) => (error: unknown) => console.error(what, error)

/** The monospace of addresses, codes and diffs (no token for it yet). */
export const MONO = "font-mono"

const GAPS = { normal: "gap-12 phone:gap-8", tight: "gap-2" }

/** A settings section's column of groups (`tight` for a short list of rows with no breathing room under it). */
export function SetStack({ tight, className, ...props }: ComponentProps<"div"> & { tight?: boolean }) {
  return <div {...props} className={cx("flex flex-col", GAPS[tight ? "tight" : "normal"], className)} />
}

const STATUS_TONES = { ok: "text-success", warn: "text-warning" } as const

/** A short status in a row's control: its icon and its word, tinted (never colour alone). */
export function InlineStatus({ tone, className, ...props }: ComponentProps<"span"> & { tone: keyof typeof STATUS_TONES }) {
  return <span {...props} className={cx("inline-flex items-center gap-1 text-small", STATUS_TONES[tone], className)} />
}

/** A small label next to a name ("Unavailable", "Open"). */
export function Tag({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("rounded-tag bg-control px-1.5 text-small", className)} />
}

/** A quiet line of explanation under a title or a list (same look as a SettingRow's hint); `warning` paints it amber. */
export function Hint({ tone, className, ...props }: ComponentProps<"div"> & { tone?: "warning" }) {
  return <div {...props} data-tone={tone} className={cx("max-w-[64ch] text-balance text-small leading-small text-fg-muted", tone === "warning" && "text-warning", className)} />
}

const COPIED_MS = 1600

/** Copies, and says so for a moment. No clipboard (a server opened without https): `onFailed`, and the text on screen is still there to select. */
export function CopyButton({ text, label, variant = "ghost", onFailed, ...props }: { text: string; label: string; variant?: "ghost" | "primary"; onFailed?: () => void; "aria-label"?: string; "data-testid"?: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch (error) {
      logFailure("copy")(error)
      onFailed?.()
    }
  }
  return <Button {...props} variant={variant} size="sm" onPress={() => void copy()}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? t("common.copied") : label}</Button>
}
