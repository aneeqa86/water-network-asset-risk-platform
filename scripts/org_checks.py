"""Pure checks used by smoke_test_org.py. They take plain dicts (item JSON, layer JSON), not arcgis objects,
so they are unit-tested without a portal (scripts/tests/test_org_checks.py)."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

PRIVATE_FIELDS = {"Inspections": {"inspector", "notes"}, "WorkOrders": {"assigned_to"}}


@dataclass
class Report:
    results: list[tuple[str, bool, str]] = field(default_factory=list)

    def check(self, name: str, ok: bool, detail: str = "") -> bool:
        self.results.append((name, bool(ok), detail))
        return bool(ok)

    @property
    def failed(self) -> list[tuple[str, bool, str]]:
        return [r for r in self.results if not r[1]]

    def render(self) -> str:
        lines = [f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  ({detail})" if detail else "") for name, ok, detail in self.results]
        lines.append(f"\n{len(self.results) - len(self.failed)} passed, {len(self.failed)} failed")
        return "\n".join(lines)


def sharing_level(item_json: dict) -> str:
    """'public', 'org' or 'private' from an item's `access` property."""
    return {"public": "public", "org": "org", "shared": "private", "private": "private"}.get(item_json.get("access", "private"), "private")


def check_view_fields(report: Report, layer_name: str, fields: list[dict], schema_fields: list[list]) -> None:
    names = {f["name"] for f in fields}
    hidden = PRIVATE_FIELDS.get(layer_name, set())
    leaked = sorted(hidden & names)
    report.check(f"view {layer_name}: people/notes fields hidden", not leaked, ", ".join(leaked) if leaked else "")
    expected_public = {f[0] for f in schema_fields if f[3]}
    missing = sorted(expected_public - names)
    report.check(f"view {layer_name}: public fields present", not missing, ", ".join(missing[:5]) if missing else "")


def check_capabilities(report: Report, label: str, capabilities: str, editable: bool) -> None:
    caps = {c.strip().lower() for c in (capabilities or "").split(",") if c.strip()}
    if editable:
        report.check(f"{label}: editing enabled", bool(caps & {"editing", "create"}), capabilities)
    else:
        report.check(f"{label}: query only", caps <= {"query"} and "query" in caps, capabilities)


def check_webmap(report: Report, webmap: dict, view_url: str) -> None:
    layers = webmap.get("operationalLayers", [])
    tables = webmap.get("tables", [])
    report.check("public map: 5 operational layers", len(layers) == 5, str(len(layers)))
    report.check("public map: tables Inspections, WorkOrders, BreakHistory", {t.get("title") for t in tables} >= {"Inspections", "WorkOrders", "BreakHistory"})
    base = view_url.rstrip("/").lower()
    wrong = [l.get("title") for l in layers + tables if not str(l.get("url", "")).lower().startswith(base)]
    report.check("public map: every layer points at the public view", not wrong, ", ".join(map(str, wrong)))
    pipes = next((l for l in layers if l.get("title") == "Pipes"), {})
    expr = pipes.get("layerDefinition", {}).get("drawingInfo", {}).get("renderer", {}).get("valueExpression", "")
    report.check("public map: Pipes uses the Arcade risk renderer", "pipeLikelihood(" in expr)


CDN_RE = re.compile(r'<base href="\./(cdn/\d+)/"')


def cdn_path_from_index(html: str) -> str | None:
    m = CDN_RE.search(html)
    return m.group(1) if m else None


def check_deployed_config(report: Report, config: dict, manifest: dict) -> None:
    ds = (config.get("dataSources") or {}).get("dataSource_1", {})
    report.check("deployed app: web map is the manifest's public map", ds.get("itemId") == manifest.get("items", {}).get("publicWebMap", {}).get("id"))
    report.check("deployed app: portal URL matches", (config.get("attributes", {}).get("portalUrl") or "").rstrip("/") == (manifest.get("portalUrl") or "").rstrip("/"))
    report.check("deployed app: client ID set", bool(config.get("attributes", {}).get("clientId")))
    uris = {w.get("uri") for w in (config.get("widgets") or {}).values()}
    report.check("deployed app: custom widgets present", {"widgets/risk-matrix/", "widgets/work-orders/", "widgets/network-live/"} <= uris)
