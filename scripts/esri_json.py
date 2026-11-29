"""Pure builders for Esri JSON: service definitions, features, renderers, popups and web maps.
No arcgis import here, so scripts/tests can check everything without a portal.
"""
from __future__ import annotations

import math
import re
from pathlib import Path
from typing import Any, Iterable

R = 6378137.0
MAX_LAT = 85.0511287798


def to_mercator(lon: float, lat: float) -> tuple[float, float]:
    lat = max(-MAX_LAT, min(MAX_LAT, lat))
    x = math.radians(lon) * R
    y = math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) * R
    return round(x, 3), round(y, 3)


def geometry_to_esri(g: dict | None) -> dict | None:
    if g is None:
        return None
    sr = {"wkid": 102100, "latestWkid": 3857}
    t, c = g["type"], g["coordinates"]
    if t == "Point":
        x, y = to_mercator(*c)
        return {"x": x, "y": y, "spatialReference": sr}
    if t == "LineString":
        return {"paths": [[list(to_mercator(*p)) for p in c]], "spatialReference": sr}
    if t == "MultiLineString":
        return {"paths": [[list(to_mercator(*p)) for p in line] for line in c], "spatialReference": sr}
    if t == "Polygon":
        return {"rings": [[list(to_mercator(*p)) for p in ring] for ring in c], "spatialReference": sr}
    if t == "MultiPolygon":
        return {"rings": [[list(to_mercator(*p)) for p in ring] for poly in c for ring in poly], "spatialReference": sr}
    raise ValueError(f"Unsupported geometry {t}")


def extent_of(features: Iterable[dict]) -> dict:
    xs, ys = [], []

    def walk(c):
        if isinstance(c[0], (int, float)):
            x, y = to_mercator(c[0], c[1])
            xs.append(x)
            ys.append(y)
        else:
            for cc in c:
                walk(cc)

    for f in features:
        if f.get("geometry"):
            walk(f["geometry"]["coordinates"])
    return {"xmin": min(xs), "ymin": min(ys), "xmax": max(xs), "ymax": max(ys), "spatialReference": {"wkid": 102100, "latestWkid": 3857}}


# ---------------------------------------------------------------- service definition

def _field(name: str, ftype: str, length: int, domain: str | None, alias: str, domains: dict) -> dict:
    f: dict[str, Any] = {"name": name, "type": ftype, "alias": alias, "nullable": True, "editable": True}
    if ftype in ("esriFieldTypeString", "esriFieldTypeGUID"):
        f["length"] = length or 38
    if domain:
        f["domain"] = {"type": "codedValue", "name": domain, "codedValues": [{"name": n, "code": c} for c, n in domains[domain]]}
    return f


def layer_definition(spec: dict, schema: dict, relationships: list[dict], is_table: bool, extent: dict | None) -> dict:
    fields = [
        {"name": "OBJECTID", "type": "esriFieldTypeOID", "alias": "OBJECTID", "nullable": False, "editable": False},
        {"name": "GlobalID", "type": "esriFieldTypeGlobalID", "alias": "GlobalID", "length": 38, "nullable": False, "editable": False},
    ] + [_field(n, t, ln, d, a, schema["domains"]) for n, t, ln, _pub, d, a in spec["fields"]]
    d: dict[str, Any] = {
        "id": spec["id"], "name": spec["name"], "type": "Table" if is_table else "Feature Layer",
        "objectIdField": "OBJECTID", "globalIdField": "GlobalID", "fields": fields,
        "hasAttachments": False, "supportsApplyEditsWithGlobalIds": True,
        "capabilities": "Create,Delete,Query,Update,Editing" if spec.get("editable") else "Query",
        "relationships": relationships, "description": "Synthetic data for demonstration.",
        "copyrightText": "© OpenStreetMap contributors (ODbL). Synthetic network.",
        "displayField": spec["fields"][0][0],
        "indexes": [{"name": f"idx_{n}", "fields": n, "isAscending": True, "isUnique": False}
                    for n, *_ in spec["fields"] if n in ("asset_id", "asset_guid", "pressure_zone", "status", "risk_band", "likelihood_score", "consequence_score")],
    }
    if not is_table:
        d["geometryType"] = spec["geometryType"]
        d["extent"] = extent
        d["hasZ"] = False
        d["hasM"] = False
    return d


