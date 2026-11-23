#!/usr/bin/env bun
// Zorel's native desktop packages (spec 022 Phase 5; spec 019 T048). Run once per system that gets a release:
//   bun apps/desktop/scripts/package.ts [--version 0.6.0] [--binary <zorel-native>] [--dry-run]
// The version comes from --version or ZOREL_VERSION (CI passes the tag's). --binary skips the release build.
// 1. zorel-native built for release (cargo build --release --locked -p zorel-native).
// 2. The engine staged for the app: zorel-server as one binary, the migrations,
//    playwright-core and onnxruntime-node (both loaded by path), THIRD_PARTY_LICENSES.md.
// 3. The app: macOS Zorel.app (Info.plist with dev.zorel.app, Zorel.icns, the engine in Contents/Resources); Windows and
//    Linux a folder with the executable and engine/ beside it.
// 4. vpk pack (Velopack, pinned). Signing comes from the environment only, and is skipped with a message when absent:
//    macOS  ZOREL_MAC_SIGN_IDENTITY + ZOREL_MAC_INSTALLER_IDENTITY (Developer ID), ZOREL_MAC_KEYCHAIN (optional), and
//           ZOREL_NOTARY_PROFILE or APPLE_ID + APPLE_TEAM_ID + APPLE_APP_SPECIFIC_PASSWORD (a profile is stored for the run).
//    Windows ZOREL_WIN_CERT_PFX_BASE64 + ZOREL_WIN_CERT_PASSWORD (signtool), or ZOREL_WIN_SIGN_TEMPLATE (any signer with
//           {{file}}, e.g. AzureSignTool); ZOREL_WIN_TIMESTAMP_URL overrides the timestamp server.
//    Linux   not signed.
// 5. apps/desktop/dist/release: the installer under a stable name (install.sh and the download links use it) with its
//    .sha256, the update packages and the feed. The update packages carry their channel (dev.zorel.app-<version>-osx-arm64-full.nupkg,
//    vpk's name when given --channel), so the systems' packages never collide in one feed; the feed follows them.
//    macOS also gets a disk image (.dmg) to drag Zorel into Applications, made from vpk's portable zip (the same app, with its updater).
// The release build gets the version the app shows (ZOREL_VERSION) and the feed it checks (ZOREL_UPDATE_URL) from this
// script's environment, and a release without a feed is refused: an app built without one never checks for updates.
// --dry-run prints the plan and checks the inputs; it builds, signs and writes nothing.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const APP = resolve(import.meta.dir, "..");
const REPO = resolve(APP, "../..");
const SERVER = join(REPO, "apps/server");
// The icon source: assets/icon.iconset, made from assets/icon.png by scripts/icons.sh.
const ICONSET = join(REPO, "apps/desktop/assets/icon.iconset");
const ENTITLEMENTS = join(APP, "scripts/entitlements.plist");
const DIST = join(APP, "dist");
const PACK_ID = "dev.zorel.app";
const TITLE = "Zorel";
// The vpk CLI (a .NET global tool) at the Velopack version the app's update client uses (the velopack crate's version, apps/desktop/Cargo.toml).
export const VPK_VERSION = "1.3.39-g8d2844f";
const TIMESTAMP_URL = "http://timestamp.digicert.com";
const SEMVER = /^\d+\.\d+\.\d+$/; // plain: macOS's CFBundleVersion takes dotted numbers only

type Env = Record<string, string | undefined>;
type Target = {
  channel: string; // Velopack's channel and runtime: one per system and architecture
  mac: boolean;
  exe: string;
  installer: RegExp; // what vpk names the installer
  stable: string; // the release's name for it
  portable?: string; // Windows' portable zip, with its release name
  dmg?: string; // macOS' drag-to-Applications disk image, with its release name
};

// Keyed by process.platform-process.arch: a table, not a chain of ifs.
export const TARGETS: Record<string, Target> = {
  "darwin-arm64": { channel: "osx-arm64", mac: true, exe: "zorel-native", installer: /\.pkg$/, stable: "Zorel-mac-arm64.pkg", dmg: "Zorel-mac-arm64.dmg" },
  "darwin-x64": { channel: "osx-x64", mac: true, exe: "zorel-native", installer: /\.pkg$/, stable: "Zorel-mac-x64.pkg", dmg: "Zorel-mac-x64.dmg" },
  "win32-x64": { channel: "win-x64", mac: false, exe: "zorel-native.exe", installer: /-Setup\.exe$/, stable: "Zorel-win-x64-Setup.exe", portable: "Zorel-win-x64-Portable.zip" },
  "linux-x64": { channel: "linux-x64", mac: false, exe: "zorel-native", installer: /\.AppImage$/, stable: "Zorel-linux-x64.AppImage" },
};

