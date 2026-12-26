import { describe, expect, test } from "bun:test"
import { apparmorProfile, archOf, checksumFor, dockerRunArgs, envFile, flag, hostOf, httpsOrigin, languageFlag, languageOf, sandboxProbe, tailscaleUrl, tunnelToken, unitFile, updatePathFile, updateUnitFile } from "./plan"

describe("setup wizard: the language", () => {
  test("follows LC_ALL, then LC_MESSAGES, then LANG; C, POSIX or none is asked", () => {
    expect(languageOf({ LANG: "pt_BR.UTF-8" })).toBe("pt-BR")
    expect(languageOf({ LC_ALL: "en_US.UTF-8", LANG: "pt_BR.UTF-8" })).toBe("en")
    expect(languageOf({ LC_MESSAGES: "pt_PT.UTF-8", LANG: "en_US.UTF-8" })).toBe("pt-BR")
    expect(languageOf({ LANG: "C.UTF-8" })).toBeUndefined()
    expect(languageOf({ LANG: "POSIX" })).toBeUndefined()
    expect(languageOf({ LANG: "de_DE.UTF-8" })).toBeUndefined()
    expect(languageOf({})).toBeUndefined()
  })
  test("--lang wins", () => {
    expect(languageFlag(["--lang", "pt-BR"])).toBe("pt-BR")
    expect(languageFlag(["--lang=en"])).toBe("en")
    expect(languageFlag(["--lang", "fr"])).toBeUndefined()
    expect(languageFlag([])).toBeUndefined()
    expect(flag(["--bundle", "/tmp/z.tgz"], "bundle")).toBe("/tmp/z.tgz")
    expect(flag(["--image=x:1"], "image")).toBe("x:1")
  })
})

describe("setup wizard: what is typed and read", () => {
  test("a host, an https origin, the machine", () => {
    expect(hostOf(" https://Zorel.Example.com/x ")).toBe("zorel.example.com")
    expect(hostOf("localhost")).toBeUndefined()
    expect(hostOf("not a host")).toBeUndefined()
    expect(httpsOrigin("https://zorel.example.com/path")).toBe("https://zorel.example.com")
    expect(httpsOrigin("http://zorel.example.com")).toBeUndefined()
    expect(httpsOrigin("https://u:p@zorel.example.com")).toBeUndefined()
    expect(archOf("x86_64")).toBe("x64")
    expect(archOf("aarch64")).toBe("arm64")
    expect(archOf("riscv64")).toBeUndefined()
  })
  test("the tunnel's key, out of Cloudflare's whole command or alone", () => {
    const key = `eyJ${"aB3_-".repeat(12)}==`
    expect(tunnelToken(`sudo cloudflared service install ${key}`)).toBe(key)
    expect(tunnelToken(`docker run cloudflare/cloudflared tunnel run --token ${key}\n`)).toBe(key)
    expect(tunnelToken(key)).toBe(key)
    expect(tunnelToken("sudo cloudflared service install")).toBeUndefined()
  })
  test("the tailnet name, a checksum", () => {
    expect(tailscaleUrl(JSON.stringify({ Self: { DNSName: "box.tail1234.ts.net." } }))).toBe("https://box.tail1234.ts.net")
    expect(tailscaleUrl("not json")).toBeUndefined()
    const hex = "a".repeat(64)
    expect(checksumFor(`${hex}  zorel-server-linux-x64.tar.gz\n${"b".repeat(64)}  other`, "zorel-server-linux-x64.tar.gz")).toBe(hex)
    expect(checksumFor("bad  zorel-server-linux-x64.tar.gz", "zorel-server-linux-x64.tar.gz")).toBeUndefined()
  })
})

describe("setup wizard: what a direct install writes", () => {
  test("the env file points at what ships and trusts only the local proxy", () => {
    const env = envFile("https://z.example.com", "direct", "pt-BR")
    expect(env).toContain("ZOREL_PUBLIC_URL=https://z.example.com\n")
    expect(env).toContain("ZOREL_LISTEN=127.0.0.1:4317\n")
    expect(env).toContain("ZOREL_TRUSTED_PROXIES=127.0.0.1\n")
    expect(env).toContain("ZOREL_HOME=/var/lib/zorel/data\n") // apart from the home, where project folders go
    expect(env).toContain("ZOREL_WEB_DIR=/opt/zorel/web\n") // people open it in the browser too
    expect(env).toContain("LANG=pt_BR.UTF-8\n")
  })
  test("the service runs as zorel, never root; Docker listens on the loopback only", () => {
    expect(unitFile()).toContain("User=zorel\n")
    expect(unitFile()).toContain("Environment=HOME=/var/lib/zorel\n")
    const run = dockerRunArgs("https://z.example.com", "img", "en")
    expect(run).toContain("--init")
    expect(run).toContain("127.0.0.1:4317:4317")
    expect(run).toContain("zorel-home:/home/bun") // the AI's sign-ins outlive an update
    expect(run).toContain("systempaths=unconfined") // the agents' sandbox starts in the container
  })
  test("the update service runs a program of its own; Zorel only reads what it says", () => {
    expect(updateUnitFile("direct")).toContain("ExecStart=/usr/local/lib/zorel/zorel-server server-update\n")
    expect(updateUnitFile("docker")).toContain("After=network-online.target docker.service\n")
    expect(updatePathFile("/data")).toContain("PathExists=/data/update-request\n")
    expect(envFile("https://z.example.com", "direct", "en")).toContain("ZOREL_UPDATE_DIR=/var/lib/zorel-update\n")
    expect(dockerRunArgs("https://z.example.com", "img", "en")).toContain("/var/lib/zorel-update:/update:ro")
  })
  test("AppArmor: bubblewrap alone in a direct install, Zorel's container by name in Docker", () => {
    expect(apparmorProfile("direct")).toContain("profile zorel-agents /usr/bin/bwrap flags=(unconfined) {")
    expect(apparmorProfile("docker")).toContain("profile zorel-agents flags=(unconfined) {")
    expect(dockerRunArgs("https://z.example.com", "img", "en")).toContain("apparmor=unconfined")
    expect(dockerRunArgs("https://z.example.com", "img", "en", "zorel-agents")).toContain("apparmor=zorel-agents")
  })
  test("the sandbox is tried under the service's own limits", () => {
    for (const limit of ["NoNewPrivileges=true", "ProtectSystem=full", "PrivateTmp=true"]) {
      expect(sandboxProbe("direct")).toContain(limit)
      expect(unitFile()).toContain(`${limit}\n`)
    }
  })
})
