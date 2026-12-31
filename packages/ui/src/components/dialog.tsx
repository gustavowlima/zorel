import { type FormHTMLAttributes, type HTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react"
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components"
import { Close } from "@zorel/icons"
import { cx } from "../cx"
import { IconButton } from "./button"

export interface DialogProps {
  title: string
  isOpen: boolean
  onClose: () => void
  children: ReactNode
  /** The standard widths (tokens --dialog-w-*): sm for a question, md for a form (default), lg for a wide form. */
  size?: "sm" | "md" | "lg"
  /** An explicit width in px, only for a dialog that is not one of the standard sizes (palette, viewers). */
  width?: number
  /** Extra class on the modal (a dialog with its own fixed layout). */
  className?: string
  /** Layout for a dialog whose content owns its available height. */
  contentClassName?: string
  /** Names the X at the top right: for a dialog with nothing to decide (it shows, or saves as you go). One that decides ends in Cancel and its action instead. */
  closeLabel?: string
  /** Lays out the header around the title (Back, a hint, Close); the title stays the dialog's accessible name. */
  header?: (title: ReactNode) => ReactNode
}

/** The dialog's height follows its content: a step, a tab or an error that changes the size eases instead of jumping. */
function FitHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  useEffect(() => {
    const el = inner.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => {
      const next = el.offsetHeight
      setHeight(next || undefined)
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return (
    <div className="zr-modal-fit max-h-(--dialog-room) overflow-y-auto overscroll-contain rounded-[inherit] transition-[height] duration-(--dur) ease-out" style={height === undefined ? undefined : { height }}>
      <div ref={inner}>{children}</div>
    </div>
  )
}

const TITLE = "zr-dialog-title m-0 min-w-0 [overflow-wrap:anywhere] text-title leading-title font-semibold text-fg"
const WIDTH = { sm: "var(--dialog-w-sm)", md: "var(--dialog-w-md)", lg: "var(--dialog-w-lg)" }

export function Dialog({ title, isOpen, onClose, children, size = "md", width, className, contentClassName, closeLabel, header }: DialogProps) {
  const heading = <Heading slot="title" className={TITLE}>{title}</Heading>
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="zr-overlay fixed inset-x-0 top-0 z-100 flex h-[var(--app-h,100%)] items-center justify-center pt-[calc(0.75rem+var(--safe-t))] pr-[calc(0.75rem+var(--safe-r))] pb-[calc(0.75rem+var(--safe-b))] pl-[calc(0.75rem+var(--safe-l))] bg-overlay data-[entering]:animate-fade-in data-[exiting]:animate-fade-out">
      <Modal className={cx("zr-modal min-w-0 w-full rounded-dialog border border-border-floating bg-dialog shadow-float data-[entering]:animate-pop-in data-[exiting]:animate-modal-out", className)} style={{ maxWidth: width ?? WIDTH[size] }}>
        <FitHeight>
          <AriaDialog className={cx("zr-dialog flex flex-col gap-4 px-(--dialog-pad-x) py-(--dialog-pad-y) outline-none [@media(max-height:540px)]:[--dialog-pad-y:16px] [@media(max-height:540px)]:[&_.zr-empty]:py-0 [@media(max-height:540px)]:[&_.zr-empty-art]:mb-0 [@media(max-height:540px)]:[&_.zr-empty-art]:max-w-[min(100%,32dvh)]", contentClassName)}>
            {header ? header(heading) : closeLabel ? <DialogHeader title={heading} closeLabel={closeLabel} onClose={onClose} /> : heading}
            {children}
          </AriaDialog>
        </FitHeight>
      </Modal>
    </ModalOverlay>
  )
}

/** The paragraph of a question dialog. */
export function DialogBody({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...props} className={cx("zr-dialog-body m-0 text-small leading-small text-fg-secondary", className)} />
}

/** The foot of a dialog, its last part: its buttons at the right, all with a fill, Cancel (secondary) first and the action last. */
export function DialogActions({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cx("zr-dialog-actions", className)} />
}

/** A form inside a dialog: its fields, then `DialogActions`. */
export function DialogForm({ className, ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return <form {...props} className={cx("zr-dialog-form flex flex-col gap-4", className)} />
}

/** The standard `header` of a dialog: `lead` (a Back button) and the title on the left, `actions` and Close on the right. */
export function DialogHeader({ title, lead, actions, closeLabel, onClose }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; closeLabel: string; onClose: () => void }) {
  return (
    <div className="zr-dialog-header flex items-start justify-between gap-3">
      <div className="flex min-h-(--control-h-sm) min-w-0 items-center gap-2">
        {lead}
        {title}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {actions}
        <IconButton icon={Close} label={closeLabel} onPress={onClose} />
      </div>
    </div>
  )
}
