"""Generate the synthetic water network for Al Malqa, Riyadh. SYNTHETIC DATA FOR DEMONSTRATION.

Deterministic: the same seed and OSM snapshot (data/osm/) always give byte-identical output.
Standard library only.

    python data/generate_data.py                 # writes data/out/*.geojson and data/out/summary.json
    python data/generate_data.py --seed 7 --max-pipes 4500

What is real and what is invented:
  - Road centrelines, road classes, street names, hospitals and schools come from OpenStreetMap (ODbL).
  - Everything else (pipes along those roads, materials, diameters, ages, valves, hydrants, breaks,
    inspections, work orders, pressure zones and pressure index) is generated here.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable

import water_risk as wr

HERE = Path(__file__).resolve().parent
OSM = HERE / "osm" / "al_malqa_osm.geojson"
BOUNDARY = HERE / "osm" / "al_malqa_boundary.geojson"
OUT = HERE / "out"
SAMPLE = HERE / "sample"

DEFAULT_SEED = 20261129
REFERENCE_DATE = date(2026, 11, 29)  # "today" for the synthetic history
GUID_NS = uuid.UUID("6f0c7a52-5b8e-4c1e-9d8a-2a7c1f0e9b11")  # namespace for deterministic GlobalIDs
EARTH_R = 6371008.8

ROAD_CLASS_MAP = {
    "motorway": "motorway", "motorway_link": "motorway", "trunk": "trunk", "trunk_link": "trunk",
    "primary": "primary", "primary_link": "primary", "secondary": "secondary", "secondary_link": "secondary",
    "tertiary": "tertiary", "tertiary_link": "tertiary", "residential": "residential", "unclassified": "residential",
    "service": "service",
}
DIAMETERS = {  # (choices, weights) by road class
    "motorway": ([450, 600], [6, 4]), "trunk": ([450, 600], [7, 3]), "primary": ([300, 400, 450], [4, 4, 2]),
    "secondary": ([250, 300, 400], [4, 4, 2]), "tertiary": ([200, 250, 300], [4, 4, 2]),
    "residential": ([100, 150, 200], [3, 4, 3]), "service": ([100, 150], [7, 3]), "other": ([100, 150], [7, 3]),
}
ZONES = {
    "PZ-NW": {"name": "Malqa North-West", "nominal_bar": 4.2, "era": (1998, 2020), "pressure": 0.10},
    "PZ-NE": {"name": "Malqa North-East", "nominal_bar": 4.0, "era": (1984, 2010), "pressure": 0.15},
    "PZ-SW": {"name": "Malqa South-West", "nominal_bar": 4.5, "era": (1965, 1995), "pressure": 0.35},
    "PZ-SE": {"name": "Malqa South-East", "nominal_bar": 3.8, "era": (1955, 1985), "pressure": 0.25},
}
BREAK_BASE = {"CI": 0.60, "AC": 0.70, "STL": 0.50, "DI": 0.18, "PVC": 0.24, "HDPE": 0.10}  # breaks/km/yr at age ratio 1
BREAK_CAUSES = (["CORROSION", "JOINT", "THIRD_PARTY", "PRESSURE", "GROUND_MOVE", "UNKNOWN"], [30, 22, 18, 14, 8, 8])
INSPECTORS = ["Inspector A. Rahman", "Inspector S. Qahtani", "Inspector M. Otaibi", "Inspector L. Harbi", "Inspector N. Shehri", "Inspector F. Dosari"]
CREWS = ["Crew North 1", "Crew North 2", "Crew South 1", "Crew South 2", "Valve Team", "Hydrant Team"]


# ---------------------------------------------------------------- helpers

class Rng:
    """Thin wrapper over random.Random using only .random(), which is stable across Python versions."""

    def __init__(self, seed: int):
        self.r = random.Random(seed)

    def random(self) -> float:
        return self.r.random()

    def uniform(self, a: float, b: float) -> float:
        return a + (b - a) * self.r.random()

    def int(self, a: int, b: int) -> int:  # inclusive
        return a + min(b - a, int(self.r.random() * (b - a + 1)))

    def weighted(self, choices: list, weights: list):
        x = self.r.random() * sum(weights)
        for c, w in zip(choices, weights):
            x -= w
            if x < 0:
                return c
        return choices[-1]

    def poisson(self, lam: float) -> int:
        if lam <= 0:
            return 0
        l, k, p = math.exp(-lam), 0, 1.0
        while True:
            p *= self.r.random()
            if p <= l:
                return k
            k += 1


def stable_hash(*parts: Any) -> float:
    h = hashlib.sha256("|".join(map(str, parts)).encode()).digest()
    return int.from_bytes(h[:8], "big") / 2**64


def guid(asset_id: str) -> str:
    return "{" + str(uuid.uuid5(GUID_NS, asset_id)).upper() + "}"


def haversine(a: tuple[float, float], b: tuple[float, float]) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_R * math.asin(math.sqrt(h))


def line_length(coords: list[tuple[float, float]]) -> float:
    return sum(haversine(coords[i], coords[i + 1]) for i in range(len(coords) - 1))


class Local:
    """Equirectangular projection to metres around a reference latitude (good to <0.1% over a district)."""

    def __init__(self, lon0: float, lat0: float):
        self.lon0, self.lat0 = lon0, lat0
        self.kx = math.cos(math.radians(lat0)) * math.pi * EARTH_R / 180
        self.ky = math.pi * EARTH_R / 180

    def xy(self, p: tuple[float, float]) -> tuple[float, float]:
        return ((p[0] - self.lon0) * self.kx, (p[1] - self.lat0) * self.ky)

    def point_line_distance(self, p: tuple[float, float], line: list[tuple[float, float]]) -> float:
        px, py = self.xy(p)
        pts = [self.xy(q) for q in line]
        if len(pts) == 1:
            return math.hypot(px - pts[0][0], py - pts[0][1])
        best = float("inf")
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy
            t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
            best = min(best, math.hypot(px - (ax + t * dx), py - (ay + t * dy)))
        return best


def point_in_ring(p: tuple[float, float], ring: list) -> bool:
    x, y = p
    inside = False
    for i in range(len(ring)):
        x1, y1 = ring[i]
        x2, y2 = ring[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def point_in_polys(p: tuple[float, float], polys: list) -> bool:
    for poly in polys:
        if point_in_ring(p, poly[0]) and not any(point_in_ring(p, h) for h in poly[1:]):
            return True
    return False


def clip_ring_to_box(ring: list, xmin: float, ymin: float, xmax: float, ymax: float) -> list:
    """Sutherland-Hodgman clip of a ring against an axis-aligned rectangle."""
    def clip(pts, inside, inter):
        out = []
        for i in range(len(pts)):
            cur, prev = pts[i], pts[i - 1]
            if inside(cur):
                if not inside(prev):
                    out.append(inter(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(inter(prev, cur))
        return out

    def ix(x):
        return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))

    def iy(y):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y)

    pts = [tuple(p) for p in ring[:-1]] if ring[0] == ring[-1] else [tuple(p) for p in ring]
    for inside, inter in (
        (lambda p: p[0] >= xmin, ix(xmin)), (lambda p: p[0] <= xmax, ix(xmax)),
        (lambda p: p[1] >= ymin, iy(ymin)), (lambda p: p[1] <= ymax, iy(ymax)),
    ):
        if not pts:
            break
        pts = clip(pts, inside, inter)
    if len(pts) < 3:
        return []
    pts = [[round(x, 7), round(y, 7)] for x, y in pts]
    return pts + [pts[0]]


def typed_keys(asset_type: str, g: str) -> dict:
    """One relationship key per origin layer: ArcGIS Online enforces each relationship class as a foreign key."""
    return {"pipe_guid": g if asset_type == "PIPE" else None, "valve_guid": g if asset_type == "VALVE" else None,
            "hydrant_guid": g if asset_type == "HYDRANT" else None}


def epoch_ms(d: date) -> int:
    return int(datetime(d.year, d.month, d.day, tzinfo=timezone.utc).timestamp() * 1000)


def feature(geom: dict | None, props: dict) -> dict:
    return {"type": "Feature", "geometry": geom, "properties": props}


# ---------------------------------------------------------------- network

def build_segments(roads: list[dict], polys: list, max_segment_m: float) -> list[dict]:
    """Clip roads to the district, split at shared nodes (intersections) and at max_segment_m."""
    pieces = []
    for r in sorted(roads, key=lambda f: f["properties"]["osm_ref"]):
        coords = [tuple(c) for c in r["geometry"]["coordinates"]]
        run: list = []
        for c in coords:
            if point_in_polys(c, polys):
                run.append(c)
            else:
                if len(run) >= 2:
                    pieces.append((r["properties"], run))
                run = []
        if len(run) >= 2:
            pieces.append((r["properties"], run))

    use: dict[tuple, int] = {}
    for _, run in pieces:
        for i, c in enumerate(run):
            use[c] = use.get(c, 0) + (1 if i in (0, len(run) - 1) else 2)

    segs = []
    for props, run in pieces:
        cur = [run[0]]
        for c in run[1:]:
            cur.append(c)
            if use.get(c, 0) > 2 and c != run[-1]:
                segs.append((props, cur))
                cur = [c]
        if len(cur) >= 2:
            segs.append((props, cur))

    out = []
    for props, line in segs:
        L = line_length(line)
        if L < 5:
            continue
        n = max(1, math.ceil(L / max_segment_m))
        if n == 1:
            out.append({"props": props, "coords": line, "length": L})
            continue
        # split into n roughly equal parts along the line
        target = L / n
        part, acc = [line[0]], 0.0
        for a, b in zip(line, line[1:]):
            d = haversine(a, b)
            while acc + d >= target and len(out) >= 0:
                t = (target - acc) / d if d else 0
                m = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
                part.append(m)
                out.append({"props": props, "coords": part, "length": line_length(part)})
                part, a, d, acc = [m], m, haversine(m, b), 0.0
                if d < 1e-6:
                    break
            part.append(b)
            acc += d
        if len(part) >= 2 and line_length(part) >= 5:
            out.append({"props": props, "coords": part, "length": line_length(part)})
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seed", type=int, default=DEFAULT_SEED)
    ap.add_argument("--max-pipes", type=int, default=5000)
    ap.add_argument("--valves", type=int, default=800)
    ap.add_argument("--hydrants", type=int, default=400)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    summary = generate(args.seed, args.max_pipes, args.valves, args.hydrants, args.out)
    write_sample(args.out, SAMPLE)
    print(json.dumps(summary, indent=2))


def write_sample(src: Path, dst: Path, n: int = 25) -> None:
    """Small committed sample (first n records of each output) for docs and quick inspection."""
    dst.mkdir(parents=True, exist_ok=True)
    for p in sorted(src.glob("*.geojson")):
        data = json.loads(p.read_text(encoding="utf-8"))
        data["features"] = data["features"][:n]
        (dst / p.name).write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    (dst / "summary.json").write_text((src / "summary.json").read_text(encoding="utf-8"), encoding="utf-8")


def generate(seed: int, max_pipes: int, n_valves: int, n_hydrants: int, out_dir: Path) -> dict:
    rng = Rng(seed)
    cfg = wr.DEFAULT
    osm = json.loads(OSM.read_text(encoding="utf-8"))
    boundary = json.loads(BOUNDARY.read_text(encoding="utf-8"))
    g = boundary["features"][0]["geometry"]
    polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]

    roads = [f for f in osm["features"] if f["properties"]["kind"] == "road"]
    facilities_src = [f for f in osm["features"] if f["properties"]["kind"] in ("hospital", "school")]

    # Choose a segment length so the pipe count lands under max_pipes. Drop service roads first if needed.
    segs = []
    for drop_service in (False, True):
        rs = [r for r in roads if not (drop_service and r["properties"]["highway"] == "service")]
        for max_len in (150, 200, 250, 300, 400, 600, 1000, 5000):
            segs = build_segments(rs, polys, max_len)
            if len(segs) <= max_pipes:
                break
        if len(segs) <= max_pipes:
            break

    xs = [c[0] for p in polys for c in p[0]]
    ys = [c[1] for p in polys for c in p[0]]
    xmin, xmax, ymin, ymax = min(xs), max(xs), min(ys), max(ys)
    cx, cy = (xmin + xmax) / 2, (ymin + ymax) / 2
    local = Local(cx, cy)

    def zone_of(p):
        return ("PZ-N" if p[1] >= cy else "PZ-S") + ("W" if p[0] < cx else "E")

    # ---- facilities
    facilities = []
    for i, f in enumerate(sorted(facilities_src, key=lambda f: (f["properties"]["kind"], f["properties"]["osm_ref"])), 1):
        kind = f["properties"]["kind"]
        facilities.append(feature(f["geometry"], {
            "facility_id": f"FAC-{i:04d}", "GlobalID": guid(f"FAC-{i:04d}"), "name": (f["properties"].get("name") or ("Hospital" if kind == "hospital" else "School"))[:160],
            "facility_type": kind.upper(), "criticality_weight": 1.0 if kind == "hospital" else 0.6, "osm_ref": f["properties"]["osm_ref"],
        }))
    hospitals = [tuple(f["geometry"]["coordinates"]) for f in facilities if f["properties"]["facility_type"] == "HOSPITAL"]
    schools = [tuple(f["geometry"]["coordinates"]) for f in facilities if f["properties"]["facility_type"] == "SCHOOL"]

    def nearest(points, line):
        if not points:
            return None
        return round(min(local.point_line_distance(p, line) for p in points), 1)

    # ---- pressure zones (district polygon clipped to quadrants)
    zone_boxes = {
        "PZ-NW": (xmin - 1, cy, cx, ymax + 1), "PZ-NE": (cx, cy, xmax + 1, ymax + 1),
        "PZ-SW": (xmin - 1, ymin - 1, cx, cy), "PZ-SE": (cx, ymin - 1, xmax + 1, cy),
    }
    zones = []
    for code, box in zone_boxes.items():
        parts = [r for r in (clip_ring_to_box(p[0], *box) for p in polys) if r]
        zones.append(feature({"type": "MultiPolygon", "coordinates": [[r] for r in parts]},
                             {"zone_code": code, "GlobalID": guid(code), "zone_name": ZONES[code]["name"], "nominal_bar": ZONES[code]["nominal_bar"]}))

    # ---- pipes
    pipes = []
    for i, s in enumerate(segs, 1):
        coords = [(round(x, 7), round(y, 7)) for x, y in s["coords"]]
        mid = coords[len(coords) // 2]
        zone = zone_of(mid)
        z = ZONES[zone]
        road_class = ROAD_CLASS_MAP.get(s["props"]["highway"], "other")
        # trunk mains are older than the streets they serve in newer zones
        lo, hi = z["era"]
        if road_class in ("motorway", "trunk", "primary"):
            lo, hi = lo - 8, hi - 8
        year = rng.int(lo, hi)
        if year < 1985:
            material = rng.weighted(["AC", "CI", "STL", "DI"], [35, 35, 15, 15])
        elif year < 2000:
            material = rng.weighted(["DI", "PVC", "STL", "CI"], [55, 30, 10, 5])
        else:
            material = rng.weighted(["DI", "PVC", "HDPE"], [40, 30, 30])
        ch, w = DIAMETERS[road_class]
        diameter = rng.weighted(ch, w)
        status = rng.weighted(["IN_SERVICE", "OUT_OF_SERVICE", "ABANDONED"], [97, 2, 1])
        pressure_index = round(max(0.0, min(1.0, z["pressure"] + rng.uniform(-0.1, 0.25))), 3)
        aid = f"PIPE-{i:06d}"
        pipes.append({
            "geometry": {"type": "LineString", "coordinates": [list(c) for c in coords]},
            "props": {
                "asset_id": aid, "GlobalID": guid(aid), "material": material, "diameter_mm": diameter, "install_year": year,
                "length_m": round(s["length"], 2), "pressure_zone": zone, "status": status, "road_class": road_class,
                "street_name": (s["props"].get("name") or None) and s["props"]["name"][:120],
                "nearest_hospital_m": nearest(hospitals, coords), "nearest_school_m": nearest(schools, coords),
                "breaks_5y": 0, "pressure_index": pressure_index, "last_inspected_on": None,
            },
        })

    # ---- breaks (hazard grows with age ratio and length)
    breaks = []
    start_year, five_years_ago = 2015, REFERENCE_DATE - timedelta(days=5 * 365)
    for p in pipes:
        pr = p["props"]
        if pr["status"] == "ABANDONED":
            continue
        life = cfg["pipe"]["expectedLifeYears"].get(pr["material"], cfg["pipe"]["defaultExpectedLifeYears"])
        # Frailty: a few pipes (bad joints, aggressive soil) break far more often than the rest.
        frailty = 0.25 + 5.0 * rng.random() ** 5
        for yr in range(max(start_year, pr["install_year"] + 1), REFERENCE_DATE.year + 1):
            ratio = (yr - pr["install_year"]) / life
            lam = frailty * BREAK_BASE[pr["material"]] * (0.1 + ratio ** 1.6) * pr["length_m"] / 1000
            for _ in range(rng.poisson(lam)):
                day = date(yr, 1, 1) + timedelta(days=rng.int(0, 364))
                if day > REFERENCE_DATE:
                    continue
                breaks.append({"asset_id": pr["asset_id"], "date": day})
    breaks.sort(key=lambda b: (b["date"], b["asset_id"]))
    break_rows = []
    by_pipe = {p["props"]["asset_id"]: p for p in pipes}
    for i, b in enumerate(breaks, 1):
        if b["date"] >= five_years_ago:
            by_pipe[b["asset_id"]]["props"]["breaks_5y"] += 1
        break_rows.append({
            "break_id": f"BRK-{i:06d}", "GlobalID": guid(f"BRK-{i:06d}"), "asset_guid": guid(b["asset_id"]), "asset_id": b["asset_id"], "break_date": epoch_ms(b["date"]),
            "cause": rng.weighted(*BREAK_CAUSES), "repair_hours": round(rng.uniform(2, 18), 1),
        })

    # ---- node index for valves
    node_pipes: dict[tuple, list] = {}
    for p in pipes:
        c = p["geometry"]["coordinates"]
        for end in (tuple(c[0]), tuple(c[-1])):
            node_pipes.setdefault(end, []).append(p)
    junctions = sorted((n for n, ps in node_pipes.items() if len(ps) >= 3), key=lambda n: stable_hash(seed, "valve", n))
    valve_nodes = junctions[:n_valves]
    if len(valve_nodes) < n_valves:  # top up with ends of long mains
        extra = sorted((n for n, ps in node_pipes.items() if len(ps) == 2), key=lambda n: stable_hash(seed, "valve2", n))
        valve_nodes += extra[: n_valves - len(valve_nodes)]
    valve_nodes.sort(key=lambda n: (round(n[1], 5), round(n[0], 5)))

    def host(ps):
        return sorted(ps, key=lambda p: (-p["props"]["diameter_mm"], p["props"]["asset_id"]))[0]["props"]

    valves = []
    for i, n in enumerate(valve_nodes, 1):
        h = host(node_pipes[n])
        big = h["diameter_mm"] >= 300
        vtype = rng.weighted(["GATE", "BUTTERFLY", "PRV", "AIR"], [30, 62, 3, 5] if big else [92, 2, 2, 4])
        aid = f"VALV-{i:06d}"
        valves.append({
            "geometry": {"type": "Point", "coordinates": [n[0], n[1]]},
            "props": {
                "asset_id": aid, "GlobalID": guid(aid), "valve_type": vtype, "diameter_mm": h["diameter_mm"],
                "install_year": min(REFERENCE_DATE.year, h["install_year"] + rng.weighted([0, 3, 8, 15], [70, 15, 10, 5])),
                "pressure_zone": h["pressure_zone"], "status": rng.weighted(["IN_SERVICE", "OUT_OF_SERVICE"], [98, 2]),
                "normal_position": rng.weighted(["OPEN", "CLOSED"], [97, 3]), "condition_score": None, "last_inspected_on": None,
                "pipe_asset_id": h["asset_id"], "nearest_hospital_m": nearest(hospitals, [n]), "nearest_school_m": nearest(schools, [n]),
            },
        })

    # ---- hydrants on mains >= 150 mm, at segment midpoints, spread by hash
    candidates = sorted((p for p in pipes if p["props"]["diameter_mm"] >= 150 and p["props"]["status"] == "IN_SERVICE"),
                        key=lambda p: stable_hash(seed, "hydrant", p["props"]["asset_id"]))
    chosen, taken = [], []
    for p in candidates:
        c = p["geometry"]["coordinates"]
        mid = tuple(c[len(c) // 2]) if len(c) > 2 else ((c[0][0] + c[-1][0]) / 2, (c[0][1] + c[-1][1]) / 2)
        if any(haversine(mid, t) < 90 for t in taken):
            continue
        chosen.append((p, mid))
        taken.append(mid)
        if len(chosen) >= n_hydrants:
            break
    chosen.sort(key=lambda x: (round(x[1][1], 5), round(x[1][0], 5)))
    hydrants = []
    for i, (p, mid) in enumerate(chosen, 1):
        h = p["props"]
        aid = f"HYDR-{i:06d}"
        hydrants.append({
            "geometry": {"type": "Point", "coordinates": [round(mid[0], 7), round(mid[1], 7)]},
            "props": {
                "asset_id": aid, "GlobalID": guid(aid), "hydrant_type": rng.weighted(["PILLAR", "UNDERGROUND"], [70, 30]),
                "diameter_mm": h["diameter_mm"], "install_year": min(REFERENCE_DATE.year, h["install_year"] + rng.weighted([0, 2, 6], [75, 15, 10])),
                "pressure_zone": h["pressure_zone"], "status": rng.weighted(["IN_SERVICE", "OUT_OF_SERVICE"], [97, 3]),
                "flow_lps": round(rng.uniform(12, 40), 1), "condition_score": None, "last_inspected_on": None,
                "pipe_asset_id": h["asset_id"], "nearest_hospital_m": nearest(hospitals, [mid]), "nearest_school_m": nearest(schools, [mid]),
            },
        })

    # ---- inspections
    inspections = []

    def inspect_history(asset: dict, asset_type: str, interval_years: float, coverage: float, poor_bias: float):
        pr = asset["props"]
        if rng.random() > coverage:
            return
        n = rng.int(1, 2)
        d = REFERENCE_DATE - timedelta(days=rng.int(10, int(interval_years * 365 * 1.6)))
        base = 1 + (REFERENCE_DATE.year - pr["install_year"]) / 12 + poor_bias
        rows = []
        for _ in range(n):
            score = max(1, min(5, int(round(base + rng.uniform(-1.2, 1.0)))))
            defects = "NONE" if score <= 2 else ",".join(sorted({rng.weighted(
                ["LEAK", "CORROSION", "SEIZED", "DAMAGED_COVER", "MISSING_MARKER", "OBSTRUCTED", "LOW_FLOW"],
                [3, 4, 4 if asset_type == "VALVE" else 0, 3, 2, 2, 3 if asset_type == "HYDRANT" else 0]) for _ in range(rng.int(1, 2))}))
            rows.append({"asset": pr, "asset_type": asset_type, "date": d, "score": score, "defects": defects})
            d = d - timedelta(days=int(interval_years * 365 * rng.uniform(0.7, 1.3)))
            if d.year < 2018:
                break
        inspections.extend(rows)
        latest = max(rows, key=lambda r: r["date"])
        pr["last_inspected_on"] = epoch_ms(latest["date"])
        if asset_type != "PIPE":
            pr["condition_score"] = latest["score"]

    for v in valves:
        inspect_history(v, "VALVE", cfg["inspectionIntervalYears"]["VALVE"], 0.85, 0.0)
    for h in hydrants:
        inspect_history(h, "HYDRANT", cfg["inspectionIntervalYears"]["HYDRANT"], 0.9, 0.0)
    for p in sorted(pipes, key=lambda p: -p["props"]["breaks_5y"])[:120]:
        inspect_history(p, "PIPE", cfg["inspectionIntervalYears"]["PIPE"], 1.0, 0.5)

    inspections.sort(key=lambda r: (r["date"], r["asset"]["asset_id"]))
    insp_rows = []
    for i, r in enumerate(inspections, 1):
        r["id"] = f"INS-{i:06d}"
        insp_rows.append({
            "inspection_id": r["id"], "GlobalID": guid(r["id"]), "asset_guid": r["asset"]["GlobalID"], **typed_keys(r["asset_type"], r["asset"]["GlobalID"]), "asset_id": r["asset"]["asset_id"], "asset_type": r["asset_type"],
            "inspector": INSPECTORS[int(stable_hash(seed, r["id"]) * len(INSPECTORS))], "inspected_on": epoch_ms(r["date"]),
            "condition_score": r["score"], "defects": r["defects"], "notes": None, "source": rng.weighted(["APP", "SURVEY"], [60, 40]),
        })

    # ---- work orders: from poor recent inspections, plus routine exercise / flushing
    wos = []
    for r in inspections:
        if r["score"] >= 4 and r["date"] >= REFERENCE_DATE - timedelta(days=540):
            wtype = "REPLACE" if r["score"] == 5 and rng.random() < 0.35 else "REPAIR"
            pr_ = "P1" if r["score"] == 5 and rng.random() < 0.3 else ("P2" if r["score"] == 5 else "P3")
            wos.append({"asset": r["asset"], "asset_type": r["asset_type"], "type": wtype, "priority": pr_, "created": r["date"] + timedelta(days=rng.int(0, 5)), "inspection_id": r["id"]})
    routine = sorted(valves + hydrants, key=lambda a: stable_hash(seed, "routine", a["props"]["asset_id"]))[:140]
    for a in routine:
        is_valve = a["props"]["asset_id"].startswith("VALV")
        wos.append({"asset": a["props"], "asset_type": "VALVE" if is_valve else "HYDRANT", "type": "EXERCISE" if is_valve else "FLUSH",
                    "priority": rng.weighted(["P3", "P4"], [40, 60]), "created": REFERENCE_DATE - timedelta(days=rng.int(5, 300)), "inspection_id": None})
    wos.sort(key=lambda w: (w["created"], w["asset"]["asset_id"]))
    wo_rows = []
    due_days = {"P1": 1, "P2": 7, "P3": 30, "P4": 90}
    for i, w in enumerate(wos, 1):
        created = min(w["created"], REFERENCE_DATE)
        due = created + timedelta(days=due_days[w["priority"]])
        age_days = (REFERENCE_DATE - created).days
        if age_days > 200:
            status = rng.weighted(["DONE", "CANCELLED", "ON_HOLD", "IN_PROGRESS"], [80, 8, 7, 5])
        elif age_days > 45:
            status = rng.weighted(["DONE", "IN_PROGRESS", "ASSIGNED", "ON_HOLD", "OPEN"], [50, 18, 15, 7, 10])
        else:
            status = rng.weighted(["OPEN", "ASSIGNED", "IN_PROGRESS", "DONE"], [40, 30, 15, 15])
        assigned = CREWS[int(stable_hash(seed, "crew", i) * len(CREWS))] if status != "OPEN" else None
        wo_rows.append({
            "workorder_id": f"WO-{i:06d}", "GlobalID": guid(f"WO-{i:06d}"), "asset_guid": w["asset"]["GlobalID"], **typed_keys(w["asset_type"], w["asset"]["GlobalID"]), "asset_id": w["asset"]["asset_id"], "asset_type": w["asset_type"],
            "type": w["type"], "priority": w["priority"], "status": status, "created_on": epoch_ms(created), "due_on": epoch_ms(due),
            "assigned_to": assigned, "inspection_id": w["inspection_id"],
            "description": {"REPAIR": "Repair defects found at inspection.", "REPLACE": "Replace asset, condition very poor.",
                            "EXERCISE": "Routine valve exercise.", "FLUSH": "Routine hydrant flush and flow test.", "INSPECT": "Inspection."}[w["type"]],
        })

    # ---- risk snapshots
    for p in pipes:
        p["props"].update(wr.stored_fields(wr.score_pipe(p["props"])))
    for v in valves:
        v["props"].update(wr.stored_fields(wr.score_point("VALVE", v["props"])))
    for h in hydrants:
        h["props"].update(wr.stored_fields(wr.score_point("HYDRANT", h["props"])))

    # ---- write
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "notice": "SYNTHETIC DATA FOR DEMONSTRATION. Generated along OpenStreetMap road centrelines (© OpenStreetMap contributors, ODbL 1.0). Not a real utility network.",
        "seed": seed, "reference_date": REFERENCE_DATE.isoformat(), "risk_model_version": cfg["version"], "osm_base": osm.get("osm_base"),
    }

    def fc(rows: Iterable[dict]) -> dict:
        return {"type": "FeatureCollection", "metadata": meta, "features": [feature(r["geometry"], r["props"]) for r in rows]}

    def table(rows: list[dict]) -> dict:
        return {"type": "FeatureCollection", "metadata": meta, "features": [feature(None, r) for r in rows]}

    outputs = {
        "Pipes": fc(pipes), "Valves": fc(valves), "Hydrants": fc(hydrants),
        "CriticalFacilities": {"type": "FeatureCollection", "metadata": meta, "features": facilities},
        "PressureZones": {"type": "FeatureCollection", "metadata": meta, "features": zones},
        "BreakHistory": table(break_rows), "Inspections": table(insp_rows), "WorkOrders": table(wo_rows),
    }
    digest = hashlib.sha256()
    for name, data in outputs.items():
        text = json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        (out_dir / f"{name}.geojson").write_text(text, encoding="utf-8")
        digest.update(text.encode())

    def bands(rows):
        out: dict[str, int] = {}
        for r in rows:
            out[r["props"]["risk_band"]] = out.get(r["props"]["risk_band"], 0) + 1
        return dict(sorted(out.items()))

    overdue = sum(1 for w in wo_rows if w["status"] not in ("DONE", "CANCELLED") and w["due_on"] < epoch_ms(REFERENCE_DATE))
    summary = {
        **meta,
        "counts": {k: len(v["features"]) for k, v in outputs.items()},
        "pipe_length_km": round(sum(p["props"]["length_m"] for p in pipes) / 1000, 1),
        "risk_bands": {"Pipes": bands(pipes), "Valves": bands(valves), "Hydrants": bands(hydrants)},
        "overdue_work_orders_at_reference_date": overdue,
        "sha256": digest.hexdigest(),
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


if __name__ == "__main__":
    main()
