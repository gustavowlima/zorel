import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { choosePlatform } from "./choose-platform"
import { setPlatform } from "./platform"
import { applySavedAccent } from "./screens/settings/accent"
import { applyMotion, pauseWhenAway } from "./screens/settings/local-prefs"

export async function renderApp(container: HTMLElement) {
  setPlatform(await choosePlatform())
  applyMotion()
  pauseWhenAway()
  applySavedAccent()
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
