// A proposed agent in the creation form itself (new-agent/agent-form.tsx): every setting, filled with what was proposed.
// What changes here stays on the card, and Create makes exactly that. A modal sheet, not an inline drawer: the card lives
// in the scrolling list, whose rows are transformed and clip anything positioned in them.
import { t } from "@zorel/i18n"
import { AgentFace, Dialog, IconButton } from "@zorel/ui"
import { Close } from "@zorel/icons"
import type { ReactNode } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { AgentForm } from "../../agents/new-agent/agent-form"
import { Body, Foot, MODAL } from "../../agents/new-agent/parts"
import { connectorOf, connectorsFor, type Fields } from "../../agents/new-agent/rules"
import "../../agents/new-agent/new-agent.css"
import { useChatCtx } from "../chat-context"

/** `actions`: the footer's buttons, which the card owns. */
export function ProposalEditor({ fields, reason, tone, onChange, onClose, actions }: { fields: Fields; reason: string; tone: number; onChange: (fields: Fields) => void; onClose: () => void; actions: ReactNode }) {
  const ctx = useChatCtx()
  const navigate = useNavigate()
  const servers = useResource(() => engine.agents.connectors())
  const connectors = servers.state.kind === "ready" ? connectorsFor(servers.state.data, ctx.record?.projectId ?? null).map(connectorOf) : []
  return (
    <Dialog
      title={t("newAgent.review.title")}
      isOpen
      onClose={onClose}
      width={920}
      className={MODAL}
      header={(title) => (
        <div className="flex shrink-0 items-center gap-3 px-6 py-4 max-[600px]:px-4">
          <AgentFace name={fields.name || "?"} position={tone} size={40} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {title}
            <p className="m-0 text-small text-fg-secondary max-[480px]:hidden">{reason || t("newAgent.review.hint")}</p>
          </div>
          <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
        </div>
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col" data-testid="proposal-editor">
        <Body form>
          <div className="w-full">
            <AgentForm
              fields={fields}
              onEdit={(key, value) => onChange({ ...fields, [key]: value })}
              pending={() => false}
              filled={() => false}
              levels={["workspace", "ask", "full"]}
              connectors={connectors}
              onGrant={(id, grant) => onChange({ ...fields, grants: { ...fields.grants, [id]: grant } })}
              onConnect={() => navigate("/settings/connectors")}
            />
          </div>
        </Body>
        <Foot>
          <Foot.Spacer />
          {actions}
        </Foot>
      </div>
    </Dialog>
  )
}
