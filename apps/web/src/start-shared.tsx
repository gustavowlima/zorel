import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { MemoryRouter } from "react-router"
import "./styles.css"
import { markScrolling } from "./platform/scrolling"
import { SharedScreen } from "./screens/shared"

/** A public link's page: outside the app's router and with no session. The editors use the router's hooks, so it gets one of its own. */
export function renderShared(container: HTMLElement) {
  markScrolling()
  createRoot(container).render(
    <StrictMode>
      <MemoryRouter>
        <SharedScreen token={location.hash.slice(1)} />
      </MemoryRouter>
    </StrictMode>
  )
}
