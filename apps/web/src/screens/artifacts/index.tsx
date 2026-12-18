// Artefatos (spec 044): the list at `artifacts`, an artifact in its own route at `artifacts/:id`.
import { Route, Routes } from "react-router"
import { ArtifactPage } from "./artifact-page"
import { ArtifactsHome } from "./artifacts-home"

export default function Artifacts() {
  return (
    <Routes>
      <Route index element={<ArtifactsHome />} />
      <Route path=":id" element={<ArtifactPage />} />
    </Routes>
  )
}
