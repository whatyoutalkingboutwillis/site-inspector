#!/usr/bin/env bash
# Build a Chrome Web Store / Edge Add-ons upload zip.
#
# Runs the verifier first and refuses to package unverified code, then zips the
# build output with a normalised timestamp so two runs of the same source give
# the same file. Never uploads anything anywhere.
set -euo pipefail

SRC="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$HOME/extension-dev/dist}"
cd "$SRC"

echo "── verify ─────────────────────────────────────────────"
./tools/verify.sh

echo "── build ──────────────────────────────────────────────"
./tools/build.sh

VERSION="$(python3 -c "import json;print(json.load(open('manifest.json'))['version'])")"
NAME="site-inspector-$VERSION"
STAGE="$(mktemp -d)"
mkdir -p "$STAGE/$NAME"
cp -a "$HOME/extension-dev/site-inspector-build"/. "$STAGE/$NAME"/

mkdir -p "$OUT"
ZIP="$OUT/$NAME.zip"
rm -f "$ZIP"
(cd "$STAGE" && find "$NAME" -exec touch -t 202601010000 {} + && zip -qr "$ZIP" "$NAME")
rm -rf "$STAGE"

echo
echo "packaged  $ZIP"
echo "  version $VERSION"
echo "  size    $(du -h "$ZIP" | cut -f1)"
echo "  files   $(unzip -l "$ZIP" | tail -1 | awk '{print $2}')"
echo
echo "load it in a browser:  vivaldi://extensions → Load unpacked → $HOME/extension-dev/site-inspector-build"
echo "upload the zip here:   https://chrome.google.com/webstore/devconsole"
