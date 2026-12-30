// The Pull request tab: the way out of the chat's folder (apps/desktop/src/screens/chat/git.rs). Under "Ship", a timeline:
// where the work is → commit what changed (the message, "Write it for me" drafted by the chat's model) → push or
// publish → the pull request (drafted, then edited) or the one already open. The first step not done has the primary
// button. Under "History", the latest commits one line each. git's own words when it refuses.
import { engine } from "../../../engine"
import { formatAge, t } from "@zorel/i18n"
import { Button, Field, Section, cx } from "@zorel/ui"
import { Check, Folder, Branch, PullRequest } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { openExternal, useAction } from "./action"
import { firstStep } from "./rules"
import type { ChatRow, GitState } from "./types"
import { Actions, MONO, PanelBody, Rows, STATIC_ROW, StatusMark, Text } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

type Phase = 0 | 1 | 2 // done, now, later

// The marker of each phase: done is filled, now is ringed, later is empty.
const DOT: Record<Phase, string> = { 0: "border-transparent bg-control text-fg-muted", 1: "border-2 border-accent", 2: "" }
/** The commit message: its box is the field (the buttons sit inside it). */
const TEXT_AREA = "w-full resize-y bg-transparent px-3 py-2 text-fg outline-none [font:inherit]"
const END = "flex justify-end pt-1"

