// Settings › Storage › Artifact storage (spec 044 External S3, Public link): which backend keeps the artifacts, the S3
// settings (test, then use), the move's progress, and the switch for public links. Admins only: the server answers anyone
// else with a 404, and then this block is not shown at all.
import { Button, Field, Note, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine.ts"
import { m } from "./artifact-storage-messages.ts"
import { SetStack } from "./parts.tsx"
import type { StorageStatus } from "./types.ts"

const POLL_MS = 1_500
const EMPTY = { endpoint: "", bucket: "", region: "", accessKeyId: "", secretAccessKey: "" }

export function ArtifactStorageSettings() {
  const [status, setStatus] = useState<StorageStatus | null>(null)
  const [form, setForm] = useState(EMPTY)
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
    <Field label={label} size="sm" value={form[key]} onChange={(v) => setForm({ ...form, [key]: v })} isDisabled={status.active === "s3"} {...extra} />
  )
  const filled = form.endpoint !== "" && form.bucket !== "" && form.accessKeyId !== "" && form.secretAccessKey !== ""
  const s3 = status.s3
  const mig = status.migration
  const where = status.active === "s3" && s3 ? m("s3", { bucket: s3.bucket }) : m("disk")
  const progress = mig.state === "running" ? m("migrating", { count: mig.moved }) : mig.state === "failed" ? m("migrationFailed", { reason: mig.reason ?? "?" }) : mig.state === "done" ? m("migrationDone") : undefined

  return (
    <SettingsGroup title={m("title")} hint={m("hint")}>
      {failed && <Note tone="danger">{failed}</Note>}
      <SettingRow title={m("where")} hint={[where, progress].filter(Boolean).join(" · ")}
        control={status.active === "s3"
          ? <Button variant="secondary" size="sm" isDisabled={busy || running} onPress={() => void act(() => engine.artifacts.activateStorage("disk"))}>{m("useDisk")}</Button>
          : <Button variant="secondary" size="sm" isDisabled={busy || running || s3?.state !== "tested"} onPress={() => void act(() => engine.artifacts.activateStorage("s3"))}>{m("useS3")}</Button>} />
      <SettingRow title={m("server")} hint={status.active === "s3" ? m("locked") : s3 ? `${s3.endpoint} · ${m(s3.state)}` : m("serverHint")}
        control={
          <SetStack>
            {field("endpoint", m("endpoint"))}
            {field("bucket", m("bucket"))}
            {field("region", m("region"))}
            {field("accessKeyId", m("accessKey"))}
            {field("secretAccessKey", m("secretKey"), { type: "password" })}
            <div>
              <Button size="sm" isDisabled={busy || status.active === "s3" || !filled} onPress={() => void act(async () => {
                const next = await engine.artifacts.configureS3({ ...form, region: form.region || undefined })
                setForm(EMPTY) // the secret does not stay in the page
                return next
              })}>{m("save")}</Button>
              <Button variant="secondary" size="sm" isDisabled={busy || s3 === null || status.active === "s3"} onPress={() => void act(() => engine.artifacts.testS3())}>{m("test")}</Button>
            </div>
          </SetStack>} />
      <SettingRow title={m("links")} hint={m("linksHint")}
        control={<Switch isSelected={status.publicLinks} isDisabled={busy} onChange={(on) => void act(() => engine.artifacts.setPublicLinks(on))}>{m("links")}</Switch>} />
    </SettingsGroup>
  )
}
