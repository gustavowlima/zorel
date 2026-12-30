// A dropdown tool of the dock: a ToolButton-like trigger (icon, optional text, chevron, optional colour bar) that opens a
// FloatingPanel above it with the tool's rows (keyboard: arrows, Home, End, type-ahead, Enter) or its own panel.
import { FloatingPanel, MenuList, MenuRow, MenuSection, MenuSeparator, Tooltip, useListNavigation } from "@zorel/ui"
import { ChevronDown } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import type { DockRow } from "./dock-types"

/** A long menu (folded groups) scrolls inside its card instead of leaving the window. */
const LIST_BOX = { maxHeight: "min(520px, 60vh)", overflowY: "auto" } as const

type Pick = Extract<DockRow, { type: "row" }>

export interface DockMenuProps {
  readonly label: string
  readonly shortcut?: string
  readonly icon?: import("@zorel/icons").ZIcon
  readonly text?: string
  readonly swatch?: string
  readonly disabled?: boolean
  readonly pressed?: boolean
  readonly rows?: readonly DockRow[]
  readonly panel?: (close: () => void) => React.ReactNode
  /** The "…" button has no chevron. */
  readonly bare?: boolean
}

/** The list of rows in a panel. */
export function Rows({ rows, label, close }: { rows: readonly DockRow[]; label: string; close: () => void }) {
  const list = useRef<HTMLUListElement>(null)
  const picks = rows.filter((row): row is Pick => row.type === "row")
  const [active, setActive] = useState(() => Math.max(0, picks.findIndex((row) => row.checked) >= 0 ? picks.findIndex((row) => row.checked) : picks.findIndex((row) => !row.disabled)))
  useEffect(() => void list.current?.querySelectorAll<HTMLElement>("button[role=menuitem]")[active]?.focus(), [active])
  const navigate = useListNavigation({ labels: picks.map((row) => (row.disabled ? null : row.label)), active, onActive: setActive })
  // Rows with icons show them (the chosen one gets a check at its end); a plain value list marks the chosen one in the first column.
  const check = !picks.some((row) => row.icon) && picks.some((row) => row.checked !== undefined) ? "check" : "icon"
  return (
    <MenuList label={label} listRef={list} onKeyDown={navigate}>
      {rows.map((row, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: a separator has no id of its own; the row list is positional.
        row.type === "separator" ? <MenuSeparator key={`sep-${i}`} /> : row.type === "section" ? <MenuSection key={`sec-${row.label}`}>{row.label}</MenuSection> : (
          <MenuRow
            key={row.id}
            label={row.label}
            lead={check}
            {...(row.icon ? { icon: row.icon } : {})}
            {...(row.mark ? { mark: row.mark } : {})}
            {...(row.shortcut ? { shortcut: row.shortcut } : {})}
            {...(row.labelFont ? { labelFont: row.labelFont } : {})}
            checked={row.checked === true}
            tone={row.danger ? "danger" : "default"}
            disabled={row.disabled === true}
            onHover={() => setActive(picks.indexOf(row))}
            onPress={() => {
              close()
              row.onPress()
            }}
          />
        )
      )}
    </MenuList>
  )
}

export function DockMenu({ label, shortcut, icon: Icon, text, swatch, disabled, pressed, rows, panel, bare }: DockMenuProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const closedAt = useRef(0)
  const close = () => setOpen(false)
  const dismiss = () => {
    closedAt.current = Date.now()
    close()
  }
  // The press that dismisses the panel (a press outside) must not reopen it when it lands on the trigger.
  const toggle = () => (open ? close() : Date.now() - closedAt.current > 250 && setOpen(true))
  return (
    <>
      <Tooltip text={shortcut ? <>{label} <span className="zr-tooltip-keys">{shortcut}</span></> : label}>
        <AriaButton ref={trigger} className="zr-tool fdock-menu" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-pressed={pressed} isDisabled={disabled} preventFocusOnPress onPress={toggle}>
          {Icon && (
            <span className="relative inline-flex flex-col items-center">
              <Icon size={16} aria-hidden />
              {swatch && <i className="absolute inset-x-px -bottom-0.75 h-0.75 rounded-full" style={{ background: swatch }} />}
            </span>
          )}
          {text && <span className="whitespace-nowrap">{text}</span>}
          {!bare && <ChevronDown size={12} aria-hidden className="text-fg-muted" />}
        </AriaButton>
      </Tooltip>
      {open && trigger.current && (
        <FloatingPanel anchor={trigger.current} placement="top" gap={8} onDismiss={dismiss} restoreFocus className={panel ? "min-w-0 p-2" : undefined} {...(panel ? {} : { style: LIST_BOX })}>
          {panel ? panel(close) : <Rows rows={rows ?? []} label={label} close={close} />}
        </FloatingPanel>
      )}
    </>
  )
}
