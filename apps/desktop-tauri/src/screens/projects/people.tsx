// Team servers only: who belongs to this project (admins switch each member) and whether the agents' browser sign-ins are
// shared. A local engine has no team (GET /api/team answers 404), so the section does not show.
import { t } from "@zorel/i18n"
import { Switch } from "@zorel/ui"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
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
  return (
    <section className="zr-projects-block">
      <h2 className="zr-projects-heading">{t("project.people")}</h2>
      <p className="zr-projects-muted">{t("project.peopleHint")}</p>
      <div className="zr-card zr-projects-rows">
        {loaded.team.members.map((member) => (
          <div key={member.userId} className="zr-projects-person">
            <span className="zr-projects-grow"><span className="zr-projects-strong">{member.name}</span><br /><span className="zr-projects-muted">{t(`people.roles.${member.role}` as "people.roles.member")}</span></span>
            {member.role !== "member" ? (
              <span className="zr-projects-muted">{t("project.seesAll")}</span>
            ) : admin ? (
              <Switch isSelected={loaded.members.includes(member.userId)} onChange={(on) => void setMember(member.userId, on)} aria-label={member.name}>{""}</Switch>
            ) : (
              <span className="zr-projects-muted">{loaded.members.includes(member.userId) ? t("project.inProject") : t("project.notInProject")}</span>
            )}
          </div>
        ))}
      </div>
      <div className="zr-card zr-projects-rows">
        <div className="zr-projects-person">
          <span className="zr-projects-grow"><span className="zr-projects-strong">{t("project.sharedBrowser")}</span><br /><span className="zr-projects-muted">{t("project.sharedBrowserHint")}</span></span>
          {admin ? (
            <Switch
              isSelected={project.sharedBrowser}
              onChange={(on) => void engine.projects.update(project.id, { sharedBrowser: on }).catch((failure: unknown) => { console.error("shared browser:", failure); setError(true) })}
              aria-label={t("project.sharedBrowserOn")}
            >{""}</Switch>
          ) : (
            <span className="zr-projects-muted">{project.sharedBrowser ? t("project.sharedYes") : t("project.sharedNo")}</span>
          )}
        </div>
      </div>
      {error && <p className="zr-projects-error" role="alert">{t("knowledge.saveFailed")}</p>}
    </section>
  )
}
