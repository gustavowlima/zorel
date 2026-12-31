import { EngineError, MEETING_NOTES_MAX, meetingNotesModel, meetingNotesRevisionFailure, type MeetingDetail } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Check, Copy, Search } from "@zorel/icons"
import { Button, Dialog, DialogActions, Field, IconButton, Spinner, cx } from "@zorel/ui"
import { type ReactNode, useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { builderModel } from "../agents/rules"
import { Markdown } from "../chat/markdown"
import { defaultChoice, ModelPickerView } from "../chat/model-picker"
import { useEditorState } from "@tiptap/react"
import type { Editor } from "@tiptap/core"
import { findState, setFind, stepFind } from "../../artifacts/editors/doc/find"
import { AgendaFind } from "./agenda-find"
import { FadeScroll } from "../../components/fade-scroll"
import { linkReferences, NotesEditor } from "./notes-editor"
import { modelFailureMessage } from "../../state/model-failure"
import { mm } from "./meeting-bot-messages"

const escapeMarkdown = (text: string) => text.replace(/[\\`*_{}[\]<>#!|~]/g, "\\$&").replace(/\r?\n/g, " ")

/** The page the notes are read on: one centred column, its head and its messages included. */
const COLUMN = "mx-auto w-full max-w-[760px] px-6 phone:px-(--page-pad)"

type NotesDraft = { value: string; original: string; previous: string | null }

export function MeetingNotes({ detail, about, onSaved, onGenerated, onCite }: {
  detail: MeetingDetail
  /** Who was there and when: the head of the page, beside its tools. */
  about: ReactNode
  onSaved: (markdown: string) => void; onGenerated?: (detail: MeetingDetail) => void
  /** A citation was pressed: the segment it points at. */
  onCite: (seq: number) => void
}) {
  const saved = detail.notesMarkdown ?? null
  const suggested = detail.items.map((item) => {
    const references = item.segments.length
    return `- **${mm(item.kind)}** — ${escapeMarkdown(item.text)}${references ? ` [↗](zorel:segment/${item.segments.map((seq) => seq + 1).join(",")})` : ""}`
  }).join("\n")
  const markdown = linkReferences(saved ?? suggested)
  const [draft, setDraft] = useState<NotesDraft | null>(null)
  const [editorVersion, setEditorVersion] = useState(0)
  const [aiDraft, setAiDraft] = useState<NotesDraft | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedOnce, setSavedOnce] = useState(false)
  const [copied, setCopied] = useState(false)
  const [searching, setSearching] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [failed, setFailed] = useState(false)
  const [generationFailed, setGenerationFailed] = useState(false)
  const [conflict, setConflict] = useState<{ markdown: string | null } | null>(null)
  const value = draft?.value ?? markdown
  const tooLong = value.length > MEETING_NOTES_MAX
  const dirty = draft !== null && draft.value !== markdown
  // A failure, a conflict or a text too long has its own message below: nothing is said to be saving then.
  const saveState = failed || conflict || tooLong ? null : saving || dirty ? "savingNotes" : savedOnce ? "notesSaved" : null

  const updateDraft = (value: string) => {
    setFailed(false)
    setDraft((current) => ({ original: markdown, previous: saved, ...current, value }))
  }

  const save = async (value: string, version: string | null) => {
    setFailed(false)
    setSaving(true)
    try {
      const result = await engine.meetings.saveNotes(detail.meeting.id, { markdown: value, previous: version })
      onSaved(result.markdown)
      setSavedOnce(true)
      // what was typed meanwhile stays a draft against the new saved version
      setDraft((current) => current && current.value !== value ? { ...current, previous: result.markdown, original: result.markdown } : null)
      setConflict(null)
    } catch (error) {
      const body = error instanceof EngineError ? error.body : null
      if (body && typeof body === "object" && "_tag" in body && body._tag === "MeetingNotesConflict" && "markdown" in body &&
        (typeof body.markdown === "string" || body.markdown === null)) {
        setConflict({ markdown: body.markdown })
      } else setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  // Notes save by themselves a moment after the last keystroke; a conflict waits for the person's choice.
  useEffect(() => {
    if (!draft || !dirty || tooLong || conflict || saving || failed) return
    const timer = setTimeout(() => void save(draft.value, draft.previous), 1000)
    return () => clearTimeout(timer)
  }, [draft, dirty, tooLong, conflict, saving, failed])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  // The citation links are for the screen; what is copied is the notes alone.
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value.replace(/ ?\[↗\]\(zorel:segment\/[\d,]+\)/g, ""))
      setCopied(true)
    } catch {
      // the clipboard may be refused; nothing to undo
    }
  }

  const writing = detail.notesStatus === "generating" || busy
  const canGenerate = detail.segments.some((segment) => !segment.gap && segment.text.trim()) && saved === null && !["in_call", "paused"].includes(detail.meeting.state)
  const generate = async () => {
    setGenerationFailed(false)
    setBusy(true)
    try {
      onGenerated?.(await engine.meetings.generateNotes(detail.meeting.id))
    } catch {
      setGenerationFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label={mm("notes")} className="relative flex min-h-0 min-w-0 flex-1 flex-col select-text [overflow-wrap:anywhere]">
      <div className={cx(COLUMN, "flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-5 pb-2 phone:pt-4")}>
        {about}
        <div className="-mr-1.5 ml-auto flex items-center gap-1">
          {saveState && <span className="mr-1 text-small text-fg-muted">{mm(saveState)}</span>}
          {writing && <span role="status" className="mr-1 flex items-center gap-2 text-small text-fg-muted"><Spinner label={mm("generatingNotes")} />{mm("generatingNotes")}</span>}
          <IconButton icon={Search} label={mm("searchNotes")} aria-pressed={searching} onPress={() => setSearching(!searching)} />
          <IconButton icon={copied ? Check : Copy} label={mm(copied ? "notesCopied" : "copyNotes")} onPress={() => void copy()} />
          {/* Writing the notes is the main action while there are none; revising what is already written is a quiet one. */}
          {canGenerate
            ? !writing && <Button size="sm" variant="primary" onPress={() => void generate()}>{mm("generateNotes")}</Button>
            : <Button size="sm" onPress={() => setAiDraft(draft ?? { value: markdown, original: markdown, previous: saved })} isDisabled={busy || tooLong}>{mm("reviseWithAi")}</Button>}
        </div>
      </div>
      {searching && editor && <NotesFind editor={editor} onClose={() => setSearching(false)} />}
      <FadeScroll className="min-h-0 flex-1 pt-2" inner={cx(COLUMN, "grid min-h-full grid-cols-1")}>
        <NotesEditor key={JSON.stringify([editorVersion, saved === null, detail.notesStatus])} label={mm("editMarkdown")}
          markdown={value} editable={!busy} segments={detail.segments} onReady={setEditor} onChange={updateDraft} onCite={onCite} />
      </FadeScroll>
      {(tooLong || failed || conflict || ((generationFailed || detail.notesStatus === "failed") && !writing)) && <div className={cx(COLUMN, "grid flex-none gap-3 py-3")}>
        {tooLong && <p className="m-0 text-small text-danger" role="alert">{mm("notesTooLong", { max: MEETING_NOTES_MAX })}</p>}
        {(generationFailed || detail.notesStatus === "failed") && !writing && <p className="m-0 text-small text-danger" role="alert">{mm("notesGenerationFailed")}</p>}
        {failed && <p className="m-0 text-small text-danger" role="alert">{mm("saveNotesFailed")}</p>}
        {conflict && (
          <div className="grid max-h-32 shrink-0 gap-2 overflow-y-auto rounded-item border border-border p-3 text-small">
            <p className="m-0 text-fg-muted" role="alert">{mm("notesConflict")}</p>
            <Markdown text={conflict.markdown ?? suggested} />
          </div>
        )}
        {conflict && (
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            <Button size="sm" isDisabled={saving} onPress={() => {
              setDraft(null)
              setConflict(null)
              setEditorVersion((version) => version + 1)
            }}>{t("common.cancel")}</Button>
            <Button size="sm" variant="primary" isDisabled={saving || tooLong} onPress={() => draft && void save(draft.value, conflict.markdown)}>{mm("keepMyNotes")}</Button>
          </div>
        )}
      </div>}
      {aiDraft && <ReviseNotesDialog id={detail.meeting.id} markdown={aiDraft.value} onClose={() => setAiDraft(null)} onApply={(proposal) => {
        // the version to save over is the one saved now: an autosave may have moved it while the dialog was open
        setDraft({ original: markdown, previous: saved, value: proposal })
        setEditorVersion((version) => version + 1)
        setAiDraft(null)
      }} />}
    </section>
  )
}

function ReviseNotesDialog({ id, markdown, onClose, onApply }: {
  id: string; markdown: string; onClose: () => void; onApply: (markdown: string) => void
}) {
  const models = useResource(() => engine.agents.models())
  const available = models.state.kind === "ready" ? models.state.data.filter((model) => model.available && meetingNotesModel(model) && !model.id.endsWith("…")) : []
  const saved = useResource(() => engine.meetings.settings()) // the model chosen in Settings > Meetings starts selected
  const preferred = saved.state.kind === "ready" ? saved.state.data.summaryModel : undefined
  const [model, setModel] = useState<string | null>(null)
  const [instruction, setInstruction] = useState("")
  const [proposal, setProposal] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const selected = model ?? (preferred && available.some((item) => item.id === preferred) ? preferred : undefined) ?? builderModel(available) ?? ""
  const revise = async () => {
    setErrorMessage(null)
    setBusy(true)
    try {
      const result = await engine.meetings.reviseNotes(id, { markdown, instruction: instruction.trim(), model: selected })
      setProposal(result.markdown)
    } catch (error) {
      const failure = meetingNotesRevisionFailure(error)
      if (!failure) setErrorMessage(mm("reviseNotesFailed"))
      else if (failure.reason === "invalid_request" || failure.reason === "invalid_response" || failure.reason === "provider_error") {
        setErrorMessage(mm(`reviseNotes.${failure.reason}`))
      } else setErrorMessage(modelFailureMessage(failure.reason, failure.until))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog isOpen title={mm("reviseWithAi")} onClose={onClose} size="lg">
      {proposal !== null ? (
        <div className="grid gap-3">
          <h3 className="m-0 text-body font-semibold">{mm("notesProposal")}</h3>
          <div className="max-h-80 overflow-auto rounded-item border border-border p-3"><Markdown text={proposal} /></div>
          <DialogActions>
            <Button onPress={() => setProposal(null)}>{mm("reviseAgain")}</Button>
            <Button variant="primary" onPress={() => onApply(proposal)}>{mm("applyToDraft")}</Button>
          </DialogActions>
        </div>
      ) : (
        <div className="grid gap-3">
          {models.state.kind === "loading" && <Spinner label={t("common.loading")} />}
          {models.state.kind === "failed" && <Button size="sm" onPress={models.reload}>{t("common.retry")}</Button>}
          {models.state.kind === "ready" && (available.length ? (
            <ModelPickerView value={{ ...defaultChoice(), model: selected }} onChange={(choice) => { setModel(choice.model); setErrorMessage(null) }}
              models={available} accounts={[]} showEffort={false} above={false} />
          ) : <p className="m-0 text-small text-fg-muted">{mm("noNotesModel")}</p>)}
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); if (!busy && selected && instruction.trim()) void revise() }}>
            <Field label={mm("notesInstruction")} placeholder={mm("notesInstructionExample")} value={instruction} onChange={setInstruction} maxLength={2000} autoFocus />
            {errorMessage && <p className="m-0 text-small text-danger" role="alert">{errorMessage}</p>}
            <DialogActions>
              <Button onPress={onClose}>{t("common.cancel")}</Button>
              <Button type="submit" variant="primary" isDisabled={!selected || !instruction.trim() || busy}>
                {busy ? <Spinner label={mm("revisingNotes")} /> : mm("generateProposal")}
              </Button>
            </DialogActions>
          </form>
        </div>
      )}
    </Dialog>
  )
}

/** The notes' find bar: the docs editor's find (highlights, current match) driven from here. */
function NotesFind({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const found = useEditorState({ editor, selector: ({ editor: current }) => ({ total: findState(current.state).matches.length, at: findState(current.state).at }) })
  useEffect(() => {
    setFind(editor, query, false)
    return () => setFind(editor, "", false)
  }, [editor, query])
  return <AgendaFind label={mm("searchNotes")} query={query} onQuery={setQuery} total={found.total} at={found.at} onStep={(by) => stepFind(editor, by)} onClose={onClose} />
}
