// Settings › Team: membership and invitations on a team server. Devices have their own section.
import { formatDate, t } from "@zorel/i18n"
import { Button, Field, IconButton, Note, PersonAvatar, Select, SettingRow, SettingsGroup } from "@zorel/ui"
import { Trash } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { isAdmin, mayManage, roleOf, rolesFor, type Role } from "./rules/team"
import { CodeDialog, type Shown } from "./code-dialog"
import { shell } from "./shell"
import { Badge, Column, useConfirm } from "./ui"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/ // the server checks again
const roleName = (role: string) => t(`people.roles.${role}` as never)

export default function Team() {
  const data = useResource(() => engine.settingsB.team(), [], "settings.team")
  const [failed, setFailed] = useState(false)
  const [inviteRole, setInviteRole] = useState<Role>("member")
  const [inviteEmail, setInviteEmail] = useState("")
  const [emailVisited, setEmailVisited] = useState(false)
  const [inviting, setInviting] = useState(false)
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

  const roleHint = {
    member: t("people.inviteMemberAccess"),
    admin: t("people.inviteAdminAccess"),
    owner: t("people.inviteOwnerAccess")
  }[inviteRole]

  const createInvite = async () => {
    const email = inviteEmail.trim()
    if (inviting || !EMAIL.test(email)) return
    setInviting(true)
    try {
      await write(() => engine.settingsB.invite(inviteRole, email), (made) => {
        setInviteEmail("")
        setEmailVisited(false)
        code(t("people.inviteShow"))(made)
      })
    } finally {
      setInviting(false)
    }
  }

  return (
    <Column className="max-w-3xl">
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
                  const avatar = <PersonAvatar name={m.name} size={32} />
                  if (!mayManage(myRole, me, m)) {
                    return <SettingRow key={m.userId} lead={avatar} title={title} control={<Badge>{roleName(role)}</Badge>} />
                  }
                  return (
                    <SettingRow
                      key={m.userId}
                      lead={avatar}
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
                <SettingsGroup title={t("people.invites")} hint={t("people.inviteCreateHint")}>
                  <form className="flex flex-col gap-2 py-4" onSubmit={(event) => {
                    event.preventDefault()
                    void createInvite()
                  }}>
                    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                      <Field label={t("people.inviteEmail")} className="min-w-0 flex-[1_1_15rem]" size="sm" type="email"
                        autoComplete="email" value={inviteEmail} onChange={setInviteEmail} isReadOnly={inviting}
                        onBlur={() => setEmailVisited(true)}
                        error={emailVisited && inviteEmail.trim() && !EMAIL.test(inviteEmail.trim()) ? t("people.inviteInvalidEmail") : undefined} />
                      <div className="flex flex-col gap-1.5">
                        <span className="text-small text-fg-muted" aria-hidden>{t("people.accessLevel")}</span>
                        <Select label={t("people.accessLevel")} size="sm" options={roles} value={inviteRole}
                          onChange={(value) => setInviteRole(value as Role)} />
                      </div>
                      <Button type="submit" variant="primary" size="sm" className="mt-6" data-testid="invite-make" isDisabled={inviting || !EMAIL.test(inviteEmail.trim())}>
                        {t(inviting ? "auth.ui.working" : "people.createInvite")}
                      </Button>
                    </div>
                    <p className="m-0 text-small leading-small text-fg-muted">{roleHint}</p>
                  </form>
                </SettingsGroup>
              )}
              {admin && team.invitations.length > 0 && (
                <SettingsGroup title={t("people.pendingInvitations")}>
                  {team.invitations.map((i) => {
                    const expires = t("people.inviteExpires", { date: formatDate(i.expiresAt) })
                    return (
                      <SettingRow
                        key={i.id}
                        title={i.email ?? t("people.pending", { role: roleName(i.role) })}
                        hint={i.email ? `${roleName(i.role)} · ${expires}` : expires}
                        control={<Button variant="ghost" size="sm" data-testid={`invite-cancel-${i.id}`} onPress={() => void write(() => engine.settingsB.cancelInvite(i.id))}>{t("people.cancelPendingInvite")}</Button>}
                      />
                    )
                  })}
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
