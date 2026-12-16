// The agents (spec 036 phase 2, ported from the GPUI client): the list at the index, "new" (the blank form) and
// "<agentId>" (the agent's page, its tab in `?tab=`). New agents are made in the New agent modal (new-agent/).
import { Route, Routes } from "react-router"
import { AgentPage } from "./agent-page"
import { AgentsList } from "./agents-list"
import "./agents.css"

export default function Agents() {
  return (
    <Routes>
      <Route index element={<AgentsList />} />
      <Route path="new" element={<AgentPage />} />
      <Route path=":agentId" element={<AgentPage />} />
    </Routes>
  )
}
