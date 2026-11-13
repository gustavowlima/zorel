import { describe, expect, test } from "bun:test"
import { archOf, checksumFor, dockerRunArgs, envFile, flag, hostOf, httpsOrigin, languageFlag, languageOf, setupLinkIn, tailscaleUrl, unitFile } from "./plan.ts"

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
  test("the setup link in the log, the tailnet name, a checksum", () => {
    const log = "x\nZorel needs its first owner. Open (valid 1 hour): https://z.example.com/setup?t=old\nrestart\nZorel needs its first owner. Open (valid 1 hour): https://z.example.com/setup?t=Ab-9_x\n"
    expect(setupLinkIn(log)).toBe("https://z.example.com/setup?t=Ab-9_x")
    expect(setupLinkIn("Zorel is up at https://z.example.com")).toBeUndefined()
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
    expect(env).toContain("ZOREL_WEB_DIR=/opt/zorel/web\n")
    expect(env).toContain("ZOREL_HOME=/var/lib/zorel/data\n") // apart from the home, where project folders go
    expect(env).toContain("LANG=pt_BR.UTF-8\n")
  })
  test("the service runs as zorel, never root; Docker listens on the loopback only", () => {
    expect(unitFile()).toContain("User=zorel\n")
    expect(unitFile()).toContain("Environment=HOME=/var/lib/zorel\n")
    expect(dockerRunArgs("https://z.example.com", "img", "en")).toContain("127.0.0.1:4317:4317")
  })
})
