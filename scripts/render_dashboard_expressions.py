"""Fill the dashboard Arcade data expressions (arcade/dashboard/*.arcade) for a target org.

Writes experience/out/dashboard/<name>.arcade (git-ignored) with the portal URL and public view item ID from
content-manifest.json, ready to paste into ArcGIS Dashboards (Add element > Data expression).
See docs/DASHBOARD.md for the exact build steps. No portal calls; no credits.

  python scripts/render_dashboard_expressions.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import ARCADE, ROOT, is_item_id, read_manifest  # noqa: E402

OUT = ROOT / "experience" / "out" / "dashboard"


def render(src: str, portal_url: str, view_id: str) -> str:
    return src.replace("{{PORTAL_URL}}", portal_url.rstrip("/")).replace("{{PUBLIC_VIEW_ITEM_ID}}", view_id)


def main() -> None:
    m = read_manifest()
    portal = m.get("portalUrl", "")
    view = m.get("items", {}).get("publicView", {}).get("id", "")
    if not portal or not is_item_id(view):
        sys.exit("content-manifest.json has no portalUrl / publicView. Run scripts/publish_content.py first.")
    OUT.mkdir(parents=True, exist_ok=True)
    for f in sorted((ARCADE / "dashboard").glob("*.arcade")):
        (OUT / f.name).write_text(render(f.read_text(encoding="utf-8"), portal, view), encoding="utf-8")
        print(f"wrote {OUT / f.name}")


if __name__ == "__main__":
    main()
