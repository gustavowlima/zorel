// Work › Git (design spec M4–M6 §1.2.3, frame 07): commit, branch and pull request keep their names here, as on the
// desktop. The state card: the branch and its base, what's not committed, what's not sent, the open pull request; under
// it the solid "Commit N files" and "Push N commits", then pull request and branch. Each action is "decide": its sheet with the preview (the files, or the commits), then the phone's lock.
// The agent drafts the commit message or the pull request ("Write it for me" is free). History lists the latest commits.
// When git refuses over a conflict, resolving by hand stays on the computer (Tech Lead, 15/11): "Ask {agent} to
// resolve" sends it to the conversation.
import { type Chat, type GitStatus, skillHandle } from "@zorel/contracts"
import { formatAge, t } from "@zorel/i18n"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { Platform, ScrollView, StyleSheet, TextInput, View } from "react-native"
import { ConfirmAct } from "./confirm.tsx"
import { ArrowUp } from "./icons.tsx"
import { useLink } from "./link.tsx"
import { LinkSheet } from "./markdown.tsx"
import { gitBranch, gitCommit, gitDraft, gitPr, gitPush, gitStatus } from "./server.ts"
import type { Confirmation } from "./signed.ts"
import { color, margin, radius, size, space, type } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Empty, Notice, SkeletonRows } from "./ui-feedback.tsx"
import { Card, Row, Section } from "./ui-lists.tsx"
import { styles as ui } from "./ui-styles.ts"
import { MONO, T } from "./ui-text.tsx"
import { membersOf } from "./view.ts"
import { FileList } from "./work-changes.tsx"
import { BranchGlyph, FileGlyph, PrGlyph, Tile, TILE } from "./work-glyphs.tsx"
import { askAgent, baseName, isConflict } from "./work.ts"

type Action = "commit" | "push" | "pr" | "branch"

