// Where you work (GPUI screens/workspaces.rs and the sidebar foot's picker). In the Tauri app a place is an engine.
// TODO(multi-engine, phase 3): the Rust shell starts one engine per workspace and knows the team servers; until it
// exposes them (list, switch, create from a copy, edit, remove, forget a server, reachability) the sidebar passes
// `LOCAL_PLACES`, the one place it is bound to, and "New workspace" collects its fields but has nothing to create it
// with. Pass a real `Places` (places and callbacks) to wire it; the UI below needs no change.
import { t, type MessageKey } from "@zorel/i18n"
import { Button, CheckList, ColorPick, Dialog, Field, Menu, Note, Segmented, cx } from "@zorel/ui"
import { ChevronUp, Server } from "@zorel/icons"
import { useState } from "react"
import { DialogForm } from "./dialog-form"
import { hueColor } from "@zorel/ui"

interface WorkspaceItem {
  id: string
  name: string
  kind: "workspace" | "server"
  /** A hue key or `#rrggbb`. */
  color?: string
  /** A server: whether it answers; `lastSeen` is when it last did (ms). */
  online?: boolean
}

interface NewWorkspace {
  name: string
  color: string
  /** The workspace to copy from; null: from scratch. */
  copyFrom: string | null
  /** Which kinds of things to copy (the engine's bundle items). */
  items: string[]
}

export interface Places {
  places: readonly WorkspaceItem[]
  current: string
  switchTo: (id: string) => void
  /** undefined: this build cannot create a workspace yet. */
  create?: (workspace: NewWorkspace) => Promise<void>
  connectServer?: () => void
}

export const LOCAL_PLACES: Places = { places: [{ id: "local", name: "", kind: "workspace", color: "lavender" }], current: "local", switchTo: () => {} }

const ITEMS = ["agents", "skills", "connectors", "about", "settings", "routines"] as const
const ITEMS_DEFAULT_OFF = new Set(["routines"])
const ITEM_KEYS = { agents: "agents", skills: "skills", connectors: "connectors", about: "about", settings: "settings", routines: "routines" } as const

/** The engine's `items` query: the kinds ticked. */
export const itemsQuery = (picked: readonly string[]) => ITEMS.filter((i) => picked.includes(i)).join(",")

const nameOf = (w: WorkspaceItem) => w.name || t("workspaces.firstName")

/** The note after a place's name in the switcher (at most one: the first that holds). */
const placeNotes = (p: Places["places"][number], current: string): MessageKey[] => {
  const notes: [boolean, MessageKey][] = [
    [p.id === current, "servers.here"],
    [p.kind === "workspace", "workspaces.onThisComputer"],
    [p.online === false, "servers.offline"]
  ]
  return notes.filter(([holds]) => holds).slice(0, 1).map(([, key]) => key)
}

/** The foot's place switcher: a 36px pill on the faint fill with a hairline ring; folded, a square holding the swatch. */
const PLACE_BUTTON = cx(
  "mr-auto min-w-0 justify-start gap-2 bg-hover px-3 font-medium text-fg inset-ring-1 inset-ring-select-line [&>svg]:text-fg-muted",
  "group-data-[folded]/side:mr-0 group-data-[folded]/side:w-(--control-h-sm) group-data-[folded]/side:justify-center group-data-[folded]/side:p-0"
)

export function PlaceSwitcher({ onNew, folded, places: { places, current, switchTo, connectServer } }: { onNew: () => void; folded: boolean; places: Places }) {
  const here = places.find((p) => p.id === current) ?? places[0]!
  const items = [
    ...places.map((p) => ({
      id: p.id,
      label: [nameOf(p), ...placeNotes(p, current).map((key) => t(key))].join(" · "),
      checked: p.id === current
    })),
    { type: "separator" as const },
    { id: "new", label: t("workspaces.new") },
    ...(connectServer ? [{ id: "connect", label: t("workspaces.connect") }] : [])
  ]
  return (
    <Menu
      trigger={
        <Button variant="ghost" size="sm" className={PLACE_BUTTON} aria-label={t("servers.pick")}>
          <span className="inline-flex size-4 flex-none items-center justify-center rounded-full text-label font-semibold text-eye" style={{ background: hueColor(here.color) }} aria-hidden>{nameOf(here).slice(0, 1).toUpperCase()}</span>
          {!folded && <span className="truncate">{nameOf(here)}</span>}
          {!folded && (here.kind === "server" ? <Server size={16} aria-hidden /> : <ChevronUp size={16} aria-hidden />)}
        </Button>
      }
      items={items}
      onAction={(id) => (id === "new" ? onNew() : id === "connect" ? connectServer?.() : switchTo(id))}
    />
  )
}

