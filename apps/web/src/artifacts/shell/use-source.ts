// An artifact (or one of its versions) as the viewers' source: bytes come from the engine, text is those bytes decoded.
// The viewer is picked by the content-kind table from the name, so a title with no usable extension borrows one from the kind.
import { kindOfFile, type ArtifactMeta } from "@zorel/client"
import { useMemo } from "react"
import type { ViewerSource } from "../../components/viewers"
import { engine } from "../../engine"
import { artifactBytes } from "./bytes"

const EXTENSION: Readonly<Record<string, string>> = { image: "png", pdf: "pdf", html: "html", document: "md", sheet: "csv", board: "json", table: "json" }

export const viewerName = (a: Pick<ArtifactMeta, "title" | "kind">) => (kindOfFile(a.title).kind !== "unsupported" || !EXTENSION[a.kind] ? a.title : `${a.title}.${EXTENSION[a.kind]}`)

/** `fill`: rewrites a text version before it is shown (a document's live fields resolved against that version). */
export function useSource(a: ArtifactMeta, version: number, fill?: (text: string) => string): ViewerSource {
  const { id, title, kind } = a
  return useMemo(() => {
    const name = viewerName({ title, kind })
    return {
      key: `${id}:${version}`,
      name,
      mime: kindOfFile(name).rule.mime,
      bytes: () => artifactBytes(id, version),
      sheet: () => engine.artifacts.sheet(id, version),
      text: async () => {
        const text = new TextDecoder().decode(await artifactBytes(id, version))
        return fill ? fill(text) : text
      }
    }
  }, [id, title, kind, version, fill])
}
