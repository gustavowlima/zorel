// Work › Git (design spec M4–M6 §1.2.3, board 14): commit, branch and pull request keep their names here, as on the
// desktop, each with a plain line under it. The state card: the branch, what's not committed, what's not sent, the open
// pull request. Each action is "decide": its sheet with the preview (the files, or the commits), then the phone's lock.
// The agent drafts the commit message or the pull request ("Write it for me" is free). History lists the latest commits.
// When git refuses over a conflict, resolving by hand stays on the computer (Tech Lead, 15/11): "Ask {agent} to
// resolve" sends it to the conversation.
import { type Chat, type GitBranch, type GitCommitFile, type GitStatus, skillHandle } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { ConfirmAct } from "./confirm.tsx"
import { Chevron } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { LinkSheet } from "./markdown.tsx"
import { gitBranch, gitBranches, gitCheckout, gitCommit, gitCommitFiles, gitDraft, gitPr, gitPush, gitStatus } from "./server.ts"
import type { Confirmation } from "./signed.ts"
import { color, margin, radius, size, space, type } from "./theme.ts"
import { Button, Empty, MONO, Notice, SkeletonRows, Sheet, T, styles as ui } from "./ui.tsx"
import { membersOf } from "./view.ts"
import { FileList } from "./work-changes.tsx"
import { askAgent, isConflict } from "./work.ts"

type Action = "commit" | "push" | "pr" | "branch"
type Commit = GitStatus["commits"][number]
type SheetSpec = { title: string; consequence: string; verb: string; preview: ReactNode; ready: boolean }

// git's own refusal (GitFailed), and whether it's about a conflict.
const gitMessage = (e: unknown) => ((e as { _tag?: string; message?: string } | null)?._tag === "GitFailed" ? (e as { message: string }).message : undefined)

