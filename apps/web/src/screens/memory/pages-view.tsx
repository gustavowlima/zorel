// Memory › Pages (spec 036; the port of pages.rs): longer Markdown notes by owner (each a .md file in the knowledge folder)
// that agents search, read and write as versions. The list on the left (pinned first, a search, an owner filter), the page on
// the right: read as Markdown, edited in place, pinned (its title then goes into every turn there), and every save a
// version that can come back. "New page" asks for a title, an owner and the text. Routes: pages, pages/new, pages/:id.
import { t, formatAge } from "@zorel/i18n"
import { Button, Dialog, EmptyState, Field, Page as Screen, Select, SearchField } from "@zorel/ui"
import { Pencil, Pin, PinOff, Plus, Trash } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link, Route, Routes, useLocation, useNavigate, useParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { VirtualRows } from "../../components/virtual-rows"
import { useMemoryData } from "./data"
import { PageEditor } from "./page-editor"
import { destinations, ownerName, pageSaveBody, pageScopes, scopeLabel, shownPages } from "./rules"
import type { Owners, Page, PageVersion } from "./types"

/** A page row's height before it is measured (two lines). */
const PAGE_ROW_PX = 56

export function PagesView() {
  const { owners } = useMemoryData()
  const { state, reload } = useResource(() => engine.memory.pages(), [])
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState("")
  const navigate = useNavigate()
  const location = useLocation()
  const openId = location.pathname.split("/memory/pages/")[1]?.split("/")[0]

  if (state.kind === "loading") return <Screen className="mem-page" role="status" aria-label={t("common.loading")}><div className="mem-skeleton" /><div className="mem-skeleton" /></Screen>
  const pages: readonly Page[] = state.kind === "ready" ? state.data : []
  const shown = shownPages(pages, query, scope)
  const listEmpty = shown.length === 0 && state.kind === "ready"
  const scopes = pageScopes(pages)

  return (
    <div className="mem-pages">
      <nav className="mem-pages-list" aria-label={t("pages.pages")}>
        <Button size="sm" onPress={() => navigate("/memory/pages/new")}>
          <Plus size={16} aria-hidden /> {t("pages.new")}
        </Button>
        <SearchField fill label={t("common.search")} value={query} onChange={setQuery} />
        {scopes.length > 1 && (
          <Select
            label={t("knowledge.scope")}
            value={scope || "all"}
            onChange={(id) => setScope(id === "all" ? "" : id)}
            options={[{ id: "all", label: t("knowledge.allScopes") }, ...scopes.map((id) => ({ id, label: ownerName(id, owners) }))]}
          />
        )}
        <div className="mem-meta">{t("pages.count", { count: pages.length })}</div>
        {state.kind === "failed" && (
          <div className="mem-retry" role="alert">
            <span>{t("common.loadFailed")}</span>
            <Button size="sm" onPress={reload}>
              {t("common.retry")}
            </Button>
          </div>
        )}
        {/* Nothing to list: a search with no match says so; with no pages at all, the empty state on the right does. */}
        {!listEmpty && (
          <VirtualRows
            list
            className="mem-page-rows"
            items={shown}
            getKey={(page) => page.id}
            estimate={PAGE_ROW_PX}
            render={(page) => (
              <Link className="mem-page-row" to={`/memory/pages/${page.id}`} aria-current={page.id === openId ? "page" : undefined} aria-label={page.title}>
                <span className="mem-page-title">
                  {page.pinned && <Pin size={11} aria-hidden />}
                  <span className="mem-trunc">{page.title}</span>
                </span>
                <span className="mem-meta mem-trunc">
                  {ownerName(page.scope, owners)} · {formatAge(page.updatedAt)}
                </span>
              </Link>
            )}
          />
        )}
        {listEmpty && pages.length > 0 && <div className="mem-meta mem-pad">{t("knowledge.noMatch")}</div>}
      </nav>
      <div className="mem-pages-main">
        <Routes>
          <Route index element={<NoPage none={pages.length === 0} />} />
          <Route path="new" element={<NewPage owners={owners} onCreated={(id) => { reload(); navigate(`/memory/pages/${id}`) }} onCancel={() => navigate("/memory/pages")} />} />
          <Route
            path=":pageId"
            element={<OpenPage pages={pages} owners={owners} reload={reload} onGone={() => navigate("/memory/pages")} />}
          />
        </Routes>
      </div>
    </div>
  )
}

function NoPage({ none }: { none: boolean }) {
  return (
    <div className="mem-empty mem-empty-main">
      <EmptyState scene="memory" title={none ? t("pages.emptyTitle") : t("pages.select")} {...(none ? { hint: t("pages.empty") } : {})} />
    </div>
  )
}

const failureNote = (failed: boolean) =>
  failed && (
    <div className="mem-note" role="alert">
      {t("knowledge.saveFailed")}
    </div>
  )

