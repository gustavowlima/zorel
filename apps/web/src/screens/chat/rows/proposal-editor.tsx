// The setup sheet of one proposed agent (GPUI `proposal.rs` editor): who it is as the proposing agent wrote it, its AI model (a picker) and
// what it may reach (the agent page's Tools editor, on a draft). What changes here is what Create makes. A modal sheet,
// not an inline drawer: the card lives in the scrolling list, whose rows are transformed and clip anything positioned in them.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Card, Dialog, Section, Segmented, SettingRow, SettingsGroup } from "@zorel/ui"
import { useState } from "react"
import { AccessTab } from "../../agents/access-tab"
import { blankDraft, type Draft } from "../../agents/rules"
import "../../agents/agents.css"
import { useChatCtx } from "../chat-context"
import type { DraftEdit, ProposedAgent } from "../model/builder"
import { ModelPicker, type ModelChoice } from "../model-picker"

/** The agent's model as the picker holds it: the edit, else what Zorel proposed. */
const modelOf = (draft: ProposedAgent, edit: DraftEdit | undefined): ModelChoice => edit?.model ?? { model: draft.model, accountId: null, effort: null, pinned: true }

type Tab = "profile" | "tools"

/** A read-only fact of the proposal: its label and, under it, the words. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-label font-semibold tracking-wider text-fg-muted uppercase">{label}</span>
      <p className="m-0 text-body-sm leading-body text-fg-secondary">{children}</p>
    </div>
  )
}

/** The setup of one proposed agent, laid out like the agent page: its head, two tabs (Profile, Tools and access), Done at the foot. */
export function ProposalEditor({ draft, by, edit, tone, onChange, onClose }: { draft: ProposedAgent; by: string; edit: DraftEdit | undefined; tone: number; onChange: (change: DraftEdit) => void; onClose: () => void }) {
  const ctx = useChatCtx()
  const [tab, setTab] = useState<Tab>("profile")
  // The Tools editor works on a profile draft: only the access and permissions of this one matter.
  const profile: Draft = { ...blankDraft(null), access: edit?.access ?? draft.access, permissions: edit?.permissions ?? draft.permissions }
  return (
    <Dialog title={draft.name} isOpen onClose={onClose} size="lg">
      <div className="-mx-6 -mb-6 flex max-h-[min(72vh,calc(var(--spacing)*170))] flex-col" data-testid="proposal-editor">
        <div className="flex items-center gap-3 px-6 pb-3.5">
          <AgentFace name={draft.name} position={tone} size={36} />
          <span className="min-w-0 flex-1 truncate text-small text-fg-muted">{draft.title ? `${draft.title} · ${t("builder.proposedBy", { name: by })}` : t("builder.proposedBy", { name: by })}</span>
          {/* biome-ignore lint/a11y/useValidAriaRole: `role` is the Segmented component's own variant prop, not an ARIA role. */}
          <Segmented
            role="tabs"
            label={draft.name}
            value={tab}
            onChange={(next) => setTab(next as Tab)}
            options={[{ id: "profile", label: t("agent.tabs.profile") }, { id: "tools", label: t("agent.tabs.tools") }]}
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-1 pb-2">
          {tab === "profile" ? (
            <>
              <Section title={t("builder.details", { name: draft.name })}>
                <Card className="flex flex-col gap-3.5">
                  {draft.title ? <Fact label={t("agent.role")}>{draft.title}</Fact> : null}
                  {draft.description ? <Fact label={t("agent.description")}>{draft.description}</Fact> : null}
                  {draft.reason ? <Fact label={t("builder.why")}>{draft.reason}</Fact> : null}
                </Card>
              </Section>
              <Section title={t("agent.brain")}>
                <SettingsGroup>
                  <SettingRow title={t("builder.model")} hint={t("agent.modelHint")} control={<ModelPicker value={modelOf(draft, edit)} onChange={(model) => onChange({ model })} above={false} />} />
                </SettingsGroup>
              </Section>
              {draft.instructions ? (
                <Section title={t("builder.seeInstructions")}>
                  <pre className="m-0 max-h-60 overflow-auto rounded-block bg-code px-3 py-2.5 text-small leading-body whitespace-pre-wrap text-fg-secondary">{draft.instructions}</pre>
                </Section>
              ) : null}
            </>
          ) : (
            <AccessTab draft={profile} setDraft={(next) => onChange({ access: next.access, permissions: next.permissions })} homes={ctx.record?.projectId ? [ctx.record.projectId] : []} />
          )}
        </div>
        <div className="flex flex-none justify-end border-t border-border px-6 py-3.5">
          <Button variant="primary" onPress={onClose}>{t("builder.done")}</Button>
        </div>
      </div>
    </Dialog>
  )
}
