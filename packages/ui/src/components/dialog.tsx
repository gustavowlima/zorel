import { type ReactNode, useEffect, useRef, useState } from "react"
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components"

export interface DialogProps {
  title: string
  isOpen: boolean
  onClose: () => void
  children: ReactNode
  /** Dialog width in px; sheets in the prototype are 480 or 640 wide. */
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

export function Dialog({ title, isOpen, onClose, children, width = 480, className, header }: DialogProps) {
  const { inner, height } = useFitHeight()
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="zr-overlay">
      <Modal className={className ? `zr-modal ${className}` : "zr-modal"} style={{ maxWidth: width }}>
        <div className="zr-modal-fit" style={height === undefined ? undefined : { height }}>
          <div ref={inner}>
            <AriaDialog className="zr-dialog">
              {header ? header(<Heading slot="title" className="zr-dialog-title">{title}</Heading>) : <Heading slot="title" className="zr-dialog-title">{title}</Heading>}
              {children}
            </AriaDialog>
          </div>
        </div>
      </Modal>
    </ModalOverlay>
  )
}
