// A project as one row (Início's "Projetos", the list in /projects): its folder, its name, how many channels it holds and
// when it was last touched; a dot when a channel in it works now. Opens /project/[id]. The list page (/projects, Ver todos)
// is every project, the newest touched first, or a specific empty state when there are none.
import { t } from "@zorel/i18n"
import { router } from "expo-router"
import { PlaceGate, useChats } from "./chats"
import { Chevron, Dot, FolderGlyph } from "./icons"
import { pickedColor } from "./face"
import { useLink } from "./link"
import { PlaceTop } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { rowTime } from "./rows"
import { color } from "./theme"
import { Empty, Notice, SkeletonRows } from "./ui-feedback"
import { Card, Row } from "./ui-lists"
import { useProjects } from "./use-load"
import { type ProjectRow, projectRows } from "./view"

export function ProjectLine({ row }: { row: ProjectRow }) {
  const { project, channels, working, lastAt } = row
  const count = t("mobile.projects.channels", { count: channels.length })
  const sub = [working ? t("mobile.projects.working", { count: working }) : undefined, count, rowTime(lastAt)].filter(Boolean).join(" · ")
  return (
    <Row
      title={project.name}
      sub={sub}
      label={[project.name, sub].join(", ")}
      lead={<FolderGlyph size={18} color={pickedColor(project.color) ?? color.secondary} />}
      trailing={
        <>
          {working > 0 && <Dot size={8} color={color.success} />}
          <Chevron direction="right" size={14} color={color.dim} />
        </>
      }
      onPress={() => router.push({ pathname: "/project/[id]", params: { id: project.id } })}
    />
  )
}

export default function ProjectsScreen() {
  return (
    <PlaceGate>
      <ProjectsList />
    </PlaceGate>
  )
}

function ProjectsList() {
  const { statuses } = useLink()
  const { chats } = useChats()
  const projects = useProjects()
  const rows = projectRows(projects.data ?? [], chats ?? [], statuses)
  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.projects.title")} />
      {projects.failed && projects.data !== undefined ? (
        <Notice text={`${t("mobile.recent.offlineTitle")} · ${t("mobile.recent.offlineBody")}`} />
      ) : null}
      {projects.data === undefined && !projects.failed ? (
        <SkeletonRows count={3} label={t("mobile.recent.loading")} />
      ) : projects.data === undefined ? (
        <Notice tone="danger" text={t("mobile.recent.failed")} action={{ label: t("mobile.recent.retry"), onPress: projects.reload }} />
      ) : rows.length === 0 ? (
        <Empty scene="projects" title={t("mobile.projects.empty")} body={t("mobile.projects.emptyHint")} />
      ) : (
        <PlaceScroll>
          <Card divided>
            {rows.map((row) => (
              <ProjectLine key={row.project.id} row={row} />
            ))}
          </Card>
        </PlaceScroll>
      )}
    </PlaceScreen>
  )
}