function fail(message: string): never {
  console.error(`package: ${message}`);
  process.exit(1);
}

async function run(cmd: string[], cwd: string, env: Env = process.env): Promise<number> {
  return Bun.spawn(cmd, { cwd, env, stdin: "inherit", stdout: "inherit", stderr: "inherit" }).exited;
}

async function must(cmd: string[], cwd: string, what: string, env?: Env) {
  if ((await run(cmd, cwd, env)) !== 0) fail(`${what} failed`);
}

// A value for a command line that runs without a shell: spaces need the quotes vpk reads.
export const quote = (s: string) => (/\s/.test(s) ? `"${s}"` : s);

export const NO_FEED = "ZOREL_UPDATE_URL is empty: a release built without the update feed never checks for updates (set the repository variable, as CI does)";

// The release build's environment. cargo reads both values at compile time: build.rs embeds the version the app shows,
// and shell/updates.rs the feed it checks. The feed is trimmed, as the value the app gets.
export function buildEnv(env: Env, version: string): Env {
  return { ...env, ZOREL_VERSION: version, ZOREL_UPDATE_URL: (env.ZOREL_UPDATE_URL ?? "").trim() };
}

// Velopack's portable zip holds the same Zorel.app as the installer, with the updater inside (Contents/MacOS/UpdateMac and
// sq.version). ditto unpacks it: it keeps the executable bits and leaves out the __MACOSX folders the zip carries. The folder
// is what the image shows: the app and a link to Applications, for dragging the app there.
export function stageDiskImage(zip: string, folder: string): string {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const r = Bun.spawnSync(["ditto", "-x", "-k", zip, folder], { stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) throw new Error(`ditto didn't unpack ${zip}`);
  symlinkSync("/Applications", join(folder, "Applications"));
  return folder;
}

// The compressed disk image of a folder, with the volume named after the app (macOS only: hdiutil).
export function diskImage(folder: string, out: string, volume: string) {
  rmSync(out, { force: true });
  const r = Bun.spawnSync(["hdiutil", "create", "-volname", volume, "-srcfolder", folder, "-ov", "-format", "UDZO", out], {
    stdout: "inherit",
    stderr: "inherit",
  });
  if (r.exitCode !== 0) throw new Error(`hdiutil didn't make ${out}`);
}

// The SHA-256 next to a release file, in the `sha256sum` form.
function checksum(releaseDir: string, name: string) {
  const sum = createHash("sha256").update(readFileSync(join(releaseDir, name))).digest("hex");
  writeFileSync(join(releaseDir, `${name}.sha256`), `${sum}  ${name}\n`);
}

// The .app's Info.plist. The identifier is the one the app reads its own bundle by (notifications, shell/notify.rs).
// CFBundleURLTypes: zorel:// links (invites, shell/url_scheme.rs) open this app.
export function infoPlist(version: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleDisplayName</key><string>${TITLE}</string>
  <key>CFBundleExecutable</key><string>zorel-native</string>
  <key>CFBundleIconFile</key><string>Zorel</string>
  <key>CFBundleIdentifier</key><string>${PACK_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>${TITLE}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
  <key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>${PACK_ID}.invite</string><key>CFBundleURLSchemes</key><array><string>zorel</string></array></dict></array>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
}

// A Windows icon file holding png images (Windows Vista and later read them): the header, one entry per image, the data.
export function icoFrom(images: Array<{ size: number; png: Uint8Array }>): Uint8Array {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, at); // 0 stands for 256
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4); // colour planes
    head.writeUInt16LE(32, at + 6); // bits per pixel
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.png)]);
}

// The update package's name for a channel: dev.zorel.app-0.6.0-full.nupkg → dev.zorel.app-0.6.0-osx-arm64-full.nupkg. vpk
// already puts the channel in the name when `--channel` is given (it does, here), so a name that has it is kept as it is.
export const channelName = (file: string, channel: string) =>
  file.includes(`-${channel}-`) ? file : file.replace(/-(full|delta)\.nupkg$/, `-${channel}-$1.nupkg`);

// The feed (releases.<channel>.json) names its packages: the renamed ones, with the same size and checksums.
export function renameFeed(feed: { Assets?: Array<{ FileName?: string }> }, names: Map<string, string>) {
  for (const asset of feed.Assets ?? []) if (asset.FileName && names.has(asset.FileName)) asset.FileName = names.get(asset.FileName);
  return feed;
}

