// Projects (spec 036 phase 2): the list of projects, and a project's page at `projects/:id` (ported from the GPUI client's
// screens/project.rs). The projects themselves are added from the sidebar (the shell's).
import { Route, Routes } from "react-router"
import { ProjectList } from "./project-list"
import { ProjectPage } from "./project-page"

export default function Projects() {
  return (
    <Routes>
      <Route index element={<ProjectList />} />
      <Route path=":projectId" element={<ProjectPage />} />
    </Routes>
  )
}
