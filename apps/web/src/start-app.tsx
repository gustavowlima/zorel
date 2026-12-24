import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { choosePlatform } from "./choose-platform"
import { platform, setPlatform } from "./platform"
import { hideNativeMenu } from "./platform/native-menu"
import { applySavedAccent } from "./screens/settings/accent"
import { applyMotion, pauseWhenAway } from "./screens/settings/local-prefs"

export async function renderApp(container: HTMLElement) {
  setPlatform(await choosePlatform())
  applyMotion()
  pauseWhenAway()
  applySavedAccent()
  const root = createRoot(container)
  if (platform.kind === "tauri") hideNativeMenu(container)
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
