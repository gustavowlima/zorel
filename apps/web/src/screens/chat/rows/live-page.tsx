// A page an agent made, running right under its reply (components/viewers/page-frame.tsx). It takes its own height, up to a
// limit; Expand opens it over the chat like any artifact.
import type { ArtifactMeta } from "@zorel/client"
import { Maximize } from "@zorel/icons"
import { IconButton } from "@zorel/ui"
import { useSource } from "../../../artifacts/shell/use-source"
import { m } from "../../../components/viewers/messages"
import { PageFrame } from "../../../components/viewers/page-frame"
import { useResource } from "../../../state/resource"
import { KIND_ICON } from "../../artifacts/kind-icons"

const FIT = { min: 120, max: 720 } as const

export function LivePage({ page, title, onOpen }: { page: ArtifactMeta; title: string; onOpen: () => void }) {
  const source = useSource(page, page.currentVersion)
  const { state } = useResource(() => source.text!(), [], `page:${source.key}`)
  const Kind = KIND_ICON.html
  return (
    <section aria-label={title} className="col-span-full overflow-hidden rounded-card border border-border bg-surface">
      <div className="flex min-h-9 items-center gap-2 border-b border-border py-1 pr-1.5 pl-3.5 text-small leading-small" data-kind="html">
        <Kind size={16} strokeWidth={1.6} className="flex-none text-(color:--kind)" aria-hidden />
        <span className="mr-auto min-w-0 truncate font-medium">{title}</span>
        <IconButton icon={Maximize} label={m("expand")} onPress={onOpen} />
      </div>
      {state.kind === "loading" && <div className="h-40" aria-hidden />}
      {state.kind === "ready" && state.data !== null && <PageFrame name={title} html={state.data} fit={FIT} />}
      {(state.kind === "failed" || (state.kind === "ready" && state.data === null)) && <p role="status" className="m-0 px-3.5 py-3 text-small leading-small text-fg-muted">{m("cantShow")}</p>}
    </section>
  )
}