def relationship_defs(schema: dict) -> dict[str, list[dict]]:
    """Per layer/table name, the relationship entries for both sides, with service-unique ids."""
    out: dict[str, list[dict]] = {s["name"]: [] for s in schema["layers"] + schema["tables"]}
    ids = {s["name"]: s["id"] for s in schema["layers"] + schema["tables"]}
    for rid, r in enumerate(schema["relationships"]):
        common = {"id": rid, "name": r["name"], "cardinality": "esriRelCardinalityOneToMany", "composite": False}
        out[r["origin"]].append({**common, "relatedTableId": ids[r["destination"]], "role": "esriRelRoleOrigin", "keyField": "GlobalID"})
        out[r["destination"]].append({**common, "relatedTableId": ids[r["origin"]], "role": "esriRelRoleDestination", "keyField": r.get("destinationKey", "asset_guid")})
    return out


def service_definition(schema: dict, extent: dict) -> dict:
    rels = relationship_defs(schema)
    return {
        "layers": [layer_definition(s, schema, rels[s["name"]], False, extent) for s in schema["layers"]],
        "tables": [layer_definition(s, schema, rels[s["name"]], True, None) for s in schema["tables"]],
    }


def feature_to_adds(feature: dict, spec: dict) -> dict:
    names = [f[0] for f in spec["fields"]]
    props = feature["properties"]
    attrs = {k: props.get(k) for k in names}
    if "GlobalID" in props:
        attrs["GlobalID"] = props["GlobalID"]
    out: dict[str, Any] = {"attributes": attrs}
    if feature.get("geometry"):
        out["geometry"] = geometry_to_esri(feature["geometry"])
    return out


def chunks(seq: list, n: int) -> Iterable[list]:
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


# ---------------------------------------------------------------- arcade, renderers, popups

def read_arcade(name: str, arcade_dir: Path) -> str:
    return (arcade_dir / name).read_text(encoding="utf-8").replace("\r\n", "\n")


def strip_arcade_comments(src: str) -> str:
    """Drop full-line // comments to keep web map JSON small. Marker comments are kept so Network Live can rewrite blocks."""
    keep = re.compile(r"^\s*// </?(zone-bumps)>")
    return "\n".join(l for l in src.split("\n") if not (l.strip().startswith("//") and not keep.match(l)) and l.strip() != "")


BAND_ORDER = ["Critical", "High", "Moderate", "Low"]


def risk_renderer(geometry: str, expression: str, colors: dict[str, str], size_field: str | None = None, marker: str = "esriSMSCircle") -> dict:
    def hex_rgba(h: str, a: int = 255) -> list[int]:
        h = h.lstrip("#")
        return [int(h[i:i + 2], 16) for i in (0, 2, 4)] + [a]

    def symbol(color: str) -> dict:
        if geometry == "esriGeometryPolyline":
            return {"type": "esriSLS", "style": "esriSLSSolid", "color": hex_rgba(color), "width": 1.5}
        return {"type": "esriSMS", "style": marker, "color": hex_rgba(color), "size": 6,
                "outline": {"type": "esriSLS", "style": "esriSLSSolid", "color": [255, 255, 255, 230], "width": 0.75}}

    r: dict[str, Any] = {
        "type": "uniqueValue",
        "valueExpression": expression,
        "valueExpressionTitle": "Risk band",
        "uniqueValueInfos": [{"value": b, "label": b, "symbol": symbol(colors[b])} for b in BAND_ORDER],
        "defaultSymbol": symbol("#9e9e9e"),
        "defaultLabel": "Not scored",
    }
    if size_field and geometry == "esriGeometryPolyline":
        r["visualVariables"] = [{
            "type": "sizeInfo", "field": size_field, "valueUnit": "unknown",
            "minDataValue": 100, "maxDataValue": 600, "minSize": 1, "maxSize": 5,
        }]
    return r


