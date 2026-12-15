// Settings › Team (a team server only, spec 014; ported from apps/desktop/src/screens/settings/team.rs): the people and their
// roles, invites, and the devices that sign in. Nobody has a password: a person is their devices, each with its own key.
// People join by an invite code typed in the app with the server's address; someone who lost their computers gets a new code
// from an admin; "Connect another computer" makes one for me, signed by this computer's key. Admins manage people; the
// server checks every rule again.
import { t } from "@zorel/i18n"
import { Button, Dialog, IconButton, Select, SettingsGroup, Note, SettingRow, cx } from "@zorel/ui"
import { Copy, Laptop, Smartphone, Trash } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { platformText } from "../../../platform/messages"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { deviceHint, isAdmin, mayManage, roleOf, rolesFor } from "./rules/team"
import { shell } from "./shell"
import { MONO } from "../parts.tsx"
import { Actions, Column, FieldBlock, Muted, useConfirm } from "./ui"

interface Shown {
  origin: string
  code: string
  link: string | null | undefined
  web?: string | null | undefined
  hint: string
}

const roleName = (role: string) => t(`people.roles.${role}` as never)

export default function Team() {
  const data = useResource(() => Promise.all([engine.settingsB.team(), engine.settingsB.devices(false)]))
  const [failed, setFailed] = useState(false)
  const [inviteRole, setInviteRole] = useState("member")
  const [shown, setShown] = useState<Shown | undefined>()
  const [thisDevice, setThisDevice] = useState<string | null>(null)
  const [origin, setOrigin] = useState("")
  const [ask, confirm] = useConfirm()
  useEffect(() => {
    shell.teamDevice().then(setThisDevice, () => setThisDevice(null))
    shell.engineOrigin().then(setOrigin, () => setOrigin(""))
  }, [])

  /** A change to the team; then the list again. */
  const write = <T,>(run: () => Promise<T>, then?: (answer: T) => void) =>
    run().then(
      (answer) => {
        setFailed(false)
        data.reload()
        then?.(answer)
      },
      (e: unknown) => {
        console.error("team", e)
        setFailed(true)
        data.reload()
      }
    )
  const code = (hint: string) => (answer: { code: string; link?: string | null; web?: string | null }) => setShown({ origin, code: answer.code, link: answer.link, web: answer.web, hint })

  return (
    <Column>
      <Loaded resource={data.state} reload={data.reload}>
        {([team, devices]) => {
          const me = team.me.id
          const myRole = team.me.role
          const admin = isAdmin(myRole)
          const roles = rolesFor(myRole).map((r) => ({ id: r, label: roleName(r) }))
          return (
            <>
              <SettingsGroup title={t("people.members")}>
                {team.members.map((m) => {
                  const role = roleOf(m.role)
                  const title = m.userId === me ? t("people.you", { name: m.name }) : m.name
                  if (!mayManage(myRole, me, m)) return <SettingRow key={m.userId} title={title} hint={roleName(role)} />
                  return (
                    <SettingRow
                      key={m.userId}
                      title={title}
                      control={
                        <>
                          <Select label={t("people.role")} options={roles} value={role} onChange={(next) => void write(() => engine.settingsB.setRole(m.userId, next))} />
                          <Button variant="ghost" size="sm" data-testid={`code-${m.userId}`} onPress={() => void write(() => engine.settingsB.memberCode(m.userId), code(t("people.codeFor", { name: m.name })))}>
                            {t("people.newCode")}
                          </Button>
                          <IconButton
                            icon={Trash}
                            label={t("people.remove")}
                            data-testid={`remove-${m.userId}`}
                            onPress={() => ask({ title: t("people.removeTitle", { name: m.name }), body: t("people.removeBody"), action: t("people.remove"), onConfirm: () => void write(() => engine.settingsB.removeMember(m.userId)) })}
                          />
                        </>
                      }
                    />
                  )
                })}
              </SettingsGroup>
              {admin && (
                <SettingsGroup title={t("people.invites")}>
                  <SettingRow
                    title={t("people.invite")}
                    hint={t("people.inviteHint")}
                    control={
                      <>
                        <Select label={t("people.role")} options={roles} value={inviteRole} onChange={setInviteRole} />
                        <Button variant="primary" size="sm" data-testid="invite-make" onPress={() => void write(() => engine.settingsB.invite(inviteRole), code(t("people.inviteShow")))}>
                          {t("people.createInvite")}
                        </Button>
                      </>
                    }
                  />
                  {team.invitations.map((i) => (
                    <SettingRow
                      key={i.id}
                      title={t("people.pending", { role: roleName(i.role) })}
                      control={<Button variant="ghost" size="sm" data-testid={`invite-cancel-${i.id}`} onPress={() => void write(() => engine.settingsB.cancelInvite(i.id))}>{t("people.cancelInvite")}</Button>}
                    />
                  ))}
                </SettingsGroup>
              )}
              <SettingsGroup title={t("people.devices")}>
                {devices.devices.map((d) => {
                  const here = d.id === thisDevice
                  const Icon = d.kind === "phone" ? Smartphone : Laptop
                  return (
                    <SettingRow
                      key={d.id}
                      lead={<Icon size={20} aria-hidden />}
                      title={d.name}
                      hint={deviceHint(d, team, thisDevice, t("people.thisComputer"))}
                      control={
                        here ? undefined : (
                          <Button
                            variant="danger"
                            size="sm"
                            aria-label={t("people.revokeName", { name: d.name })}
                            data-testid={`device-revoke-${d.id}`}
                            onPress={() => ask({ title: t("people.revokeTitle", { name: d.name }), body: t("people.revokeBody"), action: t("people.revoke"), onConfirm: () => void write(() => engine.settingsB.revokeDevice(d.id, false)) })}
                          >
                            {t("people.revoke")}
                          </Button>
                        )
                      }
                    />
                  )
                })}
                <SettingRow
                  title={t("people.another")}
                  hint={platform.supports("teamPairing") ? t("people.anotherHint") : platformText("needsDevice")}
                  control={
                    <Button
                      size="sm"
                      data-testid="device-another"
                      isDisabled={thisDevice === null || !platform.supports("teamPairing")}
                      onPress={() => void write(() => shell.teamPairing(null), code(t("people.codeForMe")))}
                    >
                      {t("people.anotherMake")}
                    </Button>
                  }
                />
              </SettingsGroup>
              {failed && <Note tone="danger">{t("people.error.failed")}</Note>}
            </>
          )
        }}
      </Loaded>
      {shown && <CodeDialog shown={shown} onClose={() => setShown(undefined)} />}
      {confirm}
    </Column>
  )
}

