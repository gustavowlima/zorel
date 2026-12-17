// Team servers only: who belongs to this project (admins switch each member) and whether the agents' browser sign-ins are
// shared. A local engine has no team (GET /api/team answers 404), so the section does not show.
import { t } from "@zorel/i18n"
import { Switch } from "@zorel/ui"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { Block, ErrorText, Muted, NameSub, Rows, Row } from "./parts"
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
    <Block title={t("project.people")}>
      <Muted>{t("project.peopleHint")}</Muted>
      <Rows>
        {loaded.team.members.map((member) => (
          <Row key={member.userId}>
            <NameSub name={member.name} sub={t(`people.roles.${member.role}` as "people.roles.member")} />
            {member.role !== "member" ? (
              <span className="text-fg-muted">{t("project.seesAll")}</span>
            ) : admin ? (
              <Switch isSelected={loaded.members.includes(member.userId)} onChange={(on) => void setMember(member.userId, on)} aria-label={member.name}>{""}</Switch>
            ) : (
              <span className="text-fg-muted">{loaded.members.includes(member.userId) ? t("project.inProject") : t("project.notInProject")}</span>
            )}
          </Row>
        ))}
      </Rows>
      <Rows>
        <Row>
          <NameSub name={t("project.sharedBrowser")} sub={t("project.sharedBrowserHint")} />
          {admin ? (
            <Switch
              isSelected={project.sharedBrowser}
              onChange={(on) => void engine.projects.update(project.id, { sharedBrowser: on }).catch((failure: unknown) => { console.error("shared browser:", failure); setError(true) })}
              aria-label={t("project.sharedBrowserOn")}
            >{""}</Switch>
          ) : (
            <span className="text-fg-muted">{project.sharedBrowser ? t("project.sharedYes") : t("project.sharedNo")}</span>
          )}
        </Row>
      </Rows>
      {error && <ErrorText>{t("knowledge.saveFailed")}</ErrorText>}
    </Block>
  )
}
