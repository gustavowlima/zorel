// The vault's tools (spec 048): which saved logins the agent may use, signing in with one, and asking the person for one.
// No password ever passes through here as text for the model: only an item's id, name, site and username.
import { Effect, Result } from "effect"
import { loginOrigin } from "@zorel/contracts"
import { Actions } from "#server/access/audit"
import { actionNames, fillLogin } from "#server/browser/browser-tools"
import { BrowserError } from "#server/browser/browser"
import { mask } from "#server/lib/observability"
import { RISKY } from "#server/access/permissions"
import type { VaultRow } from "../repo/vault"
import { guarded, resultText, str, textResult } from "#server/connectors/tools"
import { openItem, usableItems, type VaultAsk, vaultClosed } from "#server/vault/vault"
import type { TurnToolCtx, TurnToolHandler, TurnToolModule } from "./context"

export const VAULT_TOOLS = [
  {
    name: "zorel_vault_list",
    description: "List the site logins the user lets you sign in with: id, name, site and username. You never see a password.",
    inputSchema: { properties: {} }
  },
  {
    name: "zorel_vault_login",
    description:
      "Sign in on the page open in your browser with one of the user's saved logins. Zorel types the password itself; you never see it. Take the fields' refs from browser_snapshot. Works only when the page is at the login's exact site. If the site asks for the username on a page of its own, type it with browser_type and call this on the next page with only password_ref. Never ask the user to write a password in the chat.",
    inputSchema: {
      properties: { item: { type: "string", description: "the login's id" }, password_ref: { type: "string" }, username_ref: { type: "string" }, submit: { type: "boolean", description: "press Enter after typing" } },
      required: ["item", "password_ref"]
    }
  },
  {
    name: "zorel_vault_request",
    description:
      "Ask the user to save a login for a site so you can sign in. They fill it in on a card; you only learn whether they did. site: the address of the sign-in page itself (https://accounts.example.com), which may differ from the product's. Use it when zorel_vault_list has no login for that site.",
    inputSchema: { properties: { site: { type: "string" }, reason: { type: "string" } }, required: ["site", "reason"] }
  }
] as const

const askOf = ({ agent, person, chat, row, browserProfile }: TurnToolCtx): VaultAsk => ({ agentId: agent?.id, person, chatId: chat.id, turn: row, profile: browserProfile })
const line = (i: VaultRow) => `- ${i.name} [${i.id}]: ${i.origin}${i.username ? `, username ${i.username}` : ""}`

const list: TurnToolHandler = Effect.fnUntraced(function* (ctx) {
  const { store } = ctx.rt
  const closed = yield* vaultClosed(store, askOf(ctx))
  if (closed) return textResult(closed, true)
  const items = yield* usableItems(store, askOf(ctx))
  return textResult(items.length ? items.map(line).join("\n") : "No saved login for you here. zorel_vault_request asks the user for one.")
})

const login: TurnToolHandler = Effect.fnUntraced(function* (ctx, name, args) {
  const { rt, chat, row, agent, perms, askFirst, browserProfile, keep, step, finish, onWrite } = ctx
  const { store, browsers, secrets, audit, askApproval, nameOf } = rt
  const find = () => Effect.map(usableItems(store, askOf(ctx)), (items) => items.find((i) => i.id === args.item))
  const item = yield* find()
  if (!item || !agent) return textResult((yield* vaultClosed(store, askOf(ctx))) ?? "You have no login with that id. Call zorel_vault_list.", true)
  const s = yield* step(`Sign in with ${item.name}`, name, item.origin)
  const end = Effect.fnUntraced(function* (status: "ok" | "error" | "refused", text: string) {
    yield* audit.record(status === "ok" ? Actions.vaultUsed : Actions.vaultRefused, { target: item, actor: { type: "agent", id: agent.id }, after: { chatId: chat.id, origin: item.origin }, ...(status !== "ok" && { outcome: "denied", reason: text }) })
    keep({ tool: name, args: item.name, status, result: text })
    yield* finish(s, status, text)
    return textResult(text, status !== "ok")
  })
  // "Always" is kept per login. It doesn't hold for text from outside, nor for a button that commits to more than signing in.
  const alwaysKey = `vault:${item.id}`
  const submit = args.submit === true
  const risky = submit && RISKY.test(yield* actionNames(browsers, chat.id, "browser_type", { ref: args.password_ref, submit }, browserProfile))
  if (risky || row.outside || (askFirst && !perms.always.includes(alwaysKey))) {
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: `${nameOf(agent)} wants to sign in with ${item.name}`, args: `${item.origin}\n${item.username}`, cwd: null, params: args, about: { what: "vault", ask: "use", login: item.name, host: new URL(item.origin).host } }, risky || row.outside ? null : alwaysKey)
    if (outcome === "denied" || outcome === "expired") return yield* end("refused", "The user declined. Don't try again without asking.")
    const now = yield* find() // it may have changed while the card waited
    if (!now) return yield* end("refused", "The user took this login away from you.")
    if (now.origin !== item.origin || now.username !== item.username) return yield* end("refused", "The user changed this login while deciding. Call zorel_vault_list and start again.") // its new password is not for the old site
  }
  const password = openItem(secrets, item.id)
  if (!password) return yield* end("error", "This login has no password saved on this computer. Ask the user to type it again in Settings › Vault.")
  onWrite()
  const typed = yield* fillLogin(browsers, chat.id, { origin: item.origin, username: item.username, password, passwordRef: str(args.password_ref), usernameRef: str(args.username_ref), submit }, browserProfile, agent.id).pipe(
    // Only Zorel's own words: an error of the browser's may quote what was being typed.
    Effect.catchTag("PageFailed", () => Effect.fail(new BrowserError({ message: "The login wasn't typed: the page changed or the field didn't take it. Read the page again." }))),
    Effect.result
  )
  return yield* Result.isSuccess(typed) ? end("ok", resultText(guarded(textResult(mask(typed.success)), "the browser"))) : end("error", typed.failure.message)
})

const request: TurnToolHandler = Effect.fnUntraced(function* (ctx, name, args) {
  const { rt, chat, row, agent, person, step, finish } = ctx
  const { store, askApproval } = rt
  const closed = yield* vaultClosed(store, askOf(ctx))
  if (closed || !agent) return textResult(closed ?? "Only an agent can ask.", true)
  const origin = loginOrigin(str(args.site))
  if (!origin) return textResult("site must be an https address, such as https://accounts.example.com.", true)
  const s = yield* step(`Ask for a login to ${new URL(origin).host}`, name, origin)
  const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: origin, args: str(args.reason, 2000), cwd: null, params: args, about: { what: "vault", ask: "add", login: "", host: new URL(origin).host } })
  // The card saves the login before it answers: what counts is what is in the vault now.
  const item = outcome === "approved" ? (yield* store.vaultItems(person)).filter((i) => i.origin === origin && i.agentIds.includes(agent.id)).sort((a, b) => b.updatedAt - a.updatedAt)[0] : undefined
  yield* finish(s, item ? "ok" : "refused", item?.name)
  return item ? textResult(`The user saved it. Sign in with zorel_vault_login:\n${line(item)}`) : textResult("The user didn't save a login. Don't ask again for this site: say what you can do without it.", true)
})

const HANDLE: Readonly<Record<string, TurnToolHandler>> = { zorel_vault_list: list, zorel_vault_login: login, zorel_vault_request: request }
export const vault: TurnToolModule = { defs: VAULT_TOOLS, handle: (ctx, name, args) => HANDLE[name]!(ctx, name, args) }
