// Settings › Connectors: one connected service. With one account it is one row; with more, the service heads its accounts,
// each with its own state and Manage (access, test, reconnect, name, disconnect). Every account is a connector of its own.
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogForm, Menu, SettingRow } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { about } from "./connector-marketplace"
import { AccountField, CONTROL_LINE, connectorHead, ConnectorState, Mark, modeEntries, TestedView } from "./connector-dialogs"
import { m } from "./connector-messages"
import { type ConnectorScope, ScopePill } from "./connector-scope"
import { accountLabel, type CatalogEntry, mayManageConnector, type Mode, rowState, type Tested } from "./rules/connectors"
import type { McpServer, SignedIn } from "./types"

interface Props {
  entry: CatalogEntry
  accounts: readonly McpServer[]
  sign: Pick<SignedIn, "signedIn" | "refused" | "accounts">
  waiting: string | undefined
  tested: Readonly<Record<string, Tested>>
  scope: ConnectorScope
  onMode: (s: McpServer, mode: Mode) => void
  onTest: (s: McpServer) => void
  /** Signs in again, or takes a new key, for this account. */
  onReconnect: (s: McpServer) => void
  onRename: (s: McpServer) => void
  onDisconnect: (s: McpServer) => void
  /** Stops waiting for the browser's sign-in. */
  onStopWaiting: () => void
  /** Drops an account whose sign-in was never finished. */
  onDrop: (s: McpServer) => void
  onAdd: () => void
}

export function ConnectedService({ entry: c, accounts, scope, ...rest }: Props) {
  const pill = (s: McpServer) => scope.onTeam && <ScopePill s={s} />
  const [only] = accounts
  if (only && accounts.length === 1) {
    const label = accountLabel(c, only)
    return (
      <div data-testid={`conn-${c.id}`}>
        <SettingRow
          className={CONTROL_LINE}
          lead={<Mark name={c.name} id={c.id} />}
          anchor={c.name}
          title={<span className="flex items-center gap-2">{c.name}{label && <span className="text-fg-muted">{label}</span>}{pill(only)}</span>}
          hint={about(c.id)}
          control={<AccountControl entry={c} account={only} testId={c.id} scope={scope} adds {...rest} />}
        />
        {rest.tested[only.id] && <TestedView result={rest.tested[only.id]!} readOnly={only.mode === "read"} />}
      </div>
    )
  }
  return (
    <div data-testid={`conn-${c.id}`}>
      <SettingRow
        lead={<Mark name={c.name} id={c.id} />}
        anchor={c.name}
        title={c.name}
        hint={m("accountCount", { n: accounts.length })}
        control={<Button size="sm" onPress={rest.onAdd} data-testid={`conn-account-add-${c.id}`}><Plus size={16} aria-hidden />{m("addAccount")}</Button>}
      />
      {/* In line with the service's name: its mark (36px) and the gap after it. */}
      <ul className="m-0 list-none p-0 pl-12 phone:pl-0" aria-label={m("accountsOf", { name: c.name })}>
        {accounts.map((s) => (
          <li key={s.id} className="border-t border-border" data-testid={`conn-account-${s.id}`}>
            <SettingRow title={<span className="flex items-center gap-2">{accountLabel(c, s) ?? m("mainAccount")}{pill(s)}</span>} control={<AccountControl entry={c} account={s} testId={s.id} scope={scope} {...rest} />} />
            {rest.tested[s.id] && <TestedView result={rest.tested[s.id]!} readOnly={s.mode === "read"} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** An account's state and what can be done with it. `adds`: its menu is also where a second account comes from. */
function AccountControl({ entry: c, account: s, testId, scope, adds, sign, waiting, onMode, onTest, onReconnect, onRename, onDisconnect, onStopWaiting, onDrop, onAdd }: Omit<Props, "accounts" | "tested"> & { account: McpServer; testId: string; adds?: boolean }) {
  const state = rowState(s, sign, waiting)
  const attention = state === "attention" || state === "notSignedIn"
  // Another person's call (the team's connector, for a member): they may test and sign in, not change or remove it.
  const manage = !scope.me || mayManageConnector(s, scope.me)
  const hasAccount = c.auth !== "none"
  const entries = [
    ...(manage ? [...modeEntries(s.mode), { type: "separator" as const }] : []),
    { id: "test", label: t("connectors.test") },
    ...(hasAccount ? [{ id: "reconnect", label: t("connectors.reconnect") }] : []),
    ...(hasAccount && manage ? [{ id: "rename", label: m("renameAccount") }] : []),
    ...(hasAccount && adds ? [{ id: "add", label: m("addAnother") }] : []),
    ...(manage ? [{ id: "disconnect", label: t("connectors.disconnect"), danger: true }] : [])
  ]
  const act: Record<string, () => void> = { test: () => onTest(s), reconnect: () => onReconnect(s), rename: () => onRename(s), add: onAdd, disconnect: () => onDisconnect(s) }
  return (
    <>
      <ConnectorState state={state} account={sign.accounts[s.id]} mode={s.mode} />
      {(state === "waiting" || (attention && manage)) && (
        <Button variant="ghost" size="sm" data-testid={`conn-cancel-${testId}`} onPress={() => (state === "waiting" ? onStopWaiting() : onDrop(s))}>
          {t("common.cancel")}
        </Button>
      )}
      {attention ? (
        <Button variant="primary" size="sm" data-testid={`conn-finish-${testId}`} onPress={() => onReconnect(s)}>
          {t("connectors.attention")}
        </Button>
      ) : state === "connected" ? (
        <Menu
          trigger={<Button size="sm" data-testid={`conn-gear-${testId}`}>{t("connectors.manage")}</Button>}
          items={entries}
          onAction={(id) => (id.startsWith("mode:") ? onMode(s, id.slice(5) as Mode) : act[id]?.())}
        />
      ) : null}
    </>
  )
}

/** Names an account, so the person and the agents tell it from the others. */
export function RenameDialog({ entry, current, taken, onClose, onSave }: { entry: CatalogEntry; current: string; taken: (account: string) => boolean; onClose: () => void; onSave: (account: string) => void }) {
  const [account, setAccount] = useState(current)
  const used = taken(account)
  const ready = account.trim() !== "" && !used
  return (
    <Dialog title={m("renameTitle", { name: entry.name })} header={connectorHead(entry.name, entry.id, m("accountWhy"))} isOpen onClose={onClose}>
      <DialogForm onSubmit={(e) => (e.preventDefault(), ready && onSave(account.trim()))}>
        <AccountField value={account} onChange={setAccount} used={used} />
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready} data-testid="account-rename">{t("common.save")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
