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
  /** Fetches the screen's code ahead of the first visit (see preloadRoutes). */
  load: () => Promise<unknown>
}

const screen = (path: string, load: () => Promise<{ default: ComponentType }>, nav?: MessageKey): AppRoute => ({ path, ...(nav && { nav }), Component: lazy(load), load })

export const routes: AppRoute[] = [
  screen("inbox", () => import("./screens/inbox"), "nav.needsYou"),
  screen("desk/*", () => import("./screens/desk"), "nav.desk"),
  screen("tasks", () => import("./screens/tasks"), "tasks.title"),
  screen("agenda", () => import("./screens/agenda"), "agenda.title"),
  screen("routines/*", () => import("./screens/routines"), "routines.title"),
  screen("agents/*", () => import("./screens/agents"), "agents.title"),
  screen("memory/*", () => import("./screens/memory"), "memory.title"),
  screen("projects/*", () => import("./screens/projects"), "nav.projects"),
  screen("artifacts/*", () => import("./screens/artifacts"), "nav.artifacts"),
  screen("usage", () => import("./screens/usage"), "usage.title"),
  screen("settings/*", () => import("./screens/settings"), "settings.title"),
  screen("chat/:chatId", () => import("./screens/chat")),
  // A phone's own pages, behind its tabs.
  screen("chats", () => import("./shell/phone-chats")),
  screen("more", () => import("./shell/phone-more")),
  screen("onboarding", () => import("./screens/onboarding"))
]

// A page change over a slow link waits for the screen's code, once per screen. After the first screen is up and the
// browser is idle, the others are fetched one by one (they are cached for good: hashed files), so the first visit costs
// no more than the next ones.
export function preloadRoutes(): () => void {
  let stopped = false
  const idle = (run: () => void) => ("requestIdleCallback" in window ? window.requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 500))
  const next = (rest: ReadonlyArray<AppRoute>) => {
    if (stopped || rest.length === 0) return
    idle(() => {
      if (stopped) return
      void rest[0]!.load().catch(() => undefined).finally(() => next(rest.slice(1)))
    })
  }
  next(routes)
  return () => {
    stopped = true
  }
}
