// The control plane's side of the Cloudflare account: one tunnel and one hostname per install (<install>.<zone>), made
// through the Cloudflare API with the account's token. The computer's connector runs the tunnel's token; the phone
// reaches https://<hostname> through Cloudflare, which is the address the pairing QR carries. The token is read from
// config here and never logged. Every step is injectable (fetch), so the tests run without the network.

export type TunnelConfig = {
  readonly accountId: string
  readonly zoneId: string
  readonly zone: string // "zorel.dev"
  readonly apiToken: string
  readonly fetch?: typeof fetch
}

export type Provisioned = { readonly tunnelId: string; readonly recordId: string; readonly hostname: string; readonly token: string }

export class TunnelError extends Error {}

type Envelope<T> = { readonly success: boolean; readonly errors?: ReadonlyArray<{ readonly message: string }>; readonly result: T }

const API = "https://api.cloudflare.com/client/v4"
// An install's id: lowercase letters and digits, as a DNS label (no dots, no leading dash).
const INSTALL = /^[a-z0-9][a-z0-9-]{7,62}$/

export function createTunnels(config: TunnelConfig) {
  const f = config.fetch ?? fetch
  const account = `/accounts/${config.accountId}/cfd_tunnel`

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await f(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${config.apiToken}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    const env = (await res.json().catch(() => undefined)) as Envelope<T> | undefined
    if (!res.ok || !env?.success) {
      const why = env?.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`
      throw new TunnelError(`${method} ${path}: ${why}`)
    }
    return env.result
  }

  const createTunnel = async (name: string): Promise<string> => (await call<{ id: string }>("POST", account, { name, config_src: "cloudflare" })).id
  const tunnelToken = (tunnelId: string): Promise<string> => call<string>("GET", `${account}/${tunnelId}/token`)
  // The tunnel's routes: this hostname to the local service, anything else refused.
  const setIngress = (tunnelId: string, hostname: string, service: string) =>
    call("PUT", `${account}/${tunnelId}/configurations`, { config: { ingress: [{ hostname, service }, { service: "http_status:404" }] } })
  const createRecord = async (hostname: string, tunnelId: string): Promise<string> =>
    (await call<{ id: string }>("POST", `/zones/${config.zoneId}/dns_records`, { type: "CNAME", name: hostname, content: `${tunnelId}.cfargotunnel.com`, proxied: true })).id
  const deleteRecord = (recordId: string) => call("DELETE", `/zones/${config.zoneId}/dns_records/${recordId}`)
  const deleteTunnel = (tunnelId: string) => call("DELETE", `${account}/${tunnelId}`)

  // One install: its tunnel, its routes to the local service, its DNS name, and the token for its connector. A failed step
  // undoes the ones before it, so a half-made install leaves nothing behind.
  async function provision(installId: string, service: string): Promise<Provisioned> {
    if (!INSTALL.test(installId)) throw new TunnelError(`install id "${installId}" is not a DNS label`)
    const hostname = `${installId}.${config.zone}`
    const tunnelId = await createTunnel(`zorel-${installId}`)
    try {
      const token = await tunnelToken(tunnelId)
      await setIngress(tunnelId, hostname, service)
      const recordId = await createRecord(hostname, tunnelId)
      return { tunnelId, recordId, hostname, token }
    } catch (err) {
      await deleteTunnel(tunnelId).catch(() => undefined)
      throw err
    }
  }

  // The name goes first, so no record points at a tunnel that is already gone.
  async function retire(p: { readonly tunnelId: string; readonly recordId: string }): Promise<void> {
    await deleteRecord(p.recordId)
    await deleteTunnel(p.tunnelId)
  }

  return { provision, retire }
}
