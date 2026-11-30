// The Pull request tab: the way out of the chat's folder (apps/desktop/src/screens/chat/git.rs). Under "Ship", a timeline:
// where the work is → commit what changed (the message, "Write it for me" drafted by the chat's model) → push or
// publish → the pull request (drafted, then edited) or the one already open. The first step not done has the primary
// button. Under "History", the latest commits one line each. git's own words when it refuses.
import { engine } from "../../../engine"
import { formatAge, t } from "@zorel/i18n"
import { Button, Section } from "@zorel/ui"
import { Check, Folder, GitBranch, GitPullRequest } from "lucide-react"
import { useState, type ReactNode } from "react"
import { openExternal, useAction } from "./action"
import { firstStep } from "./rules"
import type { ChatRow, GitState } from "./types"
import { StatusMark } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

type Phase = 0 | 1 | 2 // done, now, later

function Milestone({ phase, title, hint, last, children }: { phase: Phase; title: ReactNode; hint?: string; last: boolean; children?: ReactNode }) {
  return (
    <li className={`pn-step pn-step-${phase}`} data-last={last || undefined}>
      <span className="pn-dot" aria-hidden>
        {phase === 0 && <Check size={10} strokeWidth={2.5} />}
      </span>
      <div className="pn-step-main">
        <div className="pn-step-title">{title}</div>
        {hint && <div className="pn-muted">{hint}</div>}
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
  if (!s.repo) return <p className="pn-muted pn-pad">{t("git.notRepo")}</p>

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
        <span className="pn-mono pn-truncate">
          <GitBranch size={13} aria-hidden /> {s.branch ?? t("git.detached")}
        </span>
      ),
      hint: where.join(" · ") || undefined
    },
    {
      phase: phase("commit", hasFiles),
      title: hasFiles ? t("git.changed", { count: s.files.length }) : t("git.clean"),
      body: hasFiles && (
        <>
          <div className="pn-composer">
            <textarea className="pn-textarea" rows={3} aria-label={t("git.message")} placeholder={t("git.messageHint")} value={message} onChange={(e) => setMessage(e.target.value)} />
            <div className="pn-composer-bar">
              <Button size="sm" variant="ghost" isDisabled={busy} onPress={writeCommit}>
                {action.busy === "draft" ? t("git.writing") : t("git.write")}
              </Button>
              <span className="pn-grow" />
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
          <div className="pn-center">
            <Button size="sm" variant="ghost" aria-expanded={showFiles} onPress={() => setShowFiles(!showFiles)}>
              {showFiles ? t("git.hideFiles") : t("git.showFiles", { count: s.files.length })}
            </Button>
          </div>
          {showFiles && (
            <ul className="pn-rows pn-scroll" aria-label={t("git.changed", { count: s.files.length })}>
              {s.files.map((file) => (
                <li key={file.path} className="pn-row-static">
                  <StatusMark status={file.status === "renamed" ? "modified" : file.status} />
                  <span className="pn-grow pn-mono pn-truncate">{file.path}</span>
                </li>
              ))}
            </ul>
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
        <div className="pn-center">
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
          <div className="pn-center">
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
          <div className="pn-stack">
            <input className="zr-input" aria-label={t("git.prTitle")} placeholder={t("git.prTitle")} value={prForm.title} onChange={(e) => setPrForm({ ...prForm, title: e.target.value })} />
            <textarea className="pn-textarea" rows={6} aria-label={t("git.prBody")} placeholder={t("git.prBody")} value={prForm.body} onChange={(e) => setPrForm({ ...prForm, body: e.target.value })} />
            <div className="pn-actions">
              <Button size="sm" variant="ghost" onPress={() => setPrForm(null)}>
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
            </div>
          </div>
        )
      })
    } else {
      steps.push({
        phase: phase("pr", true),
        title: t("git.noPr"),
        hint: s.base ? t("git.prInto", { base: s.base }) : undefined,
        body: (
          <div className="pn-center">
            <Button size="sm" variant={variant("pr")} isDisabled={busy} onPress={draftPr}>
              <GitPullRequest size={14} aria-hidden /> {action.busy === "draft" ? t("git.writing") : t("git.createPr")}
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
    <div className="pn-column pn-pad">
      <Section title={t("git.ship")}>
        <ol className="pn-timeline">
          {steps.map((each, i) => (
            <Milestone key={i} phase={each.phase} title={each.title} hint={each.hint} last={i === steps.length - 1}>
              {each.body}
            </Milestone>
          ))}
        </ol>
      </Section>
      {(action.error || action.done) && (
        <p role={action.error ? "alert" : "status"} className={action.error ? "pn-error" : "pn-ok"}>
          {action.error ?? action.done}
        </p>
      )}
      {s.commits.length > 0 && (
        <Section title={t("git.commits")}>
          <ul className="pn-rows">
            {s.commits.map((commit) => (
              <li key={commit.sha} className="pn-row-static">
                <span className={`pn-commit-dot${commit.pushed ? "" : " pn-unpushed"}`} role="img" aria-label={commit.pushed ? t("git.pushedCommit") : t("git.notPushed")} />
                <span className="pn-grow pn-truncate">{commit.subject}</span>
                <span className="pn-mono pn-muted">{commit.sha}</span>
                <span className="pn-muted">{formatAge(commit.at)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <div className="pn-stack">
        {worktree !== null && (
          <div className="pn-worktree-note">
            <Folder size={16} aria-hidden />
            <div className="pn-grow">
              <div>{t("git.inWorktree")}</div>
              <div className="pn-mono pn-muted pn-truncate">{worktree}</div>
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
          <div className="pn-actions pn-start">
            <Button size="sm" variant="ghost" onPress={() => onNewBranch(false)}>
              <GitBranch size={14} aria-hidden /> {t("git.newBranch")}
            </Button>
            {worktree === null && (
              <Button size="sm" variant="ghost" onPress={() => onNewBranch(true)}>
                <Folder size={14} aria-hidden /> {t("git.newWorktree")}
              </Button>
            )}
          </div>
        ) : (
          <>
            {newBranch && <p className="pn-muted">{t("git.worktreeHint")}</p>}
            <input className="zr-input pn-mono" aria-label={t("git.branchName")} placeholder={newBranch ? t("git.branchAuto") : t("git.branchHint")} value={branch} onChange={(e) => setBranch(e.target.value)} />
            <div className="pn-actions">
              <Button size="sm" variant="ghost" onPress={() => onNewBranch(null)}>
                {t("common.cancel")}
              </Button>
              <Button size="sm" variant="primary" isDisabled={busy || (!newBranch && branch.trim() === "")} onPress={goBranch}>
                {newBranch ? t("git.createWorktree") : t("git.switch")}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
