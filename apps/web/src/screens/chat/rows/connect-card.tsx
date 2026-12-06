// A Connect card: an agent needs a service that isn't connected (the server's `zorel_connect` approval; summary = its name).
// It sits in the agent's reply: the service's tile and name, then Ignore and Connect.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import type { Approval } from "../../../shell/types"
import { LogoTile } from "../../../components/logo-tile"

export function ConnectCard({ approval, onConnect, onDecline }: { approval: Approval; onConnect: () => void; onDecline: () => void }) {
  const service = approval.summary
  return (
    <section className="chat-connect" aria-label={service}>
      <div className="chat-connect-head">
        <LogoTile kind="connectors" name={service} className="chat-connect-mark" />
        <div className="chat-connect-text">
          <strong>{service}</strong>
          <span>{t("chat.connect.notConnected")}</span>
        </div>
      </div>
      <div className="chat-connect-actions">
        <Button variant="secondary" onPress={onDecline}>{t("chat.connect.ignore")}</Button>
        <Button variant="primary" onPress={onConnect}>{t("chat.connect.connect")}</Button>
      </div>
    </section>
  )
}
