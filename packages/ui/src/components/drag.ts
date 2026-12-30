// The one way a thing is dragged in the app (the browser's own drag and drop): what it carries, what follows the pointer, and how
// the place it left and the places it can land look. A list put in order by hand is SortableList.
import type { DragEvent } from "react"

/** What a drop target says with `data-drop`: `ready`, it can land here; `over`, it will if let go now. */
export type DropState = "ready" | "over" | undefined
export const dropStyles = "-outline-offset-1 data-[drop=ready]:outline-1 data-[drop=ready]:outline-dashed data-[drop=ready]:outline-border-strong data-[drop=over]:bg-select data-[drop=over]:outline-1 data-[drop=over]:outline-solid data-[drop=over]:outline-accent-text"

const CHIP = "fixed top-0 -left-[999px] flex h-9 max-w-65 items-center gap-2.5 rounded-control border border-border-floating bg-float px-3 text-body-sm font-medium text-fg"

/** The small label that follows the pointer: the icon marked `data-drag-icon` in what is dragged, and its name. */
function chip(source: HTMLElement, label: string) {
  const box = document.createElement("div")
  box.className = CHIP
  if (source.dataset.kind) box.dataset.kind = source.dataset.kind
  const icon = source.querySelector("[data-drag-icon]")?.cloneNode(true)
  if (icon) box.append(icon)
  const name = document.createElement("span")
  name.className = "truncate"
  name.textContent = label
  box.append(name)
  document.body.append(box)
  return box
}

/**
 * Starts a drag from `onDragStart`. Without an image of ours the browser photographs the page around the element, its neighbours
 * included: a chip with `label` is shown, or `image`, an element drawn as it is. What is dragged stays in its place, dimmed.
 */
export function startDrag(event: DragEvent<HTMLElement>, { type = "text/plain", data, label, image }: { type?: string; data: string; label: string; image?: HTMLElement | null }) {
  const source = image ?? event.currentTarget
  event.dataTransfer.setData(type, data)
  event.dataTransfer.effectAllowed = "move"
  const drawn = image ?? chip(source, label)
  const box = drawn.getBoundingClientRect()
  event.dataTransfer.setDragImage?.(drawn, image ? event.clientX - box.left : 16, image ? event.clientY - box.top : 18)
  // The picture is taken when this handler returns: only then may the chip go and the source fade.
  requestAnimationFrame(() => {
    if (!image) drawn.remove()
    source.style.opacity = "0.4"
  })
  event.currentTarget.addEventListener("dragend", () => { requestAnimationFrame(() => { source.style.opacity = "" }) }, { once: true })
}
