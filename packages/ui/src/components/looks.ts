// Looks shared by several components (a popover, a menu row, a text field). Each is a complete class string, so Tailwind sees every
// class literally; a component adds its own through `cx(look, className)` and the later utility wins.
import { cx } from "../cx"
import { cva } from "class-variance-authority"

/** Over the whole window, from inside a panel. On macOS the window controls sit over the page: the top leaves them room (and moves the window, with `data-tauri-drag-region`). */
export const fullWindowStyles = "fixed inset-0 z-60 [:root[data-titlebar=overlay]_&]:pt-11"

/** The floating card: popovers, menus, the context menu. `data-entering` / `data-exiting` come from React Aria; reduced motion is the global rule in components.css. */
export const popoverStyles =
  "zr-popover min-w-45 rounded-menu border border-border-floating bg-float p-1.5 shadow-float data-[entering]:origin-[var(--trigger-anchor-point,top)] data-[entering]:animate-pop-in data-[exiting]:animate-pop-out"

export const menuPopoverStyles = cx(popoverStyles, "max-w-[calc(100vw-1rem)] p-1")

/** The list inside a popover (React Aria's Menu / ListBox). */
export const menuStyles = "zr-menu flex max-h-(--menu-max-h) flex-col gap-0.5 overflow-y-auto outline-none [scrollbar-color:var(--color-border-strong)_transparent] [scrollbar-gutter:auto] [scrollbar-width:thin]"

/** The scroll look of any list inside a floating card (thin scrollbar in the border colour). */
export const menuScrollStyles = "overflow-y-auto [scrollbar-color:var(--color-border-strong)_transparent] [scrollbar-gutter:auto] [scrollbar-width:thin]"

/** The heading over a group of rows. */
export const menuSectionStyles = "zr-context-section px-2 pt-1.5 pb-0.5 text-label leading-label font-semibold text-fg-muted"

/** A row of a menu or listbox. Focus and hover use a fill. A check marks selection. */
export const menuItemStyles = cva(
  [
    "zr-menu-item flex min-h-(--menu-row-h) cursor-default select-none items-center gap-2 rounded-inset px-2 py-1 text-small leading-small text-fg outline-none",
    "transition-colors duration-(--dur-fast)",
    "data-[focused]:bg-hover data-[hovered]:bg-hover",
    "data-[disabled]:opacity-50"
  ],
  {
    variants: {
      /** A destructive row: its icon takes the danger colour too, and hover / focus tint it red instead of grey. */
      tone: { default: "", danger: "zr-danger text-danger data-[focused]:bg-danger-soft data-[hovered]:bg-danger-soft [&_.zr-menu-lead]:text-inherit" }
    },
    defaultVariants: { tone: "default" }
  }
)

/** A text field's box (input, textarea, the date segments' group). Hovered or typed in, it keeps no fill of its own: the panel shows through and only the edge changes. */
export const inputStyles = cva(
  [
    "zr-input rounded-item border border-border-field bg-field text-fg outline-none [font:inherit]",
    "transition-[background-color,border-color] duration-(--dur-fast) ease-out",
    "data-[hovered]:border-border-field-hover data-[focused]:border-border-field-focus",
    "data-[invalid]:border-danger data-[invalid]:data-[hovered]:border-danger data-[invalid]:data-[focused]:border-danger"
  ],
  {
    variants: {
      size: { md: "h-(--field-h) px-3", sm: "h-(--control-h-sm) px-3 text-small" },
      multiline: { true: "h-auto min-h-24 resize-y py-3", false: "" }
    },
    defaultVariants: { size: "md", multiline: false }
  }
)

export const fieldLabelStyles = "zr-field-label text-small leading-small font-medium text-fg"
export const fieldHintStyles = "zr-field-hint text-small leading-small text-fg-muted"

/** Read by assistive technology only: the label stays in the accessible name. */
export const visuallyHidden = "zr-visually-hidden absolute -m-px size-px overflow-hidden whitespace-nowrap border-0 p-0 [clip:rect(0_0_0_0)]"

/** Tabs and segmented controls: one lighter grey pill (`SelectionIndicator`) slides to the chosen one. */
export const segmentTrayStyles = "inline-flex h-(--control-h) items-center gap-0.5 rounded-control bg-hover p-(--segment-inset) inset-ring-1 inset-ring-border"
export const segmentStyles = cva(
  "relative inline-flex h-full cursor-default items-center whitespace-nowrap rounded-seg text-body leading-none font-medium text-fg-muted outline-none transition-colors duration-150 data-[hovered]:text-fg-secondary data-[selected]:text-fg motion-reduce:transition-none",
  { variants: { pad: { tab: "px-3.5", segment: "px-3", icon: "px-2.5" } }, defaultVariants: { pad: "tab" } }
)
export const selectionIndicatorStyles =
  "zr-sel absolute inset-0 z-0 rounded-seg bg-control-active transition-[translate,width,height] duration-(--dur) ease-out motion-reduce:transition-none"
export const selectionLabelStyles = "zr-sel-label relative z-1 inline-flex items-center gap-[inherit]"

/** The closed select: a field-style control (the input's fill and border), not a grey button, so it sits with inputs.
 *  `filter` narrows what a page shows: the tray of the tabs and segments it sits beside, fitted to its text.
 *  It goes after `buttonStyles` in `cx`, so these utilities replace the button's. `toolbar` is quiet like a ToolButton (no fill or border at rest). */
export const selectTriggerStyles = cva(
  "zr-select-trigger rounded-item max-w-full justify-between gap-2 outline-none transition-[background-color,border-color] duration-(--dur-fast) ease-out data-[pressed]:scale-100 [&_[data-placeholder]]:text-fg-muted [&_.zr-select-hint]:hidden [&_.zr-select-value>span:empty]:hidden [&_.zr-menu-check]:hidden aria-expanded:[&_.zr-select-chevron]:rotate-180",
  {
    variants: {
      variant: {
        field: "min-w-40 border border-border-field bg-field font-normal text-fg data-[hovered]:border-border-field-hover aria-expanded:border-border-field-focus data-[focus-visible]:border-border-field-focus",
        filter: "min-w-0 border-0 bg-hover font-medium text-fg inset-ring-1 inset-ring-border data-[hovered]:bg-control-hover aria-expanded:bg-control-hover data-[focus-visible]:bg-control-hover",
        toolbar:
          "h-(--control-h-sm) min-w-0 gap-1.5 border-0 bg-transparent pr-1.5 pl-2 text-small text-fg-secondary data-[hovered]:bg-hover aria-expanded:bg-hover data-[focus-visible]:bg-hover"
      },
      size: { md: "", sm: "" }
    },
    compoundVariants: [
      { variant: "filter", size: "md", class: "h-(--control-h) px-3" },
      { variant: "filter", size: "sm", class: "h-(--control-h-sm) pr-2.5 pl-3 text-small" },
      { variant: "field", size: "md", class: "h-(--field-h) px-3" },
      { variant: "field", size: "sm", class: "h-(--control-h-sm) pr-2.5 pl-3 text-small" }
    ],
    defaultVariants: { variant: "field", size: "md" }
  }
)
export const selectChevronStyles = "zr-select-chevron flex-none text-fg-muted transition-transform duration-(--dur) ease-out"
