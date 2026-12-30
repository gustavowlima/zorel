// A row of a dock menu (also what a folded tool becomes in the "…" menu). Pure type: no React state, no editor knowledge.
import type { ZIcon } from "@zorel/icons"
import type { ReactNode } from "react"

export type DockRow =
  | { readonly type: "row"; readonly id: string; readonly label: string; readonly icon?: ZIcon; readonly mark?: ReactNode; readonly shortcut?: string; readonly checked?: boolean; readonly disabled?: boolean; readonly danger?: boolean; readonly labelFont?: string; readonly onPress: () => void }
  | { readonly type: "separator" }
  | { readonly type: "section"; readonly label: string }
