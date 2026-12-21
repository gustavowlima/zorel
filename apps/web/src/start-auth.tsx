import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { AuthScreen } from "./screens/auth"
import type { Kind } from "./screens/auth/forms"

export function renderAuth(container: HTMLElement, kind: Kind) {
  createRoot(container).render(
    <StrictMode>
      <AuthScreen kind={kind} />
    </StrictMode>
  )
}
