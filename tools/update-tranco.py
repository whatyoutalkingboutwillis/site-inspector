#!/usr/bin/env python3
"""Download the Tranco top-100k list and compile the local ranking index.

Tranco (https://tranco-list.eu) is a research-grade ranking of the most used
domains, built from Crux / Farsight / Majestic / Radar / Umbrella data. It is
the honest local stand-in for the long-dead public PageRank: no key, no
per-lookup network call, and the whole lookup happens on your machine.

Output:
  data/tranco-100k.txt.gz   gzip, one "domain,rank" per line, sorted by domain
                            (sorted so the extension can find a domain with a
                            single indexOf over the decompressed text)
  data/tranco-meta.json     which list, when it was built, how many entries

Usage:
  python3 tools/update-tranco.py [--count 100000] [--list-id XXXX]
"""
from __future__ import annotations

import argparse
import gzip
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
OUT_GZ = BASE / "data" / "tranco.txt.gz"
OUT_META = BASE / "data" / "tranco-meta.json"
API = "https://tranco-list.eu/api/lists/date/latest"
UA = {"User-Agent": "site-inspector-tranco/0.1"}


def fetch(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=1000000)
    ap.add_argument("--list-id", default=None, help="pin a specific Tranco list id")
    args = ap.parse_args()

    if args.list_id:
        list_id, created = args.list_id, "pinned"
    else:
        meta = json.loads(fetch(API).decode())
        list_id, created = meta["list_id"], meta.get("created_on", "")
        print(f"latest Tranco list: {list_id} ({created})")

    url = f"https://tranco-list.eu/download/{list_id}/{args.count}"
    print(f"downloading {url} …")
    raw = fetch(url).decode("utf-8", "replace")

    pairs: list[tuple[str, int]] = []
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(",")
        if len(parts) < 2:
            continue
        a, b = parts[0].strip(), parts[1].strip()
        # the published format is "rank,domain"; accept either order
        if a.isdigit():
            rank, domain = int(a), b
        elif b.isdigit():
            domain, rank = a, int(b)
        else:
            continue
        domain = domain.lower().lstrip(".")
        if domain and "." in domain:
            pairs.append((domain, rank))

    if not pairs:
        print("no entries parsed — aborting", file=sys.stderr)
        return 1

    pairs.sort(key=lambda p: p[0])
    body = "\n".join(f"{d},{r}" for d, r in pairs) + "\n"

    OUT_GZ.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT_GZ, "wt", encoding="utf-8", compresslevel=9) as fh:
        fh.write(body)

    OUT_META.write_text(json.dumps({
        "list_id": list_id,
        "list_created": created,
        "count": len(pairs),
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": url,
        "license": "Tranco list — CC BY-NC 4.0 (research use, attribution: tranco-list.eu)",
    }, indent=2) + "\n", encoding="utf-8")

    print(f"wrote {len(pairs):,} domains -> {OUT_GZ} ({OUT_GZ.stat().st_size/1024:.0f} KB gz)")
    print(f"meta -> {OUT_META}")
    best = pairs[0]
    top = sorted(pairs, key=lambda p: p[1])[:5]
    print("top 5 by rank:", ", ".join(f"{d} (#{r})" for d, r in top))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
