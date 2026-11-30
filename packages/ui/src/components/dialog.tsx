import type { ReactNode } from "react"
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components"

export interface DialogProps {
  title: string
  isOpen: boolean
  onClose: () => void
  children: ReactNode
  /** Dialog width in px; sheets in the prototype are 480 or 640 wide. */
  width?: number
}

export function Dialog({ title, isOpen, onClose, children, width = 480 }: DialogProps) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={(open) => !open && onClose()} isDismissable className="zr-overlay">
      <Modal className="zr-modal" style={{ maxWidth: width }}>
        <AriaDialog className="zr-dialog">
          <Heading slot="title" className="zr-dialog-title">{title}</Heading>
          {children}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  )
}
