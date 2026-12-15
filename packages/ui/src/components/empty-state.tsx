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
  return (
    <div className={cx("zr-empty flex flex-col items-center gap-1.5 text-center [&>.zr-button]:mt-2.5", compact ? "zr-empty-compact px-4 py-3" : "px-4 py-8", className)}>
      <span className="zr-empty-art relative mb-2 block [&>svg]:absolute [&>svg]:inset-0 [&>svg]:size-full [&>svg]:overflow-visible" aria-hidden style={{ width: SCENE_BOX.w * k, height: SCENE_BOX.h * k }}>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: sceneMarkup is the package's own static scene art, never user input */}
        <svg viewBox={`${SCENE_BOX.x} ${SCENE_BOX.y} ${SCENE_BOX.w} ${SCENE_BOX.h}`} dangerouslySetInnerHTML={{ __html: sceneMarkup(scene) }} />
      </span>
      <h3 className="zr-empty-title m-0 text-body font-semibold">{title}</h3>
      {hint && <p className="zr-empty-hint m-0 max-w-[44ch] text-small text-fg-muted">{hint}</p>}
      {action}
    </div>
  )
}
