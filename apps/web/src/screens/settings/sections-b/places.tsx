// The add-a-server dialog (the place picker's "Connect to a server…"; ported from settings/places.rs). It takes the invite link
// (one field: the link carries the address, the code and the server key's fingerprint) or, by hand, the address and the
// one-time code; and the person's name when the code is an invite. Before a code is sent, an invite's server must show the key
// the invite named, and the claim's answer must be signed by it: the shell does both (the keychain, no browser). The section
// is the one place in Settings that opens it; the sidebar's place picker opens it too (`AddServerDialog`).
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, SettingsGroup, SettingRow } from "@zorel/ui"
import { Check, Plus } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { useSearchParams } from "react-router"
import { claimTarget, hostOf, mayPair, parseInvite, verdictLine, type Invite, type Verdict } from "./rules/invite"
import { shell } from "./shell"
import { Actions, Column, ErrorLine, Muted } from "./ui"

interface AddServerDialogProps {
  onClose: () => void
  /** A server this computer was signed out of: its address filled in, the code typed by hand (an invite can still be pasted). */
  address?: string
  /** An invite link the system handed this app (zorel://pair?…). */
  invite?: string
  /** The server is added and this computer is signed in to it. */
  onAdded?: (origin: string) => void
}

/** The invite check's line: red when refused, green when verified, quiet otherwise. */
const lineTone = (bad: boolean, verified: boolean) => [[bad, "text-danger"], [verified, "text-success"], [true, "text-fg-muted"]].find(([on]) => on)![1] as string

function AddServerDialog({ onClose, address = "", invite = "", onAdded }: AddServerDialogProps) {
  const [byHand, setByHand] = useState(address !== "")
  const [pasted, setPasted] = useState(invite)
  const [typed, setTyped] = useState(address)
  const [code, setCode] = useState("")
  const [name, setName] = useState("")
  const [nameNeeded, setNameNeeded] = useState(false)
  const [problem, setProblem] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  // The invite last checked against its server, and what the server said (undefined while it is asked).
  const [checked, setChecked] = useState<{ invite: Invite; verdict: Verdict | undefined } | undefined>()
  const asked = useRef<string | undefined>(undefined)

  // Checks a pasted invite's server as soon as it parses (not again for the same invite).
  useEffect(() => {
    const parsed = parseInvite(pasted)
    const id = parsed && `${parsed.url}|${parsed.code}|${parsed.fp ?? ""}`
    if (id === asked.current) return
    asked.current = id
    setChecked(parsed && { invite: parsed, verdict: undefined })
    if (!parsed) return
    shell.checkServer(parsed.url, parsed.fp).then(
      (verdict) => asked.current === id && setChecked({ invite: parsed, verdict }),
      () => asked.current === id && setChecked({ invite: parsed, verdict: "unreachable" })
    )
  }, [pasted])

  const submit = async () => {
    if (busy) return
    const target = claimTarget({ byHand, pasted, address: typed, code, nameNeeded, name })
    if (!target.ok) return setProblem(t(target.key))
    setProblem(undefined)
    setBusy(true)
    // An invite's server shows the key the invite named before its code is sent.
    if (target.fp !== undefined) {
      const verdict = await shell.checkServer(target.origin, target.fp).catch((): Verdict => "unreachable")
      if (!mayPair(verdict)) {
        setBusy(false)
        return setProblem(verdict === "wrongServer" ? t("servers.wrongServer") : verdict === "notAServer" ? t("servers.notAServer", { host: hostOf(target.origin) }) : t("servers.noAnswer"))
      }
    }
    const done = await shell.pairServer({ origin: target.origin, code: target.code, person: name.trim() === "" ? null : name.trim(), fp: target.fp })
    setBusy(false)
    if (done.ok) {
      onAdded?.(target.origin)
      return onClose()
    }
    if (done.reason === "nameNeeded") return setNameNeeded(true)
    setProblem(
      done.reason === "wrongServer" ? t("servers.wrongServer")
        : done.reason === "refused" ? t("servers.codeInvalid")
        : done.reason === "notAServer" ? t("servers.notAServer", { host: hostOf(target.origin) })
        : t("servers.noAnswer")
    )
  }

  const line = !byHand && checked ? verdictLine(hostOf(checked.invite.url), checked.verdict) : undefined
  const refused = !byHand && checked?.verdict !== undefined && !mayPair(checked.verdict)
  const hint = nameNeeded ? t("servers.nameHint") : byHand ? t("servers.codeHint") : t("servers.inviteHint")
  return (
    <Dialog title={t("servers.addTitle")} isOpen onClose={onClose} size="lg">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Muted className="block">{t("servers.addBody")}</Muted>
        {byHand ? (
          <>
            <Field autoFocus={address === ""} label={t("servers.addressLabel")} placeholder={t("servers.placeholder")} value={typed} onChange={setTyped} />
            <Field autoFocus={address !== ""} label={t("servers.codeLabel")} placeholder={t("servers.codePlaceholder")} value={code} onChange={setCode} />
          </>
        ) : (
          <>
            <Field autoFocus label={t("servers.inviteLabel")} placeholder={t("servers.invitePlaceholder")} value={pasted} onChange={setPasted} />
            {line && (
              <Actions className={lineTone(line.bad, checked?.verdict === "verified")} role={line.bad ? "alert" : "status"} data-testid="invite-line">
                {checked?.verdict === "verified" && <Check size={16} aria-hidden />}
                {t(line.key, { host: line.host })}
              </Actions>
            )}
          </>
        )}
        {nameNeeded && <Field autoFocus label={t("servers.nameLabel")} placeholder={t("servers.namePlaceholder")} value={name} onChange={setName} />}
        <Muted>{hint}</Muted>
        {problem && <ErrorLine>{problem}</ErrorLine>}
        <Actions>
          <Button
            variant="ghost"
            size="sm"
            data-testid={byHand ? "add-server-use-invite" : "add-server-by-hand"}
            onPress={() => (setByHand(!byHand), setProblem(undefined))}
          >
            {byHand ? t("servers.useInvite") : t("servers.byHand")}
          </Button>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={busy || refused} data-testid="add-server-connect">{busy ? t("servers.pairing") : t("servers.connect")}</Button>
        </Actions>
      </form>
    </Dialog>
  )
}

/** Settings' way in: the one action, "Add a server…". */
export default function Places() {
  // `?invite=<link>` (the first run's "I have an invite") opens the dialog with the link already pasted.
  const [params] = useSearchParams()
  const invite = params.get("invite") ?? ""
  const [open, setOpen] = useState(invite !== "")
  return (
    <Column>
      <SettingsGroup title={t("servers.title")}>
        <SettingRow
          title={t("servers.add")}
          hint={t("servers.addBody")}
          control={
            <Button size="sm" onPress={() => setOpen(true)} data-testid="add-server">
              <Plus size={16} aria-hidden />
              {t("servers.add")}
            </Button>
          }
        />
      </SettingsGroup>
      {open && <AddServerDialog onClose={() => setOpen(false)} invite={invite} />}
    </Column>
  )
}
