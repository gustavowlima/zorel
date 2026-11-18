#!/bin/sh
# Makes assets/icon.iconset (the macOS app icon, and the sizes package.ts takes for Windows and Linux) from
# assets/icon.png (1024 px, rendered from assets/icon.svg). Run after changing the icon; the iconset is committed.
set -e
cd "$(dirname "$0")/.."
rm -rf assets/icon.iconset && mkdir assets/icon.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s assets/icon.png --out assets/icon.iconset/icon_${s}x${s}.png >/dev/null
  sips -z $((s * 2)) $((s * 2)) assets/icon.png --out assets/icon.iconset/icon_${s}x${s}@2x.png >/dev/null
done
