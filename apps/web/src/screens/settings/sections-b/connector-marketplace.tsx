// The connectors store, a dialog opened by "Add connectors": the catalog by category with a search over names and descriptions,
// and, from a connector's name, its own page (what it does, three prompts to try, how it connects, who makes it). Built from the
// settings parts of @zorel/ui (a header, a card, rows), so it reads like every other settings page; the dialog has one scroll
// area under a fixed header (Back, title, search).
import { locale, t } from "@zorel/i18n"
import { BackButton, Button, Dialog, DialogHeader, EmptyState, IconButton, Pill, SearchField, Segmented, SettingRow, SettingsCard, SettingsGroup, SettingsHeader, cx } from "@zorel/ui"
import { Check, ChevronRight, Copy, ExternalLink, Link, Plus } from "@zorel/icons"
import { useState } from "react"
import { m } from "./connector-messages"
import { Mark } from "./connector-dialogs"
import { INFO } from "./rules/connector-info"
import { byCategory, CATEGORIES, CATEGORY, GOOGLE_ID, marketplaceList, type CatalogEntry, type Category } from "./rules/connectors"
import { shell } from "./shell"

export const about = (id: string) => (id === GOOGLE_ID ? m("googleAbout") : t(`connectors.about.${id}` as never))
/** Rows a category shows before "See all". */
export const PREVIEW = 6
/** The store's one scrolling area: it takes what the fixed header leaves, and its bar sits on the dialog's edge, not against the content. */
const SCROLL = "min-h-0 flex-1 overflow-y-auto overscroll-contain -mx-(--dialog-pad-x) px-(--dialog-pad-x) pb-2"
const categoryOf = (c: CatalogEntry): Category => CATEGORY[c.id] ?? "work"

const isLocal = (c: CatalogEntry) => c.command !== "" || c.url.startsWith("http://127.0.0.1")
/** How a connector gets in, as one short phrase on its row. */
const accessOf = (c: CatalogEntry) => (isLocal(c) ? m("local") : c.auth === "token" ? m("key") : c.auth === "none" ? m("open") : m("signIn"))
/** The same, said in full on its page. */
const connectionOf = (c: CatalogEntry) => (c.command !== "" ? m("viaLocal") : c.url.startsWith("http://127.0.0.1") ? m("viaApp", { name: c.name }) : c.auth === "token" ? m("viaKey", { name: c.name }) : c.auth === "none" ? m("viaNothing") : m("viaAccount", { name: c.name }))

/** The address that opens this connector's page (the settings page reads `app`). */
export const linkTo = (id: string) => `${window.location.origin}/settings/connectors?app=${encodeURIComponent(id)}`

/** Copies a text and says so for a moment: the one place that does, for a prompt or a link. */
function useCopied(text: string) {
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }, (e: unknown) => console.error("copy:", e))
  return { copied, copy }
}

