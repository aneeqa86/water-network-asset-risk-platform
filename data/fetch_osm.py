"""Fetch the OpenStreetMap inputs for the synthetic network and save a small, committed snapshot.

Inputs (Al Malqa district, Riyadh):
  - road centrelines (highway=motorway..service) inside the district boundary
  - hospitals and schools within 1 km of the district

Output: data/osm/al_malqa_osm.geojson (ODbL 1.0, (c) OpenStreetMap contributors).
The raw Overpass response is cached in data/raw/ (git-ignored).

Run:  python data/fetch_osm.py            (uses cache if present)
      python data/fetch_osm.py --refresh  (fetch again)

Standard library only. Uses the public Overpass API; please do not run it in a loop.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw" / "overpass_al_malqa.json"
OUT = HERE / "osm" / "al_malqa_osm.geojson"
BOUNDARY = HERE / "osm" / "al_malqa_boundary.geojson"
OVERPASS = "https://overpass-api.de/api/interpreter"
ROAD_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "residential", "service",
                "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link", "unclassified"]
FACILITY_MARGIN_DEG = 0.01  # about 1 km


def bbox_of(geojson: dict) -> tuple[float, float, float, float]:
    xs, ys = [], []
    for f in geojson["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for poly in polys:
            for x, y in poly[0]:
                xs.append(x)
                ys.append(y)
    return min(ys), min(xs), max(ys), max(xs)  # south, west, north, east


def query(south: float, west: float, north: float, east: float) -> str:
    m = FACILITY_MARGIN_DEG
    roads = "|".join(ROAD_CLASSES)
    return f"""
[out:json][timeout:120];
(
  way["highway"~"^({roads})$"]({south},{west},{north},{east});
);
out tags geom;
(
  nwr["amenity"="hospital"]({south - m},{west - m},{north + m},{east + m});
  nwr["healthcare"="hospital"]({south - m},{west - m},{north + m},{east + m});
  nwr["amenity"="school"]({south - m},{west - m},{north + m},{east + m});
);
out tags center;
"""


def fetch(q: str) -> dict:
    data = urllib.parse.urlencode({"data": q}).encode()
    req = urllib.request.Request(OVERPASS, data=data, headers={"User-Agent": "water-network-asset-risk-platform/1.0 (portfolio demo)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # network or 429
            if attempt == 2:
                raise
            print(f"overpass: {e}; retrying in 20 s")
            time.sleep(20)
    raise RuntimeError("unreachable")


def to_geojson(raw: dict) -> dict:
    feats = []
    for el in raw["elements"]:
        tags = el.get("tags", {})
        ref = f"{el['type']}/{el['id']}"
        if "highway" in tags and el["type"] == "way" and "geometry" in el:
            feats.append({
                "type": "Feature",
                "properties": {"kind": "road", "osm_ref": ref, "highway": tags["highway"], "name": tags.get("name:en") or tags.get("name")},
                "geometry": {"type": "LineString", "coordinates": [[round(p["lon"], 7), round(p["lat"], 7)] for p in el["geometry"]]},
            })
        elif tags.get("amenity") in ("hospital", "school") or tags.get("healthcare") == "hospital":
            c = el.get("center") or ({"lat": el["lat"], "lon": el["lon"]} if "lat" in el else None)
            if not c:
                continue
            kind = "hospital" if (tags.get("amenity") == "hospital" or tags.get("healthcare") == "hospital") else "school"
            feats.append({
                "type": "Feature",
                "properties": {"kind": kind, "osm_ref": ref, "name": tags.get("name:en") or tags.get("name")},
                "geometry": {"type": "Point", "coordinates": [round(c["lon"], 7), round(c["lat"], 7)]},
            })
    # De-duplicate facilities tagged twice (amenity + healthcare).
    seen, out = set(), []
    for f in feats:
        k = f["properties"]["osm_ref"]
        if k in seen:
            continue
        seen.add(k)
        out.append(f)
    out.sort(key=lambda f: (f["properties"]["kind"], f["properties"]["osm_ref"]))
    return {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
        "osm_base": raw.get("osm3s", {}).get("timestamp_osm_base"),
        "features": out,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    args = ap.parse_args()
    boundary = json.loads(BOUNDARY.read_text(encoding="utf-8"))
    s, w, n, e = bbox_of(boundary)
    if args.refresh or not RAW.exists():
        print(f"overpass: fetching roads and facilities for bbox {s:.4f},{w:.4f},{n:.4f},{e:.4f}")
        RAW.parent.mkdir(parents=True, exist_ok=True)
        RAW.write_text(json.dumps(fetch(query(s, w, n, e))), encoding="utf-8")
    gj = to_geojson(json.loads(RAW.read_text(encoding="utf-8")))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(gj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    kinds: dict[str, int] = {}
    for f in gj["features"]:
        kinds[f["properties"]["kind"]] = kinds.get(f["properties"]["kind"], 0) + 1
    print(f"wrote {OUT.relative_to(HERE.parent)}: {kinds}, OSM base {gj['osm_base']}")


if __name__ == "__main__":
    main()
