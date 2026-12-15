import type { ReactNode } from "react"
import { cx } from "../cx.ts"
import { SCENE_BOX, sceneMarkup, type EmptyScene } from "./empty-scenes.tsx"

/** Scale of the drawn scene in the app (the art itself is 320×220 inside the 400×280 view box). */
const K = 0.7
/** Scale of a compact one: a secondary block inside a page, not the page's whole empty state. */
const K_COMPACT = 0.42

/** An empty page or block, drawn as one of the design's scenes (`scene` picks what the moment is about), then what is missing and the way out. */
export function EmptyState({ scene, title, hint, action, compact = false, className }: { scene: EmptyScene; title: string; hint?: string; action?: ReactNode; compact?: boolean; className?: string }) {
  const k = compact ? K_COMPACT : K
  // Exclude the scene’s internal vertical padding from layout, keeping the artwork at its natural scale.
  const artHeight = SCENE_BOX.h + 2 * SCENE_BOX.y
  return (
    <div className={cx("zr-empty flex min-w-0 flex-col [overflow-wrap:anywhere] items-center gap-1.5 text-center [&>.zr-button]:mt-2.5", compact ? "zr-empty-compact px-4 py-3" : "px-4 py-8", className)}>
      <span className="zr-empty-art relative block max-w-full shrink-0 [&>svg]:absolute [&>svg]:inset-0 [&>svg]:size-full [&>svg]:overflow-visible" aria-hidden style={{ width: SCENE_BOX.w * k, aspectRatio: SCENE_BOX.w / artHeight }}>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: sceneMarkup is the package's own static scene art, never user input */}
        <svg viewBox={`${SCENE_BOX.x} 0 ${SCENE_BOX.w} ${artHeight}`} dangerouslySetInnerHTML={{ __html: sceneMarkup(scene) }} />
      </span>
      <h3 className="zr-empty-title m-0 text-body leading-body font-semibold">{title}</h3>
      {hint && <p className="zr-empty-hint m-0 max-w-[44ch] text-small leading-small text-fg-muted">{hint}</p>}
      {action}
    </div>
  )
}
