// Spec 036: the app. The frame (sidebar, palette, shortcuts) is shell/frame.tsx; the screens come from ./routes.
import { locale } from "@zorel/i18n"
import { I18nProvider } from "react-aria-components"
import { createHashRouter, RouterProvider } from "react-router"
import { useEffect } from "react"
import { preloadRoutes, routes } from "./routes"
import Home from "./screens/home"
import { FirstRun } from "./shell/first-run"
import { Frame } from "./shell/frame"
import { withViewTransitions } from "./shell/view-transitions"

// A hash router: the page is served from disk by the shell, with no server to answer a path.
export const router = withViewTransitions(createHashRouter([
  {
    path: "/",
    element: <Frame />,
    children: [{ index: true, element: <FirstRun><Home /></FirstRun> }, ...routes.map((route) => ({ path: route.path, element: <route.Component /> }))]
  }
]))

export function App() {
  useEffect(() => {
    if (import.meta.env.PROD) return preloadRoutes()
  }, [])
  // React Aria's calendars, dates and number formats follow the app's language.
  return (
    <I18nProvider locale={locale()}>
      <RouterProvider router={router} />
    </I18nProvider>
  )
}
