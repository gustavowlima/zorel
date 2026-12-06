// A source's bytes as an object URL, released when the viewer goes away (spec 043 Finding F7).
import { useEffect } from "react"
import { useResource } from "../../state/resource"
import type { ViewerSource } from "./types"

export function useBlobUrl(source: ViewerSource) {
  const { state, reload } = useResource(async () => URL.createObjectURL(new Blob([await source.bytes()], { type: source.mime })))
  const url = state.kind === "ready" ? state.data : undefined
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url])
  return { state, reload }
}
