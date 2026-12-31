// Settings › Team: who is on a team server, what each may do, and the invites not used yet. Devices have their own section.
import { formatDate, t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogForm, Field, fieldLabelStyles, IconButton, Menu, Note, PersonAvatar, Segmented, Select, SettingRow, SettingsGroup, usePhone } from "@zorel/ui"
import { Close, Key, Mail, More, Plus, Trash } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { PageControls } from "../../../shell/top-bar"
import { isAdmin, mayManage, roleOf, rolesFor, type Role } from "./rules/team"
import { CodeDialog, type Shown } from "./code-dialog"
import { shell } from "./shell"
import { m } from "./team-messages"
import { Badge, Column, ErrorLine, FieldBlock, Muted, useConfirm } from "./ui"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/ // the server checks again
const roleName = (role: string) => t(`people.roles.${role}` as never)
const ROLE_HINT = { member: "people.inviteMemberAccess", admin: "people.inviteAdminAccess", owner: "people.inviteOwnerAccess" } as const

type Offer = { code: string; link?: string | null; web?: string | null }

function InviteDialog({ roles, onClose, onMade }: { roles: Role[]; onClose: () => void; onMade: (offer: Offer, email: string) => void }) {
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<Role>("member")
  const [visited, setVisited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const typed = email.trim()
  const valid = EMAIL.test(typed)
  const make = async () => {
    if (busy || !valid) return
    setBusy(true)
    setFailed(false)
    try {
      onMade(await engine.settingsB.invite(role, typed), typed)
    } catch (e) {
      console.error("team: invite", e)
      setFailed(true)
      setBusy(false)
    }
  }
  return (
    <Dialog title={m("inviteTitle")} isOpen onClose={onClose}>
      <DialogForm onSubmit={(event) => {
        event.preventDefault()
        void make()
      }}>
        <Field autoFocus label={t("people.inviteEmail")} placeholder={m("emailPlaceholder")} type="email" autoComplete="off" value={email} onChange={setEmail} isReadOnly={busy}
          onBlur={() => setVisited(true)} error={visited && typed && !valid ? t("people.inviteInvalidEmail") : undefined} />
        <FieldBlock className="items-start gap-1.5">
          <span className={fieldLabelStyles}>{t("people.accessLevel")}</span>
          <Segmented label={t("people.accessLevel")} options={roles.map((id) => ({ id, label: roleName(id) }))} value={role} onChange={(id) => setRole(id as Role)} />
          <Muted>{t(ROLE_HINT[role])}</Muted>
        </FieldBlock>
        {failed && <ErrorLine className="text-small">{t("people.error.failed")}</ErrorLine>}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" data-testid="invite-make" isDisabled={busy || !valid}>{t(busy ? "auth.ui.working" : "people.createInvite")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

export default function Team() {
  const phone = usePhone()
  const data = useResource(() => engine.settingsB.team(), [], "settings.team")
  const [failed, setFailed] = useState(false)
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
  const show = (offer: Offer, hint: string, title?: string) => setShown({ origin, code: offer.code, link: offer.link, web: offer.web, hint, ...(title && { title }) })
  const newCode = (userId: string, name: string) => void write(() => engine.settingsB.memberCode(userId), (offer) => show(offer, t("people.codeFor", { name })))
  const cancel = (id: string) => void write(() => engine.settingsB.cancelInvite(id))
  const remove = (userId: string, name: string) =>
    ask({ title: t("people.removeTitle", { name }), body: t("people.removeBody"), action: t("people.remove"), onConfirm: () => void write(() => engine.settingsB.removeMember(userId)) })

  return (
    <Column>
      <Loaded resource={data.state} reload={data.reload}>
        {(team) => {
          const me = team.me.id
          const myRole = team.me.role
          const admin = isAdmin(myRole)
          const roles = rolesFor(myRole)
          return (
            <>
              {admin && (
                <PageControls>
                  <Button variant="primary" data-testid="invite-open" onPress={() => setInviting(true)}><Plus size={16} aria-hidden />{m("invite")}</Button>
                </PageControls>
              )}
              <SettingsGroup title={t("people.members")}>
                {team.members.map((member, i) => {
                  const { userId, name } = member
                  const role = roleOf(member.role)
                  const managed = mayManage(myRole, me, member)
                  return (
                    <SettingRow
                      key={userId}
                      lead={<PersonAvatar name={name} position={i} size={36} />}
                      title={userId === me ? t("people.you", { name }) : name}
                      hint={m("since", { date: formatDate(new Date(member.since).getTime()) })}
                      control={managed ? (
                        <>
                          <Select label={t("people.role")} options={roles.map((id) => ({ id, label: roleName(id) }))} value={role} onChange={(next) => void write(() => engine.settingsB.setRole(userId, next))} />
                          <Menu
                            trigger={<IconButton icon={More} label={m("actions", { name })} />}
                            items={[{ id: "code", label: t("people.newCode"), icon: Key }, { id: "remove", label: t("people.remove"), icon: Trash, danger: true }]}
                            onAction={(id) => (id === "code" ? newCode(userId, name) : remove(userId, name))}
                          />
                        </>
                      ) : <Badge>{roleName(role)}</Badge>}
                    />
                  )
                })}
                {admin && team.members.length === 1 && team.invitations.length === 0 && <SettingRow title={<span className="font-normal text-fg-muted">{m("alone")}</span>} hint={m("aloneHint")} />}
              </SettingsGroup>
              {admin && team.invitations.length > 0 && (
                <SettingsGroup title={t("people.pendingInvitations")}>
                  {team.invitations.map((i) => {
                    const expires = t("people.inviteExpires", { date: formatDate(i.expiresAt) })
                    return (
                      <SettingRow
                        key={i.id}
                        lead={<span className="inline-flex size-9 items-center justify-center rounded-full bg-control text-fg-secondary"><Mail size={16} aria-hidden /></span>}
                        title={i.email ?? t("people.pending", { role: roleName(i.role) })}
                        hint={i.email ? `${roleName(i.role)} · ${expires}` : expires}
                        control={phone
                          ? <IconButton icon={Close} label={t("people.cancelPendingInvite")} onPress={() => cancel(i.id)} />
                          : <Button variant="ghost" size="sm" data-testid={`invite-cancel-${i.id}`} onPress={() => cancel(i.id)}>{t("people.cancelPendingInvite")}</Button>}
                      />
                    )
                  })}
                </SettingsGroup>
              )}
              {failed && <Note tone="danger">{t("people.error.failed")}</Note>}
              {inviting && (
                <InviteDialog
                  roles={roles}
                  onClose={() => setInviting(false)}
                  onMade={(offer, email) => {
                    setInviting(false)
                    data.reload()
                    show(offer, m("inviteHint"), m("inviteFor", { email }))
                  }}
                />
              )}
            </>
          )
        }}
      </Loaded>
      {shown && <CodeDialog shown={shown} onClose={() => setShown(undefined)} />}
      {confirm}
    </Column>
  )
}
