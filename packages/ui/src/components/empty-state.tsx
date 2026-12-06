import type { ReactNode } from "react"
import { SCENE_BOX, sceneMarkup, type EmptyScene } from "./empty-scenes.tsx"

/** Scale of the drawn scene in the app (the art itself is 320×220 inside the 400×280 view box). */
const K = 0.7
/** Scale of a compact one: a secondary block inside a page, not the page's whole empty state. */
const K_COMPACT = 0.42

/** An empty page or block, drawn as one of the design's scenes (`scene` picks what the moment is about), then what is missing and the way out. */
export function EmptyState({ scene, title, hint, action, compact = false }: { scene: EmptyScene; title: string; hint?: string; action?: ReactNode; compact?: boolean }) {
  const k = compact ? K_COMPACT : K
  return (
    <div className={compact ? "zr-empty zr-empty-compact" : "zr-empty"}>
      <span className="zr-empty-art" aria-hidden style={{ width: SCENE_BOX.w * k, height: SCENE_BOX.h * k }}>
        <svg viewBox={`${SCENE_BOX.x} ${SCENE_BOX.y} ${SCENE_BOX.w} ${SCENE_BOX.h}`} dangerouslySetInnerHTML={{ __html: sceneMarkup(scene) }} />
      </span>
      <h3 className="zr-empty-title">{title}</h3>
      {hint && <p className="zr-empty-hint">{hint}</p>}
      {action}
    </div>
  )
}
