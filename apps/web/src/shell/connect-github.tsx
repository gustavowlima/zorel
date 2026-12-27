// "Connect GitHub" without leaving what the person was doing: Settings' own key dialog, then the connector made as theirs.
import { engine } from "../engine"
import { TokenDialog } from "../screens/settings/sections-b/connector-dialogs"
import { CATALOG, catalogBody, connectedOf, withScope } from "../screens/settings/sections-b/rules/connectors"

const GITHUB = CATALOG.find((c) => c.id === "github")!

export default function ConnectGitHub({ onClose, onConnected, onFailed }: { onClose: () => void; onConnected: () => void; onFailed: () => void }) {
  const connect = async (token: string) => {
    const there = connectedOf(await engine.settingsB.servers(), GITHUB)
    if (there) await engine.settingsB.connectServer(there.id, { Authorization: `Bearer ${token}` })
    else await engine.settingsB.addServer(withScope(catalogBody(GITHUB, token), true))
  }
  return (
    <TokenDialog
      entry={GITHUB}
      onClose={onClose}
      onConnect={(token) =>
        void connect(token).then(onConnected, (e: unknown) => {
          console.error("connect github", e)
          onFailed()
        })
      }
    />
  )
}