/** One catalog entry, the whole card opens it (a click anywhere on it; the name is the keyboard way in): mark, name and access on a line, what it does under them, Connect at the end. It never wraps, so a narrow column truncates the text instead of dropping the button. */
function ConnectorRow({ c, connected, onOpen, onConnect }: { c: CatalogEntry; connected: boolean; onOpen: (c: CatalogEntry) => void; onConnect: (c: CatalogEntry) => void }) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a mouse shortcut to what the name's button already does by keyboard.
    <div
      className="flex min-h-(--row-h) items-center gap-3 px-4 py-3 transition-colors duration-(--dur-fast) ease-out hover:bg-hover focus-within:bg-hover"
      data-anchor={c.name}
      onClick={(event) => { if (!(event.target as HTMLElement).closest("button")) onOpen(c) }}
    >
      <Mark name={c.name} id={c.id} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <Button variant="link" className="h-auto! min-w-0 justify-start p-0! text-body! font-medium! text-fg! data-[hovered]:no-underline!" onPress={() => onOpen(c)} data-testid={`conn-open-${c.id}`}><span className="truncate">{c.name}</span></Button>
          <span className="flex-none text-label text-fg-dim">{connected ? m("connected") : accessOf(c)}</span>
        </span>
        <span className="truncate text-small leading-small text-fg-muted" title={about(c.id)}>{about(c.id)}</span>
      </div>
      <Button size="sm" className="flex-none" aria-label={m(connected ? "addAccountName" : "connectName", { name: c.name })} onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`}>
        <Plus size={16} aria-hidden />
        {connected ? m("addAccount") : t("connectors.connect")}
      </Button>
    </div>
  )
}

function Catalog({ available, connected, onOpen, onConnect }: { available: readonly CatalogEntry[]; connected: ReadonlySet<string>; onOpen: (c: CatalogEntry) => void; onConnect: (c: CatalogEntry) => void }) {
  const [query, setQuery] = useState("")
  const [opened, setOpened] = useState<ReadonlySet<Category>>(new Set())
  const [tab, setTab] = useState<Category | "all">("all")
  const found = marketplaceList(available, query, "all", about)
  const matching = tab === "all" ? found : found.filter((c) => (CATEGORY[c.id] ?? "work") === tab)
  const searching = query.trim() !== "" || tab !== "all"
  const tabs = [
    { id: "all", label: m("all"), count: found.length },
    ...CATEGORIES.map((category) => ({ id: category, label: m(category), count: found.filter((c) => (CATEGORY[c.id] ?? "work") === category).length }))
  ]
  const toggle = (k: Category) => setOpened((now) => { const next = new Set(now); if (!next.delete(k)) next.add(k); return next })
  return (
    <>
      <SearchField fill autoFocus label={m("search")} value={query} onChange={setQuery} />
      <div className="-mx-1 flex-none overflow-x-auto px-1">
        {/* biome-ignore lint/a11y/useValidAriaRole: `role` is Segmented's own variant prop, not an ARIA role. */}
        <Segmented role="tabs" label={m("categories")} options={tabs} value={tab} onChange={(id) => setTab(id as Category | "all")} />
      </div>
      {/* The list ends in a fade, so a row cut by the scroll reads as "more below". */}
      <div className={cx(SCROLL, "[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)] pb-6")}>
        {matching.length === 0 && <EmptyState scene="settings" compact title={m("none", { query })} hint={m("noneHint")} />}
        <div className="flex flex-col gap-6">
          {byCategory(matching).map(({ category, entries }) => {
            const folds = !searching && entries.length > PREVIEW
            const open = opened.has(category)
            return (
              <section key={category} className="flex flex-col gap-2" aria-label={m(category)}>
                <SettingsHeader
                  title={`${m(category)} · ${entries.length}`}
                  action={folds ? (
                    <Button variant="ghost" size="sm" aria-expanded={open} aria-label={m("seeAllName", { name: m(category) })} onPress={() => toggle(category)} data-testid={`conn-all-${category}`}>
                      {open ? m("showLess") : m("seeAll")}
                      <ChevronRight size={16} aria-hidden className={open ? "-rotate-90" : "rotate-90"} />
                    </Button>
                  ) : undefined}
                />
                <SettingsCard columns={2} className="gap-x-0! overflow-hidden px-0!">
                  {(folds && !open ? entries.slice(0, PREVIEW) : entries).map((c) => <ConnectorRow key={c.id} c={c} connected={connected.has(c.id)} onOpen={onOpen} onConnect={onConnect} />)}
                </SettingsCard>
              </section>
            )
          })}
        </div>
      </div>
    </>
  )
}

function PromptRow({ text }: { text: string }) {
  const { copied, copy } = useCopied(text)
  return <SettingRow title={text} control={<IconButton icon={copied ? Check : Copy} label={`${copied ? m("promptCopied") : m("copyPrompt")}: ${text}`} onPress={copy} />} />
}

function Detail({ c, connected, onConnect, onGoogleClient }: { c: CatalogEntry; connected: boolean; onConnect: (c: CatalogEntry) => void; onGoogleClient?: () => void }) {
  const info = INFO[c.id]
  const lang = locale()
  const link = useCopied(linkTo(c.id))
  return (
    <div className={cx(SCROLL, "flex flex-col gap-6")} data-testid={`conn-page-${c.id}`}>
      <header className="flex flex-wrap items-center gap-4">
        <Mark name={c.name} id={c.id} size="lg" />
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="m-0 text-metric leading-metric font-semibold">{c.name}</h2>
            <Pill tone="neutral">{m(connected ? "connected" : "notConnected")}</Pill>
          </div>
          <span className="text-body text-fg-muted">{about(c.id)}</span>
        </div>
        <div className="flex flex-none items-center gap-2">
          {c.id === GOOGLE_ID && onGoogleClient && <Button size="sm" onPress={onGoogleClient} data-testid="google-client">{m("googleClient")}</Button>}
          <Button variant="secondary" size="sm" onPress={link.copy}><Link size={16} aria-hidden />{link.copied ? m("linkCopied") : m("copyLink")}</Button>
          <Button variant="primary" size="sm" onPress={() => onConnect(c)} data-testid={`conn-add-${c.id}`} aria-label={m(connected ? "addAccountName" : "connectName", { name: c.name })}><Plus size={16} aria-hidden />{connected ? m("addAccount") : t("connectors.connect")}</Button>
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

/** `connected`: the ids of the services that have an account already: Connect adds one more. */
export function Marketplace({ available, connected, openId, onConnect, onGoogleClient, onClose }: { available: readonly CatalogEntry[]; connected: ReadonlySet<string>; openId?: string; onConnect: (c: CatalogEntry) => void; onGoogleClient?: () => void; onClose: () => void }) {
  const [open, setOpen] = useState<CatalogEntry | undefined>(() => available.find((c) => c.id === openId))
  return (
    <Dialog
      title={m("store")}
      isOpen
      onClose={onClose}
      width={900}
      contentClassName="h-[min(46rem,var(--dialog-room))]"
      // Back sits in the header before the title, Close at its end, as in the other dialogs.
      header={(heading) => (
        <DialogHeader title={heading} closeLabel={t("common.close")} onClose={onClose}
          lead={open && <BackButton label={m("back")} onPress={() => setOpen(undefined)} />} />
      )}
    >
      {open ? <Detail c={open} connected={connected.has(open.id)} onConnect={onConnect} {...(onGoogleClient ? { onGoogleClient } : {})} /> : <Catalog available={available} connected={connected} onOpen={setOpen} onConnect={onConnect} />}
    </Dialog>
  )
}
