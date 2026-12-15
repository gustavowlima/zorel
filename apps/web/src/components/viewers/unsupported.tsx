// A file no viewer takes (or one over its cap): what it is, and a way out through the system's app when there is one.
import { Button, EmptyState } from "@zorel/ui"
import { m } from "./messages"
import type { ViewerSource } from "./types"

export function Unsupported({ source, title }: { source: ViewerSource; title: string }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-8">
      <EmptyState
        scene="terminal"
        title={title}
        hint={source.name}
        action={source.openInApp ? <Button variant="secondary" size="sm" onPress={source.openInApp}>{m("openInApp")}</Button> : undefined}
      />
    </div>
  )
}
