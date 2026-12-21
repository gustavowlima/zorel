// The folder tree the person sees, as one flat list: read again when any artifact or folder changes (the engine tells
// `artifacts` for both).
import { engine } from "../../engine"
import { useResource } from "../../state/resource"

export const useFolders = () => useResource(() => engine.folders.list(), ["artifacts"], "artifacts.folders")