// Signing from the environment. Returns the vpk flags; an empty list when not configured (the caller says so).
export function macSigning(env: Env, keychain: string | undefined, profile: () => string): string[] {
  const app = env.ZOREL_MAC_SIGN_IDENTITY;
  const installer = env.ZOREL_MAC_INSTALLER_IDENTITY;
  if (!app && !installer) return [];
  if (!app || !installer) fail("macOS signing needs both ZOREL_MAC_SIGN_IDENTITY and ZOREL_MAC_INSTALLER_IDENTITY");
  return [
    "--signAppIdentity", app,
    "--signInstallIdentity", installer,
    "--notaryProfile", profile(),
    "--signEntitlements", ENTITLEMENTS,
    ...(keychain ? ["--keychain", keychain] : []),
  ];
}

export function windowsSigning(env: Env, pfxPath: () => string): string[] {
  const template = env.ZOREL_WIN_SIGN_TEMPLATE;
  if (template) return ["--signTemplate", template];
  if (!env.ZOREL_WIN_CERT_PFX_BASE64) return [];
  const tsa = env.ZOREL_WIN_TIMESTAMP_URL || TIMESTAMP_URL;
  const params = `/fd sha256 /td sha256 /f ${quote(pfxPath())} /p ${quote(env.ZOREL_WIN_CERT_PASSWORD ?? "")} /tr ${tsa}`;
  return ["--signParams", params];
}

// Everything vpk needs for one system. The bundle or folder is the pack directory. The entry executable is named on every
// system: vpk looks for the one that runs Velopack's hooks, and on macOS too it is not called after the pack id (dev.zorel.app),
// so without it vpk fails. The icon is named where the system needs one (Windows, Linux; macOS reads it from the bundle).
export function vpkArgs(o: { target: Target; version: string; packDir: string; outDir: string; icon?: string; signing: string[] }): string[] {
  const { target, version, packDir, outDir, icon, signing } = o;
  return [
    "pack", "--packId", PACK_ID, "--packTitle", TITLE, "--packAuthors", TITLE, "--packVersion", version,
    "--packDir", packDir, "--outputDir", outDir, "--channel", target.channel, "--runtime", target.channel,
    "--mainExe", target.exe,
    ...(icon ? ["--icon", icon] : []),
    ...signing,
  ];
}

// The engine into `to`, staged for the app: the server as one binary, the runtimes it loads by path.
async function stageEngine(to: string, exe: string) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const env = { ...process.env, ZOREL_BUILD_DIR: to };
  await must(["bun", join(SERVER, "scripts/server.ts")], REPO, "the server build", env);
  await must(["bun", join(SERVER, "scripts/playwright.ts")], REPO, "staging playwright-core", env);
  await must(["bun", join(SERVER, "scripts/onnx.ts")], REPO, "staging onnxruntime-node", env);
  cpSync(join(SERVER, "drizzle"), join(to, "drizzle"), { recursive: true });
  await must(["bun", join(REPO, "scripts/third-party-licenses.ts"), join(to, "THIRD_PARTY_LICENSES.md")], REPO, "the third-party licenses");
  const bin = join("bin", "napi-v6", process.platform, process.arch);
  const needed = [exe, "drizzle", "playwright-core/package.json", "onnxruntime-node/dist/index.cjs", join("onnxruntime-node", bin), "THIRD_PARTY_LICENSES.md"];
  const missing = needed.filter((p) => !existsSync(join(to, p)));
  if (missing.length > 0) fail(`the engine is missing ${missing.join(", ")}`);
}

// The Mac bundle's icon, made from the iconset with iconutil (macOS only).
function macIcon(to: string) {
  const r = Bun.spawnSync(["iconutil", "-c", "icns", ICONSET, "-o", to], { stdout: "inherit", stderr: "inherit" });
  if (r.exitCode !== 0) fail("iconutil didn't make Zorel.icns");
}

// The Windows icon: the iconset's png files, as one .ico.
function windowsIcon(to: string) {
  const sizes = [16, 32, 128, 256];
  const images = sizes.map((size) => ({ size, png: new Uint8Array(readFileSync(join(ICONSET, `icon_${size}x${size}.png`))) }));
  writeFileSync(to, icoFrom(images));
}

