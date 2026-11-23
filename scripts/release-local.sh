#!/usr/bin/env bash
# Local macOS release: the same steps as ci.yml's desktop-release job, run on this Mac.
#   scripts/release-local.sh 0.7.7            build and check; publishes nothing
#   scripts/release-local.sh 0.7.7 --publish  build, check and upload to R2 (every installed Zorel updates itself)
# Publishing needs `bunx wrangler@4 login` once. The tree must be committed before --publish.
set -euo pipefail

VERSION="${1:?usage: scripts/release-local.sh <version> [--publish]}"
PUBLISH="${2:-}"
# Compiled into the installed apps (updates.rs): changing it cuts them off from updates.
FEED="https://pub-8f59c7217f0547e39737b4e19c25cbe6.r2.dev"
BUCKET="zorel-releases"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$REPO/apps/desktop/dist/release"
export PATH="$HOME/.bun/bin:$HOME/.cargo/bin:$HOME/.dotnet/tools:/opt/homebrew/bin:$PATH"
cd "$REPO"

if [ "$PUBLISH" = --publish ] && [ -n "$(git status --porcelain -- . ':!apps/mobile' ':!bun.lock')" ]; then
  echo "uncommitted changes: commit them before publishing" >&2
  exit 1
fi

# 1. Build: release binary, engine, Zorel.app, vpk pack, .pkg and .dmg.
rm -rf "$OUT"
ZOREL_UPDATE_URL="$FEED" bun apps/desktop/scripts/package.ts --version "$VERSION"

# 2. Check the app inside the .dmg: updater present and the right version.
MNT="$(mktemp -d)"
hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$OUT/Zorel-mac-arm64.dmg" >/dev/null
trap 'hdiutil detach "$MNT" -quiet || true' EXIT
for f in UpdateMac sq.version; do
  [ -e "$MNT/Zorel.app/Contents/MacOS/$f" ] || { echo "the .dmg app has no $f: it would never update" >&2; exit 1; }
done
SHOWN="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$MNT/Zorel.app/Contents/Info.plist")"
[ "$SHOWN" = "$VERSION" ] || { echo "the app says $SHOWN, expected $VERSION" >&2; exit 1; }
hdiutil detach "$MNT" -quiet
trap - EXIT
grep -q "$VERSION" "$OUT/releases.osx-arm64.json" || { echo "the feed doesn't name $VERSION" >&2; exit 1; }
ls -la "$OUT"

if [ "$PUBLISH" != --publish ]; then
  echo "built $VERSION in $OUT (not published). Run again with --publish to upload."
  exit 0
fi

# 3. Publish: packages first, installers next, the manifest last (a client never reads a feed naming a missing package).
put() { bunx wrangler@4 r2 object put "$BUCKET/$(basename "$1")" --file "$1" --remote --cache-control "$2" ${3:+--content-type "$3"}; }
for f in "$OUT"/*.nupkg; do put "$f" "public, max-age=31536000, immutable"; done
for f in "$OUT"/*.pkg "$OUT"/*.dmg "$OUT"/*.sha256; do put "$f" "public, max-age=300"; done
for f in "$OUT"/releases.*.json; do put "$f" "no-cache" application/json; done
echo "published $VERSION:"
curl -fsS "$FEED/releases.osx-arm64.json"
echo
