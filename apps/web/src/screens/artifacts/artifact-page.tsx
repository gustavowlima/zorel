// An artifact in its own route (`artifacts/:id`): the shell at full width; the app's top bar carries its header.
// The query (`?page=&block=&section=&frame=&item=`, see `routeOfRef`) says where to land: it goes to the editor as `focus`.
import { useParams, useSearchParams } from "react-router"
import { ArtifactShell } from "../../artifacts/shell/artifact-shell"
import type { EditorFocus } from "../../artifacts/shell/types"

const KEYS = ["page", "block", "section", "frame", "item"] as const

/** The deep-link fields present in the query; undefined when there are none. */
export const focusOfSearch = (q: URLSearchParams): EditorFocus | undefined => {
  const found = KEYS.flatMap((k) => (q.get(k) ? [[k, q.get(k)!] as const] : []))
  return found.length ? Object.fromEntries(found) : undefined
}

export function ArtifactPage() {
  const { id = "" } = useParams()
  const [search] = useSearchParams()
  return <ArtifactShell key={id} id={id} mode="page" focus={focusOfSearch(search)} />
}