// The Velopack output's files, renamed for the release, and the feed. Fails when vpk didn't make what the release needs.
function publish(outDir: string, releaseDir: string, target: Target) {
  const files = readdirSync(outDir);
  const one = (re: RegExp, what: string) => {
    const found = files.filter((f) => re.test(f));
    if (found.length !== 1) fail(`vpk made ${found.length} ${what} in ${outDir} (expected one): ${files.join(", ") || "nothing"}`);
    return found[0] as string;
  };
  const feed = `releases.${target.channel}.json`;
  if (!files.includes(feed)) fail(`vpk made no ${feed}`);
  const full = one(/-full\.nupkg$/, "full update package");
  const names = new Map(files.filter((f) => /-(full|delta)\.nupkg$/.test(f)).map((f) => [f, channelName(f, target.channel)]));
  for (const [from, to] of names) copyFileSync(join(outDir, from), join(releaseDir, to));
  const installer = one(target.installer, "installer");
  copyFileSync(join(outDir, installer), join(releaseDir, target.stable));
  checksum(releaseDir, target.stable);
  if (target.portable) copyFileSync(join(outDir, one(/-Portable\.zip$/, "portable zip")), join(releaseDir, target.portable));
  if (target.dmg) {
    const work = mkdtempSync(join(tmpdir(), "zorel-dmg-"));
    try {
      const folder = stageDiskImage(join(outDir, one(/-Portable\.zip$/, "portable zip")), join(work, TITLE));
      diskImage(folder, join(releaseDir, target.dmg), TITLE);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    checksum(releaseDir, target.dmg);
  }
  const json = renameFeed(JSON.parse(readFileSync(join(outDir, feed), "utf8")), names);
  writeFileSync(join(releaseDir, feed), `${JSON.stringify(json, null, 2)}\n`);
  return { full, installer };
}

// Stores the notary credentials of the run in the keychain, under a profile vpk names.
function storeNotary(env: Env): string {
  const { APPLE_ID: id, APPLE_TEAM_ID: team, APPLE_APP_SPECIFIC_PASSWORD: password } = env;
  if (!id || !team || !password) fail("notarization needs ZOREL_NOTARY_PROFILE, or APPLE_ID, APPLE_TEAM_ID and APPLE_APP_SPECIFIC_PASSWORD");
  // ponytail: notarytool takes the password as an argument (other processes of this user can see it while it runs); on a
  // CI runner only the job's own steps are there. A keychain-only path would need a stored profile made beforehand.
  const profile = "zorel-notary";
  const r = Bun.spawnSync(["xcrun", "notarytool", "store-credentials", profile, "--apple-id", id, "--team-id", team, "--password", password], { stdout: "ignore", stderr: "inherit" });
  if (r.exitCode !== 0) fail("the notary profile wasn't stored");
  return profile;
}

async function main() {
  let values: { "dry-run"?: boolean; version?: string; binary?: string };
  try {
    ({ values } = parseArgs({
      args: Bun.argv.slice(2),
      options: { "dry-run": { type: "boolean" }, version: { type: "string" }, binary: { type: "string" } },
      strict: true,
    }));
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
  const dry = Boolean(values["dry-run"]);
  const version = values.version ?? process.env.ZOREL_VERSION ?? (dry ? "0.0.0" : "");
  if (!SEMVER.test(version)) fail(`the version must be X.Y.Z (got "${version}"): --version or ZOREL_VERSION, as CI sets it from the tag`);
  const key = `${process.platform}-${process.arch}`;
  const target = TARGETS[key] ?? fail(`no native package for ${key}`);
  const exeName = target.exe;
  const binary = values.binary ?? join(REPO, "target/release", exeName);
  const outDir = join(DIST, "vpk", target.channel);
  const releaseDir = join(DIST, "release");
  const stage = join(DIST, "stage", target.channel);
  const packDir = target.mac ? join(stage, `${TITLE}.app`) : join(stage, "app");
  const icon = target.mac ? undefined : join(stage, target.exe.endsWith(".exe") ? "zorel.ico" : "zorel.png");
  const keychain = process.env.ZOREL_MAC_KEYCHAIN || undefined;
  const pfx = join(stage, "codesign.pfx");
  const build = buildEnv(process.env, version);
  if (!build.ZOREL_UPDATE_URL && !dry) fail(NO_FEED);

  if (dry) {
    for (const p of [ICONSET, SERVER, ENTITLEMENTS]) if (!existsSync(p)) fail(`missing ${p}`);
    const signing = target.mac
      ? macSigning(process.env, keychain, () => "<notary profile>")
      : windowsSigning(process.env, () => pfx);
    console.info(`plan for ${key} (${target.channel}), version ${version}`);
    console.info(`  binary: ${binary}${values.binary ? "" : " (cargo build --release --locked -p zorel-native)"}`);
    console.info(`  update feed: ${build.ZOREL_UPDATE_URL || "none: a release would stop here (ZOREL_UPDATE_URL)"}`);
    if (target.dmg) console.info(`  disk image: ${join(releaseDir, target.dmg)} (from vpk's portable zip, with Applications linked)`);
    console.info(`  app: ${packDir}`);
    console.info(`  vpk ${VPK_VERSION}: ${Bun.which("vpk") ?? "not on PATH (dotnet tool install -g vpk --version " + VPK_VERSION + ")"}`);
    console.info(`  vpk ${vpkArgs({ target, version, packDir, outDir, icon, signing }).join(" ")}`);
    if (target.mac && signing.length === 0) console.info("  signing: none (macOS: set ZOREL_MAC_SIGN_IDENTITY, ZOREL_MAC_INSTALLER_IDENTITY, ZOREL_NOTARY_PROFILE or APPLE_ID/APPLE_TEAM_ID/APPLE_APP_SPECIFIC_PASSWORD)");
    if (!target.mac && signing.length === 0) console.info("  signing: none (Windows: set ZOREL_WIN_CERT_PFX_BASE64 + ZOREL_WIN_CERT_PASSWORD, or ZOREL_WIN_SIGN_TEMPLATE)");
    if (target.channel.startsWith("linux")) console.info("  signing: Linux is not signed");
    console.info("dry run: nothing built, signed or written");
    return;
  }

  if (!values.binary) await must(["cargo", "build", "--release", "--locked", "-p", "zorel-native"], REPO, "the release build", build);
  if (!existsSync(binary)) fail(`no executable at ${binary}`);
  rmSync(stage, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
  rmSync(releaseDir, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  mkdirSync(releaseDir, { recursive: true });

  if (target.mac) {
    const contents = join(packDir, "Contents");
    mkdirSync(join(contents, "MacOS"), { recursive: true });
    mkdirSync(join(contents, "Resources"), { recursive: true });
    copyFileSync(binary, join(contents, "MacOS", "zorel-native"));
    chmodSync(join(contents, "MacOS", "zorel-native"), 0o755);
    writeFileSync(join(contents, "Info.plist"), infoPlist(version));
    macIcon(join(contents, "Resources", "Zorel.icns"));
    await stageEngine(join(contents, "Resources", "engine"), "zorel-server");
  } else {
    mkdirSync(packDir, { recursive: true });
    copyFileSync(binary, join(packDir, exeName));
    if (!target.exe.endsWith(".exe")) chmodSync(join(packDir, exeName), 0o755);
    await stageEngine(join(packDir, "engine"), target.exe.endsWith(".exe") ? "zorel-server.exe" : "zorel-server");
    if (target.exe.endsWith(".exe")) windowsIcon(icon as string);
    else copyFileSync(join(ICONSET, "icon_512x512.png"), icon as string); // Linux: the AppImage's PNG
  }

  let signing: string[];
  if (target.mac) {
    signing = macSigning(process.env, keychain, () => (process.env.ZOREL_NOTARY_PROFILE || storeNotary(process.env)));
    if (signing.length === 0) console.info("macOS: not signed (set the ZOREL_MAC_* and notary variables to sign and notarize)");
  } else {
    if (process.env.ZOREL_WIN_CERT_PFX_BASE64) writeFileSync(pfx, Buffer.from(process.env.ZOREL_WIN_CERT_PFX_BASE64, "base64"));
    signing = windowsSigning(process.env, () => pfx);
    if (signing.length === 0) console.info("Windows: not signed (set ZOREL_WIN_CERT_PFX_BASE64 + ZOREL_WIN_CERT_PASSWORD, or ZOREL_WIN_SIGN_TEMPLATE)");
    if (target.channel.startsWith("linux")) console.info("Linux: not signed");
  }

  const vpk = Bun.which("vpk");
  if (!vpk) fail(`vpk isn't on PATH: dotnet tool install -g vpk --version ${VPK_VERSION}`);
  try {
    await must([vpk, ...vpkArgs({ target, version, packDir, outDir, icon: target.mac ? undefined : icon, signing })], REPO, "vpk pack");
  } finally {
    rmSync(pfx, { force: true });
  }
  const { full, installer } = publish(outDir, releaseDir, target);
  console.info(`release files for ${target.channel} in ${releaseDir}: ${target.stable} (from ${installer}), ${full}, releases.${target.channel}.json`);
}

if (import.meta.main) await main();
