// Saves a source's bytes as a file through a throwaway link (the browser's own download, no dependency).
import type { ViewerSource } from "./types"

export async function downloadSource(source: ViewerSource) {
  const url = URL.createObjectURL(new Blob([await source.bytes()], { type: source.mime }))
  const link = document.createElement("a")
  link.href = url
  link.download = source.name
  link.click()
  URL.revokeObjectURL(url)
}
