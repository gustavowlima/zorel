// The connectors store, a dialog opened by "Add connectors": the catalog (components/catalog.tsx) by category, with a search over
// names and descriptions and a filter by what is connected; and, from a card, the connector's own page (what it does, three
// prompts to try, how it connects, who makes it), built from the settings parts of @zorel/ui.
import { locale, t } from "@zorel/i18n"
import { BackButton, Button, Dialog, DialogHeader, EmptyState, IconButton, Pill, SearchField, Segmented, SettingRow, SettingsGroup, cx } from "@zorel/ui"
import { Chart, Check, Code, CommentIcon, Copy, ExternalLink, Grid2x2, Link, ListCheck, Pencil, Plus, Warning, type ZIcon } from "@zorel/icons"
import { type ReactNode, useState } from "react"
import { CATALOG_DIALOG, CATALOG_X, Catalog, CatalogCard, CatalogGroup } from "../../../components/catalog"
import { m } from "./connector-messages"
import { Mark } from "./connector-dialogs"
import { INFO } from "./rules/connector-info"
import { byCategory, CATEGORIES, CATEGORY, GOOGLE_ID, marketplaceList, OWN, TELEGRAM, WHATSAPP, type CatalogEntry, type Category } from "./rules/connectors"
import { shell } from "./shell"

const OWN_ABOUT: Record<string, () => string> = { [GOOGLE_ID]: () => m("googleAbout"), [WHATSAPP.id]: () => m("whatsappAbout"), [TELEGRAM.id]: () => m("telegramAbout") }
export const about = (id: string) => OWN_ABOUT[id]?.() ?? t(`connectors.about.${id}` as never)
const ICON: Record<Category, ZIcon> = { talk: CommentIcon, dev: Code, work: ListCheck, design: Pencil, business: Chart }
const categoryOf = (c: CatalogEntry): Category => CATEGORY[c.id] ?? "work"

const isLocal = (c: CatalogEntry) => c.command !== "" || c.url.startsWith("http://127.0.0.1")
/** How a connector gets in, as one short phrase on its row. */
const accessOf = (c: CatalogEntry) => (c.id === WHATSAPP.id ? m("scanCode") : isLocal(c) ? m("local") : c.auth === "token" ? m("key") : c.auth === "none" ? m("open") : m("signIn"))
/** The same, said in full on its page. */
const connectionOf = (c: CatalogEntry) => (c.id === WHATSAPP.id ? m("viaPhone") : c.command !== "" ? m("viaLocal") : c.url.startsWith("http://127.0.0.1") ? m("viaApp", { name: c.name }) : c.auth === "token" ? m("viaKey", { name: c.name }) : c.auth === "none" ? m("viaNothing") : m("viaAccount", { name: c.name }))

/** The address that opens this connector's page (the settings page reads `app`). */
export const linkTo = (id: string) => `${window.location.origin}/#/settings/connectors?app=${encodeURIComponent(id)}`

/** Copies a text and says so for a moment: the one place that does, for a prompt or a link. */
function useCopied(text: string) {
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }, (e: unknown) => console.error("copy:", e))
  return { copied, copy }
}

/** Whether it takes one more account once connected: one that needs no sign-in has none to tell apart, and Zorel's own are kept on the page behind. */
const takesMore = (c: CatalogEntry) => c.auth !== "none" && !OWN.has(c.id)
/** Where a service of the store stands: untouched, connected, or its sign-in was never finished. */
type Standing = "none" | "connected" | "unfinished"
const STANDING: Record<Standing, (c: CatalogEntry) => ReactNode> = {
  none: accessOf,
  connected: () => <span className="inline-flex items-center gap-1 text-success"><Check size={14} aria-hidden />{m("connected")}</span>,
  unfinished: () => <span className="inline-flex items-center gap-1 text-warning"><Warning size={14} aria-hidden />{t("connectors.notSignedIn")}</span>
}

