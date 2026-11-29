"""Publish all content for the Water Network Asset Risk Platform to an ArcGIS Online org.

Creates (or reuses, by manifest and title) in the folder "Water Network Asset Risk Platform":
  - groups: Water Network Inspectors, Water Network Supervisors (private, invitation only)
  - hosted feature layer (editable): 5 layers, 3 tables, 7 GlobalID relationship classes
  - hosted feature layer view (public, query only, people/notes fields hidden)
  - web map "Water Network Risk (public)" on the view, Arcade renderers and popups from arcade/
  - web map "Water Network Risk (editors)" on the editable layer
and writes every new ID to content-manifest.json (git-ignored).

Sharing:
  editable layer + editors map  -> the two groups only
  public view + public map      -> everyone

Credits: feature storage only. About 6,000 features and 4,000 table rows, roughly 10 MB.
No analysis, geocoding or premium content is used.

Usage (ArcGIS Pro Python):
  python scripts/publish_content.py                    # publish or update
  python scripts/publish_content.py --dry-run          # build all JSON locally, touch nothing
  python scripts/publish_content.py --recompute-risk   # refresh stored risk fields after editing config/risk-model.json
  python scripts/publish_content.py --replace-data     # delete and reload features in the editable layer
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "data"))

import esri_json as ej  # noqa: E402
from _common import (  # noqa: E402
    APP_TAG, ARCADE, FOLDER, GROUPS, OSM_CREDIT, OUT, SYNTHETIC_NOTICE, add_auth_args, connect, item_ref, load_schema,
    read_manifest, write_manifest,
)

BATCH = 500
HIDDEN_IN_VIEW_NOTE = "People and notes fields hidden (inspector, notes, assigned_to)."


def load_outputs(schema: dict) -> dict[str, dict]:
    missing = [s["file"] for s in schema["layers"] + schema["tables"] if not (OUT / s["file"]).exists()]
    if missing:
        sys.exit(f"Missing {missing} in data/out. Run: python data/generate_data.py")
    return {s["name"]: json.loads((OUT / s["file"]).read_text(encoding="utf-8")) for s in schema["layers"] + schema["tables"]}


def risk_colors() -> dict[str, str]:
    cfg = json.loads((Path(__file__).resolve().parent.parent / "config" / "risk-model.json").read_text(encoding="utf-8"))
    return cfg["bands"]["colors"]


# ---------------------------------------------------------------- portal helpers

def get_item(gis, manifest: dict, key: str, title: str, item_type: str):
    ref = manifest.get("items", {}).get(key)
    if ref:
        it = gis.content.get(ref["id"])
        if it is not None:
            return it
    me = gis.users.me.username
    for it in gis.content.search(f'title:"{title}" AND owner:{me}', item_type=item_type, max_items=20):
        if it.title == title:
            return it
    return None


def ensure_folder(gis):
    folders = gis.content.folders
    try:
        existing = [f for f in folders.list() if f.name == FOLDER]
        return existing[0] if existing else folders.create(FOLDER)
    except AttributeError:  # older API
        names = [f["title"] for f in gis.users.me.folders]
        if FOLDER not in names:
            gis.content.create_folder(FOLDER)
        return FOLDER


def ensure_group(gis, manifest: dict, key: str):
    spec = GROUPS[key]
    ref = manifest.get("groups", {}).get(key)
    if ref:
        g = gis.groups.get(ref["id"])
        if g is not None:
            return g
    for g in gis.groups.search(f'title:"{spec["title"]}" AND owner:{gis.users.me.username}'):
        if g.title == spec["title"]:
            return g
    print(f"Creating group {spec['title']}")
    return gis.groups.create(title=spec["title"], tags=APP_TAG, snippet=spec["snippet"], access="private",
                             is_invitation_only=True, description=SYNTHETIC_NOTICE)


def share(item, everyone: bool, groups: list) -> None:
    try:
        sm = item.sharing
        sm.sharing_level = "EVERYONE" if everyone else "PRIVATE"
        for g in groups:
            sm.groups.add(g)
    except AttributeError:  # arcgis < 2.3
        item.share(everyone=everyone, org=False, groups=groups)


def add_item(gis, folder, props: dict, data: str | None = None):
    props = {**props, "tags": ",".join([APP_TAG] + props.get("tags", "").split(",")).strip(",")}
    try:
        job = folder.add(item_properties=props, text=data) if hasattr(folder, "add") else None
        return job.result() if hasattr(job, "result") else job
    except TypeError:
        return gis.content.add(item_properties={**props, "text": data} if data else props, folder=folder if isinstance(folder, str) else folder.name)


# ---------------------------------------------------------------- steps

def create_service(gis, folder, schema: dict, extent: dict):
    from arcgis.features import FeatureLayerCollection

    name = schema["serviceName"]
    if not gis.content.is_service_name_available(name, "featureService"):
        sys.exit(f"Service name {name} is taken in this org but not in the manifest. Delete it or edit serviceName in data/schema/schema.json.")
    print(f"Creating hosted feature layer {name}")
    item = gis.content.create_service(
        name=name, service_description=SYNTHETIC_NOTICE, has_static_data=False, max_record_count=2000,
        supported_query_formats="JSON", capabilities="Create,Delete,Query,Update,Editing",
        wkid=schema["spatialReference"]["wkid"],
        create_params={"name": name, "serviceDescription": SYNTHETIC_NOTICE, "hasStaticData": False, "maxRecordCount": 2000,
                       "supportedQueryFormats": "JSON", "initialExtent": extent, "spatialReference": schema["spatialReference"], "capabilities": "Create,Delete,Query,Update,Editing",
                       "allowGeometryUpdates": True, "units": "esriMeters", "xssPreventionInfo": {"xssPreventionEnabled": True, "xssPreventionRule": "InputOnly", "xssInputRule": "rejectInvalid"}},
        item_properties={"title": "Water Network Assets (editable)"},
        folder=FOLDER, service_type="featureService",
    )
    item.update(item_properties={
        "snippet": "Editable water network assets, inspections and work orders. Synthetic data for demonstration.",
        "description": f"<p>{SYNTHETIC_NOTICE}</p><p>Schema version {schema['schemaVersion']}. See docs/DATA-MODEL.md in the repository.</p>",
        "accessInformation": OSM_CREDIT, "licenseInfo": "ODbL 1.0 for OSM-derived geometry; MIT for the generator.",
        "tags": f"{APP_TAG},water,utility,asset management,synthetic",
    })
    return item


def ensure_definition(item, schema: dict, extent: dict) -> None:
    """Adds layers and tables (without relationships), then the relationships, to the service. Resumable."""
    from arcgis.features import FeatureLayerCollection

    flc = FeatureLayerCollection.fromitem(item)
    have = {lyr.properties.name for lyr in list(flc.layers) + list(flc.tables)}
    defn = ej.service_definition(schema, extent)
    rels = {d["id"]: d.pop("relationships") for d in defn["layers"] + defn["tables"]}
    missing = {"layers": [d for d in defn["layers"] if d["name"] not in have], "tables": [d for d in defn["tables"] if d["name"] not in have]}
    if missing["layers"] or missing["tables"]:
        print(f"  adding {len(missing['layers'])} layers and {len(missing['tables'])} tables")
        res = flc.manager.add_to_definition(missing)
        if not res.get("success"):
            sys.exit(f"addToDefinition (layers) failed: {res}")
        flc = FeatureLayerCollection.fromitem(item)
    existing = {lyr.properties.id: len(lyr.properties.get("relationships", []) or []) for lyr in list(flc.layers) + list(flc.tables)}
    todo = [{"id": i, "relationships": r} for i, r in rels.items() if r and existing.get(i, 0) == 0]
    if todo:
        print(f"  adding relationships on {len(todo)} layers/tables")
        layer_ids = {s["id"] for s in schema["layers"]}
        res = flc.manager.add_to_definition({"layers": [t for t in todo if t["id"] in layer_ids], "tables": [t for t in todo if t["id"] not in layer_ids]})
        if not res.get("success"):
            sys.exit(f"addToDefinition (relationships) failed: {res}")
    # Hosted services apply the service capabilities to every new layer; lock the reference layers to query only.
    flc = FeatureLayerCollection.fromitem(item)
    read_only = {s["name"] for s in schema["layers"] + schema["tables"] if not s.get("editable")}
    for lyr in list(flc.layers) + list(flc.tables):
        if lyr.properties.name in read_only and lyr.properties.get("capabilities", "") != "Query":
            lyr.manager.update_definition({"capabilities": "Query"})
            print(f"  {lyr.properties.name}: set to query only")


def load_features(item, schema: dict, outputs: dict, replace: bool) -> dict[str, int]:
    from arcgis.features import FeatureLayerCollection

    flc = FeatureLayerCollection.fromitem(item)
    targets = {lyr.properties.name: lyr for lyr in list(flc.layers) + list(flc.tables)}
    counts = {}
    for spec in schema["layers"] + schema["tables"]:
        lyr = targets[spec["name"]]
        have = lyr.query(where="1=1", return_count_only=True)
        if have and not replace:
            print(f"  {spec['name']}: {have} rows present, skipping (use --replace-data to reload)")
            counts[spec["name"]] = have
            continue
        if have:
            lyr.delete_features(where="1=1")
        adds = [ej.feature_to_adds(f, spec) for f in outputs[spec["name"]]["features"]]
        done = 0
        for batch in ej.chunks(adds, BATCH):
            res = lyr.edit_features(adds=batch, use_global_ids=True)
            bad = [r for r in res.get("addResults", []) if not r.get("success")]
            if bad:
                sys.exit(f"{spec['name']}: {len(bad)} adds failed, first: {bad[0]}")
            done += len(batch)
        print(f"  {spec['name']}: added {done}")
        counts[spec["name"]] = done
    return counts


def create_public_view(gis, item, schema: dict):
    from arcgis.features import FeatureLayerCollection

    flc = FeatureLayerCollection.fromitem(item)
    print(f"Creating public view {schema['publicViewName']}")
    view = flc.manager.create_view(name=schema["publicViewName"], allow_schema_changes=False, updateable=False, capabilities="Query",
                                   folder=FOLDER)
    vflc = FeatureLayerCollection.fromitem(view)
    hidden = {s["name"]: [f[0] for f in s["fields"] if not f[3]] for s in schema["layers"] + schema["tables"]}
    for lyr in list(vflc.layers) + list(vflc.tables):
        h = hidden.get(lyr.properties.name, [])
        if h:
            lyr.manager.update_definition({"fields": [{"name": n, "visible": False} for n in h]})
    vflc.manager.update_definition({"capabilities": "Query", "syncEnabled": False})
    view.update(item_properties={
        "title": "Water Network Assets (public view)",
        "snippet": "Read-only public view of the synthetic water network. " + HIDDEN_IN_VIEW_NOTE,
        "description": f"<p>{SYNTHETIC_NOTICE}</p><p>{HIDDEN_IN_VIEW_NOTE}</p>",
        "accessInformation": OSM_CREDIT, "tags": f"{APP_TAG},water,utility,public,synthetic",
    })
    return view


def org_basemap(gis) -> dict | None:
    try:
        bm = dict(gis.properties.get("defaultBasemap") or {})
        return bm if bm.get("baseMapLayers") else None
    except Exception:
        return None


def upsert_webmap(gis, folder, manifest: dict, key: str, title: str, snippet: str, data: dict):
    it = get_item(gis, manifest, key, title, "Web Map")
    text = json.dumps(data)
    props = {"title": title, "type": "Web Map", "snippet": snippet, "description": f"<p>{SYNTHETIC_NOTICE}</p>",
             "accessInformation": OSM_CREDIT, "typeKeywords": "ArcGIS Online,Explorer Web Map,Map,Online Map,Web Map", "tags": "water,risk,synthetic",
             "extent": ""}
    if it is None:
        print(f"Creating web map {title}")
        it = add_item(gis, folder, props, text)
    else:
        print(f"Updating web map {title}")
        it.update(item_properties={k: v for k, v in props.items() if k not in ("type", "extent")}, data=text)
    return it


def recompute_risk(item, schema: dict) -> None:
    """Refresh stored likelihood/consequence/risk fields from the current inputs using data/water_risk.py."""
    from arcgis.features import FeatureLayerCollection

    import water_risk as wr

    flc = FeatureLayerCollection.fromitem(item)
    by_name = {lyr.properties.name: lyr for lyr in flc.layers}
    for name, scorer in (("Pipes", lambda a: wr.score_pipe(a)), ("Valves", lambda a: wr.score_point("VALVE", a)), ("Hydrants", lambda a: wr.score_point("HYDRANT", a))):
        lyr = by_name[name]
        fs = lyr.query(where="1=1", out_fields="*", return_geometry=False)
        updates = []
        for f in fs.features:
            a = f.attributes
            new = wr.stored_fields(scorer(a))
            if any(a.get(k) != v for k, v in new.items()):
                updates.append({"attributes": {"OBJECTID": a["OBJECTID"], **new}})
        for batch in ej.chunks(updates, BATCH):
            lyr.edit_features(updates=batch)
        print(f"  {name}: {len(updates)} updated (model {wr.DEFAULT['version']})")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    add_auth_args(ap)
    ap.add_argument("--dry-run", action="store_true", help="write the JSON that would be sent to data/out/publish-preview/ and exit")
    ap.add_argument("--replace-data", action="store_true")
    ap.add_argument("--recompute-risk", action="store_true")
    args = ap.parse_args()

    schema = load_schema()
    outputs = load_outputs(schema)
    extent = ej.extent_of(outputs["PressureZones"]["features"])
    colors = risk_colors()

    if args.dry_run:
        prev = OUT / "publish-preview"
        prev.mkdir(parents=True, exist_ok=True)
        (prev / "service-definition.json").write_text(json.dumps(ej.service_definition(schema, extent), indent=1), encoding="utf-8")
        wm = ej.build_webmap(schema, "https://example.invalid/FeatureServer", "0" * 32, ARCADE, colors, extent, None, "preview")
        (prev / "webmap.json").write_text(json.dumps(wm, indent=1), encoding="utf-8")
        sample = {s["name"]: ej.feature_to_adds(outputs[s["name"]]["features"][0], s) for s in schema["layers"] + schema["tables"]}
        (prev / "sample-adds.json").write_text(json.dumps(sample, indent=1), encoding="utf-8")
        print(f"Dry run: wrote {prev}. Nothing was sent.")
        return

    gis = connect(args.auth, args.portal)
    manifest = read_manifest()
    manifest.setdefault("items", {})
    manifest.setdefault("groups", {})
    manifest["portalUrl"] = gis.url
    manifest["schemaVersion"] = schema["schemaVersion"]

    folder = ensure_folder(gis)
    groups = {k: ensure_group(gis, manifest, k) for k in GROUPS}
    for k, g in groups.items():
        manifest["groups"][k] = {"id": g.id, "title": g.title}

    service = get_item(gis, manifest, "editService", "Water Network Assets (editable)", "Feature Layer")
    if service is None:
        service = create_service(gis, folder, schema, extent)
    manifest["items"]["editService"] = item_ref(service)
    write_manifest(manifest)
    ensure_definition(service, schema, extent)

    if args.recompute_risk:
        recompute_risk(service, schema)
        return

    print("Loading features")
    manifest["counts"] = load_features(service, schema, outputs, args.replace_data)
    share(service, everyone=False, groups=list(groups.values()))

    view = get_item(gis, manifest, "publicView", "Water Network Assets (public view)", "Feature Layer")
    if view is None:
        view = create_public_view(gis, service, schema)
    share(view, everyone=True, groups=[])
    manifest["items"]["publicView"] = item_ref(view)
    write_manifest(manifest)

    basemap = org_basemap(gis)
    pub_map = upsert_webmap(gis, folder, manifest, "publicWebMap", "Water Network Risk (public)",
                            "Risk of a synthetic water network in Al Malqa, Riyadh. Synthetic data for demonstration.",
                            ej.build_webmap(schema, view.url, view.id, ARCADE, colors, extent, basemap, "Water Network Risk (public)"))
    share(pub_map, everyone=True, groups=[])
    ed_map = upsert_webmap(gis, folder, manifest, "editorWebMap", "Water Network Risk (editors)",
                           "Editable version of the water network risk map, for inspectors and supervisors.",
                           ej.build_webmap(schema, service.url, service.id, ARCADE, colors, extent, basemap, "Water Network Risk (editors)"))
    share(ed_map, everyone=False, groups=list(groups.values()))
    manifest["items"]["publicWebMap"] = item_ref(pub_map)
    manifest["items"]["editorWebMap"] = item_ref(ed_map)
    manifest["layerIds"] = {s["name"]: s["id"] for s in schema["layers"] + schema["tables"]}
    write_manifest(manifest)
    print("Done. Next: python scripts/build_experience.py")


if __name__ == "__main__":
    main()
