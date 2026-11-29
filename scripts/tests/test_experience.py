"""Experience template integrity and build_experience substitution (no portal, no browser)."""
import json
import re
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "experience"))

import build_experience as be  # noqa: E402
import template_builder as tb  # noqa: E402

CONFIG = json.loads((ROOT / "experience" / "template" / "config.json").read_text(encoding="utf-8"))
ID = "ab12" * 8


def test_committed_template_is_fresh():
    assert CONFIG == json.loads(json.dumps(tb.build())), "run: python experience/template_builder.py"


def test_three_pages_with_header_and_default():
    pages = CONFIG["pages"]
    assert [p["label"] for p in pages.values()] == ["Public", "Inspector", "Supervisor"]
    assert sum(p["isDefault"] for p in pages.values()) == 1
    assert all(p["header"] for p in pages.values())
    assert [list(x)[0] for x in CONFIG["pageStructure"]] == list(pages)


def test_every_layout_and_widget_reference_resolves():
    layouts, widgets = CONFIG["layouts"], CONFIG["widgets"]
    refs = []
    for container in list(CONFIG["pages"].values()) + list(CONFIG["dialogs"].values()) + [CONFIG["header"]]:
        refs += list(container["layout"].values())
    assert set(refs) <= set(layouts), set(refs) - set(layouts)
    placed = set()
    for lay in layouts.values():
        assert lay["order"] == list(lay["content"])
        for it in lay["content"].values():
            assert it["widgetId"] in widgets
            placed.add(it["widgetId"])
            for k in ("left", "top", "width", "height"):
                v = float(it["bbox"][k].rstrip("%"))
                assert 0 <= v <= 100
            assert float(it["bbox"]["left"].rstrip("%")) + float(it["bbox"]["width"].rstrip("%")) <= 100.0001
    assert placed == set(widgets), set(widgets) - placed


def test_widget_uris_exist_and_custom_widgets_are_ours():
    custom = {p.name for p in (ROOT / "extensions" / "widgets").iterdir() if (p / "manifest.json").exists()}
    used = set()
    for w in CONFIG["widgets"].values():
        uri = w["uri"]
        assert uri.endswith("/")
        parts = uri.strip("/").split("/")
        if len(parts) == 2:
            used.add(parts[1])
            assert parts[1] in custom
        else:
            assert parts[1] in ("arcgis", "common")
    assert used == custom


def test_data_sources_and_map_references():
    ds = CONFIG["dataSources"]
    assert list(ds) == ["dataSource_1"] and ds["dataSource_1"]["type"] == "WEB_MAP"
    for w in CONFIG["widgets"].values():
        for u in w.get("useDataSources", []):
            assert u["dataSourceId"] == "dataSource_1" or u["dataSourceId"].startswith("dataSource_1-wn-")
        for m in w.get("useMapWidgetIds", []):
            assert CONFIG["widgets"][m]["uri"] == "widgets/arcgis/arcgis-map/"
    # Child data source ids must match the web map layer ids from scripts/esri_json.py.
    sys.path.insert(0, str(ROOT / "scripts"))
    import esri_json as ej
    from _common import load_schema
    wm = ej.build_webmap(load_schema(), "https://example.invalid/FeatureServer", "0" * 32, ROOT / "arcade", {"Low": "#000000", "Moderate": "#000000", "High": "#000000", "Critical": "#000000"}, {"xmin": 0, "ymin": 0, "xmax": 1, "ymax": 1}, None, "t")
    layer_ids = {l["id"] for l in wm["operationalLayers"]} | {t["id"] for t in wm["tables"]}
    for lid in tb.LAYER_IDS.values():
        assert lid in layer_ids


def test_only_placeholders_no_ids():
    text = (ROOT / "experience" / "template" / "config.json").read_text(encoding="utf-8")
    assert not re.search(r"(?<![0-9a-f])[0-9a-f]{32}(?![0-9a-f])", text)
    assert ".maps.arcgis.com" not in text
    assert set(re.findall(r"\{\{([A-Z0-9_]+)\}\}", text)) == set(tb.PLACEHOLDERS)


def test_synthetic_and_simulated_labels_present():
    text = json.dumps(CONFIG)
    assert "Synthetic data for demonstration" in text
    assert "Simulated telemetry" in text


def args(**kw):
    base = dict(portal=None, client_id=None, survey_form_id=None)
    base.update(kw)
    return SimpleNamespace(**base)


def manifest():
    return {"portalUrl": "https://example.maps.invalid", "items": {"publicWebMap": {"id": ID}, "editService": {"id": ID}, "appRegistration": {"clientId": "abcDEF123"}},
            "groups": {"inspectors": {"id": ID}, "supervisors": {"id": ID}}}


def test_fill_from_manifest():
    vals = be.values_from(manifest(), {}, args())
    assert be.validate_values(vals, False) == []
    out = json.loads(be.fill((ROOT / "experience" / "template" / "config.json").read_text(encoding="utf-8"), vals))
    assert out["dataSources"]["dataSource_1"]["itemId"] == ID
    assert out["attributes"]["clientId"] == "abcDEF123"
    assert out["widgets"]["w_workorders_inspector"]["config"]["editorGroupIds"] == [ID, ID]
    assert out["widgets"]["w_workorders_inspector"]["config"]["surveyFormItemId"] == ""


def test_validation_catches_missing_and_bad_ids():
    vals = be.values_from({}, {}, args(survey_form_id="nope"))
    probs = be.validate_values(vals, False)
    assert any("PUBLIC_WEBMAP_ITEM_ID" in p for p in probs)
    assert any("SURVEY123" in p for p in probs)
    assert be.validate_values(vals, True) == []


def test_fill_rejects_unknown_placeholders():
    with pytest.raises(ValueError):
        be.fill('{"a": "{{NOT_A_KEY}}"}', {})
