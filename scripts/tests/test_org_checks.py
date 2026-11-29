"""org_checks: the pure parts of smoke_test_org.py."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import org_checks as oc  # noqa: E402
from _common import load_schema  # noqa: E402

SCHEMA = {s["name"]: s for s in load_schema()["layers"] + load_schema()["tables"]}
ID = "ab12" * 8


def test_sharing_level():
    assert oc.sharing_level({"access": "public"}) == "public"
    assert oc.sharing_level({"access": "shared"}) == "private"
    assert oc.sharing_level({}) == "private"


def test_view_fields_detect_leaks_and_missing():
    r = oc.Report()
    fields = [{"name": f[0]} for f in SCHEMA["Inspections"]["fields"]]
    oc.check_view_fields(r, "Inspections", fields, SCHEMA["Inspections"]["fields"])
    assert [x[1] for x in r.results] == [False, True]
    r2 = oc.Report()
    public = [{"name": f[0]} for f in SCHEMA["Inspections"]["fields"] if f[3]]
    oc.check_view_fields(r2, "Inspections", public, SCHEMA["Inspections"]["fields"])
    assert all(x[1] for x in r2.results)


def test_capabilities():
    r = oc.Report()
    oc.check_capabilities(r, "a", "Query", False)
    oc.check_capabilities(r, "b", "Query,Update", False)
    oc.check_capabilities(r, "c", "Create,Query,Update,Editing", True)
    assert [x[1] for x in r.results] == [True, False, True]


def test_webmap_check():
    url = "https://example.invalid/view/FeatureServer"
    wm = {"operationalLayers": [{"title": t, "url": f"{url}/{i}"} for i, t in enumerate(["Pressure zones", "Pipes", "Valves", "Hydrants", "Critical facilities"])],
          "tables": [{"title": t, "url": f"{url}/{i + 5}"} for i, t in enumerate(["BreakHistory", "Inspections", "WorkOrders"])]}
    wm["operationalLayers"][1]["layerDefinition"] = {"drawingInfo": {"renderer": {"valueExpression": "x pipeLikelihood( y"}}}
    r = oc.Report()
    oc.check_webmap(r, wm, url)
    assert not r.failed, r.render()
    wm["tables"][0]["url"] = "https://elsewhere.invalid/FeatureServer/5"
    r = oc.Report()
    oc.check_webmap(r, wm, url)
    assert len(r.failed) == 1


def test_deployed_config_and_cdn():
    assert oc.cdn_path_from_index('<head><base href="./cdn/3/"/></head>') == "cdn/3"
    assert oc.cdn_path_from_index("<head></head>") is None
    manifest = {"portalUrl": "https://x.invalid", "items": {"publicWebMap": {"id": ID}}}
    cfg = {"dataSources": {"dataSource_1": {"itemId": ID}}, "attributes": {"portalUrl": "https://x.invalid/", "clientId": "abc"},
           "widgets": {"a": {"uri": "widgets/risk-matrix/"}, "b": {"uri": "widgets/work-orders/"}, "c": {"uri": "widgets/network-live/"}}}
    r = oc.Report()
    oc.check_deployed_config(r, cfg, manifest)
    assert not r.failed, r.render()
    assert "4 passed, 0 failed" in r.render()
