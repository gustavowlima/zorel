import { expect, test } from "bun:test"
import { Effect } from "effect"
import { HttpRouter } from "effect/http"
import { People } from "#server/access/access"
import { GOOGLE_CALLBACK } from "#server/agenda/google"
import { callbackPage } from "./routes"

test("the callback describes the connection in Portuguese and waits for confirmation", async () => {
  let finished = false
  let member = true
  const routes = callbackPage(GOOGLE_CALLBACK, "Google", () => Effect.succeed("person"), () =>
    Effect.sync(() => { finished = true })
  )
  const { handler, dispose } = HttpRouter.toWebHandler(routes, {
    disableLogger: true,
    middleware: (effect) => Effect.provideService(effect, People, { exists: () => member, name: () => "Ana <teste>" })
  })
  const address = `http://localhost${GOOGLE_CALLBACK}?state=test-state&code=test-code`
  try {
    const prompt = await handler(new Request(address, { headers: { "accept-language": "pt-BR,pt;q=0.9" } }))
    const html = await prompt.text()
    expect(prompt.status).toBe(200)
    expect(prompt.headers.get("cache-control")).toBe("no-store")
    expect(html).toContain('<html lang="pt-BR">')
    expect(html).toContain("Ana &lt;teste&gt;")
    expect(html).toContain("Conclua a conexão com o Google Calendar")
    expect(html).toContain("Conectar Google Calendar")
    expect(html).toContain('<svg class="art"')
    expect(finished).toBe(false)

    const result = await handler(new Request(address, { method: "POST", headers: { "accept-language": "pt-BR" } }))
    const complete = await result.text()
    expect(complete).toContain("Google Calendar conectado")
    expect(complete).not.toContain("<form")
    expect(finished).toBe(true)

    finished = false
    member = false
    const removed = await handler(new Request(address, { method: "POST" }))
    expect(removed.status).toBe(400)
    expect(finished).toBe(false)
  } finally {
    await dispose()
  }
})
