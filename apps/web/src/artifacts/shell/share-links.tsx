// Public links of an artifact, inside the share dialog: view only, the latest version or one saved version, an optional
// expiry and password. The address is shown once, when the link is made (the engine keeps only a hash of the token).
// Shown only while an admin allows public links; the switch is read from /api/artifacts/links-enabled, which any signed-in person may call.
import type { ArtifactMeta } from "@zorel/client"
import type { ArtifactLink } from "@zorel/contracts/artifact-storage"
import { Button, Field, Select } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { shareError } from "./share-draft"

const LATEST = "latest"
const endOfDay = (date: string) => new Date(`${date}T23:59:59`).getTime()
const day = (at: number) => new Date(at).toLocaleDateString()

function Existing({ link, onRevoke }: { link: ArtifactLink; onRevoke: () => void }) {
  const note = [link.version === null ? m("linkLatest") : m("linkVersion", { n: link.version }), link.expiresAt !== null && m("linkUntil", { date: day(link.expiresAt) }), link.hasPassword && m("linkPassword"), m("linkUses", { n: link.uses })].filter(Boolean).join(" · ")
  return (
    <li className="ash-share-row">
      <span className="ash-who-name">{note}</span>
      <Button size="sm" variant="ghost" onPress={onRevoke}>{m("linkRevoke")}</Button>
    </li>
  )
}

function Form({ artifact, onMade }: { artifact: ArtifactMeta; onMade: () => void }) {
  const versions = useResource(() => engine.artifacts.versions(artifact.id))
  const [version, setVersion] = useState(LATEST)
  const [expires, setExpires] = useState("")
  const [password, setPassword] = useState("")
  const [address, setAddress] = useState<string | undefined>()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const options = [{ id: LATEST, label: m("linkLatest") }, ...(versions.state.kind === "ready" ? versions.state.data.map((v) => ({ id: String(v.n), label: m("linkVersion", { n: v.n }) })) : [])]
  const make = async () => {
    setError(undefined)
    try {
      const made = await engine.artifacts.createLink(artifact.id, {
        ...(version !== LATEST && { version: Number(version) }),
        ...(expires && { expiresAt: endOfDay(expires) }),
        ...(password && { password })
      })
      setAddress(`${await platform.call<string>("engine_base").catch(() => "")}${made.path}`)
      setCopied(false)
      setPassword("")
      onMade()
    } catch (e) {
      setError(shareError(e))
    }
  }
  return (
    <div className="ash-form">
      <Select label={m("linkWhich")} options={options} value={version} onChange={setVersion} size="sm" />
      <Field label={m("linkExpiry")} type="date" value={expires} onChange={setExpires} size="sm" />
      <Field label={m("linkPasswordLabel")} type="password" value={password} onChange={setPassword} size="sm" description={m("linkPasswordHint")} />
      {error && <p role="alert" className="ash-error">{error}</p>}
      <Button size="sm" onPress={() => void make()}>{m("linkCreate")}</Button>
      {address && (
        <div className="ash-share-row">
          <Field label={m("linkAddress")} value={address} isReadOnly size="sm" />
          <Button size="sm" onPress={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}>{copied ? m("linkCopied") : m("linkCopy")}</Button>
        </div>
      )}
    </div>
  )
}

export function ShareLinks({ artifact }: { artifact: ArtifactMeta }) {
  const enabled = useResource(() => engine.artifacts.linksEnabled())
  const links = useResource(() => engine.artifacts.links(artifact.id))
  if (enabled.state.kind !== "ready" || !enabled.state.data || artifact.source !== "own") return null
  const live = links.state.kind === "ready" ? links.state.data.filter((l) => l.revokedAt === null && (l.expiresAt === null || l.expiresAt > Date.now())) : []
  return (
    <section className="ash-form" aria-label={m("linksTitle")}>
      <h3 className="ash-who-name">{m("linksTitle")}</h3>
      <ul className="ash-share-rows">
        {live.map((l) => <Existing key={l.id} link={l} onRevoke={() => void engine.artifacts.revokeLink(l.id).then(links.reload)} />)}
      </ul>
      <Form artifact={artifact} onMade={links.reload} />
    </section>
  )
}
