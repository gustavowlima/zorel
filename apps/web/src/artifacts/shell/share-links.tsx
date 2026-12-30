// The public links of an artifact, inside the share dialog: one switch for "anyone with the link" (the latest version, read
// only), and a small form for one more with a version, an expiry or a password. The address is shown once, when the link is made
// (the engine keeps only a hash of the token). It opens the app's /shared page. Only on a server, and only for whoever may make
// a link (the creator or an admin: the engine refuses the list to anyone else); an admin allows them here the first time.
import type { ArtifactMeta } from "@zorel/client"
import type { ArtifactLink } from "@zorel/contracts/artifact-storage"
import { t } from "@zorel/i18n"
import { Button, Collapse, ConfirmDialog, Field, SelectField, SettingRow, SettingsCard, Switch } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { shareError } from "./share-draft"
import { ShareError, ShareGroup, ShareHeading } from "./share-parts"
import { teamOnce } from "./team"

const LATEST = "latest"
const NEVER = "never"
const DAY = 86_400_000
const EXPIRIES = [7, 30, 90]
const day = (at: number) => new Date(at).toLocaleDateString()
type Options = Parameters<typeof engine.artifacts.createLink>[1]

function Custom({ artifact, onMake }: { artifact: ArtifactMeta; onMake: (options: Options) => void }) {
  const versions = useResource(() => engine.artifacts.versions(artifact.id))
  const [version, setVersion] = useState(LATEST)
  const [expires, setExpires] = useState(NEVER)
  const [password, setPassword] = useState("")
  const list = versions.state.kind === "ready" ? versions.state.data : []
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-4 pb-4 phone:grid-cols-1">
      <SelectField label={m("linkWhich")} options={[{ id: LATEST, label: m("linkLatest") }, ...list.map((v) => ({ id: String(v.n), label: m("linkVersion", { n: v.n }) }))]} value={version} onChange={setVersion} />
      <SelectField label={m("linkExpiry")} options={[{ id: NEVER, label: m("linkNever") }, ...EXPIRIES.map((n) => ({ id: String(n), label: m("linkDays", { n }) }))]} value={expires} onChange={setExpires} />
      <div className="col-span-full"><Field label={m("linkPasswordLabel")} type="password" autoComplete="new-password" value={password} onChange={setPassword} description={m("linkPasswordHint")} /></div>
      <Button className="col-span-full justify-self-end" onPress={() => onMake({ ...(version !== LATEST && { version: Number(version) }), ...(expires !== NEVER && { expiresAt: Date.now() + Number(expires) * DAY }), ...(password && { password }) })}>{m("linkCreate")}</Button>
    </div>
  )
}

const noteOf = (link: ArtifactLink) =>
  [link.version === null ? m("linkLatest") : m("linkVersion", { n: link.version }), link.expiresAt !== null && m("linkUntil", { date: day(link.expiresAt) }), link.hasPassword && m("linkPassword"), m("linkUses", { n: link.uses })].filter(Boolean).join(" · ")

/** The address, once: copied as it is made, with a button for a second copy. */
function Made({ url, copied, onCopy }: { url: string; copied: boolean; onCopy: () => void }) {
  return (
    <div className="flex flex-col gap-1.5 py-4">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1"><Field label={m("linkAddress")} value={url} isReadOnly /></div>
        <Button onPress={onCopy}>{copied ? m("linkCopied") : m("linkCopy")}</Button>
      </div>
      <p className="m-0 text-small leading-small text-warning">{m("linkCopyNow")}</p>
      <p className="m-0 text-small leading-small text-fg-muted">{m("linkReach", { host: new URL(url).host })}</p>
    </div>
  )
}

export function ShareLinks({ artifact }: { artifact: ArtifactMeta }) {
  const facts = useResource(async () => {
    const [team, enabled, links] = await Promise.all([teamOnce(), engine.artifacts.linksEnabled(), engine.artifacts.links(artifact.id)])
    return { team, enabled, live: links.filter((l) => l.revokedAt === null && (l.expiresAt === null || l.expiresAt > Date.now())) }
  })
  const [made, setMade] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [custom, setCustom] = useState(false)
  const [stopping, setStopping] = useState<readonly ArtifactLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // A local engine has no address anyone else can open; whoever may not make a link is refused the list.
  if (facts.state.kind !== "ready" || !facts.state.data.team || artifact.source !== "own") return null
  const { team, enabled, live } = facts.state.data

  const run = (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    void work().then(facts.reload, (e: unknown) => setError(shareError(e))).finally(() => setBusy(false))
  }
  const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false))
  const make = (options: Options = {}) =>
    run(async () => {
      const { token } = await engine.artifacts.createLink(artifact.id, options)
      // After the "#": the token never reaches a proxy's log with the page's address.
      const url = `${await platform.call<string>("engine_base")}/shared#${token}`
      setMade(url)
      copy(url)
      setCustom(false)
    })
  const revoke = (links: readonly ArtifactLink[]) =>
    run(async () => {
      await Promise.all(links.map((l) => engine.artifacts.revokeLink(l.id)))
      setMade(undefined)
    })

  return (
    <ShareGroup aria-label={m("linksTitle")}>
      <ShareHeading>{m("linksTitle")}</ShareHeading>
      <SettingsCard>
        {enabled ? (
          <SettingRow title={m("linkPublic")} hint={m("linkPublicHint")} control={<Switch aria-label={m("linkPublic")} isSelected={live.length > 0} isDisabled={busy} onChange={(on) => (on ? make() : setStopping(live))}>{""}</Switch>} />
        ) : (
          <SettingRow title={m("linkOff")} hint={m(team.me.role === "member" ? "linkOffMember" : "linkOffAdmin")} control={team.me.role !== "member" && <Button size="sm" isDisabled={busy} onPress={() => run(() => engine.artifacts.setPublicLinks(true))}>{m("linkAllow")}</Button>} />
        )}
        {enabled && made && <Made url={made} copied={copied} onCopy={() => copy(made)} />}
        {enabled && live.map((link) => (
          <div key={link.id} className="flex min-h-11 items-center gap-3 py-1.5">
            <span className="min-w-0 flex-1 text-small leading-small text-fg-secondary">{noteOf(link)}</span>
            <Button variant="ghost" size="sm" className="-mr-2.5" isDisabled={busy} onPress={() => setStopping([link])}>{m("linkRevoke")}</Button>
          </div>
        ))}
        {enabled && live.length > 0 && (
          <div>
            <Button variant="ghost" size="sm" className="my-1.5 -ml-2.5" aria-expanded={custom} onPress={() => setCustom((on) => !on)}>{m("linkMore")}</Button>
            <Collapse open={custom}><Custom artifact={artifact} onMake={make} /></Collapse>
          </div>
        )}
      </SettingsCard>
      {error && <ShareError>{error}</ShareError>}
      <ConfirmDialog
        isOpen={stopping !== null}
        title={m(stopping?.length === live.length ? "linkStopTitle" : "linkRevokeTitle")}
        body={m(stopping?.length === live.length ? "linkStopBody" : "linkRevokeBody")}
        action={m(stopping?.length === live.length ? "linkStop" : "linkRevoke")}
        cancel={t("common.cancel")}
        onCancel={() => setStopping(null)}
        onConfirm={() => { const links = stopping; setStopping(null); if (links) revoke(links) }}
      />
    </ShareGroup>
  )
}
