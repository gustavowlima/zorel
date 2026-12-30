// Looks shared by several components (a popover, a menu row, a text field). Each is a complete class string, so Tailwind sees every
// class literally; a component adds its own through `cx(look, className)` and the later utility wins.
import { cx } from "../cx"
import { cva } from "class-variance-authority"

/** Over the whole window, from inside a panel. On macOS the window controls sit over the page: the top leaves them room (and moves the window, with `data-tauri-drag-region`). */
export const fullWindowStyles = "fixed inset-0 z-60 [:root[data-titlebar=overlay]_&]:pt-11"

/** The floating card: popovers, menus, the context menu. `data-entering` / `data-exiting` come from React Aria; reduced motion is the global rule in components.css. */
export const popoverStyles =
  "zr-popover min-w-45 text-small leading-small phone:text-body phone:leading-body rounded-menu border border-border-floating bg-float p-(--card-pad) shadow-float [--card-pad:6px] data-[entering]:origin-[var(--trigger-anchor-point,top)] data-[entering]:animate-pop-in data-[exiting]:animate-pop-out"

/** The card has no padding of its own: the list inside does, so its scrollbar runs along the card's edge and rows are cut by the border. */
export const menuPopoverStyles = cx(popoverStyles, "flex max-w-[calc(100vw-1rem)] flex-col overflow-hidden p-0")

/** The list inside a popover (React Aria's Menu / ListBox). */
export const menuStyles = "zr-menu flex max-h-(--menu-max-h) min-h-0 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1 outline-none"

/** A list that scrolls inside a floating card: it takes the card's padding (`--card-pad`) as its own, so the scrollbar sits on the card's edge. */
export const menuScrollStyles = "-mr-(--card-pad,0px) overflow-y-auto overscroll-contain pr-(--card-pad,0px) first:-mt-(--card-pad,0px) first:pt-(--card-pad,0px) last:-mb-(--card-pad,0px) last:pb-(--card-pad,0px)"

/** The small tile an icon sits on at the start of a list row; `data-kind` gives it an artifact kind's colour. */
export const iconTileStyles = "grid size-8 flex-none place-items-center rounded-control-sm bg-control text-fg-muted data-[kind]:text-(color:--kind)"

/** The heading over a group of rows. */
export const menuSectionStyles = "zr-context-section px-2 pt-1.5 pb-0.5 text-label leading-label font-semibold text-fg-muted"

/** A row of a menu or listbox. Focus and hover use a fill. A check marks selection. */
export const menuItemStyles = cva(
  [
    "zr-menu-item flex min-h-(--menu-row-h) cursor-default select-none items-center gap-2.5 rounded-inset px-2.5 py-1 text-small leading-small text-fg-muted outline-none",
    "transition-colors duration-(--dur-fast)",
    "data-[focused]:bg-hover data-[hovered]:bg-hover",
    // At rest a menu is quiet: only the row under the pointer and the chosen one are in full ink.
    "data-[focused]:text-fg data-[hovered]:text-fg data-[selected]:text-fg data-[checked]:text-fg data-[state=on]:text-fg data-[focused]:[&_.zr-menu-lead]:text-fg data-[focused]:[&_.zr-menu-lead[data-kind]]:text-(color:--kind)",
    "data-[disabled]:opacity-50"
  ],
  {
    variants: {
      /** A destructive row: its icon takes the danger colour too, and hover / focus tint it red instead of grey. */
      tone: { default: "", danger: "zr-danger text-danger data-[focused]:text-danger data-[hovered]:text-danger data-[focused]:bg-danger-soft data-[hovered]:bg-danger-soft [&_.zr-menu-lead]:text-inherit" }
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
      size: { md: "h-(--field-h) px-3", sm: "h-(--control-h-sm) rounded-control-sm px-3 text-small" },
      multiline: { true: "h-auto min-h-24 resize-y py-3", false: "" }
    },
    defaultVariants: { size: "md", multiline: false }
  }
)

export const fieldLabelStyles = "zr-field-label text-small leading-small font-medium text-fg"
export const fieldHintStyles = "zr-field-hint text-small leading-small text-fg-muted"

/** Read by assistive technology only: the label stays in the accessible name. */
export const visuallyHidden = "zr-visually-hidden absolute -m-px size-px overflow-hidden whitespace-nowrap border-0 p-0 [clip:rect(0_0_0_0)]"

