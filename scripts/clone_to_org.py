"""Try to copy the platform from one org to another with the ArcGIS API for Python's clone_items().

Source credentials: SRC_PORTAL_URL / SRC_USERNAME / SRC_PASSWORD (or --src-auth pro|prompt)
Target credentials: TGT_PORTAL_URL / TGT_USERNAME / TGT_PASSWORD (or --tgt-auth prompt)

What it does:
  1. clones, in dependency order, the editable hosted layer (with data), the public view, the two web maps and the
     app registration item listed in the source content-manifest.json;
  2. recreates the two editor groups in the target and re-applies sharing;
  3. writes content-manifest.<target-host>.json with the target IDs, and a clone report.

Each item's outcome is recorded honestly: cloned, reused (already in target) or failed with the error. Anything that
fails falls back to the supported path:  publish_content.py + build_experience.py against the target org
(see docs/MOVE-TO-ANOTHER-ORG.md). App registrations (client IDs) never carry over: register the app again in the target.

Credits: copies feature storage into the target org (about 10 MB). Nothing else.

  python scripts/clone_to_org.py --dry-run     # list what would be cloned
  python scripts/clone_to_org.py
"""
from __future__ import annotations

import argparse
import json
import sys
import traceback
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import FOLDER, GROUPS, ROOT, connect, item_ref, read_manifest  # noqa: E402

ORDER = ["editService", "publicView", "publicWebMap", "editorWebMap", "appRegistration"]
PUBLIC = {"publicView", "publicWebMap", "appRegistration"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src-auth", default="auto", choices=["auto", "pro", "env", "prompt"])
    ap.add_argument("--tgt-auth", default="auto", choices=["auto", "env", "prompt"])
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    src_manifest = read_manifest()
    if not src_manifest.get("items"):
        sys.exit("content-manifest.json is empty: publish to the source org first.")
    src = connect(args.src_auth, src_manifest.get("portalUrl"), prefix="SRC")
    items = [(k, src.content.get(src_manifest["items"][k]["id"])) for k in ORDER if k in src_manifest["items"]]
    for k, it in items:
        print(f"  {k:16} {it.type if it else 'MISSING':20} {it.title if it else ''}")
    if args.dry_run:
        return
    tgt = connect("env" if args.tgt_auth == "auto" else args.tgt_auth, prefix="TGT")
    host = urlparse(tgt.url).hostname or "target"

    from publish_content import ensure_group, share  # reuse the same helpers

    tgt_manifest = {"portalUrl": tgt.url, "items": {}, "groups": {}, "schemaVersion": src_manifest.get("schemaVersion"), "clonedFrom": src.url}
    groups = {k: ensure_group(tgt, tgt_manifest, k) for k in GROUPS}
    tgt_manifest["groups"] = {k: {"id": g.id, "title": g.title} for k, g in groups.items()}

    report = []
    mapping: dict[str, str] = {}
    for key, it in items:
        if it is None:
            report.append({"item": key, "outcome": "failed", "error": "missing in source"})
            continue
        try:
            cloned = tgt.content.clone_items(items=[it], folder=FOLDER, copy_data=True, search_existing_items=True, item_mapping=mapping or None)
            match = next((c for c in cloned if c.type == it.type), None) or (cloned[0] if cloned else None)
            if match is None:
                raise RuntimeError("clone_items returned nothing (the item may already exist in the target; see search_existing_items)")
            mapping[it.id] = match.id
            tgt_manifest["items"][key] = item_ref(match)
            share(match, everyone=key in PUBLIC, groups=[] if key in PUBLIC else list(groups.values()))
            report.append({"item": key, "type": it.type, "outcome": "cloned", "target_id": match.id})
            print(f"cloned {key} -> {match.id}")
        except Exception as e:
            report.append({"item": key, "type": it.type, "outcome": "failed", "error": f"{type(e).__name__}: {e}"})
            print(f"FAILED {key}: {e}")
            traceback.print_exc(limit=1)

    if "appRegistration" in tgt_manifest["items"]:
        tgt_manifest["items"]["appRegistration"]["clientId"] = ""  # client IDs never carry over; re-register
    out = ROOT / f"content-manifest.{host}.json"
    out.write_text(json.dumps(tgt_manifest, indent=2) + "\n", encoding="utf-8")
    (ROOT / f"clone-report.{host}.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    failed = [r for r in report if r["outcome"] != "cloned"]
    print(f"\nWrote {out.name} and clone-report.{host}.json (both git-ignored).")
    if failed:
        print("Some items did not clone. Fallback for the whole move (supported path):")
        print("  set ARCGIS_* to the target org, then: python scripts/publish_content.py && python scripts/build_experience.py")
    print("Then register the app in the target (build_experience.py does this), rebuild the download and run smoke_test_org.py.")


if __name__ == "__main__":
    main()
