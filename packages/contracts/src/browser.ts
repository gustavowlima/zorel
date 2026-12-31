// The Browser panel's socket (GET /api/browser?chat=…, spec 019 moved it into the contract): up, PanelFrame JSON;
// down, PanelMessage JSON as text plus the active tab's frames as binary JPEG. Positions are fractions of the frame.
import { Schema } from "effect"

const Fraction = Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 }))
const Owner = Schema.optional(Schema.String) // whose browser: an agent's profile, "assistant" or "you"; the server checks its shape

// ---------- up: from the panel ----------

// The page as the person sees it: a phone's size, or the computer's (the size the agent works at).
export const PanelViewport = Schema.Literals(["phone", "desktop"])
export type PanelViewport = typeof PanelViewport.Type

export const PanelFrame = Schema.Union([
  Schema.Struct({ t: Schema.Literal("click"), x: Fraction, y: Fraction, button: Schema.optional(Schema.Literals(["left", "right"])), clicks: Schema.optional(Schema.Number) }),
  // The left button pressed, moved and let go: a slider, a selection, a map. A press that doesn't move is a click.
  Schema.Struct({ t: Schema.Literal("drag"), do: Schema.Literals(["down", "move", "up"]), x: Fraction, y: Fraction }),
  Schema.Struct({ t: Schema.Literal("wheel"), x: Fraction, y: Fraction, dx: Schema.Number, dy: Schema.Number }),
  Schema.Struct({ t: Schema.Literal("key"), key: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)) }),
  Schema.Struct({ t: Schema.Literal("text"), text: Schema.String.check(Schema.isMaxLength(10_000)) }),
  Schema.Struct({ t: Schema.Literal("nav"), url: Schema.String.check(Schema.isMaxLength(4000)) }),
  // A page the app opens (a server from the Terminal panel): a new tab, control unchanged.
  Schema.Struct({ t: Schema.Literal("open"), url: Schema.String.check(Schema.isMaxLength(4000)), owner: Owner }),
  Schema.Struct({ t: Schema.Literals(["back", "forward", "reload", "release", "previews"]) }),
  // Assumir: the person takes control without any input (the first click or key also does); each input renews the lease.
  Schema.Struct({ t: Schema.Literal("take") }),
  Schema.Struct({ t: Schema.Literal("save_meeting_account") }),
  Schema.Struct({ t: Schema.Literal("meeting_frame_rendered") }),
  // The person's view of the page: a phone's size or the computer's. Only the holder of control may change it; it goes
  // back to the computer's size when control ends, so the agent always works at the size its coordinates use.
  Schema.Struct({ t: Schema.Literal("viewport"), size: PanelViewport }),
  Schema.Struct({ t: Schema.Literal("newtab"), owner: Owner }),
  Schema.Struct({ t: Schema.Literals(["tab", "close", "view"]), id: Schema.String })
])
export type PanelFrame = typeof PanelFrame.Type

// ---------- down: to the panel ----------

export const BrowserTab = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  url: Schema.String,
  active: Schema.Boolean,
  owner: Schema.String, // whose browser it's in: an agent's profile (its id), "assistant", or "you"
  canGoBack: Schema.Boolean, // the tab's history has an earlier page
  canGoForward: Schema.Boolean, // and a later one (after a back)
  loading: Schema.Boolean // a frame of the page is still loading
})
export type BrowserTab = typeof BrowserTab.Type

// An agent at work in a chat's browser: the tool, the element by its name and where it is, then done. What it types
// never travels: it may be a password.
export const BrowserAct = Schema.Struct({
  agentId: Schema.NullOr(Schema.String),
  tool: Schema.String,
  target: Schema.optional(Schema.String),
  x: Schema.optional(Schema.Number),
  y: Schema.optional(Schema.Number),
  done: Schema.optional(Schema.Boolean),
  at: Schema.Number
})
export type BrowserAct = typeof BrowserAct.Type

export const PanelMessage = Schema.Union([
  // yours: this viewer holds the browser (or nobody does); masked: a password/card field has focus and the frames are
  // only the holder's; mayControl: false on a team server for a watch-only person.
  // leaseEndsAt: when the person's control ends unless they touch the page again (ms since the epoch), null if no one holds it.
  // viewport: the size the page is drawn at now, "phone" only while a person holds control and chose it.
  Schema.Struct({ t: Schema.Literal("state"), tabs: Schema.Array(BrowserTab), userControl: Schema.Boolean, yours: Schema.Boolean, masked: Schema.Boolean, mayControl: Schema.Boolean, leaseEndsAt: Schema.NullOr(Schema.Number), viewport: PanelViewport }),
  Schema.Struct({ t: Schema.Literal("act"), ...BrowserAct.fields }),
  Schema.Struct({ t: Schema.Literal("previews"), previews: Schema.Record(Schema.String, Schema.String) }), // owner → JPEG base64
  Schema.Struct({ t: Schema.Literal("error"), message: Schema.String })
])
export type PanelMessage = typeof PanelMessage.Type
