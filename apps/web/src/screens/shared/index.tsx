// The page a public link opens (/shared#<token>): the artifact alone, read only, with no session and no way into the workspace.
import type { ArtifactMeta } from "@zorel/client"
import { Button, CenterSpinner, EmptyState, Field, Pill } from "@zorel/ui"
import { Download } from "@zorel/icons"
import { type FormEvent, useCallback, useEffect, useState } from "react"
import { ArtifactBody } from "../../artifacts/shell/artifact-body"
import { downloadArtifact } from "../../artifacts/shell/bytes"
import { setPlatform } from "../../platform"
import { BrandMark } from "../../shell/brand-mark"
import { m } from "./messages"
import { openShared, type Refusal, type Shared, SHARED_ID, sharedPlatform } from "./source"

const nothing = () => {}
const metaOf = ({ kind, title }: Shared): ArtifactMeta => ({ id: SHARED_ID, kind, title, excerpt: "", ownerType: "person", ownerId: "", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "view", createdAt: 0, updatedAt: 0 })

function PasswordForm({ refusal, onOpen }: { refusal: Refusal; onOpen: (password: string) => void }) {
  const [password, setPassword] = useState("")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password) onOpen(password)
  }
  return (
    <form onSubmit={submit} className="m-auto flex w-full max-w-90 flex-col gap-5 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="m-0 text-title leading-title font-semibold">{m("passwordTitle")}</h1>
        <p className="m-0 text-body leading-body text-fg-muted">{m("passwordHint")}</p>
      </header>
      <Field label={m("password")} type="password" autoComplete="off" autoFocus value={password} onChange={setPassword} error={refusal === "wrong" ? m("wrong") : refusal === "limited" ? m("limited") : undefined} />
      <Button type="submit" variant="primary" isDisabled={!password}>{m("open")}</Button>
    </form>
  )
}

export function SharedScreen({ token }: { token: string }) {
  const [state, setState] = useState<Shared | Refusal | "loading">("loading")
  const [asksPassword, setAsksPassword] = useState(false)
  const open = useCallback(async (password?: string) => {
    if (password === undefined) setState("loading")
    const next = await openShared(token, password)
    if (typeof next === "object") {
      setPlatform(sharedPlatform(token, password, next))
      document.title = next.title
    } else if (next === "password") setAsksPassword(true)
    setState(next)
  }, [token])
  useEffect(() => void open(), [open])

  if (state === "loading") return <div className="flex h-full bg-canvas"><CenterSpinner label={m("opening")} /></div>
  if (typeof state === "string") {
    const gone = state === "gone"
    return (
      <div className="flex h-full flex-col bg-canvas pad-safe text-fg">
        {asksPassword && !gone && state !== "failed" ? <PasswordForm refusal={state} onOpen={(password) => void open(password)} /> : (
          <EmptyState className="m-auto" scene={gone ? "artifacts" : "offline"} title={m(gone ? "goneTitle" : "failedTitle")} hint={m(gone ? "goneHint" : state === "limited" ? "limited" : "failedHint")} {...(!gone && { action: <Button onPress={() => void open()}>{m("retry")}</Button> })} />
        )}
      </div>
    )
  }
  const artifact = metaOf(state)
  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas pad-safe text-fg">
      <header className="flex h-(--topbar-h) flex-none items-center gap-3 border-b border-border px-4">
        <BrandMark className="size-6 flex-none" />
        <h1 className="m-0 min-w-0 truncate text-lead leading-lead font-semibold">{artifact.title}</h1>
        <Pill className="flex-none">{m("readOnly")}</Pill>
        <Button variant="ghost" size="sm" className="ml-auto flex-none" onPress={() => void downloadArtifact(artifact)}><Download size={16} aria-hidden />{m("download")}</Button>
      </header>
      <main className="@container/editor flex min-h-0 min-w-0 flex-1 flex-col overflow-auto select-text">
        <ArtifactBody artifact={artifact} versions={[]} viewing={1} onSelection={nothing} onAsk={nothing} chatOpen={false} />
      </main>
    </div>
  )
}