def popup_info(title: str, fields: list[tuple[str, str]], expressions: list[dict], relationships: list[dict]) -> dict:
    elements: list[dict] = []
    for e in expressions:
        elements.append({"type": "expression", "expressionInfo": {"expression": e["expression"], "returnType": "dictionary", "title": e["title"]}})
    elements.append({"type": "fields", "fieldInfos": [{"fieldName": n, "label": a, "visible": True} for n, a in fields]})
    for r in relationships:
        elements.append({"type": "relationship", "relationshipId": r["id"], "title": r["title"], "displayCount": 3, "displayType": "list",
                         "orderByFields": [{"field": r["orderBy"], "order": "desc"}]})
    return {
        "title": title,
        "popupElements": elements,
        "fieldInfos": [{"fieldName": n, "label": a, "visible": True} for n, a in fields],
        "outFields": ["*"],
    }


PUBLIC_POPUP_FIELDS = {
    "Pipes": ["asset_id", "material", "diameter_mm", "install_year", "length_m", "pressure_zone", "status", "road_class", "street_name", "breaks_5y", "risk_band", "last_inspected_on"],
    "Valves": ["asset_id", "valve_type", "diameter_mm", "install_year", "pressure_zone", "status", "normal_position", "condition_score", "last_inspected_on", "risk_band"],
    "Hydrants": ["asset_id", "hydrant_type", "diameter_mm", "install_year", "pressure_zone", "status", "flow_lps", "condition_score", "last_inspected_on", "risk_band"],
    "CriticalFacilities": ["name", "facility_type", "criticality_weight", "osm_ref"],
    "PressureZones": ["zone_code", "zone_name", "nominal_bar"],
}


