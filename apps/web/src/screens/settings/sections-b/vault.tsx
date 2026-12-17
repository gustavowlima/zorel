// Settings › Vault (spec 048): the person's saved logins. The list, then a login's page: its site and username, which
// agents may sign in with it (each switch saves at once, so taking one off is immediate), its last uses, Delete.
import { formatAge, t } from "@zorel/i18n"
import { Button, EmptyState, Note, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { ChevronRight, Plus } from "@zorel/icons"
import { useState } from "react"
import { Loaded } from "../../../components/loaded"
import { LogoTile } from "../../../components/logo-tile"
import { LoginDialog, type VaultItem } from "../../../components/vault/login-dialog"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { isTeammate } from "../../agents/rules"
import type { Agent } from "./types"
import { AgentSwitches, UsedByBadge } from "./used-by"
import { Actions, BackButton, Column, ErrorLine, Lede, Muted, RowHint, RowText, RowTitle, useConfirm } from "./ui"

const host = (item: VaultItem) => URL.parse(item.origin)?.host ?? item.origin
const Mark = ({ item }: { item: VaultItem }) => <LogoTile kind="connectors" name={item.name} className="inline-flex size-9 flex-none items-center justify-center rounded-item bg-control font-semibold text-fg-secondary" />

export default function Vault() {
  const items = useResource(engine.vault.list)
  const agents = useResource(engine.agents.list, ["agents"])
  const status = useResource(engine.vault.block, ["agents"])
  const block = status.state.kind === "ready" ? status.state.data : null
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const team: Agent[] = agents.state.kind === "ready" ? [...agents.state.data] : []
  const add = (
    <Button variant="primary" size="sm" isDisabled={!!block} onPress={() => setAdding(true)}>
      <Plus size={16} aria-hidden />
      {t("vault.add")}
    </Button>
  )
  return (
    <Column>
      {block && <Note tone="warning">{t(`vault.block.${block.why}`, { names: block.agentIds.map((id) => team.find((a) => a.id === id)?.name ?? t("vault.someone")).join(", ") })}</Note>}
      <Loaded resource={items.state} reload={items.reload}>
        {(all) => {
          const open = all.find((i) => i.id === openId)
          if (open) return <Login key={open.id} item={open} team={team} onBack={() => setOpenId(null)} onChanged={items.reload} />
          if (all.length === 0) return <EmptyState scene="settings" title={t("vault.emptyTitle")} hint={t("vault.emptyHint")} action={add} />
          return (
            <>
              <Actions className="justify-between">
                <Lede>{t("vault.intro")}</Lede>
                {add}
              </Actions>
              <SettingsGroup>
                {all.map((item) => (
                  <button key={item.id} type="button" className="flex w-full cursor-default items-center gap-3 border-0 bg-transparent py-2.5 text-left text-inherit [font:inherit] hover:bg-hover" onClick={() => setOpenId(item.id)}>
                    <Mark item={item} />
                    <RowText>
                      <RowTitle>{item.name}</RowTitle>
                      {item.hasPassword ? <RowHint>{[host(item), item.username].filter(Boolean).join(" · ")}</RowHint> : <RowHint className="text-warning">{t("vault.missing")}</RowHint>}
                    </RowText>
                    {item.agentIds.length > 0 ? <UsedByBadge ids={item.agentIds} team={team} /> : <Muted>{t("vault.noAgents")}</Muted>}
                    <ChevronRight size={16} aria-hidden />
                  </button>
                ))}
              </SettingsGroup>
            </>
          )
        }}
      </Loaded>
      {/* A new login opens: the next thing is choosing its agents. */}
      {adding && <LoginDialog onClose={() => setAdding(false)} onSaved={(item) => (items.reload(), setOpenId(item.id))} />}
    </Column>
  )
}

function Login({ item, team, onBack, onChanged }: { item: VaultItem; team: Agent[]; onBack: () => void; onChanged: () => void }) {
  const uses = useResource(() => engine.vault.uses(item.id))
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | undefined>()
  // What the switches show until the list is read again.
  const [agentIds, setAgentIds] = useState<readonly string[]>(item.agentIds)
  const [unattended, setUnattended] = useState(item.unattended)
  // The agent just taken off: its browser may still be signed in.
  const [left, setLeft] = useState<{ id: string; state: "asks" | "busy" | "out" } | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const nameOf = (id: string | null) => team.find((a) => a.id === id)?.name ?? t("vault.someone")

  const change = (patch: { agentIds?: readonly string[]; unattended?: boolean }, undo: () => void) => {
    setError(undefined)
    engine.vault.change(item.id, patch).then(onChanged, () => {
      undo()
      setError(t("vault.saveFailed"))
    })
  }
  const toggle = (id: string, on: boolean) => {
    const before = agentIds
    const next = on ? [...before, id] : before.filter((x) => x !== id)
    setAgentIds(next)
    setLeft(on ? null : { id, state: "asks" })
    change({ agentIds: next }, () => (setAgentIds(before), setLeft(null)))
  }
  const signOut = (id: string) => {
    setError(undefined)
    setLeft({ id, state: "busy" })
    engine.vault.signOut(item.id, id).then(
      () => setLeft({ id, state: "out" }),
      () => (setLeft({ id, state: "asks" }), setError(t("vault.signOutFailed")))
    )
  }
  const remove = () =>
    confirm({
      title: t("vault.deleteTitle", { name: item.name }),
      body: t("vault.deleteText"),
      action: t("common.delete"),
      onConfirm: () => void engine.vault.remove(item.id).then(() => (onBack(), onChanged()), () => setError(t("vault.saveFailed")))
    })

  return (
    <>
      <SettingsGroup>
        <SettingRow
          lead={<><BackButton label={t("vault.title")} onPress={onBack} /><Mark item={item} /></>}
          title={item.name}
          hint={[item.origin, item.username].filter(Boolean).join(" · ")}
          control={
            <>
              <Button variant="ghost" size="sm" onPress={remove}>{t("common.delete")}</Button>
              <Button size="sm" onPress={() => setEditing(true)}>{t("common.edit")}</Button>
            </>
          }
        />
        {!item.hasPassword && <Note tone="warning">{t("vault.missing")}</Note>}
      </SettingsGroup>
      <SettingsGroup title={t("vault.agents")}>
        <Note tone="warning">{t("vault.agentsHint")}</Note>
        <AgentSwitches
          rows={team.flatMap((agent, position) => (isTeammate(agent) ? [{ id: agent.id, agent, position }] : []))}
          ids={agentIds}
          onToggle={toggle}
          note={(agent, on) => (on && agent.access === "full" ? t("vault.fullAccess") : undefined)}
        />
        {left && (
          <SettingRow
            title={left.state === "out" ? t("vault.signedOut") : t("vault.signOutHint", { name: nameOf(left.id), host: host(item) })}
            control={left.state !== "out" && <Button size="sm" isDisabled={left.state === "busy"} onPress={() => signOut(left.id)}>{t("vault.signOut")}</Button>}
          />
        )}
      </SettingsGroup>
      <SettingsGroup>
        <SettingRow
          title={t("vault.unattended")}
          hint={t("vault.unattendedHint")}
          control={<Switch isSelected={unattended} onChange={(on) => (setUnattended(on), change({ unattended: on }, () => setUnattended(!on)))} aria-label={t("vault.unattended")}>{""}</Switch>}
        />
      </SettingsGroup>
      {error && <ErrorLine>{error}</ErrorLine>}
      <SettingsGroup title={t("vault.uses")}>
        <Loaded resource={uses.state} reload={uses.reload}>
          {(list) =>
            list.length === 0 ? (
              <Note>{t("vault.noUses")}</Note>
            ) : (
              list.map((u) => <SettingRow key={`${u.at}-${u.agentId}`} title={t(u.ok ? "vault.used" : "vault.refused", { name: nameOf(u.agentId) })} hint={u.ok ? undefined : u.reason} control={<Muted>{formatAge(u.at)}</Muted>} />)
            )
          }
        </Loaded>
      </SettingsGroup>
      {editing && <LoginDialog item={item} onClose={() => setEditing(false)} onSaved={onChanged} />}
      {confirmDialog}
    </>
  )
}
