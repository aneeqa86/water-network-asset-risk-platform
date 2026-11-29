"""Generator determinism and schema conformance, plus the DATA-MODEL.md <-> schema.json contract."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data"))

import generate_data as gen  # noqa: E402

SCHEMA = json.loads((ROOT / "data" / "schema" / "schema.json").read_text(encoding="utf-8"))
SYSTEM_FIELDS = {"GlobalID"}


def test_deterministic(tmp_path):
    a = gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path / "a")
    b = gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path / "b")
    assert a["sha256"] == b["sha256"]
    c = gen.generate(gen.DEFAULT_SEED + 1, 5000, 800, 400, tmp_path / "c")
    assert c["sha256"] != a["sha256"]


def test_sizes_respect_credit_budget(tmp_path):
    s = gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path)
    assert 3000 <= s["counts"]["Pipes"] <= 5000
    assert s["counts"]["Valves"] == 800
    assert s["counts"]["Hydrants"] == 400
    assert "SYNTHETIC" in s["notice"]


def test_output_matches_schema(tmp_path):
    gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path)
    for spec in SCHEMA["layers"] + SCHEMA["tables"]:
        data = json.loads((tmp_path / spec["file"]).read_text(encoding="utf-8"))
        expected = {f[0] for f in spec["fields"]}
        domains = {f[0]: f[4] for f in spec["fields"] if f[4]}
        lengths = {f[0]: f[2] for f in spec["fields"] if f[1] == "esriFieldTypeString"}
        for feat in data["features"]:
            props = set(feat["properties"]) - SYSTEM_FIELDS
            assert props == expected, (spec["name"], props ^ expected)
            for k, dom in domains.items():
                v = feat["properties"][k]
                if v is None or k == "defects":
                    continue
                codes = {c for c, _ in SCHEMA["domains"][dom]}
                assert v in codes, (spec["name"], k, v)
            for k, n in lengths.items():
                v = feat["properties"][k]
                assert v is None or len(str(v)) <= n, (spec["name"], k, v)


def test_children_reference_existing_parents(tmp_path):
    gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path)
    guids = set()
    for name in ("Pipes", "Valves", "Hydrants"):
        for f in json.loads((tmp_path / f"{name}.geojson").read_text(encoding="utf-8"))["features"]:
            guids.add(f["properties"]["GlobalID"])
    for name in ("BreakHistory", "Inspections", "WorkOrders"):
        for f in json.loads((tmp_path / f"{name}.geojson").read_text(encoding="utf-8"))["features"]:
            assert f["properties"]["asset_guid"] in guids
            typed = [f["properties"].get(k) for k in ("pipe_guid", "valve_guid", "hydrant_guid") if f["properties"].get(k)]
            assert typed in ([], [f["properties"]["asset_guid"]])
            if name != "BreakHistory":
                assert typed == [f["properties"]["asset_guid"]]


def test_data_model_doc_matches_schema():
    doc = (ROOT / "docs" / "DATA-MODEL.md").read_text(encoding="utf-8")
    sections = re.split(r"^### \d+\. ", doc, flags=re.M)[1:]
    by_name = {}
    for sec in sections:
        name = sec.split()[0]
        by_name[name] = set(re.findall(r"^\| `([a-z_0-9]+)` \|", sec, flags=re.M))
    for spec in SCHEMA["layers"] + SCHEMA["tables"]:
        fields = {f[0] for f in spec["fields"]}
        documented = by_name[spec["name"]]
        if spec["name"] == "Hydrants":  # documented as "same as Valves, except ..."
            documented = (by_name["Valves"] - {"valve_type", "normal_position"}) | documented
        assert documented == fields, (spec["name"], documented ^ fields)
    rels = set(re.findall(r"^\| `([A-Za-z_]+)` \| \w+ \| \w+ \| `\w+` \|$", doc, flags=re.M))
    assert rels == {r["name"] for r in SCHEMA["relationships"]}


def test_all_numbers_are_finite(tmp_path):
    """Regression: point assets once got infinite facility distances."""
    import math
    gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path)
    for spec in SCHEMA["layers"] + SCHEMA["tables"]:
        for f in json.loads((tmp_path / spec["file"]).read_text(encoding="utf-8"))["features"]:
            for k, v in f["properties"].items():
                if isinstance(v, float):
                    assert math.isfinite(v), (spec["name"], k)


def test_every_record_has_a_unique_globalid(tmp_path):
    """applyEdits with useGlobalIds requires a GlobalID on every row."""
    gen.generate(gen.DEFAULT_SEED, 5000, 800, 400, tmp_path)
    seen = set()
    for spec in SCHEMA["layers"] + SCHEMA["tables"]:
        for f in json.loads((tmp_path / spec["file"]).read_text(encoding="utf-8"))["features"]:
            g = f["properties"].get("GlobalID")
            assert g and g not in seen, spec["name"]
            seen.add(g)
