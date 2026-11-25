import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NO_FEED, TARGETS, buildEnv, channelName, diskImage, icoFrom, infoPlist, macSigning, quote, renameFeed, stageDiskImage, vpkArgs, windowsSigning } from "./package.ts";

describe("the bundle and the icon", () => {
  test("Info.plist names the identifier the app reads its bundle by, and the version", () => {
    const plist = infoPlist("0.6.0");
    expect(plist).toContain("<key>CFBundleIdentifier</key><string>dev.zorel.app</string>");
    expect(plist).toContain("<key>CFBundleShortVersionString</key><string>0.6.0</string>");
    expect(plist).toContain("<key>CFBundleExecutable</key><string>zorel-native</string>");
  });

  test("Info.plist makes zorel:// links (invites) open the app", () => {
    expect(infoPlist("0.6.0")).toContain("<key>CFBundleURLSchemes</key><array><string>zorel</string></array>");
  });

  test("the .ico holds each PNG at its size, with the offsets that find it", () => {
    const png = (n: number) => new Uint8Array(n).fill(n);
    const ico = icoFrom([
      { size: 16, png: png(10) },
      { size: 256, png: png(20) },
    ]);
    expect(ico.readUInt16LE(2)).toBe(1); // icon, not cursor
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico[6]).toBe(16);
    expect(ico[22]).toBe(0); // 256 is written as 0
    const second = ico.readUInt32LE(6 + 16 + 12);
    expect(second).toBe(6 + 32 + 10);
    expect(ico.subarray(second, second + 20)).toEqual(png(20));
  });
});

describe("the update feed", () => {
  test("update packages are named per channel, and the feed follows them", () => {
    expect(channelName("dev.zorel.app-0.6.0-full.nupkg", "osx-arm64")).toBe("dev.zorel.app-0.6.0-osx-arm64-full.nupkg");
    expect(channelName("dev.zorel.app-0.6.0-delta.nupkg", "win-x64")).toBe("dev.zorel.app-0.6.0-win-x64-delta.nupkg");
    // vpk already names the channel (given --channel): renamed once, not twice.
    expect(channelName("dev.zorel.app-0.0.1-osx-arm64-full.nupkg", "osx-arm64")).toBe("dev.zorel.app-0.0.1-osx-arm64-full.nupkg");
    const names = new Map([["dev.zorel.app-0.6.0-full.nupkg", "dev.zorel.app-0.6.0-linux-x64-full.nupkg"]]);
    const feed = renameFeed({ Assets: [{ FileName: "dev.zorel.app-0.6.0-full.nupkg" }, { FileName: "other.nupkg" }] }, names);
    expect(feed.Assets?.map((a) => a.FileName)).toEqual(["dev.zorel.app-0.6.0-linux-x64-full.nupkg", "other.nupkg"]);
  });

  test("each system has its channel and the installer name vpk gives it", () => {
    expect(Object.values(TARGETS).map((t) => t.channel).sort()).toEqual(["linux-x64", "osx-arm64", "osx-x64", "win-x64"]);
    expect(TARGETS["win32-x64"]?.installer.test("dev.zorel.app-Setup.exe")).toBe(true);
    expect(TARGETS["darwin-arm64"]?.installer.test("dev.zorel.app-0.6.0.pkg")).toBe(true);
    expect(TARGETS["linux-x64"]?.installer.test("dev.zorel.app-0.6.0.AppImage")).toBe(true);
  });
});

describe("signing comes from the environment only", () => {
  test("no macOS variables: no flags, so the package is unsigned and the script says so", () => {
    expect(macSigning({}, undefined, () => "unused")).toEqual([]);
  });

  test("the Developer ID identities, the notary profile and the entitlements go to vpk", () => {
    const flags = macSigning(
      { ZOREL_MAC_SIGN_IDENTITY: "Developer ID Application: Zorel", ZOREL_MAC_INSTALLER_IDENTITY: "Developer ID Installer: Zorel" },
      "/tmp/zorel.keychain-db",
      () => "zorel-notary",
    );
    expect(flags).toContain("--signAppIdentity");
    expect(flags[flags.indexOf("--signInstallIdentity") + 1]).toBe("Developer ID Installer: Zorel");
    expect(flags[flags.indexOf("--notaryProfile") + 1]).toBe("zorel-notary");
    expect(flags[flags.indexOf("--keychain") + 1]).toBe("/tmp/zorel.keychain-db");
    expect(flags[flags.indexOf("--signEntitlements") + 1]).toMatch(/entitlements\.plist$/);
  });

  test("Windows: a PFX through signtool parameters, a template for other signers, or nothing", () => {
    expect(windowsSigning({}, () => "/tmp/c.pfx")).toEqual([]);
    const pfx = windowsSigning({ ZOREL_WIN_CERT_PFX_BASE64: "AAAA", ZOREL_WIN_CERT_PASSWORD: "secret" }, () => "/tmp/c.pfx");
    expect(pfx[0]).toBe("--signParams");
    expect(pfx[1]).toContain("/f /tmp/c.pfx /p secret /tr http://timestamp.digicert.com");
    expect(windowsSigning({ ZOREL_WIN_SIGN_TEMPLATE: "AzureSignTool sign {{file}}" }, () => "")).toEqual([
      "--signTemplate",
      "AzureSignTool sign {{file}}",
    ]);
  });

  test("a password or path with spaces is quoted for the command line", () => {
    expect(quote("a b")).toBe('"a b"');
    expect(quote("ab")).toBe("ab");
  });
});

