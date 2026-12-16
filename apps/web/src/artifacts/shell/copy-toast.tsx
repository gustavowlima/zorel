// A copy opens by itself, and says so: the note lives in the history entry that opened it, so it goes with "back" and shows
// once. From it, one press goes back to the original.
import { Button } from "@zorel/ui"
import { useEffect } from "react"
import { useLocation, useNavigate } from "react-router"
import { engine } from "../../engine"
import { Toast } from "../../screens/toast"
import { m } from "./messages"

const SHOWN_MS = 8000
interface CopyState { readonly copyOf?: string }

/** Copies a version of the artifact and opens the copy. */
export function useOpenCopy(artifact: { id: string; title: string }) {
  const navigate = useNavigate()
  return async (version: number) => {
    const made = await engine.artifacts.copyVersion(artifact.id, version, m("copyOf", { title: artifact.title }))
    navigate(`/artifacts/${made.id}`, { state: { copyOf: artifact.id } satisfies CopyState })
  }
}

export function CopyToast() {
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()
  const original = (state as CopyState | null)?.copyOf
  useEffect(() => {
    if (!original) return
    const timer = setTimeout(() => navigate({ pathname, search }, { replace: true, state: null }), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [original, pathname, search, navigate])
  if (!original) return null
  return (
    <Toast className="absolute inset-x-0 bottom-20 mx-auto w-max max-w-9/10 animate-float-in gap-3 py-2 pr-2 pl-4 text-small motion-reduce:animate-none">
      <span>{m("viewingCopy")}</span>
      <Button variant="secondary" size="sm" onPress={() => navigate(`/artifacts/${original}`)}>{m("openOriginal")}</Button>
    </Toast>
  )
}
