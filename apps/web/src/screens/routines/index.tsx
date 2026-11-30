// Routines (spec 036 phase 2), ported from apps/desktop routines/: the week and the agenda of scheduled runs, a routine's
// sheet (triggers, schedule, history), the flow editor and one run's trace. Inner pages under /routines/*:
//   /routines                       the week or the agenda
//   /routines/new                   a new routine (?agent=ID from an agent's page; ?day=0-6&minutes=N from a week slot)
//   /routines/:id                   a routine's steps (list or flow canvas) and where its result goes
//   /routines/:id/runs/:runId       one run, step by step
import { Route, Routes } from "react-router"
import { FlowEditorPage } from "./flow/flow-editor-page"
import { RunTrace } from "./flow/run-trace"
import { RoutinesHome } from "./routines-home"
import "./routines.css"

export default function Routines() {
  return (
    <Routes>
      <Route index element={<RoutinesHome />} />
      <Route path="new" element={<FlowEditorPage key="new" />} />
      <Route path=":id" element={<FlowEditorPage />} />
      <Route path=":id/runs/:runId" element={<RunTrace />} />
    </Routes>
  )
}
