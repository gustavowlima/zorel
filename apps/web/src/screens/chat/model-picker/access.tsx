// The access picker: what an agent (or, where a chat has one, every agent of it) may do without asking. `null` is "each
// agent's own". Built on the shared Select; the texts are the catalog's `access.*`.
import { t } from "@zorel/i18n"
import { Select } from "@zorel/ui"
import { defineMessages } from "../../../state/messages"

const m = defineMessages({ en: { own: "Each agent's own" }, "pt-BR": { own: "O de cada agente" } })

export type Access = "workspace" | "ask" | "full"
const OWN = "own"

export function AccessPicker({ value, onChange, allowOwn = false }: { value: Access | null; onChange: (access: Access | null) => void; allowOwn?: boolean }) {
  const options = [
    ...(allowOwn ? [{ id: OWN, label: m("own") }] : []),
    { id: "workspace", label: t("access.workspace") },
    { id: "ask", label: t("access.ask") },
    { id: "full", label: t("access.full") }
  ]
  return <Select label={t("access.title")} options={options} value={value ?? (allowOwn ? OWN : "workspace")} onChange={(id) => onChange(id === OWN ? null : (id as Access))} />
}
