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
  const filters = { ...(q.trim() && { q: q.trim() }), trashed, ...(owned && { owned }) }
  const scope = JSON.stringify(filters)
  const query = { ...filters, ...(folder !== undefined && { folder }) }
  const key = `artifacts.list:${JSON.stringify(query)}`
  const resource = useResource(() => engine.artifacts.list({ ...query, limit: PAGE }), ["artifacts"], key)
  const [extra, setExtra] = useState<{ key: string; items: readonly ArtifactMeta[]; last: number }>()
  const latest = useRef(key)
  latest.current = key
  const loadingMore = useRef(new Set<string>())
  const previous = useRef<{ scope: string; items: readonly ArtifactMeta[] } | undefined>(undefined)
  const page = extra?.key === key ? extra : undefined
  if (resource.state.kind === "ready") previous.current = { scope, items: resource.state.data }
  // The folder's cards are also valid in the wider results while a type or owner filter opens that list.
  const subset = resource.state.kind === "loading" && folder === undefined && previous.current?.scope === scope
    ? previous.current.items
    : undefined
  const base = resource.state.kind === "ready" ? resource.state.data : subset ?? []
  const all = [...base, ...(page?.items ?? []).filter((item) => !base.some((current) => current.id === item.id))]
  const hasMore = resource.state.kind === "ready" && (page?.last ?? base.length) >= PAGE
  const loadMore = () => {
    const oldest = all.at(-1)
    if (!oldest || loadingMore.current.has(key)) return
    loadingMore.current.add(key)
    void engine.artifacts.list({ ...query, before: oldest.updatedAt, limit: PAGE }).then((items) => {
      if (latest.current !== key) return
      setExtra({ key, items: [...(page?.items ?? []), ...items.filter((item) => !all.some((shown) => shown.id === item.id))], last: items.length })
    }, (error: unknown) => console.error("artifacts: load more", error)).finally(() => {
      loadingMore.current.delete(key)
    })
  }
  const state = resource.state.kind === "ready" ? { ...resource.state, data: all }
    : subset ? { kind: "ready" as const, data: subset, reloading: true }
    : resource.state
  return { ...resource, state, hasMore, loadMore }
}