export function GitPane({ chat, onBranch, onAsk }: { chat: Chat; onBranch: (b: string | null) => void; onAsk: (text: string) => void }) {
  const { device, agents, report } = useLink()
  const [status, setStatus] = useState<GitStatus | "failed" | undefined>(undefined)
  const [action, setAction] = useState<Action | undefined>(undefined)
  const [refused, setRefused] = useState<string | undefined>(undefined)
  const [done, setDone] = useState<string | undefined>(undefined)
  const [prUrl, setPrUrl] = useState<string | undefined>(undefined)
  const [message, setMessage] = useState("")
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [branch, setBranch] = useState("")
  const [switching, setSwitching] = useState(false)
  const [commit, setCommit] = useState<Commit | undefined>(undefined)
  const [drafting, setDrafting] = useState(false)
  const lead = membersOf(chat, agents)[0]

  const load = useCallback(() => {
    if (!device) return
    gitStatus(device, chat.id).then(
      (s) => {
        setStatus(s)
        onBranch(s.branch)
      },
      (e: unknown) => {
        report(e)
        setStatus("failed")
      }
    )
  }, [device, chat.id, onBranch, report])
  useEffect(load, [load])

  // "Write it for me": the agent's draft (free: nothing is written).
  const draft = (kind: "commit" | "pr") => {
    if (!device) return
    setDrafting(true)
    gitDraft(device, chat.id, kind)
      .then((d) => {
        if (kind === "commit") setMessage([d.title, d.body].filter(Boolean).join("\n\n"))
        else {
          setTitle(d.title)
          setBody(d.body)
        }
      }, report)
      .finally(() => setDrafting(false))
  }
  const open = (a: Action) => {
    setRefused(undefined)
    setAction(a)
    if (a === "commit" && !message) draft("commit")
    if (a === "pr" && !title) draft("pr")
  }
  // Switching branch and a commit's files have sheets of their own, which load what they show.
  const openSwitch = () => {
    setRefused(undefined)
    setSwitching(true)
  }
  const closeSwitch = useCallback(() => setSwitching(false), [])
  const closeCommit = useCallback(() => setCommit(undefined), [])
  // An action that went through: its notice, and the status read again.
  const finished = (text: string) => {
    setDone(text)
    load()
  }
  // The action, signed (ConfirmAct runs it after the lock); git's refusal shows apart, with the agent's help for conflicts.
  const run = async (c: Confirmation) => {
    if (!device || !action) return
    try {
      if (action === "commit") await gitCommit(device, chat.id, message.trim(), c)
      else if (action === "push") await gitPush(device, chat.id, c)
      else if (action === "pr") setPrUrl((await gitPr(device, chat.id, title.trim(), body, c)).url)
      else await gitBranch(device, chat.id, branch.trim(), c)
      if (action === "commit") setMessage("")
      if (action === "branch") setBranch("")
      finished(t(`mobile.work.gitDone.${action}`))
    } catch (e) {
      const m = gitMessage(e)
      if (m === undefined) throw e
      setRefused(m)
    }
  }

  if (status === undefined) return <SkeletonRows count={3} label={t("mobile.work.loading")} />
  if (status === "failed")
    return (
      <Empty title={t("common.loadFailed")}>
        <Button variant="secondary" label={t("common.retry")} onPress={load} />
      </Empty>
    )
  if (!status.repo) return <Empty title={t("mobile.work.noRepoTitle")} body={t("mobile.work.noRepoBody")} />

  const unpushed = status.commits.filter((c) => !c.pushed)
  const remote = status.upstream?.split("/")[0] ?? "origin"
  // One sheet per action, looked up by the action: a new action adds a line here, not a link in a chain.
  const sheets: Record<Action, () => SheetSpec> = {
    commit: () => ({
      title: t("mobile.work.commitTitle", { branch: status.branch ?? "" }),
      consequence: t("mobile.work.commitBody", { count: status.files.length }),
      verb: t("mobile.work.commitVerb"),
      ready: message.trim().length > 0,
      preview: (
        <View style={styles.form}>
          <Field label={t("mobile.work.commitMessage")} value={message} onChange={setMessage} multiline />
          <Button variant="link" label={drafting ? t("mobile.work.drafting") : t("mobile.work.writeForMe")} disabled={drafting} onPress={() => draft("commit")} />
          <FileList paths={status.files.map((f) => f.path)} />
        </View>
      )
    }),
    push: () => ({
      title: t("mobile.work.pushTitle", { count: unpushed.length, remote }),
      consequence: t("mobile.work.pushBody", { remote }),
      verb: t("mobile.work.pushVerb"),
      ready: true,
      preview: <FileList paths={unpushed.map((c) => `${c.subject} · ${formatAge(c.at)}`)} />
    }),
    pr: () => ({
      title: t("mobile.work.prTitle", { base: status.base ?? "main" }),
      consequence: t("mobile.work.prBody", { base: status.base ?? "main" }),
      verb: t("mobile.work.prVerb"),
      ready: title.trim().length > 0,
      preview: (
        <View style={styles.form}>
          <Field label={t("mobile.work.prName")} value={title} onChange={setTitle} />
          <Field label={t("mobile.work.prDescription")} value={body} onChange={setBody} multiline />
          <Button variant="link" label={drafting ? t("mobile.work.drafting") : t("mobile.work.writeForMe")} disabled={drafting} onPress={() => draft("pr")} />
        </View>
      )
    }),
    branch: () => ({
      title: t("mobile.work.branchTitle"),
      consequence: t("mobile.work.branchBody"),
      verb: t("mobile.work.branchVerb"),
      ready: /^[\w./-]+$/.test(branch.trim()),
      preview: <Field label={t("mobile.work.branchName")} value={branch} onChange={setBranch} placeholder="feat/…" mono />
    })
  }
  const sheet = action ? sheets[action]() : undefined

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {done ? <Notice tone="info" text={done} action={{ label: t("mobile.menu.close"), onPress: () => setDone(undefined) }} /> : null}
      {refused !== undefined ? (
        <View style={styles.refused} accessibilityRole="alert">
          <T kind="body" strong="semibold" tone="danger">
            {isConflict(refused) ? t("mobile.work.conflict") : t("mobile.work.gitRefused")}
          </T>
          <T kind="small" tone="secondary" selectable style={styles.mono}>
            {refused}
          </T>
        </View>
      ) : null}
      <View style={styles.card} accessible accessibilityLabel={[status.branch ?? "", status.files.length ? t("mobile.work.uncommitted", { count: status.files.length }) : t("mobile.work.clean"), unpushed.length ? t("mobile.work.ahead", { count: unpushed.length }) : ""].filter(Boolean).join(", ")}>
        <T kind="body" strong="semibold" style={styles.mono}>
          {status.branch ?? t("mobile.work.noBranch")}
        </T>
        <T kind="small" tone="secondary">
          {status.files.length ? t("mobile.work.uncommitted", { count: status.files.length }) : t("mobile.work.clean")}
        </T>
        {unpushed.length ? (
          <T kind="small" tone="secondary">
            {t("mobile.work.ahead", { count: unpushed.length })}
          </T>
        ) : null}
        {status.pr ? (
          <Pressable accessibilityRole="link" accessibilityLabel={t("mobile.work.openPr", { number: status.pr.number, title: status.pr.title })} onPress={() => setPrUrl(status.pr?.url)}>
            <T kind="small" tone="accentText">
              {t("mobile.work.openPr", { number: status.pr.number, title: status.pr.title })}
            </T>
          </Pressable>
        ) : null}
      </View>
      {status.conflicts.length ? (
        <View style={styles.refused} accessibilityRole="alert">
          <T kind="body" strong="semibold" tone="danger">
            {t("mobile.work.conflictsTitle", { count: status.conflicts.length })}
          </T>
          <FileList paths={status.conflicts} />
          {lead ? <Button compact label={t("mobile.work.askResolve", { name: lead.name })} onPress={() => onAsk(askAgent(skillHandle(lead.name), `resolve the Git conflicts in these files: ${status.conflicts.join(", ")}.`))} /> : null}
        </View>
      ) : null}
      <View style={styles.group}>
        <ActionRow label={t("mobile.work.commit")} hint={t("mobile.work.commitHint")} disabled={status.files.length === 0} onPress={() => open("commit")} />
        <ActionRow label={t("mobile.work.push")} hint={t("mobile.work.pushHint")} disabled={!status.remote || unpushed.length === 0} onPress={() => open("push")} />
        <ActionRow label={t("mobile.work.pr")} hint={t("mobile.work.prHint")} disabled={!status.gh || !!status.pr} onPress={() => open("pr")} />
        <ActionRow label={t("mobile.work.switchBranch")} hint={t("mobile.work.switchBranchHint")} onPress={openSwitch} />
        <ActionRow label={t("mobile.work.branch")} hint={t("mobile.work.branchHint")} onPress={() => open("branch")} />
      </View>
      {status.commits.length ? (
        <View style={styles.history}>
          <T kind="label" strong="semibold" tone="muted" accessibilityRole="header">
            {t("mobile.work.history")}
          </T>
          {status.commits.map((c) => (
            <Pressable key={c.sha} accessibilityRole="button" accessibilityLabel={[c.subject, formatAge(c.at), c.pushed ? "" : t("mobile.work.notPushed")].filter(Boolean).join(", ")} onPress={() => setCommit(c)} style={({ pressed }) => [styles.commit, { opacity: pressed ? 0.7 : 1 }]}>
              <T kind="body" numberOfLines={2}>
                {c.subject}
              </T>
              <T kind="small" tone="muted">
                {[c.sha.slice(0, 7), formatAge(c.at), c.pushed ? undefined : t("mobile.work.notPushed")].filter(Boolean).join(" · ")}
              </T>
            </Pressable>
          ))}
        </View>
      ) : null}
      {sheet ? (
        <ConfirmAct
          open
          title={sheet.title}
          consequence={sheet.consequence}
          verb={sheet.verb}
          preview={sheet.preview}
          ready={sheet.ready}
          onConfirm={run}
          onClose={() => setAction(undefined)}
        />
      ) : null}
      {switching ? <SwitchBranchSheet chat={chat} current={status.branch} onClose={closeSwitch} onDone={finished} onRefused={setRefused} /> : null}
      <CommitFilesSheet chat={chat} commit={commit} onClose={closeCommit} />
      <LinkSheet href={prUrl} onClose={() => setPrUrl(undefined)} />
    </ScrollView>
  )
}

