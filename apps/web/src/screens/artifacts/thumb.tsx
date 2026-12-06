// The thumbnail slot of a card or row: the server's WebP when the artifact has one (fetched once it scrolls into view,
// through the platform since the page cannot hold the engine's secret), else an icon of its kind.
import { artifactThumbPath, type ArtifactKind, type ArtifactMeta } from "@zorel/client"
import { File, FileImage, FileText, LayoutDashboard, Sheet, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { platform } from "../../platform"

const ICON: Readonly<Record<ArtifactKind, LucideIcon>> = { document: FileText, sheet: Sheet, board: LayoutDashboard, image: FileImage, pdf: FileText, html: FileText, diagram: LayoutDashboard, file: File }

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

export function Thumb({ artifact, width }: { artifact: Pick<ArtifactMeta, "id" | "kind" | "hasThumb" | "currentVersion">; width: 96 | 480 }) {
  const { ref, seen } = useSeen()
  const [url, setUrl] = useState<string | undefined>()
  useEffect(() => {
    if (!seen || !artifact.hasThumb) return
    let made: string | undefined
    let live = true
    platform
      .call<ArrayBuffer | number[]>("engine_download", { path: artifactThumbPath(artifact.id, width) })
      .then((raw) => live && (made = URL.createObjectURL(new Blob([new Uint8Array(raw)], { type: "image/webp" }))) && setUrl(made))
      .catch(() => undefined) // the icon stays: a thumbnail is a nicety
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
      setUrl(undefined)
    }
  }, [seen, artifact.id, artifact.hasThumb, artifact.currentVersion, width])
  const Icon = ICON[artifact.kind]
  return (
    <span ref={ref} className="art-thumb">
      {url ? <img src={url} alt="" className="art-thumb-img" /> : <Icon size={width === 96 ? 16 : 28} strokeWidth={1.4} aria-hidden />}
    </span>
  )
}