describe("vpk's arguments", () => {
  test("the Mac bundle is the pack directory; the entry executable is named (vpk fails without it), the icon is in the bundle", () => {
    const args = vpkArgs({ target: TARGETS["darwin-arm64"]!, version: "0.6.0", packDir: "/s/Zorel.app", outDir: "/o", signing: [] });
    expect(args).toEqual(expect.arrayContaining(["pack", "--packId", "dev.zorel.app", "--packVersion", "0.6.0", "--channel", "osx-arm64", "--runtime", "osx-arm64"]));
    expect(args[args.indexOf("--mainExe") + 1]).toBe("zorel-native");
    expect(args).not.toContain("--icon");
  });

  test("Windows and Linux name the executable and the icon", () => {
    const win = vpkArgs({ target: TARGETS["win32-x64"]!, version: "0.6.0", packDir: "/s/app", outDir: "/o", icon: "/s/zorel.ico", signing: [] });
    expect(win[win.indexOf("--mainExe") + 1]).toBe("zorel-native.exe");
    expect(win[win.indexOf("--icon") + 1]).toBe("/s/zorel.ico");
  });
});

describe("the release build's environment", () => {
  test("cargo gets the version the app shows and the feed it checks, the feed trimmed", () => {
    const env = buildEnv({ PATH: "/bin", ZOREL_UPDATE_URL: " https://feed.example/releases " }, "0.7.7");
    expect(env.ZOREL_VERSION).toBe("0.7.7");
    expect(env.ZOREL_UPDATE_URL).toBe("https://feed.example/releases");
    expect(env.PATH).toBe("/bin");
  });

  test("without a feed the build's feed is empty, which the packager refuses", () => {
    expect(buildEnv({}, "0.7.7").ZOREL_UPDATE_URL).toBe("");
    expect(buildEnv({ ZOREL_UPDATE_URL: "   " }, "0.7.7").ZOREL_UPDATE_URL).toBe("");
    expect(NO_FEED).toContain("ZOREL_UPDATE_URL");
  });
});

describe("the macOS disk image", () => {
  test("each Mac system has one, named for its architecture; the others have none", () => {
    expect(TARGETS["darwin-arm64"]?.dmg).toBe("Zorel-mac-arm64.dmg");
    expect(TARGETS["darwin-x64"]?.dmg).toBe("Zorel-mac-x64.dmg");
    expect(TARGETS["win32-x64"]?.dmg).toBeUndefined();
    expect(TARGETS["linux-x64"]?.dmg).toBeUndefined();
  });

  test.skipIf(process.platform !== "darwin")("the app unpacked from vpk's portable zip keeps its updater and runs; the image links Applications", () => {
    const work = mkdtempSync(join(tmpdir(), "zorel-dmg-test-"));
    try {
      // The same layout vpk's portable zip has: the app, its updater and version file, and an executable.
      const app = join(work, "src", "Zorel.app", "Contents");
      mkdirSync(join(app, "MacOS"), { recursive: true });
      writeFileSync(join(app, "MacOS", "zorel-native"), "#!/bin/sh\n");
      chmodSync(join(app, "MacOS", "zorel-native"), 0o755);
      writeFileSync(join(app, "MacOS", "sq.version"), "0.0.1\n");
      writeFileSync(join(app, "MacOS", "UpdateMac"), "");
      const zip = join(work, "portable.zip");
      const z = Bun.spawnSync(["ditto", "-c", "-k", "--keepParent", join(work, "src", "Zorel.app"), zip]);
      expect(z.exitCode).toBe(0);

      const folder = stageDiskImage(zip, join(work, "Zorel"));
      expect(existsSync(join(folder, "Zorel.app", "Contents", "MacOS", "sq.version"))).toBe(true);
      expect(existsSync(join(folder, "Zorel.app", "Contents", "MacOS", "UpdateMac"))).toBe(true);
      expect(statSync(join(folder, "Zorel.app", "Contents", "MacOS", "zorel-native")).mode & 0o111).not.toBe(0);
      expect(existsSync(join(folder, "__MACOSX"))).toBe(false);
      expect(lstatSync(join(folder, "Applications")).isSymbolicLink()).toBe(true);
      expect(readlinkSync(join(folder, "Applications"))).toBe("/Applications");

      const dmg = join(work, "Zorel-mac-test.dmg");
      diskImage(folder, dmg, "Zorel");
      expect(statSync(dmg).size).toBeGreaterThan(0);

      // Mount the image read-only and check what a user would drag: the app with its updater, and the link.
      const mount = join(work, "mounted");
      mkdirSync(mount);
      const attach = Bun.spawnSync(["hdiutil", "attach", "-nobrowse", "-readonly", "-noverify", "-mountpoint", mount, dmg]);
      expect(attach.exitCode).toBe(0);
      try {
        expect(existsSync(join(mount, "Zorel.app", "Contents", "MacOS", "UpdateMac"))).toBe(true);
        expect(existsSync(join(mount, "Zorel.app", "Contents", "MacOS", "sq.version"))).toBe(true);
        expect(readlinkSync(join(mount, "Applications"))).toBe("/Applications");
      } finally {
        Bun.spawnSync(["hdiutil", "detach", mount, "-force"]);
      }
    } finally {
      Bun.spawnSync(["rm", "-rf", work]);
    }
  }, 60_000);
});
