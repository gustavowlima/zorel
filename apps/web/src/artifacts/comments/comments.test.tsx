// The comments UI: the host and its store, the panel's states, a thread, the composer's @ flow and its refusal, the shell button.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { type CommentApi, createCommentStore, type Thread } from "@zorel/client"
import { setLocale } from "@zorel/i18n"
import { type ReactNode, useEffect } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const setOrphanedMock = vi.hoisted(() => vi.fn(async () => ({})))
vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    comments: { setOrphaned: setOrphanedMock },
    panels: { agents: async () => [{ id: "a1", name: "Rita", color: null }], team: async () => ({ me: { id: "p1", role: "owner" }, members: [{ userId: "p1", name: "Ana" }, { userId: "p2", name: "Bia" }] }) }
  }
}))

import { Composer } from "./composer"
import { CommentsPanel } from "./comments-panel"
import { DraftBox } from "./draft-box"
import { type CommentsHost, CommentsProvider, useCommentsHost } from "./use-comments"
import { useWho } from "../shell/use-who"

const NOW = Date.now()
const mine = { kind: "person" as const, id: "p1" }
const comment = (id: string, body: string, author: { kind: "person" | "agent"; id: string } = mine, at = NOW) => ({ id, thread: "t", author, body, createdAt: at, mentions: [] })
const thread = (over: Partial<Thread> = {}): Thread => ({
  id: "t1", artifact: "d1", anchor: { kind: "document", v: 1, range: { start: "AA==", end: "AA==" }, quote: "brave new world" }, author: mine, status: "open", orphaned: false,
  createdAt: NOW, lastAt: NOW, rev: 1, count: 1, comments: [comment("c1", "Why this word?")], ...over
})
const api = (over: Partial<CommentApi> = {}) => ({ list: vi.fn(async () => [] as Thread[]), start: vi.fn(), reply: vi.fn(), resolve: vi.fn(), reopen: vi.fn(), edit: vi.fn(), remove: vi.fn(), ...over }) as CommentApi & Record<string, ReturnType<typeof vi.fn>>
const doc = (access: string) => ({ id: "d1", kind: "document", access, ownerType: "person" as const, ownerId: "p1" })

let host: CommentsHost
function Probe() {
  const h = useCommentsHost()!
  host = h
  return null
}
function Panel({ share }: { share?: Parameters<typeof CommentsPanel>[0]["share"] }) {
  const h = useCommentsHost()!
  const who = useWho()
  const props = { host: h, find: who.find, people: who.people, agents: who.agents, share, ownerType: "person" as const, ownerId: "p1", onShare: () => void 0 }
  // As the shell draws them: the panel, and the floating draft box apart from it.
  return <><CommentsPanel {...props} /><DraftBox {...props} /></>
}
const mount = (a: CommentApi, access = "edit", child: ReactNode = <Panel />) => {
  const store = createCommentStore(a, undefined, { retryMs: 1e9, coalesceMs: 0 })
  return render(<CommentsProvider artifact={doc(access)} store={store}><Probe />{child}</CommentsProvider>)
}

beforeEach(() => setLocale("en"))
afterEach(cleanup)

