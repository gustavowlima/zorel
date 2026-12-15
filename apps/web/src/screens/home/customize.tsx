// "Customize Home": which blocks show and in what order, and the person's own one-tap starts. Saved on this computer.
import { t, type MessageKey } from "@zorel/i18n"
import { ChevronDown, ChevronUp, Close, Plus } from "@zorel/icons"
import { Button, Dialog, DialogActions, Field, IconButton, Select, Switch } from "@zorel/ui"
import { useState } from "react"
import { updatePrefs, usePrefs } from "../../shell/prefs"
import { useShell } from "../../shell/store"
import { type Block, move, orderOf } from "./layout"

const LABEL: Record<Block, MessageKey> = {
  needsYou: "home.needsYou",
  working: "home.sum.working",
  brief: "home.today",
  resume: "home.resume",
  start: "home.start.title"
}
const MAX_SHORTCUTS = 6
const NONE = "none"

export function CustomizeHome({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { home } = usePrefs()
  const shell = useShell()
  const [label, setLabel] = useState("")
  const [text, setText] = useState("")
  const order = orderOf(home.order)
  const save = (change: Partial<typeof home>) => updatePrefs((p) => ({ home: { ...p.home, ...change } }))
  const toggle = (id: Block, on: boolean) => save({ hidden: on ? home.hidden.filter((h) => h !== id) : [...home.hidden, id] })
  const add = () => {
    if (!label.trim() || !text.trim()) return
    save({ shortcuts: [...home.shortcuts, { id: crypto.randomUUID(), label: label.trim(), text: text.trim() }] })
    setLabel("")
    setText("")
  }
  return (
    <Dialog title={t("home.customize.title")} isOpen={isOpen} onClose={onClose}>
      <div className="flex flex-col gap-2">
        <h3 className="m-0 text-body-xs font-semibold text-fg-secondary">{t("home.customize.starts")}</h3>
        <div className="flex flex-wrap gap-2">
          <Select label={t("home.project")} value={home.project || NONE} onChange={(id) => save({ project: id === NONE ? "" : id })} options={[{ id: NONE, label: t("home.noProject") }, ...shell.projects.map((p) => ({ id: p.id, label: p.name }))]} />
          <Select label={t("home.customize.agent")} value={home.agent || NONE} onChange={(id) => save({ agent: id === NONE ? "" : id })} options={[{ id: NONE, label: t("home.customize.anyAgent") }, ...shell.agents.map((a) => ({ id: a.id, label: a.name }))]} />
        </div>
      </div>
      <h3 className="m-0 mt-2 text-body-xs font-semibold text-fg-secondary">{t("home.customize.blocks")}</h3>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {order.map((id, i) => (
          <li key={id} className="flex items-center gap-2">
            <Switch isSelected={!home.hidden.includes(id)} onChange={(on) => toggle(id, on)}>{t(LABEL[id])}</Switch>
            <span className="flex-1" />
            <IconButton label={t("home.customize.up")} icon={ChevronUp} iconSize={16} isDisabled={i === 0} onPress={() => save({ order: move(order, id, -1) })} />
            <IconButton label={t("home.customize.down")} icon={ChevronDown} iconSize={16} isDisabled={i === order.length - 1} onPress={() => save({ order: move(order, id, 1) })} />
          </li>
        ))}
      </ul>
      <h3 className="m-0 mt-2 text-body-xs font-semibold text-fg-secondary">{t("home.customize.shortcuts")}</h3>
      {home.shortcuts.length > 0 && <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {home.shortcuts.map((s) => (
          <li key={s.id} className="flex items-center gap-2 text-body-sm">
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <IconButton label={t("home.customize.remove", { name: s.label })} icon={Close} iconSize={16} onPress={() => save({ shortcuts: home.shortcuts.filter((x) => x.id !== s.id) })} />
          </li>
        ))}
      </ul>}
      {home.shortcuts.length < MAX_SHORTCUTS && (
        <div className="flex flex-col gap-2">
          <Field label={t("home.customize.name")} value={label} onChange={setLabel} maxLength={40} />
          <Field label={t("home.customize.prompt")} value={text} onChange={setText} multiline maxLength={2000} />
          <Button size="sm" onPress={add} isDisabled={!label.trim() || !text.trim()}><Plus size={16} aria-hidden /> {t("home.customize.add")}</Button>
        </div>
      )}
      <DialogActions><Button variant="primary" onPress={onClose}>{t("home.customize.done")}</Button></DialogActions>
    </Dialog>
  )
}
