// "Connect GitHub" without leaving what the person was doing: Settings' own key dialog, then the connector made as theirs.
import { useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../engine"
import { TokenDialog } from "../screens/settings/sections-b/connector-dialogs"
import { accountsOf, CATALOG, catalogBody, withScope } from "../screens/settings/sections-b/rules/connectors"

const GITHUB = CATALOG.find((c) => c.id === "github")!

/** `onLeave`: with several accounts it goes to Settings, where the person picks whose key is new. */
export default function ConnectGitHub({ onClose, onLeave, onConnected, onFailed }: { onClose: () => void; onLeave: () => void; onConnected: () => void; onFailed: () => void }) {
  const navigate = useNavigate()
  const [there, setThere] = useState<{ id: string | undefined }>() // the one account, if any: it gets the key
  const failed = (e: unknown) => {
    console.error("connect github", e)
    onFailed()
  }
  useEffect(() => {
    let live = true
    engine.settingsB.servers().then(
      (servers) => {
        if (!live) return
        const [first, ...more] = accountsOf(servers, GITHUB)
        if (more.length === 0) return setThere({ id: first?.id })
        onLeave()
        navigate("/settings/connectors")
      },
      (e: unknown) => live && failed(e)
    )
    return () => {
      live = false
    }
  }, [])
  if (!there) return null
  const connect = (token: string): Promise<unknown> =>
    there.id ? engine.settingsB.connectServer(there.id, { Authorization: `Bearer ${token}` }) : engine.settingsB.addServer(withScope(catalogBody(GITHUB, token), true))
  return <TokenDialog entry={GITHUB} onClose={onClose} onConnect={(token) => void connect(token).then(onConnected, failed)} />
}
