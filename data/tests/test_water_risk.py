"""Python side of the risk-model parity check (shared fixtures with the TypeScript and Arcade tests)."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data"))

import water_risk as wr  # noqa: E402

FIXTURES = json.loads((ROOT / "data" / "schema" / "risk-fixtures.json").read_text(encoding="utf-8"))


def test_pipe_fixtures():
    for f in FIXTURES["pipes"]:
        r = wr.score_pipe(f["attributes"])
        zone = f["attributes"].get("pressure_zone")
        bump = (f.get("zoneBumps") or {}).get(zone, 0) if zone else 0
        renderer = wr.risk_band(wr.adjust_likelihood(r["likelihood"], bump) * r["consequence"])
        assert {**r, "rendererBand": renderer} == f["expected"], f["name"]


def test_point_fixtures():
    for f in FIXTURES["points"]:
        r = wr.score_point(f["assetType"], f["attributes"])
        assert {**r, "rendererBand": r["band"]} == f["expected"], f["name"]


def test_half_up_rounding_is_integer():
    assert wr.weighted([(50, 3), (50, 4)]) == 4
    assert wr.weighted([(50, 3), (35, 3), (15, 4)]) == 3


def test_stored_fields_carry_model_version():
    s = wr.stored_fields({"likelihood": 2, "consequence": 3, "risk": 6, "band": "Moderate"})
    assert s["risk_model_version"] == wr.DEFAULT["version"]
    assert s["risk_score"] == 6
