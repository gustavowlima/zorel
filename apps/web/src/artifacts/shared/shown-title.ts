// The name a card and the shell show for an artifact: a document still called what it was made with ("Documento") shows its
// first heading or line instead, from the excerpt the server keeps. Display only: the stored name changes only on a rename.
import type { ArtifactKind, ArtifactMeta } from "@zorel/client"
import { shownTitle } from "@zorel/doc-core"

/** The names a new artifact of a kind gets in each language (shell messages `newDoc`); kinds with no entry keep their name. */
const PLACEHOLDERS: Partial<Record<ArtifactKind, readonly string[]>> = { document: ["Document", "Documento"] }

export const shownOf = (a: Pick<ArtifactMeta, "title" | "kind" | "excerpt">): string => {
  const placeholders = PLACEHOLDERS[a.kind]
  return placeholders ? shownTitle(a.title, a.excerpt, placeholders) : a.title
}