function Milestone({ phase, title, hint, last, children }: { phase: Phase; title: ReactNode; hint?: string; last: boolean; children?: ReactNode }) {
  return (
    <li
      className="relative flex gap-3 pb-4 before:absolute before:top-4.5 before:bottom-0 before:left-1.75 before:w-px before:bg-border before:content-[''] data-[last]:before:hidden"
      data-last={last || undefined}
    >
      <span className={cx("mt-0.5 inline-flex size-3.75 flex-none items-center justify-center rounded-full border border-border-strong bg-surface", DOT[phase])} aria-hidden>
        {phase === 0 && <Check size={10} />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-center gap-1.5 font-medium">{title}</div>
        {hint && <Text as="div">{hint}</Text>}
        {children}
      </div>
    </li>
  )
}

interface GitTabProps {
  chatId: string
  state: GitState | undefined
  failed: boolean
  chat: ChatRow | undefined
  /** After a step: git's state, the chat's row (worktree) and the files tree are read again. */
  onChanged: () => void
  /** The Worktrees tab's "New worktree" opens this tab on its form. */
  newBranch: boolean | null
  onNewBranch: (as: boolean | null) => void
}

export function GitTab({ chatId, state: s, failed, chat, onChanged, newBranch, onNewBranch }: GitTabProps) {
  const action = useAction()
  const [message, setMessage] = useState("")
  const [prForm, setPrForm] = useState<{ title: string; body: string } | null>(null)
  const [showFiles, setShowFiles] = useState(false)
  const [branch, setBranch] = useState("")
  if (!s) return failed ? <Failed detail={t("common.loadFailedHint")} onRetry={onChanged} /> : <Loading />
  if (!s.repo) return <Text className="px-6 py-4">{t("git.notRepo")}</Text>

  const worktree = chat?.worktree ?? null
  const hasFiles = s.files.length > 0
  const canPush = s.remote && s.branch !== null && (s.ahead > 0 || s.upstream === null)
  const canPr = s.gh && s.remote && s.branch !== null && s.branch !== s.base
  const prPending = canPr && s.pr === null
  const first = firstStep(hasFiles, canPush, prPending)
  const phase = (step: string, pending: boolean): Phase => (!pending ? 0 : first === step ? 1 : 2)
  const variant = (step: string) => (first === step ? "primary" : "secondary")
  const busy = action.busy !== null
  const step = async <T,>(name: string, work: () => Promise<T>, ok?: string) => {
    const result = await action.run(name, work, { ok, fallback: t("git.failed") })
    onChanged()
    return result
  }

  const where = [
    worktree !== null ? t("git.inWorktree") : null,
    s.base && s.branch !== s.base ? t("git.fromBase", { base: s.base }) : null,
    s.behind > 0 ? t("git.behind", { count: s.behind }) : null
  ].filter((part): part is string => part !== null)

  const writeCommit = async () => {
    const draft = await step("draft", () => engine.panels.gitDraft(chatId, "commit"))
    if (draft) setMessage(draft.value.body === "" ? draft.value.title : `${draft.value.title}\n\n${draft.value.body}`)
  }
  const draftPr = async () => {
    const draft = await step("draft", () => engine.panels.gitDraft(chatId, "pr"))
    if (draft) setPrForm({ title: draft.value.title, body: draft.value.body })
  }

  const steps: Array<{ phase: Phase; title: ReactNode; hint?: string; body?: ReactNode }> = [
    {
      phase: 0,
      title: (
        <span className={cx("min-w-0 truncate text-small", MONO)}>
          <Branch size={16} aria-hidden /> {s.branch ?? t("git.detached")}
        </span>
      ),
      hint: where.join(" · ") || undefined
    },
    {
      phase: phase("commit", hasFiles),
      title: hasFiles ? t("git.changed", { count: s.files.length }) : t("git.clean"),
      body: hasFiles && (
        <>
          <div className="rounded-item border border-border-field bg-field transition-colors focus-within:border-border-field-focus hover:not-focus-within:border-border-field-hover">
            <textarea className={TEXT_AREA} rows={3} aria-label={t("git.message")} placeholder={t("git.messageHint")} value={message} onChange={(e) => setMessage(e.target.value)} />
            <div className="flex items-center gap-2 p-1.5">
              <Button size="sm" isDisabled={busy} onPress={writeCommit}>
                {action.busy === "draft" ? t("git.writing") : t("git.write")}
              </Button>
              <span className="min-w-0 flex-1" />
              <Button
                size="sm"
                variant={variant("commit")}
                isDisabled={busy || message.trim() === ""}
                onPress={async () => {
                  const done = await step("commit", () => engine.panels.gitCommit(chatId, message.trim()), t("git.committed"))
                  if (done) setMessage("")
                }}
              >
                {t("git.commit", { count: s.files.length })}
              </Button>
            </div>
          </div>
          <div className={END}>
            <Button size="sm" variant="ghost" aria-expanded={showFiles} onPress={() => setShowFiles(!showFiles)}>
              {showFiles ? t("git.hideFiles") : t("git.showFiles", { count: s.files.length })}
            </Button>
          </div>
          {showFiles && (
            <Rows className="max-h-56 overflow-y-auto" aria-label={t("git.changed", { count: s.files.length })}>
              {s.files.map((file) => (
                <li key={file.path} className={STATIC_ROW}>
                  <StatusMark status={file.status === "renamed" ? "modified" : file.status} />
                  <span className={cx("min-w-0 flex-1 truncate text-small", MONO)}>{file.path}</span>
                </li>
              ))}
            </Rows>
          )}
        </>
      )
    }
  ]
  if (s.remote) {
    steps.push({
      phase: phase("push", canPush),
      title: s.ahead > 0 ? t("git.ahead", { count: s.ahead }) : s.upstream === null ? t("git.unpublished") : t("git.upToDate", { upstream: s.upstream }),
      body: canPush && (
        <div className={END}>
          <Button size="sm" variant={variant("push")} isDisabled={busy} onPress={() => step("push", () => engine.panels.gitPush(chatId), t("git.pushed"))}>
            {s.ahead > 0 ? t("git.push", { count: s.ahead }) : t("git.publish")}
          </Button>
        </div>
      )
    })
  } else {
    steps.push({ phase: 2, title: t("git.noRemoteStep") })
  }
  if (canPr) {
    const pr = s.pr
    if (pr) {
      steps.push({
        phase: 0,
        title: pr.title,
        hint: t("git.prOpen", { number: pr.number, state: pr.state }),
        body: (
          <div className={END}>
            <Button size="sm" onPress={() => openExternal(pr.url)}>
              {t("git.openOnGithub")}
            </Button>
          </div>
        )
      })
    } else if (prForm) {
      steps.push({
        phase: 1,
        title: t("git.noPr"),
        hint: s.base ? t("git.prInto", { base: s.base }) : undefined,
        body: (
          <div className="flex flex-col gap-2">
            <Field label={t("git.prTitle")} hideLabel placeholder={t("git.prTitle")} value={prForm.title} onChange={(title) => setPrForm({ ...prForm, title })} />
            <Field label={t("git.prBody")} hideLabel multiline inputClassName="min-h-40" placeholder={t("git.prBody")} value={prForm.body} onChange={(body) => setPrForm({ ...prForm, body })} />
            <Actions>
              <Button size="sm" onPress={() => setPrForm(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                isDisabled={busy || prForm.title.trim() === ""}
                onPress={async () => {
                  const done = await step("pr", () => engine.panels.gitPr(chatId, prForm.title.trim(), prForm.body), t("git.prCreated"))
                  if (done) setPrForm(null)
                }}
              >
                {t("git.openPr")}
              </Button>
            </Actions>
          </div>
        )
      })
    } else {
      steps.push({
        phase: phase("pr", true),
        title: t("git.noPr"),
        hint: s.base ? t("git.prInto", { base: s.base }) : undefined,
        body: (
          <div className={END}>
            <Button size="sm" variant={variant("pr")} isDisabled={busy} onPress={draftPr}>
              <PullRequest size={16} aria-hidden /> {action.busy === "draft" ? t("git.writing") : t("git.createPr")}
            </Button>
          </div>
        )
      })
    }
  }

  const goBranch = async () => {
    const typed = branch.trim()
    const done =
      newBranch === true
        ? await step("worktree", () => engine.panels.enterWorktree(chatId, typed || undefined), t("git.inWorktreeNow"))
        : typed
          ? await step("branch", () => engine.panels.gitBranch(chatId, typed))
          : undefined
    if (done !== undefined) {
      onNewBranch(null)
      setBranch("")
    }
  }

  return (
    <PanelBody>
      <Section title={t("git.ship")}>
        <ol className="m-0 list-none p-0">
          {steps.map((each, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are a fixed positional list with no id.
            <Milestone key={i} phase={each.phase} title={each.title} hint={each.hint} last={i === steps.length - 1}>
              {each.body}
            </Milestone>
          ))}
        </ol>
      </Section>
      {(action.error || action.done) && (
        <Text tone={action.error ? "error" : "ok"} role={action.error ? "alert" : "status"}>
          {action.error ?? action.done}
        </Text>
      )}
      {s.commits.length > 0 && (
        <Section title={t("git.commits")}>
          <Rows>
            {s.commits.map((commit) => (
              <li key={commit.sha} className={STATIC_ROW}>
                <span className={cx("size-2 flex-none rounded-full border border-border-strong", !commit.pushed && "border-accent bg-accent")} role="img" aria-label={commit.pushed ? t("git.pushedCommit") : t("git.notPushed")} />
                <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
                <Text as="span" className={cx("text-small", MONO)}>{commit.sha}</Text>
                <Text as="span">{formatAge(commit.at)}</Text>
              </li>
            ))}
          </Rows>
        </Section>
      )}
      <div className="flex flex-col gap-2">
        {worktree !== null && (
          <div className="flex items-center gap-3">
            <Folder size={16} aria-hidden />
            <div className="min-w-0 flex-1">
              <div>{t("git.inWorktree")}</div>
              <Text as="div" className={cx("min-w-0 truncate text-small", MONO)}>{worktree}</Text>
            </div>
            <Button
              size="sm"
              variant="ghost"
              isDisabled={busy}
              onPress={() => step("leave", () => engine.panels.leaveWorktree(chatId), t("git.leftWorktree"))}
            >
              {t("git.leaveWorktree")}
            </Button>
          </div>
        )}
        {newBranch === null ? (
          <Actions start className="flex-wrap whitespace-nowrap">
            <Button size="sm" variant="ghost" onPress={() => onNewBranch(false)}>
              <Branch size={16} aria-hidden /> {t("git.newBranch")}
            </Button>
            {worktree === null && (
              <Button size="sm" variant="ghost" onPress={() => onNewBranch(true)}>
                <Folder size={16} aria-hidden /> {t("git.newWorktree")}
              </Button>
            )}
          </Actions>
        ) : (
          <>
            {newBranch && <Text>{t("git.worktreeHint")}</Text>}
            <Field label={t("git.branchName")} hideLabel inputClassName={cx("text-small", MONO)} placeholder={newBranch ? t("git.branchAuto") : t("git.branchHint")} value={branch} onChange={setBranch} />
            <Actions>
              <Button size="sm" onPress={() => onNewBranch(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" isDisabled={busy || (!newBranch && branch.trim() === "")} onPress={goBranch}>
                {newBranch ? t("git.createWorktree") : t("git.switch")}
              </Button>
            </Actions>
          </>
        )}
      </div>
    </PanelBody>
  )
}
