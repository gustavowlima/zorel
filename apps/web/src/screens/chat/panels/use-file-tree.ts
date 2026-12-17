// The Files tab's tree: the folders open (the default until the person toggles one), the search and the rows shown.
import { useMemo, useState } from "react"
import { defaultExpanded, matching, treeOf, visibleRows } from "./files-tree"

export function useFileTree(list: Parameters<typeof treeOf>[0] | undefined) {
  const [expanded, setExpanded] = useState<ReadonlySet<string> | null>(null)
  const [query, setQuery] = useState("")
  const tree = useMemo(() => treeOf(list ?? []), [list])
  const openFolders = expanded ?? defaultExpanded(tree)
  const searching = query.trim() !== ""
  const shownTree = searching ? matching(tree, query.trim()) : tree
  const rows = useMemo(() => visibleRows(shownTree, openFolders, searching), [shownTree, openFolders, searching])
  const toggleFolder = (path: string, on?: boolean) =>
    setExpanded((current) => {
      const next = new Set(current ?? defaultExpanded(tree))
      if (on ?? !next.has(path)) next.add(path)
      else next.delete(path)
      return next
    })
  return { rows, openFolders, searching, query, setQuery, toggleFolder }
}
