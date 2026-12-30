// A Connect card: an agent needs a service that isn't connected (the server's `zorel_connect` approval; summary = its name).
// It sits in the agent's reply: the service's tile and name, then Ignore and Connect.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { serviceName } from "../../../shell/rules"
import type { Approval } from "../../../shell/types"
import { cx } from "@zorel/ui"
import { WAIT_CARD } from "./parts"
import { LogoTile } from "../../../components/logo-tile"

export function ConnectCard({ approval, onConnect, onDecline }: { approval: Approval; onConnect: () => void; onDecline: () => void }) {
  const service = serviceName(approval.summary)
  return (
    <section className={cx("flex w-full max-w-80 flex-col gap-3 self-start p-4", WAIT_CARD)} aria-label={service}>
      <div className="flex items-center gap-3">
        <LogoTile kind="connectors" name={service} className="inline-flex size-10 flex-none items-center justify-center rounded-item text-fg-secondary font-semibold" />
        <div className="flex min-w-0 flex-1 flex-col">
          <strong className="font-semibold text-fg [overflow-wrap:anywhere]">{service}</strong>
          <span className="text-small text-fg-muted">{t("chat.connect.notConnected")}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onPress={onDecline}>{t("chat.connect.ignore")}</Button>
        <Button variant="primary" onPress={onConnect}>{t("chat.connect.connect")}</Button>
      </div>
    </section>
  )
}
