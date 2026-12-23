import { t } from "@zorel/i18n"
import { Button, Select } from "@zorel/ui"
import { useId, useRef, useState } from "react"
import { draftFailureMessage } from "../../../state/model-failure"
import { engine } from "../../../engine"
import { providerLabel } from "../data"
import type { ModelInfo } from "../types"

export interface GenerationModel {
  options: readonly ModelInfo[]
  value: string
  onChange: (model: string) => void
}

export function GenerationPicker({ model }: { model: GenerationModel }) {
  const options = model.options.map((m) => ({ id: m.id, label: `${m.name || m.id} · ${providerLabel(m.provider)}` }))
  return (
    <div className="zr-field min-w-0">
      <span className="zr-field-label">{t("newAgent.generationModel")}</span>
      <Select className="min-w-0 w-full [&_.zr-select-trigger]:w-full [&_.zr-select-trigger]:rounded-item [&_.zr-select-display]:truncate" label={t("newAgent.generationModel")}
        options={options} value={model.value} display={options.find((m) => m.id === model.value)?.label ?? model.value} onChange={model.onChange} />
    </div>
  )
}

export function InstructionField({ value, onChange, model, open, onOpen }: {
  value: string
  onChange: (value: string) => void
  model: GenerationModel
  open: boolean
  onOpen: (open: boolean) => void
}) {
  const id = useId()
  const original = useRef<HTMLTextAreaElement>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [proposal, setProposal] = useState<string | null>(null)
  const sequence = useRef(0)
  const close = () => {
    sequence.current++
    setBusy(false)
    setFailure(null)
    setProposal(null)
    onOpen(false)
    original.current?.focus()
  }
  const improve = async () => {
    if (busy || !model.value || !value.trim()) return
    const current = ++sequence.current
    setBusy(true)
    setFailure(null)
    try {
      const result = await engine.agents.improveInstructions({ model: model.value, instructions: value.trim() })
      if (current === sequence.current) setProposal(result.instructions)
    } catch (error) {
      if (current === sequence.current) setFailure(draftFailureMessage(error, t("newAgent.improveFailed")))
    } finally {
      if (current === sequence.current) setBusy(false)
    }
  }
  return (
    <div className="zr-field min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label className="zr-field-label" htmlFor={id}>{t("newAgent.form.instructions")}</label>
        {!open && value.trim() && model.value && <Button size="sm" variant="secondary" onPress={() => onOpen(true)}>{t("newAgent.improve")}</Button>}
      </div>
      <textarea id={id} ref={original} className="zr-input zr-textarea resize-y!" rows={open ? 4 : 7} maxLength={8000} readOnly={open}
        placeholder={t("newAgent.instructionsHint")} value={value} onChange={(e) => onChange(e.target.value)} />
      {open && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling and sizing; this only names the improve panel.
        <div role="group" aria-label={t("newAgent.improve")} className="flex min-w-0 flex-col gap-3 rounded-item border border-accent-line p-3"
          onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.stopPropagation(); e.preventDefault(); close() } }}>
          {proposal !== null ? (
            <label className="zr-field">
              <span className="zr-field-label">{t("newAgent.proposal")}</span>
              {/* biome-ignore lint/a11y/noAutofocus: the proposal appears because the person asked for it, and is what they edit next. */}
              <textarea autoFocus className="zr-input zr-textarea resize-y!" rows={6} maxLength={8000} value={proposal} onChange={(e) => setProposal(e.target.value)} />
            </label>
          ) : busy ? <span role="status" className="text-small">{t("newAgent.improving")}</span> : (
            <>
              <GenerationPicker model={model} />
              <span className="text-small text-fg-muted">{t("newAgent.improveHint")}</span>
            </>
          )}
          {failure && <span role="alert" className="text-small text-danger">{failure}</span>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onPress={close}>{t(proposal === null ? "common.cancel" : "newAgent.discard")}</Button>
            {proposal !== null ? (
              <Button size="sm" variant="primary" isDisabled={!proposal.trim()} onPress={() => { onChange(proposal.trim()); close() }}>{t("newAgent.apply")}</Button>
            ) : !busy && <Button size="sm" variant="primary" autoFocus onPress={() => void improve()}>{t(failure ? "common.retry" : "newAgent.revise")}</Button>}
          </div>
        </div>
      )}
    </div>
  )
}
