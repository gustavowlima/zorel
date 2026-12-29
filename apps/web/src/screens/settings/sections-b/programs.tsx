// Settings › Integration (spec 064, a team server only: a desktop's own engine has no fixed address): the tokens with which
// any AI that speaks MCP reaches the person's artifacts. Creating one ends on its address and token, the only time it shows.
import type { MadeProgram, Program } from "@zorel/client"
import { formatAge, formatDate, t } from "@zorel/i18n"
import { Button, cx, Dialog, DialogActions, DialogBody, DialogForm, EmptyState, Field, IconButton, Note, Segmented, SelectField, SettingRow, SettingsGroup } from "@zorel/ui"
import { Check, Copy, Plus } from "@zorel/icons"
import { useState } from "react"
import { Loaded } from "../../../components/loaded"
import { engine } from "../../../engine"
import { PageControls } from "../../../shell/top-bar"
import { useResource } from "../../../state/resource"
import { MONO } from "../parts"
import { m } from "./programs-messages"
import { shell } from "./shell"
import { Column, ErrorLine, FieldBlock, Lede, useConfirm } from "./ui"

const WEEKS_8 = 56 * 86_400_000
const usedWords = (at: number | null, now: number) => (at === null ? m("never") : now - at < 60_000 ? m("usedNow") : now - at < WEEKS_8 ? m("used", { age: formatAge(at, now) }) : m("usedOn", { date: formatDate(at) }))
const lastsWords = (until: number | null, now: number) => (until === null ? undefined : until <= now ? m("expired") : m("until", { date: formatDate(until) }))
const hintOf = (p: Program, now: number) => [m(p.write ? "write" : "read"), usedWords(p.lastUsedAt, now), lastsWords(p.expiresAt, now)].filter(Boolean).join(" · ")

/** What adds this Zorel to Claude Code, in every folder of that computer. */
const commandOf = (made: MadeProgram) => `claude mcp add --scope user --transport http zorel ${made.url} --header "Authorization: Bearer ${made.token}"`

export default function Programs() {
  const list = useResource(engine.programs.list)
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<MadeProgram | null>(null)
  const [failed, setFailed] = useState(false)
  const [ask, confirm] = useConfirm()
  const revoke = (p: Program) =>
    ask({
      title: m("revokeTitle", { name: p.name }),
      body: m("revokeBody"),
      action: m("revoke"),
      onConfirm: () =>
        void engine.programs.revoke(p.id).then(
          () => setFailed(false),
          (e: unknown) => {
            console.error("programs: revoke", e)
            setFailed(true)
          }
        ).then(list.reload)
    })
  const add = (
    <Button variant="primary" onPress={() => setAdding(true)}>
      <Plus size={16} aria-hidden />
      {m("add")}
    </Button>
  )
  return (
    <Column>
      <Loaded resource={list.state} reload={list.reload}>
        {(programs) => {
          if (programs.length === 0) return <EmptyState compact scene="settings" title={m("emptyTitle")} hint={m("lede")} action={add} />
          const now = Date.now()
          return (
            <>
              <Lede>{m("lede")}</Lede>
              <PageControls>{add}</PageControls>
              <SettingsGroup>
                {programs.map((p) => (
                  <SettingRow
                    key={p.id}
                    title={p.name}
                    hint={hintOf(p, now)}
                    tone={p.expiresAt !== null && p.expiresAt <= now ? "warning" : undefined}
                    control={<Button variant="danger" size="sm" aria-label={m("revokeName", { name: p.name })} onPress={() => revoke(p)}>{m("revoke")}</Button>}
                  />
                ))}
              </SettingsGroup>
            </>
          )
        }}
      </Loaded>
      {failed && <Note tone="danger">{m("failed")}</Note>}
      {adding && (
        <NewProgram
          onClose={() => setAdding(false)}
          onMade={(answer) => {
            setAdding(false)
            setMade(answer)
            list.reload()
          }}
        />
      )}
      {made && <Ready made={made} onClose={() => setMade(null)} />}
      {confirm}
    </Column>
  )
}

const DAYS = { days90: 90, days365: 365, forever: null } as const

function NewProgram({ onClose, onMade }: { onClose: () => void; onMade: (made: MadeProgram) => void }) {
  const [name, setName] = useState("")
  const [access, setAccess] = useState<"write" | "read">("write")
  const [lasts, setLasts] = useState<keyof typeof DAYS>("days90")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const ready = !busy && name.trim() !== ""
  const create = () => {
    if (!ready) return
    setBusy(true)
    setFailed(false)
    engine.programs.create({ name: name.trim(), write: access === "write", days: DAYS[lasts] }).then(onMade, () => {
      console.error("programs: create failed") // never the answer: it has the token
      setBusy(false)
      setFailed(true)
    })
  }
  return (
    <Dialog title={m("add")} isOpen onClose={onClose} size="sm">
      <DialogForm onSubmit={(e) => {
        e.preventDefault()
        create()
      }}>
        <Field autoFocus label={m("name")} placeholder={m("namePlaceholder")} description={m("nameHint")} value={name} onChange={setName} maxLength={80} />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label={m("access")} value={access} onChange={(v) => setAccess(v as typeof access)} options={(["write", "read"] as const).map((id) => ({ id, label: m(id) }))} />
          <SelectField label={m("lasts")} value={lasts} onChange={(v) => setLasts(v as typeof lasts)} options={(Object.keys(DAYS) as Array<keyof typeof DAYS>).map((id) => ({ id, label: m(id) }))} />
        </div>
        {failed && <ErrorLine>{m("failed")}</ErrorLine>}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready}>{m("create")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

/** One thing to copy: its label over one line of text (a press selects it whole) with Copy at its end. */
function CopyLine({ label, value, onFailed }: { label: string; value: string; onFailed: (failed: boolean) => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void shell.copy(value).then(
      () => {
        setCopied(true)
        onFailed(false)
      },
      () => onFailed(true)
    )
  return (
    <FieldBlock className="min-w-0 gap-1.5">
      <span className="text-small text-fg-secondary">{label}</span>
      <div className="flex min-w-0 items-center gap-2 rounded-item bg-control py-1 pr-1 pl-3">
        <code className={cx(MONO, "min-w-0 flex-1 truncate text-small text-fg select-all")}>{value}</code>
        <IconButton icon={copied ? Check : Copy} label={copied ? m("copied") : m("copyName", { name: label })} onPress={copy} />
      </div>
    </FieldBlock>
  )
}

/** The address and the token are what every AI asks for; Claude Code takes both in one command. */
function Ready({ made, onClose }: { made: MadeProgram; onClose: () => void }) {
  const [how, setHow] = useState("any")
  const [failed, setFailed] = useState(false)
  return (
    <Dialog title={m("readyTitle")} isOpen onClose={onClose} size="sm">
      <DialogBody>{m("readyBody")}</DialogBody>
      <Segmented className="self-start" label={m("how")} value={how} onChange={setHow} options={[{ id: "any", label: m("any") }, { id: "claude", label: m("claude") }]} />
      {how === "any" ? (
        <>
          <CopyLine key="address" label={m("address")} value={made.url} onFailed={setFailed} />
          <CopyLine key="token" label={m("token")} value={made.token} onFailed={setFailed} />
        </>
      ) : (
        <CopyLine key="command" label={m("command")} value={commandOf(made)} onFailed={setFailed} />
      )}
      {failed && <ErrorLine>{m("copyFailed")}</ErrorLine>}
      <DialogActions>
        <Button variant="primary" onPress={onClose}>{m("done")}</Button>
      </DialogActions>
    </Dialog>
  )
}