function ConnectorCard({ c, standing, onOpen, onConnect }: { c: CatalogEntry; standing: Standing; onOpen: (c: CatalogEntry) => void; onConnect: (c: CatalogEntry) => void }) {
  return (
    <CatalogCard
      anchor={c.name}
      lead={<Mark name={c.name} id={c.id} />}
      title={c.name}
      sub={STANDING[standing](c)}
      line={about(c.id)}
      onOpen={() => onOpen(c)}
      button={{ "data-testid": `conn-open-${c.id}` }}
      action={standing === "none"
        ? <Button variant="secondary" size="sm" aria-label={m("connectName", { name: c.name })} onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`}>{t("connectors.connect")}</Button>
        : standing === "connected" && takesMore(c) && <IconButton icon={Plus} label={m("addAccountName", { name: c.name })} onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`} />}
    />
  )
}

type State = "all" | "connected" | "available"

function Store({ entries, connected, standingOf, onOpen, onConnect }: { entries: readonly CatalogEntry[]; connected: ReadonlySet<string>; standingOf: (id: string) => Standing; onOpen: (c: CatalogEntry) => void; onConnect: (c: CatalogEntry) => void }) {
  const [query, setQuery] = useState("")
  const [tab, setTab] = useState<Category | "all">("all")
  const [state, setState] = useState<State>("all")
  const found = marketplaceList(entries, query, "all", about).filter((c) => state === "all" || connected.has(c.id) === (state === "connected"))
  const matching = tab === "all" ? found : found.filter((c) => categoryOf(c) === tab)
  const searching = query.trim() !== ""
  return (
    <Catalog
      label={m("categories")}
      value={tab}
      onChange={(id) => setTab(id as Category | "all")}
      categories={[
        { id: "all", label: m("all"), count: found.length, icon: Grid2x2 },
        ...CATEGORIES.map((id) => ({ id, label: m(id), count: found.filter((c) => categoryOf(c) === id).length, icon: ICON[id] }))
      ]}
      bar={
        <>
          <SearchField autoFocus label={m("search")} value={query} onChange={setQuery} className="min-w-0 flex-1 phone:basis-full" />
          {/* With nothing connected, every choice shows the same. */}
          {connected.size > 0 && <Segmented label={m("show")} value={state} onChange={(id) => setState(id as State)} options={[{ id: "all", label: m("all") }, { id: "connected", label: t("connectors.groupConnected") }, { id: "available", label: m("available") }]} className="phone:w-full phone:[&>*]:flex-1 phone:[&>*]:justify-center" />}
        </>
      }
    >
      {matching.length === 0 && <EmptyState scene="settings" compact title={searching ? m("none", { query }) : m("noneHere")} hint={searching ? m("noneHint") : m("noneHereHint")} />}
      {byCategory(matching).map(({ category, entries }) => (
        <CatalogGroup
          key={category}
          title={m(category)}
          items={entries}
          render={(c) => <ConnectorCard key={c.id} c={c} standing={standingOf(c.id)} onOpen={onOpen} onConnect={onConnect} />}
          more={searching || tab !== "all" ? undefined : {
            label: m("moreIn", { name: m(category) }), hint: (n) => m("moreCount", { n }), less: m("showLess"), testId: `conn-all-${category}`,
            lead: (c) => <Mark key={c.id} name={c.name} id={c.id} />
          }}
        />
      ))}
    </Catalog>
  )
}

function PromptRow({ text }: { text: string }) {
  const { copied, copy } = useCopied(text)
  return <SettingRow title={text} control={<IconButton icon={copied ? Check : Copy} label={`${copied ? m("promptCopied") : m("copyPrompt")}: ${text}`} onPress={copy} />} />
}

