// The list the screen shows: the engine's index for the search words and the trash switch, read again when any artifact
// changes. The type chips and the owner filter are applied here, on the page, so their counts are always right.
import { useEffect, useRef, useState } from "react"
import type { ArtifactMeta } from "@zorel/client"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"

/** The search words, after the person stops typing. */
export function useDebounced(value: string, ms = 250) {
  const [later, setLater] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setLater(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return later
}

const PAGE = 200

// The list is read 200 at a time: `loadMore` asks for the next 200 older than the last one shown (the engine's `before`).
// `folder`: a folder id or "root" to list one folder; undefined spans every folder (a search, a filter or the trash).
export function useArtifacts(q: string, trashed: boolean, owned = false, folder?: string) {
  const query = { ...(q.trim() && { q: q.trim() }), trashed, ...(owned && { owned }), ...(folder !== undefined && { folder }) }
  const resource = useResource(() => engine.artifacts.list({ ...query, limit: PAGE }), ["artifacts"])
  const [more, setMore] = useState<readonly ArtifactMeta[]>([])
  const [last, setLast] = useState(PAGE) // size of the newest page read: a full page means there may be more
  const first = useRef(true)
  const { reload } = resource
  // The loader reads the new words; the last list stays on screen while it runs.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the filters are not read; a change in any of them must reset the extra pages and reload.
  useEffect(() => {
    setMore([])
    if (first.current) first.current = false
    else reload()
  }, [q, trashed, owned, folder, reload])
  const base = resource.state.kind === "ready" ? resource.state.data : []
  const all = [...base, ...more]
  const hasMore = resource.state.kind === "ready" && (more.length === 0 ? base.length : last) >= PAGE
  const loadMore = () => {
    const oldest = all[all.length - 1]
    if (!oldest) return
    void engine.artifacts.list({ ...query, before: oldest.updatedAt, limit: PAGE }).then((page) => {
      setLast(page.length)
      setMore((current) => [...current, ...page.filter((a) => !all.some((x) => x.id === a.id))])
    })
  }
  const state = resource.state.kind === "ready" ? { ...resource.state, data: all } : resource.state
  return { ...resource, state, hasMore, loadMore }
}