describe("the panel", () => {
  test("loading, then the empty state with a scene; a failed read offers a retry", async () => {
    let fail = true
    const a = api({ list: vi.fn(async () => { if (fail) throw new Error("down"); return [] }) })
    mount(a)
    const retry = await screen.findByRole("button", { name: "Try again" })
    fail = false
    fireEvent.click(retry)
    expect(await screen.findByText("No comments yet")).toBeTruthy()
    expect(screen.getByText(/Select some text and choose Comment/)).toBeTruthy()
  })

  test("a thread shows its quote, author, mention chips and replies, open first", async () => {
    const a = api({
      list: vi.fn(async () => [
        thread({ id: "t2", status: "resolved", comments: [comment("c9", "done")] }),
        thread({ comments: [comment("c1", "Ask @[person:p2] and @[agent:a1]"), comment("c2", "Sure", { kind: "agent", id: "a1" })], count: 2 })
      ])
    })
    mount(a)
    const card = await screen.findByRole("article")
    expect(within(card).getByText("brave new world")).toBeTruthy()
    expect(within(card).getByText("@Bia")).toBeTruthy()
    expect(within(card).getByText("@Rita")).toBeTruthy()
    expect(within(card).getByText("You")).toBeTruthy()
    expect(within(card).getByText("Rita")).toBeTruthy()
    // the resolved one is in the other filter
    fireEvent.click(screen.getByRole("button", { name: /Filter/ }))
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Resolved/ }))
    expect(await screen.findByText("done")).toBeTruthy()
  })

  test("a long thread folds its older replies until asked, or while a search runs", async () => {
    const said = ["root", "one", "two", "three", "four"].map((body, i) => comment(`c${i}`, body))
    mount(api({ list: vi.fn(async () => [thread({ comments: said, count: said.length })]) }))
    const more = await screen.findByRole("button", { name: "Show 2 earlier replies" })
    expect(screen.queryByText("one")).toBeNull()
    expect(screen.getByText("four")).toBeTruthy()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "one" } })
    expect(screen.getByText("one")).toBeTruthy()
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } })
    expect(more.isConnected).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "Show 2 earlier replies" }))
    expect(screen.getByText("two")).toBeTruthy()
  })

  test("resolve then reopen, through the store", async () => {
    const a = api({ list: vi.fn(async () => [thread()]), resolve: vi.fn(async () => thread({ status: "resolved", rev: 2 })), reopen: vi.fn(async () => thread({ rev: 3 })) })
    mount(a)
    fireEvent.click(await screen.findByRole("button", { name: "Resolve" }))
    await waitFor(() => expect(a.resolve).toHaveBeenCalledWith("d1", "t1"))
    fireEvent.click(await screen.findByRole("button", { name: /Filter/ }))
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Resolved/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Reopen" }))
    await waitFor(() => expect(a.reopen).toHaveBeenCalledWith("d1", "t1"))
  })

  test("an orphaned thread says so, shows what the text was and offers no way to go there", async () => {
    mount(api({ list: vi.fn(async () => [thread({ orphaned: true })]) }))
    expect(await screen.findByText("The text this was about is gone")).toBeTruthy()
    expect(screen.getByText("It said: “brave new world”")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Go to the text" })).toBeNull()
    const disabled = screen.getByRole("button", { name: /Can't go there/ }) as HTMLButtonElement
    expect(disabled.disabled).toBe(true)
  })

  test("a thread whose record the view filters out says so and offers to clear the filter, then goes there", async () => {
    mount(api({ list: vi.fn(async () => [thread()]) }))
    const reveal = vi.fn()
    const locate = vi.fn(() => true)
    host.register({ locate, hidden: () => ({ reveal }) })
    await screen.findByText("Hidden by the current filter")
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }))
    expect(reveal).toHaveBeenCalled()
    vi.advanceTimersByTime(100)
    vi.useRealTimers()
    expect(locate).toHaveBeenCalled()
  })

  test("go to asks the editor's handle to find the thread", async () => {
    mount(api({ list: vi.fn(async () => [thread()]) }))
    const locate = vi.fn(() => true)
    host.register({ locate })
    fireEvent.click(await screen.findAllByRole("button", { name: "Go to the text" }).then((l) => l[l.length - 1]!))
    expect(locate).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }))
    expect(host.active).toBe("t1")
  })

  test("a viewer reads: no resolve of others, no reply, no composer; a commenter replies but cannot resolve another's thread", async () => {
    const other = { kind: "person" as const, id: "p9" }
    const a = api({ list: vi.fn(async () => [thread({ author: other, comments: [comment("c1", "hi", other)] })]) })
    mount(a, "view")
    await screen.findByRole("article")
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull()
    cleanup()
    mount(a, "comment")
    // the open thread has the field, on one line until it takes the focus
    fireEvent.click(await screen.findByRole("article"))
    const reply = screen.getByRole("combobox", { name: "Reply" })
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull()
    act(() => reply.focus())
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull()
  })

  test("a draft on the selection opens a composer that starts the thread; a viewer gets none", async () => {
    const created = thread({ id: "t5", comments: [comment("c5", "New")] })
    const a = api({ start: vi.fn(async () => created) })
    mount(a)
    await screen.findByText("No comments yet")
    const anchor = { kind: "document" as const, v: 1, range: { start: "AA==", end: "AA==" }, quote: "hello" }
    host.register({ selection: () => anchor })
    fireEvent.keyDown(window, { code: "KeyM", altKey: true, ctrlKey: true })
    const box = await screen.findByRole("combobox", { name: "New comment" })
    fireEvent.change(box, { target: { value: "New" } })
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true })
    await waitFor(() => expect(a.start).toHaveBeenCalledWith("d1", { anchor, body: "New" }))
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "New comment" })).toBeNull())
    cleanup()
    mount(api(), "view")
    await screen.findByText("No comments yet")
    host.register({ selection: () => anchor })
    fireEvent.keyDown(window, { code: "KeyM", altKey: true, metaKey: true })
    expect(screen.queryByRole("combobox")).toBeNull()
  })

  test("the host counts open threads for the shell's button", async () => {
    mount(api({ list: vi.fn(async () => [thread(), thread({ id: "t2", status: "resolved" })]) }))
    await waitFor(() => expect(host.snapshot.counts).toEqual({ open: 1, resolved: 1 }))
  })
})

