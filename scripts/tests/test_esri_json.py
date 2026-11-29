"""Pure builders for the publish script: geometry, service definition, relationships, web map."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import esri_json as ej  # noqa: E402
from _common import is_item_id, load_schema, parse_env_file  # noqa: E402

SCHEMA = load_schema()


def test_mercator_known_points():
    assert ej.to_mercator(0, 0) == (0.0, 0.0)
    x, y = ej.to_mercator(46.6105, 24.7955)
    # x = lon * pi/180 * R = 46.6105 * 111319.4908 m
    assert abs(x - 5188657.13) < 0.01
    assert 2_840_000 < y < 2_860_000


def test_geometry_conversion():
    assert "paths" in ej.geometry_to_esri({"type": "LineString", "coordinates": [[46.6, 24.8], [46.61, 24.81]]})
    poly = ej.geometry_to_esri({"type": "MultiPolygon", "coordinates": [[[[0, 0], [1, 0], [1, 1], [0, 0]]]]})
    assert len(poly["rings"]) == 1
    assert ej.geometry_to_esri(None) is None


def test_relationships_both_sides_with_unique_ids():
    rels = ej.relationship_defs(SCHEMA)
    assert len(rels["Inspections"]) == 3
    assert {r["keyField"] for r in rels["Inspections"]} == {"pipe_guid", "valve_guid", "hydrant_guid"}
    assert {r["keyField"] for r in rels["BreakHistory"]} == {"asset_guid"}
    assert {r["keyField"] for r in rels["Pipes"]} == {"GlobalID"}
    ids = [r["id"] for r in rels["Pipes"]]
    assert len(ids) == len(set(ids))
    for name, entries in rels.items():
        for r in entries:
            other = next(s for s in SCHEMA["layers"] + SCHEMA["tables"] if s["id"] == r["relatedTableId"])
            back = [x for x in rels[other["name"]] if x["id"] == r["id"]]
            assert back and back[0]["role"] != r["role"], (name, r)


def test_service_definition_fields_and_capabilities():
    d = ej.service_definition(SCHEMA, {"xmin": 0, "ymin": 0, "xmax": 1, "ymax": 1})
    pipes = d["layers"][0]
    assert pipes["fields"][0]["type"] == "esriFieldTypeOID"
    assert pipes["fields"][1]["type"] == "esriFieldTypeGlobalID"
    assert pipes["capabilities"].startswith("Create")
    assert d["layers"][3]["capabilities"] == "Query"  # facilities read-only
    mat = next(f for f in pipes["fields"] if f["name"] == "material")
    assert mat["domain"]["type"] == "codedValue"


def test_feature_to_adds_keeps_globalid_and_only_schema_fields():
    spec = SCHEMA["tables"][1]
    f = {"geometry": None, "properties": {"inspection_id": "INS-1", "asset_guid": "{X}", "GlobalID": "{G}", "extra": 1}}
    a = ej.feature_to_adds(f, spec)
    assert a["attributes"]["GlobalID"] == "{G}"
    assert "extra" not in a["attributes"]
    assert "geometry" not in a


def test_webmap_has_arcade_renderers_popups_and_tables():
    extent = {"xmin": 0, "ymin": 0, "xmax": 1, "ymax": 1}
    wm = ej.build_webmap(SCHEMA, "https://example.invalid/FeatureServer", "0" * 32, ROOT / "arcade", {"Low": "#2e7d32", "Moderate": "#f9a825", "High": "#ef6c00", "Critical": "#c62828"}, extent, None, "t")
    pipes = next(l for l in wm["operationalLayers"] if l["title"] == "Pipes")
    r = pipes["layerDefinition"]["drawingInfo"]["renderer"]
    assert "pipeLikelihood(" in r["valueExpression"] and "// <zone-bumps>" in r["valueExpression"]
    assert [i["value"] for i in r["uniqueValueInfos"]] == ["Critical", "High", "Moderate", "Low"]
    types = [e["type"] for e in pipes["popupInfo"]["popupElements"]]
    assert types[:2] == ["expression", "expression"] and types.count("relationship") == 3
    assert [t["title"] for t in wm["tables"]] == ["BreakHistory", "Inspections", "WorkOrders"]
    assert json.dumps(wm).count("services.arcgisonline.com") == 1
    assert wm["applicationProperties"]["viewing"]["search"]["disablePlaceFinder"] is True  # no geocoding credits


def test_env_and_id_helpers():
    assert parse_env_file("A=1\n# c\nB='x y'\n") == {"A": "1", "B": "x y"}
    assert is_item_id("a" * 32) and not is_item_id("a" * 31)
