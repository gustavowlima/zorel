// The setup sheet of one proposed agent (GPUI `proposal.rs` editor): who it is as Zorel wrote it, its AI model (a picker) and
// what it may reach (the agent page's Tools editor, on a draft). What changes here is what Create makes. A modal sheet,
// not an inline drawer: the card lives in the scrolling list, whose rows are transformed and clip anything positioned in them.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Dialog } from "@zorel/ui"
import { AccessTab } from "../../agents/access-tab"
import { blankDraft, type Draft } from "../../agents/rules"
import "../../agents/agents.css"
import { useChatCtx } from "../chat-context"
import type { DraftEdit, ProposedAgent } from "../model/builder"
import { ModelPicker, type ModelChoice } from "../model-picker"

/** The agent's model as the picker holds it: the edit, else what Zorel proposed. */
const modelOf = (draft: ProposedAgent, edit: DraftEdit | undefined): ModelChoice => edit?.model ?? { model: draft.model, accountId: null, effort: null, pinned: true }

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="chat-drawer-field">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

export function ProposalEditor({ draft, edit, tone, onChange, onClose }: { draft: ProposedAgent; edit: DraftEdit | undefined; tone: number; onChange: (change: DraftEdit) => void; onClose: () => void }) {
  const ctx = useChatCtx()
  // The Tools editor works on a profile draft: only the access and permissions of this one matter.
  const profile: Draft = { ...blankDraft(null), access: edit?.access ?? draft.access, permissions: edit?.permissions ?? draft.permissions }
  return (
    <Dialog title={draft.name} isOpen onClose={onClose} width={560}>
      <div className="chat-editor" data-testid="proposal-editor">
        <p className="chat-editor-who">
          <AgentFace position={tone} size={28} />
          <span className="chat-small chat-tone-muted">{t("builder.proposedBy")}</span>
        </p>
        <Field title={t("builder.details", { name: draft.name })}>
          <p className="chat-tone-secondary">{draft.title}</p>
          {draft.description ? <p className="chat-tone-secondary">{draft.description}</p> : null}
          {draft.reason ? <p className="chat-tone-muted"><strong>{t("builder.why")}</strong> {draft.reason}</p> : null}
          {draft.instructions ? (
            <details>
              <summary>{t("builder.seeInstructions")}</summary>
              <pre className="chat-instructions">{draft.instructions}</pre>
            </details>
          ) : null}
        </Field>
        <Field title={t("builder.model")}>
          <div className="chat-drawer-picker">
            <ModelPicker value={modelOf(draft, edit)} onChange={(model) => onChange({ model })} above={false} />
          </div>
        </Field>
        <Field title={t("agent.tabs.tools")}>
          <AccessTab draft={profile} setDraft={(next) => onChange({ access: next.access, permissions: next.permissions })} home={ctx.record?.projectId ?? null} />
        </Field>
        <div className="chat-viewer-actions">
          <Button variant="primary" size="sm" onPress={onClose}>{t("builder.done")}</Button>
        </div>
      </div>
    </Dialog>
  )
}
