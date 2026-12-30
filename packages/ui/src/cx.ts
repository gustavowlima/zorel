import { extendTailwindMerge } from "tailwind-merge"

/** Our token names, so the merge knows `text-body` is a font size and `text-fg` a colour (not two "text-*" that cancel each other).
 *  cx.test.ts checks these lists against tokens.css: add a token there and the test says to add it here. */
export const TOKEN_THEME = {
      color: ["accent", "accent-faint", "accent-hover", "accent-line", "accent-soft", "accent-text", "agent-1", "agent-10", "agent-11", "agent-12", "agent-2", "agent-3", "agent-4", "agent-5", "agent-6", "agent-7", "agent-8", "agent-9", "bg-canvas", "bg-code", "bg-control", "bg-control-hover", "bg-field", "bg-float", "bg-frame", "bg-glass", "bg-hover", "bg-logo-tile", "bg-raised", "bg-surface", "border", "border-field", "border-field-focus", "border-field-hover", "border-floating", "border-focus", "border-strong", "brand-blue", "brand-glow", "brand-soft", "brand-violet", "canvas", "code", "control", "control-active", "danger", "danger-soft", "dialog", "diff-add", "diff-del", "eye", "fg", "fg-dim", "fg-muted", "fg-secondary", "field", "float", "float-raised", "float-surface", "frame", "glass", "highlight", "hover", "illus-1", "illus-2", "illus-3", "illus-line-1", "illus-line-2", "illus-prong", "illus-sheet", "illus-sheet-1", "illus-sheet-2", "logo-tile", "mix-light", "next", "now", "on-accent", "on-primary", "overlay", "past", "primary", "primary-hover", "provider-anthropic", "raised", "scrollbar", "scrollbar-hover", "select", "series-1", "series-2", "series-3", "series-4", "series-5", "series-6", "series-7", "shimmer", "success", "success-faint", "success-soft", "surface", "text", "text-dim", "text-muted", "text-secondary", "thumb", "top-light", "tray", "wait-soft", "warning", "warning-soft", "warning-yellow"],
      radius: ["block", "bubble", "card", "control", "control-sm", "dialog", "inset", "item", "menu", "panel", "row", "seg", "sheet", "tag", "tile", "toolbar"],
      text: ["body", "body-sm", "body-xs", "display", "headline", "label", "lead", "metric", "small", "small-sm", "title"],
      leading: ["body", "display", "headline", "label", "lead", "metric", "small", "title"],
      shadow: ["float", "knob", "paper", "raised", "solid"],
      ease: ["out", "spring"]
} as const

const merge = extendTailwindMerge({ extend: { theme: { ...Object.fromEntries(Object.entries(TOKEN_THEME).map(([key, values]) => [key, [...values]])) } } })

/** Joins class names: strings stay, falsy values (a false condition, undefined, "") drop out, and a later Tailwind utility replaces an earlier
 *  one that sets the same property (`cx("px-3", className)` with className "px-5" gives "px-5"). `cx("zr-tag", on && "is-on", className)`. */
export type ClassValue = string | false | null | undefined

export const cx = (...parts: readonly ClassValue[]): string => merge(parts.filter(Boolean).join(" "))
