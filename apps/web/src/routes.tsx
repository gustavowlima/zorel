// The app's screens (spec 036 phase 2). One folder per screen under ./screens, each owned by the work that ports it from
// the GPUI client; a screen with inner pages handles its own sub-routes under its `/*`.
import type { MessageKey } from "@zorel/i18n"
import { type ComponentType, lazy, type LazyExoticComponent } from "react"

interface AppRoute {
  /** React Router path, relative to the root: "tasks", "agents/*", "chat/:chatId". */
  path: string
  /** The sidebar entry's catalog key; no entry when absent. */
  nav?: MessageKey
  Component: LazyExoticComponent<ComponentType>
}

export const routes: AppRoute[] = [
  { path: "inbox", nav: "nav.needsYou", Component: lazy(() => import("./screens/inbox")) },
  { path: "tasks", nav: "tasks.title", Component: lazy(() => import("./screens/tasks")) },
  { path: "agenda", nav: "agenda.title", Component: lazy(() => import("./screens/agenda")) },
  { path: "routines/*", nav: "routines.title", Component: lazy(() => import("./screens/routines")) },
  { path: "agents/*", nav: "agents.title", Component: lazy(() => import("./screens/agents")) },
  { path: "memory/*", nav: "memory.title", Component: lazy(() => import("./screens/memory")) },
  { path: "projects/*", nav: "nav.projects", Component: lazy(() => import("./screens/projects")) },
  { path: "artifacts/*", nav: "nav.artifacts", Component: lazy(() => import("./screens/artifacts")) },
  { path: "usage", nav: "usage.title", Component: lazy(() => import("./screens/usage")) },
  { path: "settings/*", nav: "settings.title", Component: lazy(() => import("./screens/settings")) },
  { path: "chat/:chatId", Component: lazy(() => import("./screens/chat")) },
  { path: "onboarding", Component: lazy(() => import("./screens/onboarding")) }
]
