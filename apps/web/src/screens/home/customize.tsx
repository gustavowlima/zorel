// "Customize Home": which blocks show and in what order, and where a new chat starts. Saved on this computer.
import { t, type MessageKey } from "@zorel/i18n"
import { Button, Dialog, DialogActions, Select, SortableList, Switch } from "@zorel/ui"
import { updatePrefs, usePrefs } from "../../shell/prefs"
import { useShell } from "../../shell/store"
import { type Block, orderOf } from "./layout"

const LABEL: Record<Block, MessageKey> = {
  tasks: "home.tasks.title",
  artifacts: "home.artifacts.title",
  needsYou: "home.needsYou",
  working: "home.sum.working",
  brief: "home.today",
  resume: "home.resume",
  start: "home.start.title"
}
const NONE = "none"

export function CustomizeHome({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { home } = usePrefs()
  const shell = useShell()
  const order = orderOf(home.order)
  const save = (change: Partial<typeof home>) => updatePrefs((p) => ({ home: { ...p.home, ...change } }))
  const toggle = (id: Block, on: boolean) => save({ hidden: on ? home.hidden.filter((h) => h !== id) : [...home.hidden, id] })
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
      <SortableList
        label={t("home.customize.blocks")}
        items={order}
        getKey={(id) => id}
        gripLabel={(id) => t("home.customize.move", { name: t(LABEL[id]) })}
        onReorder={(keys) => save({ order: keys })}
      >
        {(id) => <Switch isSelected={!home.hidden.includes(id)} onChange={(on) => toggle(id, on)}>{t(LABEL[id])}</Switch>}
      </SortableList>
      <DialogActions><Button variant="primary" onPress={onClose}>{t("home.customize.done")}</Button></DialogActions>
    </Dialog>
  )
}
