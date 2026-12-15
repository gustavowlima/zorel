// The thumbnail slot of a card or row: the server's WebP when the artifact has one (fetched once it scrolls into view,
// through the platform since the page cannot hold the engine's secret), else `fallback` (an icon of its kind).
import { artifactThumbPath, type ArtifactMeta } from "@zorel/client"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { platform } from "../../platform"
import { KIND_ICON } from "./kind-icons"


/** True once the element has been on screen (always, where the browser cannot tell). */
function useSeen() {
  const ref = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === "undefined")
  useEffect(() => {
    if (seen || !ref.current) return
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && (setSeen(true), watch.disconnect()))
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [seen])
  return { ref, seen }
}

export function Thumb({ artifact, width, fallback }: { artifact: Pick<ArtifactMeta, "id" | "kind" | "hasThumb" | "currentVersion">; width: 96 | 480; fallback?: ReactNode }) {
  const { ref, seen } = useSeen()
  const [url, setUrl] = useState<string | undefined>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `artifact.currentVersion` is not read; a new version must refetch the thumbnail.
  useEffect(() => {
    if (!seen || !artifact.hasThumb) return
    let made: string | undefined
    let live = true
    platform
      .call<ArrayBuffer | number[]>("engine_download", { path: artifactThumbPath(artifact.id, width) })
      .then((raw) => {
        if (!live) return
        made = URL.createObjectURL(new Blob([new Uint8Array(raw)], { type: "image/webp" }))
        setUrl(made)
      })
      .catch(() => undefined) // the icon stays: a thumbnail is a nicety
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
      setUrl(undefined)
    }
  }, [seen, artifact.id, artifact.hasThumb, artifact.currentVersion, width])
  const Icon = KIND_ICON[artifact.kind]
  return (
    <span ref={ref} className="flex size-full items-center justify-center text-fg-dim">
      {url ? <img src={url} alt="" className="size-full object-cover object-top" /> : (fallback ?? <Icon size={width === 96 ? 16 : 28} aria-hidden />)}
    </span>
  )
}
