// The entry (spec 036 D10, spec 037): the same app in a browser and in the Tauri shell. The platform is chosen at startup.
// In a browser the engine serves this build (ZOREL_WEB_DIR); a 401 sends the page to the engine's /login.
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { choosePlatform } from "./choose-platform"
import { setPlatform } from "./platform"
import { applySavedAccent } from "./screens/settings/accent"
import { AuthScreen } from "./screens/auth"
import { kindOfPath } from "./screens/auth/forms"
import { applyMotion, pauseWhenAway } from "./screens/settings/local-prefs"

const root = createRoot(document.getElementById("root")!)
const auth = kindOfPath(location.pathname)

if (auth) {
  // /login, /join and /reset: the engine's sign-in screens, before there is a session (and so no platform to choose).
  root.render(
    <StrictMode>
      <AuthScreen kind={auth} />
    </StrictMode>
  )
} else {
  setPlatform(await choosePlatform())
  applyMotion()
  pauseWhenAway()
  applySavedAccent() // the colour was only applied when Settings opened
  root.render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
