// Spec 036: the app. The frame (sidebar, palette, shortcuts) is shell/frame.tsx; the screens come from ./routes.
import { createHashRouter, RouterProvider } from "react-router"
import { routes } from "./routes"
import Home from "./screens/home"
import { Frame } from "./shell/frame"

// A hash router: the page is served from disk by the shell, with no server to answer a path.
export const router = createHashRouter([
  {
    path: "/",
    element: <Frame />,
    children: [{ index: true, element: <Home /> }, ...routes.map((route) => ({ path: route.path, element: <route.Component /> }))]
  }
])

export function App() {
  return <RouterProvider router={router} />
}