def build_webmap(schema: dict, service_url: str, item_id: str, arcade_dir: Path, colors: dict[str, str], extent: dict,
                 basemap: dict | None, title: str) -> dict:
    """Web map JSON for the given service (public view or editable layer)."""
    specs = {s["name"]: s for s in schema["layers"] + schema["tables"]}
    alias = {s["name"]: {f[0]: f[5] for f in s["fields"]} for s in specs.values()}
    rel_ids = {r["name"]: i for i, r in enumerate(schema["relationships"])}
    pipe_renderer = strip_arcade_comments(read_arcade("pipe-risk-renderer.arcade", arcade_dir))
    point_renderer = strip_arcade_comments(read_arcade("point-risk-renderer.arcade", arcade_dir))
    pipe_popup = strip_arcade_comments(read_arcade("pipe-risk-popup.arcade", arcade_dir))
    point_popup = strip_arcade_comments(read_arcade("point-risk-popup.arcade", arcade_dir))
    wo_popup = strip_arcade_comments(read_arcade("popup-open-workorders.arcade", arcade_dir))

    def fl(name: str, renderer: dict | None, expressions: list[dict], rels: list[dict], visible: bool = True, opacity: float = 1.0) -> dict:
        spec = specs[name]
        fields = [(n, alias[name][n]) for n in PUBLIC_POPUP_FIELDS[name]]
        layer: dict[str, Any] = {
            "id": f"wn-{name.lower()}", "title": name if name not in ("CriticalFacilities", "PressureZones") else {"CriticalFacilities": "Critical facilities", "PressureZones": "Pressure zones"}[name],
            "url": f"{service_url}/{spec['id']}", "itemId": item_id, "layerType": "ArcGISFeatureLayer",
            "visibility": visible, "opacity": opacity,
            "popupInfo": popup_info("{asset_id}" if "asset_id" in alias[name] else "{" + PUBLIC_POPUP_FIELDS[name][0] + "}", fields, expressions, rels),
        }
        if renderer:
            layer["layerDefinition"] = {"drawingInfo": {"renderer": renderer}}
        return layer

    def rel(name: str, title: str, order_by: str) -> dict:
        return {"id": rel_ids[name], "title": title, "orderBy": order_by}

    facilities_renderer = {
        "type": "uniqueValue", "field1": "facility_type",
        "uniqueValueInfos": [
            {"value": "HOSPITAL", "label": "Hospital", "symbol": {"type": "esriSMS", "style": "esriSMSSquare", "color": [123, 31, 162, 255], "size": 9, "outline": {"type": "esriSLS", "style": "esriSLSSolid", "color": [255, 255, 255, 255], "width": 1}}},
            {"value": "SCHOOL", "label": "School", "symbol": {"type": "esriSMS", "style": "esriSMSTriangle", "color": [21, 101, 192, 255], "size": 9, "outline": {"type": "esriSLS", "style": "esriSLSSolid", "color": [255, 255, 255, 255], "width": 1}}},
        ],
    }
    zones_renderer = {"type": "simple", "symbol": {"type": "esriSFS", "style": "esriSFSSolid", "color": [0, 0, 0, 0], "outline": {"type": "esriSLS", "style": "esriSLSDash", "color": [69, 90, 100, 200], "width": 1.5}}}

    risk_expr = [{"title": "Risk", "expression": pipe_popup}, {"title": "Work orders", "expression": wo_popup}]
    point_expr = [{"title": "Risk", "expression": point_popup}, {"title": "Work orders", "expression": wo_popup}]
    layers = [
        fl("PressureZones", zones_renderer, [], []),
        fl("Pipes", risk_renderer("esriGeometryPolyline", pipe_renderer, colors, "diameter_mm"), risk_expr,
           [rel("Pipes_Inspections", "Inspections", "inspected_on"), rel("Pipes_WorkOrders", "Work orders", "created_on"), rel("Pipes_Breaks", "Breaks", "break_date")]),
        fl("Valves", risk_renderer("esriGeometryPoint", point_renderer, colors, marker="esriSMSCircle"), point_expr,
           [rel("Valves_Inspections", "Inspections", "inspected_on"), rel("Valves_WorkOrders", "Work orders", "created_on")]),
        fl("Hydrants", risk_renderer("esriGeometryPoint", point_renderer, colors, marker="esriSMSDiamond"), point_expr,
           [rel("Hydrants_Inspections", "Inspections", "inspected_on"), rel("Hydrants_WorkOrders", "Work orders", "created_on")]),
        fl("CriticalFacilities", facilities_renderer, [], []),
    ]
    tables = [{"id": f"wn-{s['name'].lower()}", "title": s["name"], "url": f"{service_url}/{s['id']}", "itemId": item_id,
               "layerType": "ArcGISFeatureLayer", "popupInfo": {"title": "{" + s["fields"][0][0] + "}", "fieldInfos": [{"fieldName": f[0], "label": f[5], "visible": True} for f in s["fields"]]}}
              for s in schema["tables"]]
    return {
        "operationalLayers": layers,
        "tables": tables,
        "baseMap": basemap or {
            "title": "Light Gray Canvas",
            "baseMapLayers": [{"id": "light-gray-base", "layerType": "ArcGISTiledMapServiceLayer", "title": "Light Gray Base",
                               "url": "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer", "visibility": True, "opacity": 1}],
        },
        "spatialReference": {"wkid": 102100, "latestWkid": 3857},
        "initialState": {"viewpoint": {"targetGeometry": extent}},
        "authoringApp": "water-network-asset-risk-platform",
        "authoringAppVersion": "1.0.0",
        "version": "2.31",
        "applicationProperties": {"viewing": {"search": {"enabled": True, "disablePlaceFinder": True, "layers": [
            {"id": "wn-pipes", "field": {"name": "asset_id", "exactMatch": False}},
            {"id": "wn-valves", "field": {"name": "asset_id", "exactMatch": False}},
            {"id": "wn-hydrants", "field": {"name": "asset_id", "exactMatch": False}},
        ]}}},
        "title": title,
    }