// Switching the folder to another branch: the list, one to pick, then the lock. Mounted while it's open, so it lists once.
function SwitchBranchSheet({ chat, current, onClose, onDone, onRefused }: { chat: Chat; current: string | null; onClose: () => void; onDone: (text: string) => void; onRefused: (message: string) => void }) {
  const { device, report } = useLink()
  const [branches, setBranches] = useState<ReadonlyArray<GitBranch> | undefined>(undefined)
  const [picked, setPicked] = useState("")
  useEffect(() => {
    if (device) gitBranches(device, chat.id).then(setBranches, (e: unknown) => {
      report(e)
      onClose()
    })
  }, [device, chat.id, report, onClose])
  // Signed (ConfirmAct runs it after the lock); git's refusal shows in the pane.
  const run = async (c: Confirmation) => {
    if (!device) return
    try {
      await gitCheckout(device, chat.id, picked, c)
      onDone(t("mobile.work.gitDone.checkout"))
    } catch (e) {
      const m = gitMessage(e)
      if (m === undefined) throw e
      onRefused(m)
    }
  }
  return (
    <ConfirmAct
      open
      title={picked ? t("mobile.work.switchTitle", { branch: picked }) : t("mobile.work.switchAsk")}
      consequence={t("mobile.work.switchBody")}
      verb={t("mobile.work.switchVerb")}
      preview={<BranchList branches={branches} picked={picked} onPick={setPicked} />}
      ready={picked !== "" && picked !== current}
      onConfirm={run}
      onClose={onClose}
    />
  )
}

