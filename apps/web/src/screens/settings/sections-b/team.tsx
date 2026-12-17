// Settings › Team (a team server only, spec 014; ported from apps/desktop/src/screens/settings/team.rs): the people and their
// roles and invites (their devices are the Devices section). Nobody has a password: a person is their devices, each with its own key.
// People join by an invite code typed in the app with the server's address; someone who lost their computers gets a new code
// from an admin; "Connect another computer" makes one for me, signed by this computer's key. Admins manage people; the
// server checks every rule again.
import { t } from "@zorel/i18n"
import { Button, Field, IconButton, Select, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { Trash } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { isAdmin, mayManage, roleOf, rolesFor } from "./rules/team"
import { CodeDialog, type Shown } from "./code-dialog"
import { shell } from "./shell"
import { Column, useConfirm } from "./ui"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/ // the server checks again
const roleName = (role: string) => t(`people.roles.${role}` as never)

export default function Team() {
  const data = useResource(() => engine.settingsB.team())
  const [failed, setFailed] = useState(false)
  const [inviteRole, setInviteRole] = useState("member")
  const [inviteEmail, setInviteEmail] = useState("")
  const [shown, setShown] = useState<Shown | undefined>()
  const [origin, setOrigin] = useState("")
  const [ask, confirm] = useConfirm()
  useEffect(() => {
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
        {(team) => {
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
                  <div>
                    <SettingRow title={t("people.invite")} hint={t("people.inviteHint")} />
                    <div className="flex flex-wrap items-center gap-2 pb-4">
                      <div className="min-w-56 flex-1">
                        <Field label={t("people.inviteEmail")} hideLabel placeholder={t("people.inviteEmail")} size="sm" type="email" value={inviteEmail} onChange={setInviteEmail} />
                      </div>
                      <Select label={t("people.role")} size="sm" options={roles} value={inviteRole} onChange={setInviteRole} />
                      <Button variant="primary" size="sm" data-testid="invite-make" isDisabled={!EMAIL.test(inviteEmail.trim())} onPress={() => void write(() => engine.settingsB.invite(inviteRole, inviteEmail.trim()), (made) => (setInviteEmail(""), code(t("people.inviteShow"))(made)))}>
                        {t("people.createInvite")}
                      </Button>
                    </div>
                  </div>
                  {team.invitations.map((i) => (
                    <SettingRow
                      key={i.id}
                      title={i.email ? t("people.pendingFor", { email: i.email, role: roleName(i.role) }) : t("people.pending", { role: roleName(i.role) })}
                      control={<Button variant="ghost" size="sm" data-testid={`invite-cancel-${i.id}`} onPress={() => void write(() => engine.settingsB.cancelInvite(i.id))}>{t("people.cancelInvite")}</Button>}
                    />
                  ))}
                </SettingsGroup>
              )}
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
