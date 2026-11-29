"""Smoke-test the platform in any org: run after publishing, cloning or moving.

Checks, using content-manifest.json (or --manifest):
  - every manifest item resolves, with the expected type
  - sharing: editable layer and editor map NOT public and shared with both groups; public view, public map and app public
  - an anonymous session can read the public view and map, and cannot see the editable layer
  - view layers expose only the intended fields (people/notes hidden) and are query-only; the editable layer allows editing
  - relationships exist on the editable service; every layer and table has rows
  - the public web map points at the view and uses the Arcade renderer
  - with --app-url: the deployed app's index.html loads and its config uses this org's map, portal and a client ID

No edits, no credits (read-only queries). Exit code 1 if anything fails.

  python scripts/smoke_test_org.py
  python scripts/smoke_test_org.py --app-url https://<project>.vercel.app
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import org_checks as oc  # noqa: E402
from _common import MANIFEST_PATH, add_auth_args, connect, load_schema, read_manifest  # noqa: E402

EXPECTED_TYPES = {"editService": "Feature Service", "publicView": "Feature Service", "publicWebMap": "Web Map", "editorWebMap": "Web Map", "appRegistration": "Application"}
PUBLIC = {"publicView", "publicWebMap", "appRegistration"}
PRIVATE = {"editService", "editorWebMap"}


def fetch(url: str, timeout: int = 30) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={"User-Agent": "water-network-smoke-test/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")


def anon_get(anon, item_id: str):
    """Item as seen anonymously, or None if refused (403) or missing."""
    try:
        return anon.content.get(item_id)
    except Exception:
        return None


def shared_group_ids(it) -> set[str]:
    try:
        return {g.id for g in it.sharing.groups.list()}
    except AttributeError:
        return {g.id for g in it.shared_with.get("groups", [])}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_auth_args(ap)
    ap.add_argument("--manifest", type=Path, default=MANIFEST_PATH)
    ap.add_argument("--app-url", help="deployed app URL to check over HTTP")
    args = ap.parse_args()

    from arcgis.features import FeatureLayerCollection
    from arcgis.gis import GIS

    manifest = read_manifest(args.manifest)
    if not manifest.get("items"):
        sys.exit(f"{args.manifest} is empty. Run publish_content.py (or clone_to_org.py) first.")
    schema = load_schema()
    gis = connect(args.auth, args.portal or manifest.get("portalUrl"))
    anon = GIS(manifest.get("portalUrl") or gis.url)
    r = oc.Report()

    items = {}
    for key, expected in EXPECTED_TYPES.items():
        ref = manifest["items"].get(key)
        if not ref:
            r.check(f"manifest has {key}", False, "missing")
            continue
        it = gis.content.get(ref["id"])
        if r.check(f"{key} resolves", it is not None, ref["id"]):
            items[key] = it
            r.check(f"{key} type", it.type == expected, it.type)

    group_ids = {g["id"] for g in manifest.get("groups", {}).values()}
    for key, it in items.items():
        level = oc.sharing_level(dict(it))
        if key in PUBLIC:
            r.check(f"{key} is public", level == "public", level)
            r.check(f"{key} readable anonymously", anon_get(anon, it.id) is not None)
        if key in PRIVATE:
            r.check(f"{key} is not public", level != "public", level)
            shared = shared_group_ids(it)
            r.check(f"{key} shared with inspector and supervisor groups", group_ids <= shared, f"{len(group_ids & shared)}/{len(group_ids)}")
            r.check(f"{key} hidden from anonymous users", anon_get(anon, it.id) is None)

    specs = {s["name"]: s for s in schema["layers"] + schema["tables"]}
    if "editService" in items:
        flc = FeatureLayerCollection.fromitem(items["editService"])
        for lyr in list(flc.layers) + list(flc.tables):
            p = lyr.properties
            spec = specs.get(p.name)
            if not spec:
                continue
            oc.check_capabilities(r, f"editable {p.name}", p.get("capabilities", ""), spec.get("editable", False))
            n = lyr.query(where="1=1", return_count_only=True)
            r.check(f"editable {p.name} has rows", n > 0, str(n))
        rels = sum(len(lyr.properties.get("relationships", [])) for lyr in list(flc.layers) + list(flc.tables))
        r.check("relationships defined (7 classes, both sides)", rels == 2 * len(schema["relationships"]), str(rels))
    if "publicView" in items:
        vflc = FeatureLayerCollection.fromitem(items["publicView"])
        for lyr in list(vflc.layers) + list(vflc.tables):
            p = lyr.properties
            spec = specs.get(p.name)
            if not spec:
                continue
            visible = [f for f in p.fields if f.get("visible", True) is not False]
            oc.check_view_fields(r, p.name, visible, spec["fields"])
            oc.check_capabilities(r, f"view {p.name}", p.get("capabilities", ""), False)
    if "publicWebMap" in items and "publicView" in items:
        oc.check_webmap(r, items["publicWebMap"].get_data(), items["publicView"].url)

    if args.app_url:
        base = args.app_url.rstrip("/")
        try:
            status, html = fetch(base + "/")
            r.check("deployed app: index.html loads", status == 200 and "jimu-core/init.js" in html, f"HTTP {status}")
            cdn = oc.cdn_path_from_index(html)
            if r.check("deployed app: cdn path found", bool(cdn), cdn or ""):
                _, cfg = fetch(f"{base}/{cdn}/config.json")
                oc.check_deployed_config(r, json.loads(cfg), manifest)
        except Exception as e:  # network errors are failures, not crashes
            r.check("deployed app reachable", False, str(e))
        reg = manifest["items"].get("appRegistration", {})
        r.check("app redirect URIs include the deployed URL", base in [u.rstrip("/") for u in reg.get("redirectUris", [])], ", ".join(reg.get("redirectUris", [])))

    print(r.render())
    sys.exit(1 if r.failed else 0)


if __name__ == "__main__":
    main()