// A commit's files, read-only: the sheet opens at once and fills when the list arrives.
function CommitFilesSheet({ chat, commit, onClose }: { chat: Chat; commit: Commit | undefined; onClose: () => void }) {
  const { device, report } = useLink()
  const [files, setFiles] = useState<ReadonlyArray<GitCommitFile> | undefined>(undefined)
  useEffect(() => {
    if (!device || !commit) return
    setFiles(undefined)
    gitCommitFiles(device, chat.id, commit.sha).then(setFiles, (e: unknown) => {
      report(e)
      onClose()
    })
  }, [device, chat.id, commit, report, onClose])
  return (
    <Sheet open={commit !== undefined} onClose={onClose} title={commit?.subject ?? ""} closeLabel={t("mobile.cancel")}>
      {files === undefined ? <SkeletonRows count={3} label={t("mobile.work.loading")} /> : <FileList paths={files.map((f) => `${f.path} · ${t(`mobile.work.fileStatus.${f.status}`)}`)} />}
    </Sheet>
  )
}

// The branches of the folder, one to pick; the one it's on is shown and can't be picked again.
function BranchList({ branches, picked, onPick }: { branches: ReadonlyArray<GitBranch> | undefined; picked: string; onPick: (name: string) => void }) {
  if (branches === undefined) return <SkeletonRows count={2} label={t("mobile.work.loading")} />
  return (
    <View style={styles.branches} accessibilityRole="radiogroup">
      {branches.map((b) => (
        <Pressable
          key={b.name}
          accessibilityRole="radio"
          accessibilityLabel={b.current ? `${b.name}, ${t("mobile.work.currentBranch")}` : b.name}
          accessibilityState={{ checked: b.name === picked, disabled: b.current }}
          disabled={b.current}
          onPress={() => onPick(b.name)}
          style={({ pressed }) => [styles.branch, b.name === picked && styles.branchPicked, { opacity: b.current ? 0.45 : pressed ? 0.7 : 1 }]}
        >
          <T kind="small" strong={b.name === picked ? "semibold" : "medium"} numberOfLines={1} style={styles.mono}>
            {b.name}
          </T>
          {b.current ? (
            <T kind="label" tone="muted">
              {t("mobile.work.currentBranch")}
            </T>
          ) : null}
        </Pressable>
      ))}
    </View>
  )
}

function ActionRow({ label, hint, disabled = false, onPress }: { label: string; hint: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${hint}`} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.action, { opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }]}>
      <View style={ui.grow}>
        <T kind="lead">{label}</T>
        <T kind="small" tone="muted">
          {hint}
        </T>
      </View>
      <Chevron direction="right" size={12} color={color.muted} />
    </Pressable>
  )
}

function Field({ label, value, onChange, multiline = false, placeholder, mono = false }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string; mono?: boolean }) {
  return (
    <View style={styles.field}>
      <T kind="small" strong="medium" tone="secondary">
        {label}
      </T>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={color.muted}
        autoCapitalize="none"
        autoCorrect={!mono}
        style={[styles.input, multiline && styles.inputTall, mono && styles.mono]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: margin.list, paddingBottom: space.xxl, gap: space.l },
  card: { gap: space.xs, padding: margin.card, borderRadius: radius.card, backgroundColor: color.surface },
  group: { borderRadius: radius.card, backgroundColor: color.surface, overflow: "hidden" },
  action: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: size.row, paddingHorizontal: margin.card, paddingVertical: space.s },
  history: { gap: space.s },
  commit: { gap: space.xs / 2, paddingVertical: space.xs },
  branches: { gap: space.xs },
  branch: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.m, minHeight: size.row, paddingHorizontal: margin.card, borderRadius: radius.control, backgroundColor: color.surface },
  branchPicked: { backgroundColor: color.accentSoft },
  refused: { gap: space.s, padding: margin.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.danger, backgroundColor: color.float },
  form: { gap: space.s },
  field: { gap: space.xs },
  input: { minHeight: size.pill, borderRadius: radius.control, paddingHorizontal: space.m, paddingVertical: space.s, backgroundColor: color.surface, color: color.text, ...type.body },
  inputTall: { minHeight: size.field * 2, textAlignVertical: "top" },
  mono: { fontFamily: MONO }
})
