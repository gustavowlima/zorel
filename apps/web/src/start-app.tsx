import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { choosePlatform } from "./choose-platform"
import { platform, setPlatform } from "./platform"
import { hideNativeMenu } from "./platform/native-menu"
import { markScrolling } from "./platform/scrolling"
import { applySavedAccent } from "./screens/settings/accent"
import { applyMotion, pauseWhenAway } from "./screens/settings/local-prefs"

export async function renderApp(container: HTMLElement) {
  setPlatform(await choosePlatform())
  applyMotion()
  markScrolling()
  pauseWhenAway()
  applySavedAccent()
  const root = createRoot(container)
  // In a browser with a mouse too, where a link out and a picture keep the browser's own (open in a tab, save).
  if (platform.kind === "tauri") hideNativeMenu(container)
  else if (matchMedia("(pointer: fine)").matches) hideNativeMenu(container, "a[target=_blank], img")
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