/** A choice between values (`Segmented`): words, in one tray, with the chosen one on a raised pill that slides. */
export const segmentTrayStyles = "inline-flex h-(--control-h) items-center rounded-control bg-tray p-(--segment-inset)"
export const segmentStyles =
  "relative inline-flex h-full cursor-default items-center whitespace-nowrap rounded-seg px-3 text-body-sm leading-none font-medium text-fg-muted outline-none transition-colors duration-150 data-[hovered]:text-fg data-[focus-visible]:text-fg data-[selected]:text-fg motion-reduce:transition-none"
export const segmentThumbStyles =
  "zr-sel absolute inset-0 z-0 animate-glide rounded-seg bg-thumb shadow-raised motion-reduce:animate-none transition-[translate,width,height] duration-(--dur) ease-out motion-reduce:transition-none"

/** Tabs (`Tabs`, `Segmented role="tabs"`) change what the page shows: words on the page, a line sliding under the open one. */
/** A group's title: interface size, not a heading of an article. */
export const groupTitleStyles = "m-0 text-body-sm leading-(--leading-small) font-semibold text-fg phone:text-title phone:leading-title phone:tracking-[-0.02em]"
export const tabListStyles = "inline-flex h-(--control-h) items-center gap-5"
export const tabStyles =
  "zr-tab relative inline-flex h-full cursor-default items-center whitespace-nowrap text-body leading-none font-medium text-fg-muted outline-none transition-colors duration-150 after:absolute after:inset-y-0 after:-inset-x-2.5 data-[hovered]:text-fg data-[focus-visible]:text-fg data-[selected]:text-fg motion-reduce:transition-none"
export const tabLineStyles =
  "zr-sel absolute inset-x-0 bottom-0 h-0.5 animate-glide rounded-full bg-now motion-reduce:animate-none transition-[translate,width] duration-(--dur-spring) ease-spring motion-reduce:transition-none"
export const selectionLabelStyles = "zr-sel-label relative z-1 inline-flex items-center gap-1.5"

/** The box of a tick, inside a `group` that carries the state. */
export const checkBoxStyles =
  "flex flex-none items-center justify-center rounded-tag border border-border-strong bg-field text-on-primary [&_svg]:[stroke-width:2.75] transition-[background-color,border-color,scale] duration-(--dur-fast) group-active:scale-90 group-data-[hovered]:border-border-field-hover"

/** The closed select: a field-style control (the input's fill and border), not a grey button, so it sits with inputs.
 *  `filter` narrows what a page shows: filled like a secondary button, fitted to its text.
 *  It goes after `buttonStyles` in `cx`, so these utilities replace the button's. `toolbar` is quiet like a ToolButton (no fill or border at rest). */
export const selectTriggerStyles = cva(
  "zr-select-trigger rounded-item max-w-full justify-between gap-2 outline-none transition-[background-color,border-color] duration-(--dur-fast) ease-out data-[pressed]:scale-100 [&_[data-placeholder]]:text-fg-muted [&_.zr-select-hint]:hidden [&_.zr-select-value>span:empty]:hidden [&_.zr-menu-check]:hidden aria-expanded:[&_.zr-select-chevron]:rotate-180",
  {
    variants: {
      variant: {
        field: "min-w-40 border border-border-field bg-field inset-ring-0 font-normal text-fg data-[hovered]:border-border-field-hover aria-expanded:border-border-field-focus data-[focus-visible]:border-border-field-focus",
        filter: "min-w-0 border-0 bg-control font-medium text-fg data-[hovered]:bg-bg-control-hover aria-expanded:bg-bg-control-hover data-[focus-visible]:bg-bg-control-hover",
        toolbar:
          "h-(--control-h-sm) min-w-0 gap-1.5 border-0 bg-transparent inset-ring-0 pr-1.5 pl-2 text-small text-fg-secondary data-[hovered]:bg-hover aria-expanded:bg-hover data-[focus-visible]:bg-hover"
      },
      size: { md: "", sm: "" }
    },
    compoundVariants: [
      { variant: "filter", size: "md", class: "h-(--control-h) px-3" },
      { variant: "filter", size: "sm", class: "h-(--control-h-sm) rounded-control-sm pr-2.5 pl-3 text-small" },
      { variant: "field", size: "md", class: "h-(--field-h) px-3" },
      { variant: "field", size: "sm", class: "h-(--control-h-sm) rounded-control-sm pr-2.5 pl-3 text-small" }
    ],
    defaultVariants: { variant: "field", size: "md" }
  }
)
export const selectChevronStyles = "zr-select-chevron flex-none text-fg-muted transition-transform duration-(--dur) ease-out"