/** Shows a code once, with the server's address: "Copy invite" copies the invite link (the one thing the other computer pastes), and the code stays on screen to be read aloud or typed by hand. */
function CodeDialog({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  return (
    <Dialog title={t("people.codeTitle")} isOpen onClose={onClose} size="sm">
      <Muted className="block">{shown.hint}</Muted>
      <FieldBlock>
        <Muted>{t("servers.addressLabel")}</Muted>
        <span className={MONO}>{shown.origin}</span>
      </FieldBlock>
      <FieldBlock>
        <Muted>{t("servers.codeLabel")}</Muted>
        <span className={cx(MONO, "text-title")}>{shown.code}</span>
      </FieldBlock>
      <Actions className="justify-end">
        <Button variant="ghost" onPress={() => void shell.copy(shown.code)} data-testid="code-copy">{t("people.copyCode")}</Button>
        {shown.link && (
          <Button onPress={() => void shell.copy(shown.link!)} data-testid="code-copy-invite">
            <Copy size={16} aria-hidden />
            {t("people.copyInvite")}
          </Button>
        )}
        {shown.web && (
          <Button variant="ghost" onPress={() => void shell.copy(shown.web!)} data-testid="code-copy-web">
            <Copy size={16} aria-hidden />
            {t("people.copyWebInvite")}
          </Button>
        )}
        <Button variant="primary" autoFocus onPress={onClose} data-testid="code-done">{t("common.close")}</Button>
      </Actions>
    </Dialog>
  )
}