describe("the composer", () => {
  const targets = [{ id: "p2", name: "Bia", color: null, kind: "person" as const }, { id: "a1", name: "Rita", color: null, kind: "agent" as const }]
  const find = (kind: string, id: string) => ({ id, name: id, color: null })
  const show = (onSubmit: (body: string) => Promise<unknown>, onShare?: () => void) =>
    render(<Composer label="Write" submitLabel="Send" targets={targets} find={find} onSubmit={onSubmit} onShare={onShare} />)

  test("@ lists who can be mentioned, Enter picks, Mod+Enter sends the token", async () => {
    const send = vi.fn(async () => undefined)
    show(send)
    const box = screen.getByRole("combobox", { name: "Write" }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "hi @bi", selectionStart: 6 } })
    expect(screen.getByRole("listbox")).toBeTruthy()
    expect(screen.getAllByRole("option")).toHaveLength(1)
    fireEvent.keyDown(box, { key: "Enter" })
    expect(box.value).toBe("hi @Bia ")
    fireEvent.keyDown(box, { key: "Enter", metaKey: true })
    await waitFor(() => expect(send).toHaveBeenCalledWith("hi @[person:p2]"))
    await waitFor(() => expect(box.value).toBe(""))
  })

  test("Esc closes the list first, then cancels", () => {
    const cancel = vi.fn()
    render(<Composer label="Write" submitLabel="Send" targets={targets} find={find} onSubmit={async () => undefined} onCancel={cancel} />)
    const box = screen.getByRole("combobox", { name: "Write" })
    fireEvent.change(box, { target: { value: "@", selectionStart: 1 } })
    fireEvent.keyDown(box, { key: "Escape" })
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(cancel).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: "Escape" })
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  test("a refused mention names who cannot open the artifact, keeps the text and offers to share", async () => {
    const { EngineError } = await import("@zorel/client")
    const share = vi.fn()
    const refuse = vi.fn(async () => { throw new EngineError("mention_no_access", { error: "mention_no_access", message: "no", mentions: [{ kind: "person", id: "p2" }] }) })
    show(refuse, share)
    const box = screen.getByRole("combobox", { name: "Write" }) as HTMLTextAreaElement
    fireEvent.change(box, { target: { value: "hello" } })
    fireEvent.click(screen.getByRole("button", { name: "Send" }))
    const alert = await screen.findByRole("alert")
    expect(alert.textContent).toContain("p2 can't open this file")
    expect(box.value).toBe("hello")
    fireEvent.click(within(alert).getByRole("button", { name: "Share with them" }))
    expect(share).toHaveBeenCalled()
  })
})

describe("an old version on screen (frozen)", () => {
  test("it registers no handle, reports no orphans and refuses new comments", async () => {
    setOrphanedMock.mockClear()
    const a = api({ list: vi.fn(async () => [thread()]) })
    mount(a, "edit", <Probe />)
    await waitFor(() => expect(host.snapshot.all.length).toBe(1))
    const handle = { selection: () => null }
    act(() => host.register(handle))
    expect(host.editor()).toBe(handle)
    act(() => host.setFrozen(true))
    expect(host.canComment).toBe(false)
    act(() => host.register(handle)) // an editor of the old version mounts
    expect(host.editor()).toBeNull()
    act(() => host.orphans(new Set(["t1"])))
    expect(host.isOrphan(host.snapshot.all[0]!)).toBe(false)
    expect(setOrphanedMock).not.toHaveBeenCalled()
    act(() => host.setFrozen(false))
    act(() => host.orphans(new Set(["t1"])))
    expect(setOrphanedMock).toHaveBeenCalledWith("d1", "t1", true)
  })
})
