"use dom"
// What only a browser draws, inside the phone's own web view (an Expo DOM component): an SVG, a Mermaid diagram, an HTML page and
// a PDF. The same rules as on the desktop: an SVG is an <img>, so nothing in it runs or asks the network, and a page an
// agent wrote runs in a frame of its own with no network (packages/ui/src/page-document.ts). The web view has no bridge to the phone besides the functions passed here.
import { type DrawingKind, readySvg, svgTitle, svgUrl } from "@zorel/ui/drawing/svg"
import { PAGE_SANDBOX } from "@zorel/contracts/page"
import { drawn } from "@zorel/ui/native-tokens"
import { pageDocument, pageSaid } from "@zorel/ui/page-document"
import type { DOMProps } from "expo/dom"
import { type CSSProperties, useEffect, useRef, useState } from "react"

const DRAW: Record<DrawingKind, (text: string) => Promise<string>> = {
  svg: async (text) => readySvg(text) ?? Promise.reject(new Error("not a valid svg")),
  mermaid: async (text) => (await import("@zorel/ui/drawing/mermaid")).drawMermaid(text)
}

type Props = {
  kind: DrawingKind | "html" | "pdf"
  text: string // the source; a PDF's is its bytes in base64
  name: string
  large: boolean // fills the screen and zooms, instead of taking the drawing's height
  onReady: () => Promise<void>
  onFailed: () => Promise<void>
  onLink?: (url: string) => Promise<void> // a web link pressed in a page
  dom?: DOMProps
}

export default function WebContent({ kind, ...props }: Props) {
  useEffect(() => {
    // Mermaid takes its colours from the desktop's variables.
    for (const [name, value] of Object.entries(drawn)) document.documentElement.style.setProperty(name, value)
    Object.assign(document.body.style, { margin: "0", background: "transparent" })
  }, [])
  if (kind === "html") return <Page {...props} />
  if (kind === "pdf") return <Pdf {...props} />
  return <Drawing kind={kind} {...props} />
}

type Shown = Omit<Props, "kind" | "dom">

function Drawing({ kind, text, name, large, onReady, onFailed }: Shown & { kind: DrawingKind }) {
  const [svg, setSvg] = useState<string | undefined>(undefined)
  const [zoomed, setZoomed] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the phone's functions are new on every pass; the drawing follows its text
  useEffect(() => {
    let current = true
    DRAW[kind](text).then(
      (made) => {
        if (!current) return
        setSvg(made)
        void onReady()
      },
      () => current && void onFailed()
    )
    return () => {
      current = false
    }
  }, [kind, text])
  if (!svg) return null
  const picture: CSSProperties = large
    ? { display: "block", margin: "auto", ...(zoomed ? { width: "250%" } : { width: "100%", maxHeight: "100vh", objectFit: "contain" }) }
    : { display: "block", margin: "auto", maxWidth: "100%", height: "auto", maxHeight: 440, minHeight: 96, objectFit: "contain" }
  const image = <img src={svgUrl(svg)} alt={svgTitle(svg) ?? name} style={picture} />
  if (!large) return <div style={{ padding: 12 }}>{image}</div>
  return (
    <button type="button" onClick={() => setZoomed(!zoomed)} style={{ all: "unset", display: "flex", width: "100vw", height: "100vh", overflow: "auto" }}>
      {image}
    </button>
  )
}

// biome-ignore lint/correctness/useExhaustiveDependencies: said once, when the page is on screen
function Page({ text, name, onReady, onLink }: Shown) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    void onReady()
    const listen = (event: MessageEvent) => {
      const said = event.source === frame.current?.contentWindow ? pageSaid(event.data) : undefined
      if (said && "link" in said) void onLink?.(said.link)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [])
  return <iframe ref={frame} title={name} sandbox={PAGE_SANDBOX} srcDoc={pageDocument(text)} style={{ display: "block", width: "100vw", height: "100vh", border: 0, background: "#fff", colorScheme: "light" }} />
}

type Doc = import("pdfjs-dist").PDFDocumentProxy

function Pdf({ text, onReady, onFailed }: Shown) {
  const [doc, setDoc] = useState<Doc | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the phone's functions are new on every pass; the document follows its bytes
  useEffect(() => {
    let current = true
    let close = () => {}
    const open = async () => {
      // Its worker runs here in the page: a web view opened from a file starts none.
      Object.assign(globalThis, { pdfjsWorker: await import("pdfjs-dist/legacy/build/pdf.worker.mjs") })
      const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
      if (!current) return
      const task = getDocument({ data: Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) })
      close = () => void task.destroy()
      setDoc(await task.promise)
      void onReady()
    }
    open().catch((e: unknown) => {
      console.warn("pdf:", e)
      if (current) void onFailed()
    })
    return () => {
      current = false
      close()
    }
  }, [text])
  if (!doc) return null
  return (
    <div style={{ display: "grid", gap: 8, padding: 8 }}>
      {Array.from({ length: doc.numPages }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a document's pages are its order
        <PdfPage key={i} doc={doc} n={i + 1} />
      ))}
    </div>
  )
}

// One page, painted while it is near the screen: a phone holds few big canvases.
function PdfPage({ doc, n }: { doc: Doc; n: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ratio, setRatio] = useState(Math.SQRT2)
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    let stop = () => {}
    const paint = async () => {
      let live = true
      stop = () => {
        live = false
        el.width = 0
      }
      const page = await doc.getPage(n)
      if (!live) return
      const size = page.getViewport({ scale: 1 })
      setRatio(size.height / size.width)
      const viewport = page.getViewport({ scale: (el.clientWidth / size.width) * window.devicePixelRatio })
      el.width = viewport.width
      el.height = viewport.height
      const drawing = page.render({ canvas: el, viewport })
      stop = () => {
        drawing.cancel()
        el.width = 0
      }
      await drawing.promise.catch(() => {}) // cancelled: it scrolled away
    }
    const watch = new IntersectionObserver((entries) => (entries.some((e) => e.isIntersecting) ? void paint() : stop()), { rootMargin: "100% 0px" })
    watch.observe(el)
    return () => {
      watch.disconnect()
      stop()
    }
  }, [doc, n])
  return <canvas ref={canvas} aria-label={String(n)} style={{ display: "block", width: "100%", aspectRatio: `1 / ${ratio}`, background: "#fff", borderRadius: 4 }} />
}
