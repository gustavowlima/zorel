// An artifact in its own route (`artifacts/:id`): the shell at full width, Back to the list.
import { useNavigate, useParams } from "react-router"
import { ArtifactShell } from "../../artifacts/shell/artifact-shell"

export function ArtifactPage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  return <ArtifactShell key={id} id={id} mode="page" onBack={() => navigate("/artifacts")} />
}
