import { type FormHTMLAttributes, type HTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react"
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components"
import { cx } from "../cx.ts"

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
  /** Lays out the header around the title (Back, a hint, Close); the title stays the dialog's accessible name. */
  header?: (title: ReactNode) => ReactNode
}

/** The dialog's height follows its content: a step, a tab or an error that changes the size eases instead of jumping. */
function useFitHeight() {
  const inner = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  useEffect(() => {
    const el = inner.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => setHeight(el.offsetHeight))
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return { inner, height }
}

const TITLE = "zr-dialog-title m-0 text-lead leading-lead font-semibold"
const WIDTH = { sm: "var(--dialog-w-sm)", md: "var(--dialog-w-md)", lg: "var(--dialog-w-lg)" }

export function Dialog({ title, isOpen, onClose, children, size = "md", width, className, header }: DialogProps) {
  const { inner, height } = useFitHeight()
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="zr-overlay fixed inset-0 z-100 flex items-center justify-center bg-overlay data-[entering]:animate-fade-in data-[exiting]:animate-fade-out">
      <Modal className={cx("zr-modal w-full rounded-dialog border border-border-strong bg-float shadow-float data-[entering]:animate-pop-in data-[exiting]:animate-modal-out", className)} style={{ maxWidth: width ?? WIDTH[size] }}>
        <div className="zr-modal-fit overflow-hidden rounded-[inherit] transition-[height] duration-(--dur) ease-out" style={height === undefined ? undefined : { height }}>
          <div ref={inner}>
            <AriaDialog className="zr-dialog flex flex-col gap-4 px-(--dialog-pad-x) py-(--dialog-pad-y) outline-none">
              {header ? header(<Heading slot="title" className={TITLE}>{title}</Heading>) : <Heading slot="title" className={TITLE}>{title}</Heading>}
              {children}
            </AriaDialog>
          </div>
        </div>
      </Modal>
    </ModalOverlay>
  )
}

/** The paragraph of a question dialog. */
export function DialogBody({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...props} className={cx("zr-dialog-body m-0 text-small leading-small text-fg-secondary", className)} />
}

/** The buttons of a dialog, on its right: the quiet one first, the action last. */
export function DialogActions({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cx("zr-dialog-actions mt-1 flex items-center justify-end gap-2", className)} />
}

/** A form inside a dialog: its fields, then `DialogActions`. */
export function DialogForm({ className, ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return <form {...props} className={cx("zr-dialog-form flex flex-col gap-3", className)} />
}
