// Team servers only: who belongs to this project (admins switch each member) and whether the agents' browser sign-ins are
// shared. A local engine has no team (GET /api/team answers 404), so the section does not show.
import { t } from "@zorel/i18n"
import { IconButton, ListGroup, Menu, PersonAvatar, SettingRow, SettingsCard, Switch } from "@zorel/ui"
import { More, Plus } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { m } from "./messages"
import { ErrorText, FLUSH, Muted } from "./parts"
import type { Project, Team } from "./types"

interface Loaded {
  team: Team
  members: string[]
}

export function People({ project }: { project: Project }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState(false)
  const load = useCallback(async () => {
    try {
      const [team, members] = await Promise.all([engine.projects.team(), engine.projects.projectMembers(project.id)])
      setLoaded({ team, members: [...members.members] })
    } catch {
      // Not a team server (the route does not exist): there is nobody to list.
      setLoaded(null)
    }
  }, [project.id])
  useEffect(() => {
    setLoaded(null)
    void load()
  }, [load])
  if (!loaded) return null
  const admin = loaded.team.me.role !== "member"
  const setMember = async (person: string, member: boolean) => {
    try {
      await engine.projects.setMember(project.id, person, member)
      setError(false)
    } catch (failure) {
      console.error("project members:", failure)
      setError(true)
    }
    await load()
  }
  // The owner and admins see every project; the others are in it or not, which an admin changes.
  const { members: everyone } = loaded.team
  const inside = (person: (typeof everyone)[number]) => person.role !== "member" || loaded.members.includes(person.userId)
  const outside = everyone.filter((person) => !inside(person))
  const sees = t("project.seesAll")
  const shown = admin ? everyone.filter(inside) : everyone
  return (
    <ListGroup
      title={t("project.people")}
      count={shown.length}
      action={admin && outside.length > 0 && (
        <Menu trigger={<IconButton icon={Plus} size="sm" label={m("add")} />} items={outside.map((person) => ({ id: person.userId, label: person.name }))} onAction={(id) => void setMember(id, true)} />
      )}
    >
      <SettingsCard className={FLUSH}>
        {shown.map((person) => (
          <SettingRow
            key={person.userId}
            lead={<PersonAvatar name={person.name} position={everyone.indexOf(person)} size={28} />}
            title={person.name}
            hint={`${t(`people.roles.${person.role}` as "people.roles.member")}${person.role !== "member" ? ` · ${sees.charAt(0).toLowerCase()}${sees.slice(1)}` : admin ? "" : ` · ${inside(person) ? t("project.inProject") : t("project.notInProject")}`}`}
            control={admin && person.role === "member" && (
              <Menu trigger={<IconButton icon={More} label={m("personActions", { name: person.name })} />} items={[{ id: "remove", label: m("removePerson"), danger: true }]} onAction={() => void setMember(person.userId, false)} />
            )}
          />
        ))}
        {admin && outside.length > 0 && <Muted className="py-3 text-small">{t("project.peopleHint")}</Muted>}
        <SettingRow
          title={t("project.sharedBrowser")}
          hint={t("project.sharedBrowserHint")}
          control={admin ? (
            <Switch
              isSelected={project.sharedBrowser}
              onChange={(on) => void engine.projects.update(project.id, { sharedBrowser: on }).catch((failure: unknown) => { console.error("shared browser:", failure); setError(true) })}
              aria-label={t("project.sharedBrowser")}
            >{""}</Switch>
          ) : <span className="text-small text-fg-muted">{project.sharedBrowser ? t("project.sharedYes") : t("project.sharedNo")}</span>}
        />
        {error && <ErrorText>{t("knowledge.saveFailed")}</ErrorText>}
      </SettingsCard>
    </ListGroup>
  )
}
