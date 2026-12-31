// A page an agent wrote, running: in a frame apart from the app, with no network (packages/ui/src/page-document.ts). The frame
// opens an empty file of ours that has its own policy, because a `srcdoc` one takes the app's, which refuses inline scripts.
// shortcut: in the desktop app it is a still picture of the page (its policy allows no such file yet); needs a scheme of its own in Tauri.
import { t } from "@zorel/i18n"
import { Button, cx, Dialog, DialogActions, DialogBody } from "@zorel/ui"
import { PAGE_SANDBOX } from "@zorel/contracts/page"
import { pageDocument, pageSaid } from "@zorel/ui/page-document"
import { useEffect, useRef, useState } from "react"
import { platform } from "../../platform"
import { m } from "./messages"

export const pagesRun = () => platform.kind === "web"

const LOOK = "block w-full border-0"
/** A page is written for a white sheet unless it says otherwise. */
const SHEET = { colorScheme: "light" } as const

interface Props {
  name: string
  html: string
  className?: string
  /** Takes the page's own height, between these; without it, the frame fills its place. */
  fit?: { readonly min: number; readonly max: number }
}

export function PageFrame(props: Props) {
  if (pagesRun()) return <LiveFrame key={props.html} {...props} />
  return (
    <>
      {/<script/i.test(props.html) && <p role="status" className="m-0 px-3 py-2 text-small leading-small text-fg-muted">{m("pageStill")}</p>}
      <iframe title={props.name} sandbox="" srcDoc={props.html} className={cx(LOOK, props.className)} style={SHEET} />
    </>
  )
}

function LiveFrame({ name, html, className, fit }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const filled = useRef(false)
  const [height, setHeight] = useState(fit?.min)
  const [link, setLink] = useState<string>()
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return
      const said = pageSaid(event.data)
      if (said && "height" in said) setHeight(said.height)
      // Only while the person's own press is fresh: a page cannot open the question by itself.
      if (said && "link" in said && navigator.userActivation?.isActive !== false) setLink(said.link)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [])
  const fill = () => {
    if (filled.current) return // once: writing the page fires `load` again, and a page that left gets nothing
    filled.current = true
    frame.current?.contentWindow?.postMessage(pageDocument(html), "*") // the frame has no origin to name
  }
  const close = () => setLink(undefined)
  return (
    <>
      <iframe ref={frame} title={name} src="/page-frame.html" sandbox={PAGE_SANDBOX} onLoad={fill} className={cx(LOOK, className)} style={{ ...SHEET, ...(fit && { height: Math.min(fit.max, Math.max(fit.min, height ?? 0)) }) }} />
      <Dialog title={m("linkTitle")} isOpen={link !== undefined} onClose={close} size="sm">
        <DialogBody>{m("linkBody")}</DialogBody>
        <p className="m-0 text-small leading-small text-fg break-all select-text">{link}</p>
        <DialogActions>
          <Button onPress={close}>{t("common.cancel")}</Button>
          <Button variant="primary" autoFocus onPress={() => { window.open(link, "_blank", "noopener,noreferrer"); close() }}>{m("linkOpen")}</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
