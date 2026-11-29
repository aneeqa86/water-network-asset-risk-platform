"""Python implementation of docs/RISK-MODEL.md, used by the data generator to store score snapshots.

Must agree with arcade/*.arcade and extensions/widgets/shared-code/lib/water/risk.ts.
data/tests/test_water_risk.py checks it against data/schema/risk-fixtures.json.
Standard library only.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Mapping, Optional, Sequence

REPO_ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = REPO_ROOT / "config" / "risk-model.json"


def load_config(path: Path = CONFIG_PATH) -> dict:
    cfg = json.loads(path.read_text(encoding="utf-8"))
    cfg.pop("$comment", None)
    return cfg


DEFAULT = load_config()


def _num(v: Any) -> Optional[float]:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else f


def clamp_score(n: int) -> int:
    return max(1, min(5, n))


def score_by_breaks(value: Any, breaks: Sequence[float]) -> int:
    v = _num(value)
    if v is None:
        return 1
    return 1 + sum(1 for b in breaks if v >= b)


def weighted(parts: Sequence[tuple[int, int]]) -> int:
    """Integer weighted score, round half up: floor((sum(w*s) + 50) / 100). No float rounding."""
    total = sum(int(w) * int(s) for w, s in parts)
    return clamp_score((total + 50) // 100)


def _distance_score(d: Any, table: Sequence[Mapping[str, float]]) -> int:
    v = _num(d)
    if v is None:
        return 1
    best = 1
    for row in table:
        if v <= row["maxDistanceM"] and row["score"] > best:
            best = int(row["score"])
    return best


def facility_score(hospital_m: Any, school_m: Any, cfg: dict = DEFAULT) -> int:
    return max(_distance_score(hospital_m, cfg["facility"]["hospital"]), _distance_score(school_m, cfg["facility"]["school"]))


def age_ratio(install_year: Any, life: float, assessment_year: int) -> Optional[float]:
    y = _num(install_year)
    if y is None or not life:
        return None
    return max(0.0, assessment_year - y) / life


def road_score(road_class: Optional[str], cfg: dict = DEFAULT) -> int:
    scores = cfg["roadClassScores"]
    return int(scores.get(road_class, scores["other"])) if road_class else int(scores["other"])


def pipe_likelihood(a: Mapping[str, Any], cfg: dict = DEFAULT) -> int:
    p = cfg["pipe"]
    life = p["expectedLifeYears"].get(a.get("material") or "", None) or p["defaultExpectedLifeYears"]
    age = score_by_breaks(age_ratio(a.get("install_year"), life, cfg["assessmentYear"]), p["ageRatioBreaks"])
    brk = score_by_breaks(a.get("breaks_5y") if a.get("breaks_5y") is not None else 0, p["breakCountBreaks"])
    prs = score_by_breaks(a.get("pressure_index") if a.get("pressure_index") is not None else 0, p["pressureIndexBreaks"])
    w = p["likelihoodWeights"]
    return weighted([(w["age"], age), (w["breaks"], brk), (w["pressure"], prs)])


def pipe_consequence(a: Mapping[str, Any], cfg: dict = DEFAULT) -> int:
    p = cfg["pipe"]
    d = score_by_breaks(a.get("diameter_mm"), p["diameterBreaksMm"])
    f = facility_score(a.get("nearest_hospital_m"), a.get("nearest_school_m"), cfg)
    r = road_score(a.get("road_class"), cfg)
    w = p["consequenceWeights"]
    return weighted([(w["diameter"], d), (w["facility"], f), (w["road"], r)])


def point_likelihood(asset_type: str, a: Mapping[str, Any], cfg: dict = DEFAULT) -> int:
    m = cfg["pointAssets"][asset_type]
    age = score_by_breaks(age_ratio(a.get("install_year"), m["expectedLifeYears"], cfg["assessmentYear"]), cfg["pipe"]["ageRatioBreaks"])
    cond_v = _num(a.get("condition_score"))
    cond = clamp_score(int(cond_v) if cond_v is not None else 1)
    w = m["likelihoodWeights"]
    return weighted([(w["age"], age), (w["condition"], cond)])


def point_consequence(asset_type: str, a: Mapping[str, Any], cfg: dict = DEFAULT) -> int:
    m = cfg["pointAssets"][asset_type]
    d = score_by_breaks(a.get("diameter_mm"), cfg["pipe"]["diameterBreaksMm"])
    f = facility_score(a.get("nearest_hospital_m"), a.get("nearest_school_m"), cfg)
    w = m["consequenceWeights"]
    return weighted([(w["diameter"], d), (w["facility"], f)])


def risk_band(risk: int, cfg: dict = DEFAULT) -> str:
    t = cfg["bands"]["thresholds"]
    if risk >= t["Critical"]:
        return "Critical"
    if risk >= t["High"]:
        return "High"
    if risk >= t["Moderate"]:
        return "Moderate"
    return "Low"


def adjust_likelihood(likelihood: int, bump: int) -> int:
    return clamp_score(likelihood + max(0, bump))


def score_pipe(a: Mapping[str, Any], cfg: dict = DEFAULT) -> dict:
    lk, cq = pipe_likelihood(a, cfg), pipe_consequence(a, cfg)
    return {"likelihood": lk, "consequence": cq, "risk": lk * cq, "band": risk_band(lk * cq, cfg)}


def score_point(asset_type: str, a: Mapping[str, Any], cfg: dict = DEFAULT) -> dict:
    lk, cq = point_likelihood(asset_type, a, cfg), point_consequence(asset_type, a, cfg)
    return {"likelihood": lk, "consequence": cq, "risk": lk * cq, "band": risk_band(lk * cq, cfg)}


def stored_fields(result: Mapping[str, Any], cfg: dict = DEFAULT) -> dict:
    """Attribute dict for the stored snapshot fields (see docs/DATA-MODEL.md)."""
    return {
        "likelihood_score": result["likelihood"],
        "consequence_score": result["consequence"],
        "risk_score": result["risk"],
        "risk_band": result["band"],
        "risk_model_version": cfg["version"],
    }