// Where a card's dividers start: after the 28 tile and the row's gap (frame 07).
const INSET = margin.card + TILE + space.m
// A pull request's state as GitHub names it, in words; anything else shows as is.
const PR_STATE: Readonly<Record<string, () => string>> = {
  OPEN: () => t("mobile.work.prState.open"),
  MERGED: () => t("mobile.work.prState.merged"),
  CLOSED: () => t("mobile.work.prState.closed")
}
const prState = (state: string) => PR_STATE[state.toUpperCase()]?.() ?? state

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
  // The action, signed (ConfirmAct runs it after the lock); git's refusal shows apart, with the agent's help for conflicts.
  const run = async (c: Confirmation) => {
    if (!device || !action) return
    try {
      if (action === "commit") await gitCommit(device, chat.id, message.trim(), c)
      else if (action === "push") await gitPush(device, chat.id, c)
      else if (action === "pr") setPrUrl((await gitPr(device, chat.id, title.trim(), body, c)).url)
      else await gitBranch(device, chat.id, branch.trim(), c)
      setDone(t(`mobile.work.gitDone.${action}`))
      if (action === "commit") setMessage("")
      if (action === "branch") setBranch("")
      load()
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
  const sheet: { title: string; consequence: string; verb: string; preview: ReactNode; ready: boolean } | undefined =
    action === "commit"
      ? {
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
        }
      : action === "push"
        ? {
            title: t("mobile.work.pushTitle", { count: unpushed.length, remote }),
            consequence: t("mobile.work.pushBody", { remote }),
            verb: t("mobile.work.pushVerb"),
            ready: true,
            preview: <FileList paths={unpushed.map((c) => `${c.subject} · ${formatAge(c.at)}`)} />
          }
        : action === "pr"
          ? {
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
            }
          : action === "branch"
            ? {
                title: t("mobile.work.branchTitle"),
                consequence: t("mobile.work.branchBody"),
                verb: t("mobile.work.branchVerb"),
                ready: /^[\w./-]+$/.test(branch.trim()),
                preview: <Field label={t("mobile.work.branchName")} value={branch} onChange={setBranch} placeholder="feat/…" mono />
              }
            : undefined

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
          {isConflict(refused) && lead ? (
            <Button
              compact
              label={t("mobile.work.askResolve", { name: lead.name })}
              onPress={() => {
                onAsk(askAgent(skillHandle(lead.name), t("mobile.work.askResolveGit", { message: refused })))
                setRefused(undefined)
              }}
            />
          ) : null}
        </View>
      ) : null}
      <Card divided inset={INSET}>
        <View style={ui.row} accessible accessibilityLabel={[status.branch ?? t("mobile.work.noBranch"), status.base ? t("mobile.work.fromBase", { base: status.base }) : ""].filter(Boolean).join(", ")}>
          <Tile>
            <BranchGlyph />
          </Tile>
          <View style={ui.grow}>
            <T kind="row" strong="medium" numberOfLines={1} style={styles.mono}>
              {status.branch ?? t("mobile.work.noBranch")}
            </T>
            {status.base && status.base !== status.branch ? (
              <T kind="small" tone="muted" numberOfLines={1}>
                {t("mobile.work.fromBase", { base: status.base })}
              </T>
            ) : null}
          </View>
        </View>
        <Row
          title={status.files.length ? t("mobile.work.notCommitted") : t("mobile.work.clean")}
          sub={status.files.length ? status.files.map((f) => baseName(f.path)).join(", ") : undefined}
          lead={
            <Tile>
              <FileGlyph />
            </Tile>
          }
          trailing={status.files.length ? <T kind="small" tone="warning">{t("mobile.work.filesCount", { count: status.files.length })}</T> : null}
        />
        {unpushed.length ? (
          <Row
            title={t("mobile.work.notSent")}
            sub={t("mobile.work.toRemote", { remote })}
            lead={
              <Tile>
                <ArrowUp size={15} color={color.secondary} />
              </Tile>
            }
            trailing={<T kind="small" tone="muted">{t("mobile.work.commitsCount", { count: unpushed.length })}</T>}
          />
        ) : null}
        {status.pr ? (
          <Row
            title={t("mobile.work.prNumber", { number: status.pr.number })}
            sub={status.pr.title}
            label={t("mobile.work.openPr", { number: status.pr.number, title: status.pr.title })}
            onPress={() => setPrUrl(status.pr?.url)}
            lead={
              <Tile tint={color.successSoft}>
                <PrGlyph color={color.success} />
              </Tile>
            }
            trailing={<T kind="small" tone="success">{prState(status.pr.state)}</T>}
          />
        ) : null}
      </Card>
      <View style={styles.actions}>
        {status.files.length ? <Button label={t("mobile.work.commitFiles", { count: status.files.length })} hint={t("mobile.work.commitHint")} onPress={() => open("commit")} /> : null}
        {status.remote && unpushed.length ? <Button variant="secondary" label={t("mobile.work.pushCommits", { count: unpushed.length })} hint={t("mobile.work.pushHint")} onPress={() => open("push")} /> : null}
        {status.gh && !status.pr ? <Button variant="secondary" label={t("mobile.work.pr")} hint={t("mobile.work.prHint")} onPress={() => open("pr")} /> : null}
        <Button variant="ghost" label={t("mobile.work.branch")} hint={t("mobile.work.branchHint")} onPress={() => open("branch")} />
        {status.files.length ? (
          <T kind="small" tone="muted" style={ui.center}>
            {t(Platform.OS === "ios" ? "mobile.work.commitNoteIos" : "mobile.work.commitNote")}
          </T>
        ) : null}
      </View>
      {status.commits.length ? (
        <>
          <Section title={t("mobile.work.history")} />
          <Card divided inset={INSET}>
            {status.commits.map((c) => (
              <View key={c.sha} style={ui.row} accessible accessibilityLabel={[c.subject, formatAge(c.at), c.pushed ? "" : t("mobile.work.notPushed")].filter(Boolean).join(", ")}>
                <T kind="small" tone="dim" style={[styles.mono, styles.hash]}>
                  {c.sha.slice(0, 7)}
                </T>
                <View style={ui.grow}>
                  <T kind="body" numberOfLines={2}>
                    {c.subject}
                  </T>
                  <T kind="small" tone="muted">
                    {[formatAge(c.at), c.pushed ? undefined : t("mobile.work.notPushed")].filter(Boolean).join(" · ")}
                  </T>
                </View>
              </View>
            ))}
          </Card>
        </>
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
      <LinkSheet href={prUrl} onClose={() => setPrUrl(undefined)} />
    </ScrollView>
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
  page: { paddingHorizontal: margin.list, paddingBottom: space.xxl, gap: space.m },
  actions: { gap: space.s },
  hash: { minWidth: TILE },
  refused: { gap: space.s, padding: margin.card, borderRadius: radius.card, borderWidth: 1, borderColor: color.danger, backgroundColor: color.float },
  form: { gap: space.s },
  field: { gap: space.xs },
  input: { minHeight: size.pill, borderRadius: radius.control, paddingHorizontal: space.m, paddingVertical: space.s, backgroundColor: color.surface, color: color.text, ...type.body },
  inputTall: { minHeight: size.field * 2, textAlignVertical: "top" },
  mono: { fontFamily: MONO }
})
