// The agents (spec 036 phase 2, ported from the GPUI client): the list at the index, "new" (the blank form), "builder"
// (Build with AI) and "<agentId>" (the agent's page, its tab in `?tab=`).
import { Route, Routes } from "react-router"
import { AgentPage } from "./agent-page.tsx"
import { AgentsList } from "./agents-list.tsx"
import { Builder } from "./builder.tsx"
import "./agents.css"

export default function Agents() {
  return (
    <Routes>
      <Route index element={<AgentsList />} />
      <Route path="builder" element={<Builder />} />
      <Route path="new" element={<AgentPage />} />
      <Route path=":agentId" element={<AgentPage />} />
    </Routes>
  )
}
