// Which collapsible sections this person has closed: localStorage, keyed by artifact and block id. It is a personal view of
// the document, never part of it (the saved text and the other people's screens are not affected).
import { read, write } from "../../../platform/local-store"

const keyOf = (artifactId: string) => `zorel.doc.folded.${artifactId}`

export const foldedIds = (artifactId: string): Set<string> => {
  try {
    return new Set(JSON.parse(read(keyOf(artifactId)) ?? "[]") as string[])
  } catch {
    return new Set()
  }
}

export const isFolded = (artifactId: string, blockId: string): boolean => foldedIds(artifactId).has(blockId)

/** Sets a section open or closed; returns the new state. */
export function setFolded(artifactId: string, blockId: string, folded: boolean): boolean {
  const ids = foldedIds(artifactId)
  if (folded) ids.add(blockId)
  else ids.delete(blockId)
  write(keyOf(artifactId), JSON.stringify([...ids].slice(-500)))
  return folded
}
