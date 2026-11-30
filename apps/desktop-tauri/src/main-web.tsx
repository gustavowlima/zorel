// The browser's entry (spec 036 D10, spec 037): the same app, with the browser's platform. The engine serves this build
// (ZOREL_WEB_DIR) and answers on the same origin; a 401 sends the page to the engine's /login.
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./styles.css"
import { App } from "./app"
import { createWebPlatform } from "./platform/web"
import { setPlatform } from "./platform"

setPlatform(createWebPlatform())

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
