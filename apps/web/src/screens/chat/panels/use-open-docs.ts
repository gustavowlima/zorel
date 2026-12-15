// The files open as tabs: which ones, the one shown and each one's text (as read, as edited, while saving).
// A new `version` (a turn or a git step changed the folder) reads again the open files nobody edited.
import { useEffect, useRef, useState } from "react"
import { kindOfFile } from "@zorel/client"
import { EDITABLE } from "../../../components/viewers"
import { engine } from "../../../engine"
import { followed } from "./files-tree"

export type Doc = { state: "loading" } | { state: "cant" } | { state: "ready"; saved: string; text: string; saving: boolean }

export function useOpenDocs(chatId: string, version: number, onVersion: () => void) {
  const [open, setOpen] = useState<string[]>([])
  const [shown, setShown] = useState<string | null>(null)
  const [docs, setDocs] = useState<Record<string, Doc>>({})
  const docsRef = useRef(docs)
  docsRef.current = docs

  const readDoc = (path: string) => {
    if (!EDITABLE.has(kindOfFile(path).kind)) return // a picture, media or sheet is read by its viewer, not as text
    setDocs((all) => ({ ...all, [path]: { state: "loading" } }))
    engine.panels.readFile(chatId, path).then(
      (file) => setDocs((all) => ({ ...all, [path]: file.contents === null ? { state: "cant" } : { state: "ready", saved: file.contents, text: file.contents, saving: false } })),
      (e) => {
        console.warn("read", path, e)
        setDocs((all) => ({ ...all, [path]: { state: "cant" } }))
      }
    )
  }
  const openFile = (path: string) => {
    setOpen((o) => (o.includes(path) ? o : [...o, path]))
    setShown(path)
    if (!docsRef.current[path]) readDoc(path)
  }
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new version reads the open files again; the callbacks are re-created each render and `version` is a trigger.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    onVersion()
    for (const path of open) {
      const doc = docsRef.current[path]
      if (!doc || doc.state === "cant" || (doc.state === "ready" && doc.text === doc.saved)) readDoc(path)
    }
  }, [version])

  const closeFile = (path: string) => {
    setDocs(({ [path]: _gone, ...rest }) => rest)
    const at = open.indexOf(path)
    const rest = open.filter((p) => p !== path)
    setOpen(rest)
    if (shown === path) setShown(rest[Math.min(at, rest.length - 1)] ?? null)
  }
  // A renamed or moved path: its open tab, the tab shown and its document follow it.
  const follow = (renames: Array<[string, string]>) => {
    const to = (path: string) => renames.reduce((p, [from, dest]) => followed(p, from, dest), path)
    setOpen((o) => o.map(to))
    setShown((s) => (s === null ? s : to(s)))
    setDocs((all) => Object.fromEntries(Object.entries(all).map(([p, doc]) => [to(p), doc])))
  }
  /** Changes a ready document (its text, its saved copy, whether it is saving); anything else is left alone. */
  const patchReady = (path: string, patch: Partial<Extract<Doc, { state: "ready" }>>) =>
    setDocs((all) => {
      const doc = all[path]
      return doc?.state === "ready" ? { ...all, [path]: { ...doc, ...patch } } : all
    })
  const dirty = (path: string) => {
    const doc = docs[path]
    return doc?.state === "ready" && doc.text !== doc.saved
  }
  return { open, shown, setShown, docs, docsRef, readDoc, openFile, closeFile, follow, patchReady, dirty }
}
