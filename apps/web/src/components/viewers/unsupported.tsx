// A file no viewer takes (or one over its cap): what it is, and a way out: the system's app when there is one, else a download.
import { formatBytes } from "@zorel/i18n"
import { Button, EmptyState, type EmptyScene } from "@zorel/ui"
import { downloadSource } from "./download-source"
import { m } from "./messages"
import type { ViewerSource } from "./types"

type Reason = "tooLarge" | "empty" | "cantShow"

/** One drawing per case, one title per case: a lookup, not a chain. */
const CASES: Record<Reason, { scene: EmptyScene; title: "tooLarge" | "emptySheet" | "cantShow" }> = {
  tooLarge: { scene: "usage", title: "tooLarge" },
  empty: { scene: "artifacts", title: "emptySheet" },
  cantShow: { scene: "settings", title: "cantShow" }
}

export function Unsupported({ source, reason = "cantShow", size }: { source: ViewerSource; reason?: Reason; size?: number | undefined }) {
  const { scene, title } = CASES[reason]
  const hint = size !== undefined ? `${source.name} · ${formatBytes(size)}` : source.name
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-8">
      <EmptyState
        scene={scene}
        title={m(title)}
        hint={hint}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {source.openInApp && <Button variant="secondary" size="sm" onPress={source.openInApp}>{m("openInApp")}</Button>}
            <Button variant="secondary" size="sm" onPress={() => void downloadSource(source)}>{m("download")}</Button>
          </div>
        }
      />
    </div>
  )
}
