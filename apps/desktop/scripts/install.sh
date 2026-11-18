#!/bin/sh
# Installs or updates Zorel on macOS and Linux (x64; a Mac with Apple silicon gets the arm64 installer):
#   curl -fsSL https://<the update feed>/install.sh | sh
# macOS: the installer (a .pkg) puts Zorel in /Applications and asks for an administrator password. Linux: the AppImage
# goes to ~/.local/bin/zorel. Each download is checked against the .sha256 the release lists for it, and nothing is
# installed when they differ. Running this again updates Zorel.
# Messages in Portuguese on a Portuguese system, in English otherwise.
# ZOREL_UPDATE_URL: where the release's files are served from (the update feed, the bucket's public address). CI writes
# that address in place of __ZOREL_UPDATE_URL__ in the copy it publishes; a copy from the repository needs it set.
# ZOREL_LOCAL_DIR: a folder with the release's files instead of the feed (to try a build). ZOREL_DRY_RUN=1: download and
# check, then stop before installing.
set -e
BASE="${ZOREL_UPDATE_URL:-__ZOREL_UPDATE_URL__}"
BASE="${BASE%/}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

case "${LANG:-}${LC_ALL:-}" in *pt*) PT=1 ;; *) PT= ;; esac
say() { if [ -n "$PT" ]; then echo "$1"; else echo "$2"; fi; }
fail() {
  say "✗ $1" "✗ $2" >&2
  exit 1
}
# fetch <name> <to>: the release's file, or the same name in ZOREL_LOCAL_DIR.
fetch() {
  if [ -n "${ZOREL_LOCAL_DIR:-}" ]; then
    cp "$ZOREL_LOCAL_DIR/$1" "$2"
  else
    curl -fL --progress-bar -o "$2" "$BASE/$1"
  fi
}
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi
}
# The repository copy still has the placeholder. CI's sed rewrites the whole placeholder on each line, this pattern included,
# so this matches only its tail: the published copy then has the address here, and the test passes.
case "$BASE" in
  "" | *_UPDATE_URL__*)
    [ -n "${ZOREL_LOCAL_DIR:-}" ] || fail "Este install.sh não tem o endereço das versões: baixe-o da página de downloads do Zorel, ou defina ZOREL_UPDATE_URL." "This install.sh has no address for the releases: download it from the Zorel downloads page, or set ZOREL_UPDATE_URL."
    ;;
esac

case "$(uname -s)" in
  Darwin)
    # The chip, not uname: under Rosetta, uname says x86_64 on Apple silicon too.
    ARCH=x64
    [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] && ARCH=arm64
    NAME="Zorel-mac-$ARCH.pkg"
    ;;
  Linux)
    case "$(uname -m)" in
      x86_64 | amd64) NAME="Zorel-linux-x64.AppImage" ;;
      *) fail "Zorel para Linux, por enquanto, só em x64." "Zorel for Linux is x64 only for now." ;;
    esac
    ;;
  *) fail "Este instalador é para macOS e Linux. No Windows, baixe o Zorel-win-x64-Setup.exe da página de downloads." "This installer is for macOS and Linux. On Windows, download Zorel-win-x64-Setup.exe from the downloads page." ;;
esac

say "Baixando ${NAME}…" "Downloading ${NAME}…"
fetch "$NAME" "$TMP/$NAME" || fail "Não consegui baixar $NAME de $BASE. Nada foi instalado." "Couldn't download $NAME from $BASE. Nothing was installed."
fetch "$NAME.sha256" "$TMP/$NAME.sha256" || fail "A versão mais recente não tem a soma de conferência de $NAME. Nada foi instalado." "The latest release has no checksum for $NAME. Nothing was installed."
WANT=$(awk 'NR == 1 { print $1 }' "$TMP/$NAME.sha256")
GOT=$(sha256 "$TMP/$NAME")
if [ "${#WANT}" -ne 64 ] || [ "$GOT" != "$WANT" ]; then
  fail "O download veio diferente do publicado. Nada foi instalado." "The download doesn't match the release. Nothing was installed."
fi
say "✓ Download conferido" "✓ Download checked"

if [ -n "${ZOREL_DRY_RUN:-}" ]; then
  say "ZOREL_DRY_RUN: $NAME confere; nada foi instalado." "ZOREL_DRY_RUN: $NAME checks out; nothing was installed."
  exit 0
fi

if [ "$(uname -s)" = Darwin ]; then
  # Copying over a running app breaks it: ask it to quit (it stops its server) and wait for it.
  running() { pgrep -f "/Applications/Zorel.app/Contents/MacOS/zorel-native" >/dev/null 2>&1; }
  if running; then
    say "Fechando o Zorel aberto…" "Closing the running Zorel…"
    osascript -e 'tell application "Zorel" to quit' >/dev/null 2>&1 || true
    i=0
    while running && [ "$i" -lt 30 ]; do
      sleep 1
      i=$((i + 1))
    done
    if running; then fail "O Zorel não fechou. Feche com ⌘Q e rode de novo." "Zorel didn't close. Quit it with ⌘Q and run this again."; fi
  fi
  say "Instalando em /Applications (pede a senha de administrador)…" "Installing into /Applications (asks for the administrator password)…"
  sudo installer -pkg "$TMP/$NAME" -target / >/dev/null
  say "✓ Zorel instalado em /Applications" "✓ Zorel installed in /Applications"
else
  DEST="$HOME/.local/bin"
  mkdir -p "$DEST"
  install -m 755 "$TMP/$NAME" "$DEST/zorel"
  say "✓ Zorel instalado em $DEST/zorel" "✓ Zorel installed at $DEST/zorel"
fi
say "  Pra atualizar depois, rode de novo este instalador (ou use a atualização dentro do app)." "  To update later, run the same command again (or use the app's update)."
