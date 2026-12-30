// Team servers only: who belongs to this project (admins switch each member) and whether the agents' browser sign-ins are
// shared. A local engine has no team (GET /api/team answers 404), so the section does not show.
import { t } from "@zorel/i18n"
import { Button, IconButton, Menu, PersonAvatar, Switch } from "@zorel/ui"
import { More } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { m } from "./messages"
import { BAR_END, Block, ErrorText, Heading, Muted } from "./parts"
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
  return (
    <>
      <Block
        side
        title={t("project.people")}
        bar={admin && outside.length > 0 && (
          <Menu trigger={<Button variant="ghost" size="sm" className={BAR_END}>{m("add")}</Button>} items={outside.map((person) => ({ id: person.userId, label: person.name }))} onAction={(id) => void setMember(id, true)} />
        )}
      >
        <ul className="m-0 flex list-none flex-col p-0">
          {(admin ? everyone.filter(inside) : everyone).map((person) => (
            <li key={person.userId} className="flex min-h-13 items-center gap-3 py-1.5">
              <PersonAvatar name={person.name} position={everyone.indexOf(person)} size={28} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{person.name}</span>
                <span className="text-small text-fg-muted">
                  {t(`people.roles.${person.role}` as "people.roles.member")}
                  {person.role !== "member" ? ` · ${sees.charAt(0).toLowerCase()}${sees.slice(1)}` : admin ? "" : ` · ${inside(person) ? t("project.inProject") : t("project.notInProject")}`}
                </span>
              </span>
              {admin && person.role === "member" && (
                <Menu trigger={<IconButton icon={More} label={m("personActions", { name: person.name })} />} items={[{ id: "remove", label: m("removePerson"), danger: true }]} onAction={() => void setMember(person.userId, false)} />
              )}
            </li>
          ))}
        </ul>
        <Muted className="text-small">{t("project.peopleHint")}</Muted>
      </Block>
      <section className="flex flex-col gap-1">
        <div className="flex items-start gap-3">
          <Heading className="min-w-0 flex-1 text-lead leading-lead tracking-[-0.01em]">{t("project.sharedBrowser")}</Heading>
          {admin ? (
            <Switch
              isSelected={project.sharedBrowser}
              onChange={(on) => void engine.projects.update(project.id, { sharedBrowser: on }).catch((failure: unknown) => { console.error("shared browser:", failure); setError(true) })}
              aria-label={t("project.sharedBrowser")}
            >{""}</Switch>
          ) : (
            <span className="text-small text-fg-muted">{project.sharedBrowser ? t("project.sharedYes") : t("project.sharedNo")}</span>
          )}
        </div>
        <Muted className="text-small">{t("project.sharedBrowserHint")}</Muted>
        {error && <ErrorText>{t("knowledge.saveFailed")}</ErrorText>}
      </section>
    </>
  )
}