function Detail({ c, standing, onConnect, onGoogleClient }: { c: CatalogEntry; standing: Standing; onConnect: (c: CatalogEntry) => void; onGoogleClient?: () => void }) {
  const info = INFO[c.id]
  const connected = standing === "connected"
  const lang = locale()
  const link = useCopied(linkTo(c.id))
  return (
    <div className={cx("flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain border-t border-border py-6", CATALOG_X)} data-testid={`conn-page-${c.id}`}>
      <header className="flex flex-wrap items-center gap-4">
        <Mark name={c.name} id={c.id} size="lg" />
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="m-0 text-metric leading-metric font-semibold">{c.name}</h2>
            <Pill tone={connected ? "success" : standing === "unfinished" ? "warning" : "neutral"}>{standing === "unfinished" ? t("connectors.notSignedIn") : m(connected ? "connected" : "notConnected")}</Pill>
          </div>
          <span className="text-body text-fg-muted">{about(c.id)}</span>
        </div>
        <div className="flex flex-none items-center gap-2">
          {c.id === GOOGLE_ID && onGoogleClient && <Button size="sm" onPress={onGoogleClient} data-testid="google-client">{m("googleClient")}</Button>}
          <Button variant="secondary" size="sm" onPress={link.copy}><Link size={16} aria-hidden />{link.copied ? m("linkCopied") : m("copyLink")}</Button>
          {(standing === "none" || (connected && takesMore(c))) && <Button variant="primary" size="sm" onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`} aria-label={m(connected ? "addAccountName" : "connectName", { name: c.name })}><Plus size={16} aria-hidden />{connected ? m("addAccount") : t("connectors.connect")}</Button>}
        </div>
      </header>
      {info && (
        <SettingsGroup title={m("tryAsking")}>
          {info.prompts[lang].map((text) => <PromptRow key={text} text={text} />)}
        </SettingsGroup>
      )}
      <SettingsGroup title={m("connection")}>
        <SettingRow lead={<Mark name={c.name} id={c.id} />} title={c.name} hint={`${connectionOf(c)} ${m("writes")}`} />
      </SettingsGroup>
      {info && (
        <SettingsGroup title={m("information")}>
          <SettingRow title={info.description[lang]} />
          <SettingRow title={m("developer")} control={<span className="text-body">{info.developer}</span>} />
          <SettingRow title={m("category")} control={<span className="text-body">{m(categoryOf(c))}</span>} />
          <SettingRow
            title={m("site")}
            control={
              <Button variant="ghost" size="sm" onPress={() => void shell.openUrl(info.website)}>
                {new URL(info.website).host.replace(/^www\./, "")}
                <ExternalLink size={16} aria-hidden />
              </Button>
            }
          />
        </SettingsGroup>
      )}
    </div>
  )
}

/** `connected`: the ids of the services that are connected already; `unfinished`: those of them still waiting for their sign-in, which is finished on the page behind. */
export function Marketplace({ entries, connected, unfinished, openId, onConnect, onGoogleClient, onClose }: { entries: readonly CatalogEntry[]; connected: ReadonlySet<string>; unfinished: ReadonlySet<string>; openId?: string; onConnect: (c: CatalogEntry) => void; onGoogleClient?: () => void; onClose: () => void }) {
  const [open, setOpen] = useState<CatalogEntry | undefined>(() => entries.find((c) => c.id === openId))
  const standingOf = (id: string): Standing => (unfinished.has(id) ? "unfinished" : connected.has(id) ? "connected" : "none")
  return (
    <Dialog
      title={m("store")}
      isOpen
      onClose={onClose}
      width={920}
      className={CATALOG_DIALOG}
      contentClassName="h-[min(46rem,var(--dialog-room))]"
      // Back sits in the header before the title, Close at its end, as in the other dialogs.
      header={(heading) => (
        <div className={cx("flex-none py-4", CATALOG_X)}>
          <DialogHeader title={heading} closeLabel={t("common.close")} onClose={onClose}
            lead={open && <BackButton label={m("back")} onPress={() => setOpen(undefined)} />} />
        </div>
      )}
    >
      {open ? <Detail c={open} standing={standingOf(open.id)} onConnect={onConnect} {...(onGoogleClient ? { onGoogleClient } : {})} /> : <Store entries={entries} connected={connected} standingOf={standingOf} onOpen={setOpen} onConnect={onConnect} />}
    </Dialog>
  )
}
