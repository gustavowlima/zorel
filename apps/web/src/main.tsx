// The entry (spec 036 D10, spec 037): the same app in a browser and in the Tauri shell. The platform is chosen at startup.
// In a browser the engine serves this build (ZOREL_WEB_DIR); a 401 sends the page to the engine's /login.
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { choosePlatform } from "./choose-platform"
import { setPlatform } from "./platform"
import { applySavedAccent } from "./screens/settings/accent"
import { applyMotion, pauseWhenAway } from "./screens/settings/local-prefs"

setPlatform(await choosePlatform())
applyMotion()
pauseWhenAway()
applySavedAccent() // the colour was only applied when Settings opened

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
