#!/usr/bin/env bash
# Build the directory Vivaldi loads. Nothing is synced unless the source tree
# verifies, so a half-finished edit can never end up in the browser.
#   tools/build.sh
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DST="${SITE_INSPECTOR_BUILD:-$HOME/extension-dev/site-inspector-build}"

echo "verifying source before building …"
if ! "$SRC/tools/verify.sh" > /tmp/si-verify.log 2>&1; then
  tail -14 /tmp/si-verify.log
  echo
  echo "BUILD ABORTED — the source did not verify, so the loaded copy is left untouched."
  exit 1
fi
tail -2 /tmp/si-verify.log

mkdir -p "$DST"
# data/ (the old bundled Tranco list, ~8.6 MB) is no longer shipped: the list is
# downloaded on first use and cached in the browser. Keep the source tooling in
# the repo, keep it out of the package.
# NOTE: --delete-excluded, not just --exclude: plain --delete will not remove an
# excluded path that a previous build already copied (the 8.6 MB data/ lingered).
rsync -a --delete --delete-excluded --exclude '.git' --exclude 'node_modules' --exclude 'data' \
  --exclude 'store' --exclude 'tools' --exclude 'tests' "$SRC"/ "$DST"/
echo
echo "built   $DST"
echo "version v$(python3 -c "import json;print(json.load(open('$DST/manifest.json'))['version'])")"
echo "load    vivaldi://extensions → Developer mode → Load unpacked → $DST"