function NewPage({ owners, onCreated, onCancel }: { owners: Owners; onCreated: (id: string) => void; onCancel: () => void }) {
  const [title, setTitle] = useState("")
  const [scope, setScope] = useState("user")
  const body = useRef("")
  const [failed, setFailed] = useState(false)
  const options = ["user", ...destinations("user", owners)].map((id) => ({ id, label: scopeLabel(id, owners) }))
  const create = async () => {
    try {
      const page = await engine.memory.createPage(scope, title.trim(), body.current)
      onCreated(page.id)
    } catch {
      setFailed(true)
    }
  }
  return (
    <Screen className="mem-column">
      <h1 className="mem-title">{t("pages.new")}</h1>
      <div className="mem-row mem-row-top">
        <div className="mem-grow">
          <Field label={t("pages.titleField")} value={title} onChange={setTitle} />
        </div>
        <div className="mem-scope">
          <Select label={t("knowledge.scope")} value={scope} onChange={setScope} options={options} />
        </div>
      </div>
      <div>
        <div className="mem-label">{t("pages.body")}</div>
        <PageEditor markdown="" label={t("pages.body")} editable onChange={(text) => (body.current = text)} />
        <div className="mem-meta">{t("pages.bodyHint")}</div>
      </div>
      {failureNote(failed)}
      <div className="mem-row">
        <Button variant="primary" size="sm" isDisabled={title.trim() === ""} onPress={() => void create()}>
          {t("common.create")}
        </Button>
        <Button variant="ghost" size="sm" onPress={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </Screen>
  )
}

function OpenPage({ pages, owners, reload, onGone }: { pages: readonly Page[]; owners: Owners; reload: () => void; onGone: () => void }) {
  const { pageId } = useParams()
  const page = pages.find((each) => each.id === pageId)
  if (!page) return <NoPage none={pages.length === 0} />
  return <PageDetail key={page.id} page={page} owners={owners} reload={reload} onGone={onGone} />
}

function PageDetail({ page, owners, reload, onGone }: { page: Page; owners: Owners; reload: () => void; onGone: () => void }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(page.title)
  const [failed, setFailed] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const body = useRef(page.body)
  const [versions, setVersions] = useState<readonly PageVersion[]>([])

  const loadVersions = useCallback(() => {
    engine.memory.pageVersions(page.id).then(setVersions, () => setVersions([]))
  }, [page.id])
  // Every save is a version: read them again when the page changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: page.updatedAt is a deliberate trigger, not read inside loadVersions
  useEffect(loadVersions, [loadVersions, page.updatedAt])

  const run = async (call: () => Promise<unknown>) => {
    try {
      await call()
      reload()
      return true
    } catch {
      return false
    }
  }
  const save = async () => {
    const ok = await run(() => engine.memory.updatePage(page.id, pageSaveBody(title, body.current)))
    setFailed(!ok)
    if (ok) setEditing(false)
  }

  if (editing) {
    return (
      <Screen className="mem-column">
        <Field label={t("pages.titleField")} value={title} onChange={setTitle} />
        <div>
          <div className="mem-label">{t("pages.body")}</div>
          <PageEditor markdown={page.body} label={t("pages.body")} editable onChange={(text) => (body.current = text)} />
          <div className="mem-meta">{t("pages.bodyHint")}</div>
        </div>
        {failureNote(failed)}
        <div className="mem-row">
          <Button variant="primary" size="sm" isDisabled={title.trim() === ""} onPress={() => void save()}>
            {t("common.save")}
          </Button>
          <Button variant="ghost" size="sm" onPress={() => { setEditing(false); setFailed(false) }}>
            {t("common.cancel")}
          </Button>
          <span className="mem-grow" />
          <Button variant="ghost" size="sm" onPress={() => setDeleting(true)}>
            <Trash size={16} aria-hidden /> {t("common.delete")}
          </Button>
        </div>
        <Dialog title={t("pages.deleteTitle", { title: page.title })} isOpen={deleting} onClose={() => setDeleting(false)}>
          <p className="mem-meta">{t("pages.deleteBody")}</p>
          <div className="mem-dialog-actions">
            <Button variant="ghost" onPress={() => setDeleting(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              onPress={async () => {
                setDeleting(false)
                if (await run(() => engine.memory.removePage(page.id))) onGone()
                else setFailed(true)
              }}
            >
              {t("common.delete")}
            </Button>
          </div>
        </Dialog>
      </Screen>
    )
  }

  return (
    <Screen className="mem-column">
      <div className="mem-row mem-row-top">
        <div className="mem-grow">
          <h1 className="mem-title">{page.title}</h1>
          <div className="mem-meta">
            {ownerName(page.scope, owners)} · {t("pages.updated", { age: formatAge(page.updatedAt) })}
          </div>
          {page.file && (
            <div className="mem-file" title={t("pages.fileHint")}>
              knowledge/{page.file}
            </div>
          )}
        </div>
        <Button variant="ghost" size="sm" onPress={() => void run(() => engine.memory.updatePage(page.id, { pinned: !page.pinned }))}>
          {page.pinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />} {page.pinned ? t("pages.unpin") : t("pages.pin")}
        </Button>
        <Button size="sm" onPress={() => { setTitle(page.title); body.current = page.body; setEditing(true) }}>
          <Pencil size={16} aria-hidden /> {t("common.edit")}
        </Button>
      </div>
      <PageEditor key={`${page.id}-${page.updatedAt}`} markdown={page.body} label={page.title} editable={false} />
      {failureNote(failed)}
      {versions.length > 1 && (
        <section className="mem-versions" aria-label={t("pages.versions")}>
          <h2>{t("pages.versions")}</h2>
          <ul>
            {versions.map((version, index) => (
              <li key={version.id} className="mem-version">
                <span className="mem-mono">v{version.n}</span>
                <span className="mem-grow">
                  {version.by === "you" ? t("agent.byYou") : version.by} · {formatAge(version.at)}
                </span>
                {index === 0 ? (
                  <span className="mem-meta">{t("agent.current")}</span>
                ) : (
                  <Button variant="ghost" size="sm" onPress={async () => setFailed(!(await run(() => engine.memory.restorePage(page.id, version.n))))}>
                    {t("agent.restore")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  )
}