export function NewWorkspaceDialog({ onClose, places: { places, current, create } }: { onClose: () => void; places: Places }) {
  const [name, setName] = useState("")
  const [color, setColor] = useState("lavender")
  const [copy, setCopy] = useState(true)
  const [source, setSource] = useState(current)
  const [picked, setPicked] = useState<string[]>(ITEMS.filter((i) => !ITEMS_DEFAULT_OFF.has(i)))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const submit = () => {
    if (name.trim() === "") return setProblem(t("workspaces.noName"))
    if (!create) return setProblem(t("workspaces.startFailed", { reason: "not available in this build yet" }))
    setBusy(true)
    setProblem(undefined)
    create({ name: name.trim(), color, copyFrom: copy ? source : null, items: picked }).then(onClose, (e: Error) => {
      setBusy(false)
      setProblem(t("workspaces.startFailed", { reason: e.message }))
    })
  }
  return (
    <Dialog title={t("workspaces.newTitle")} isOpen onClose={busy ? () => {} : onClose} size="lg">
      <DialogForm onSubmit={(e) => (e.preventDefault(), submit())}>
        <Field label={t("workspaces.name")} placeholder={t("workspaces.namePlaceholder")} value={name} onChange={setName} autoFocus />
        <DialogForm.Group>
          <span className="zr-field-label">{t("workspaces.color")}</span>
          <ColorPick
            value={color}
            onChange={setColor}
            labels={{
              group: t("workspaces.color"),
              hues: Object.fromEntries(["lavender", "aqua", "rose", "lime", "orchid", "coral", "sky", "iris", "gold", "sage", "sand", "slate"].map((k) => [k, k])) as never,
              custom: "#",
              customNamed: (hex) => hex,
              hue: "Hue",
              hex: "#rrggbb",
              hexInvalid: "#rrggbb",
              fitted: (hex) => hex,
              use: t("common.add")
            }}
          />
        </DialogForm.Group>
        <DialogForm.Group>
          <span className="zr-field-label">{t("workspaces.start")}</span>
          <Segmented
            label={t("workspaces.start")}
            value={copy ? "copy" : "scratch"}
            onChange={(id) => setCopy(id === "copy")}
            options={[
              { id: "scratch", label: t("workspaces.fromScratch") },
              { id: "copy", label: t("workspaces.copyFromOther") }
            ]}
          />
        </DialogForm.Group>
        {copy && (
          <>
            <DialogForm.Group>
              <span className="zr-field-label">{t("workspaces.copyFrom")}</span>
              <Segmented label={t("workspaces.copyFrom")} value={source} onChange={setSource} options={places.filter((p) => p.kind === "workspace").map((p) => ({ id: p.id, label: nameOf(p) }))} />
            </DialogForm.Group>
            <CheckList
              label={t("workspaces.start")}
              options={ITEMS.map((i) => ({ id: i, name: `${t(`workspaces.items.${ITEM_KEYS[i]}`)} · ${t(`workspaces.items.${ITEM_KEYS[i]}Hint`)}` }))}
              value={picked}
              onChange={setPicked}
            />
            <p className="zr-field-hint">{t("workspaces.items.projects")}: {t("workspaces.items.projectsHint")}</p>
          </>
        )}
        {problem && <Note tone="danger">{problem}</Note>}
        <div className="zr-dialog-actions">
          <Button variant="ghost" isDisabled={busy} onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={busy}>{busy ? t("workspaces.starting") : t("workspaces.create")}</Button>
        </div>
      </DialogForm>
    </Dialog>
  )
}
