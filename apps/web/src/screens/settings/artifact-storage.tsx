// Settings › Storage › Artifact storage (spec 044 External S3, Public link): which backend keeps the artifacts, the S3
// settings (test, then use), the move's progress, and the switch for public links. Admins only: the server answers anyone
// else with a 404, and then this block is not shown at all.
import { Button, Field, Note, Select, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { m } from "./artifact-storage-messages"
import type { StorageStatus } from "./types"

const POLL_MS = 1_500
const EMPTY = { endpoint: "", bucket: "", region: "", accessKeyId: "", secretAccessKey: "" }

export function ArtifactStorageSettings() {
  const [status, setStatus] = useState<StorageStatus | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [choice, setChoice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  const load = useCallback(() => Promise.resolve().then(() => engine.artifacts.storage()).then((s) => (setStatus(s), s)).catch((): null => null), [])
  useEffect(() => void load(), [load])
  const running = status?.migration.state === "running"
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(id)
  }, [running, load])

  if (!status) return null
  const act = async (f: () => Promise<StorageStatus>) => {
    setBusy(true)
    setFailed(null)
    try {
      setStatus(await f())
    } catch (e) {
      console.error("artifact storage", e)
      setFailed(m("saveFailed", { reason: e instanceof Error ? e.message : "?" }))
    } finally {
      setBusy(false)
    }
  }
  const field = (key: keyof typeof EMPTY, label: string, extra: { type?: string } = {}) => (
    <Field label={label} size="sm" value={form[key]} onChange={(v) => setForm({ ...form, [key]: v })} {...extra} />
  )
  const filled = form.endpoint !== "" && form.bucket !== "" && form.accessKeyId !== "" && form.secretAccessKey !== ""
  const s3 = status.s3
  const mig = status.migration
  const onS3 = status.active === "s3"
  const selected = choice ?? status.active
  const current = onS3 ? (s3 ? m("s3", { bucket: s3.bucket }) : "S3") : m("disk")
  const dirty = Object.values(form).some(Boolean)
  const activate = (target: "disk" | "s3") => act(async () => {
    const next = await engine.artifacts.activateStorage(target)
    setChoice(null)
    return next
  })
  const progress = mig.state === "running" ? m("migrating", { count: mig.moved }) : mig.state === "failed" ? m("migrationFailed", { reason: mig.reason ?? "?" }) : mig.state === "done" ? m("migrationDone") : undefined

  return (
    <SettingsGroup title={m("title")}>
      {failed && <Note tone="danger">{failed}</Note>}
      <SettingRow title={m("location")} hint={choice ? m("current", { name: current }) : progress || (onS3 ? current : m("hint"))}
        control={running ? current : <>
          <Select size="sm" label={m("location")} value={selected}
            options={[{ id: "disk", label: m("disk") }, { id: "s3", label: "S3" }]}
            onChange={(id) => {
              if (busy || id === selected) return
              setChoice(id === status.active ? null : id)
              setForm(EMPTY)
              setFailed(null)
            }} />
          {choice === "disk" && <Button size="sm" isDisabled={busy} onPress={() => void activate("disk")}>{m("useDisk")}</Button>}
        </>} />
      {choice === "s3" && (
        <div className="py-3">
          <p className="mt-0 mb-3 text-small text-fg-muted">{s3 ? `${s3.bucket} · ${s3.endpoint} · ${m(s3.state)}` : m("serverHint")}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div className="col-span-2">{field("endpoint", m("endpoint"))}</div>
            {field("bucket", m("bucket"))}
            {field("region", m("region"))}
            {field("accessKeyId", m("accessKey"))}
            {field("secretAccessKey", m("secretKey"), { type: "password" })}
            <div className="flex flex-wrap items-center gap-2 col-span-2">
              <Button size="sm" isDisabled={busy || !filled} onPress={() => void act(async () => {
                const next = await engine.artifacts.configureS3({ ...form, region: form.region || undefined })
                setForm(EMPTY) // the secret does not stay in the page
                return next
              })}>{m("save")}</Button>
              <Button variant="secondary" size="sm" isDisabled={busy || !s3 || dirty} onPress={() => void act(() => engine.artifacts.testS3())}>{m("test")}</Button>
              {s3?.state === "tested" && !dirty && <Button size="sm" isDisabled={busy} onPress={() => void activate("s3")}>{m("useS3")}</Button>}
            </div>
          </div>
        </div>
      )}
      <SettingRow title={m("links")} hint={m("linksHint")}
        control={<Switch aria-label={m("links")} isSelected={status.publicLinks} isDisabled={busy} onChange={(on) => void act(() => engine.artifacts.setPublicLinks(on))}>{""}</Switch>} />
    </SettingsGroup>
  )
}
