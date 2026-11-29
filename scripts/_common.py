"""Shared helpers for the org scripts (publish, build, clone, smoke test).

Credentials are never read from files in the repo. Authentication, in order of preference:

  --auth pro     the portal ArcGIS Pro is signed in to (the script never sees a password)
  --auth env     <PREFIX>_PORTAL_URL, <PREFIX>_USERNAME, <PREFIX>_PASSWORD from the environment
  --auth prompt  interactive prompt; the password goes through getpass, is never echoed or stored

Item IDs flow through content-manifest.json (git-ignored), never source code.
Run with the ArcGIS Pro Python (it ships `arcgis`):
  & 'C:\\Program Files\\ArcGIS\\Pro\\bin\\Python\\envs\\arcgispro-py3\\python.exe' scripts\\publish_content.py
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "out"
SCHEMA_PATH = DATA / "schema" / "schema.json"
ARCADE = ROOT / "arcade"
MANIFEST_PATH = ROOT / "content-manifest.json"
APP_TAG = "water-network-asset-risk-platform"
SYNTHETIC_NOTICE = "Synthetic data for demonstration. Not a real utility network."
OSM_CREDIT = "© OpenStreetMap contributors (ODbL). Synthetic network by Aneeqa Abrar."
FOLDER = "Water Network Asset Risk Platform"
GROUPS = {
    "inspectors": {"title": "Water Network Inspectors", "snippet": "Members can edit inspections and work orders in the Water Network Asset Risk Platform."},
    "supervisors": {"title": "Water Network Supervisors", "snippet": "Members can assign and close work orders in the Water Network Asset Risk Platform."},
}


def load_schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def parse_env_file(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        out[key.strip()] = value
    return out


def load_env() -> dict[str, str]:
    """Merged settings: .env.example < .env < process env. Empty values are ignored."""
    merged: dict[str, str] = {}
    for name in (".env.example", ".env"):
        p = ROOT / name
        if p.exists():
            merged.update({k: v for k, v in parse_env_file(p.read_text(encoding="utf-8")).items() if v})
    merged.update({k: v for k, v in os.environ.items() if v})
    return merged


def is_item_id(value: str | None) -> bool:
    return bool(value) and len(value) == 32 and all(c in "0123456789abcdefABCDEF" for c in value)


def connect(auth: str = "auto", portal_url: str | None = None, prefix: str = "ARCGIS"):
    """Authenticated arcgis.gis.GIS. `prefix` lets clone_to_org use SRC_ / TGT_ variables."""
    from arcgis.gis import GIS  # lazy so pure helpers stay testable without arcgis

    env = os.environ
    url = portal_url or env.get(f"{prefix}_PORTAL_URL") or load_env().get(f"{prefix}_PORTAL_URL")
    user, password = env.get(f"{prefix}_USERNAME"), env.get(f"{prefix}_PASSWORD")
    if auth == "auto":
        auth = "env" if user and password else "pro"
    if auth == "pro":
        gis = GIS("pro")
    elif auth == "env":
        if not (url and user and password):
            sys.exit(f"--auth env needs {prefix}_PORTAL_URL, {prefix}_USERNAME and {prefix}_PASSWORD")
        gis = GIS(url, user, password)
    elif auth == "prompt":
        import getpass

        url = url or input("Portal URL (https://<org>.maps.arcgis.com): ").strip()
        user = user or input(f"Username for {url}: ").strip()
        gis = GIS(url, user, getpass.getpass("Password (not stored): "))
    else:
        sys.exit(f"Unknown auth mode {auth!r}")
    me = gis.users.me
    if me is None:
        sys.exit("Not signed in. Sign in to ArcGIS Pro, or use --auth prompt.")
    print(f"Signed in to {gis.url} as {me.username}")
    if url and auth != "pro" and url.rstrip("/").lower() not in gis.url.rstrip("/").lower():
        print(f"warning: requested {url} but connected to {gis.url}")
    return gis


def add_auth_args(ap, default: str = "auto") -> None:
    ap.add_argument("--auth", choices=["auto", "pro", "env", "prompt"], default=default,
                    help="auto = env vars if set, else ArcGIS Pro sign-in")
    ap.add_argument("--portal", help="portal URL (default: ARCGIS_PORTAL_URL)")


def item_ref(item) -> dict[str, str]:
    return {"id": item.id, "title": item.title, "type": item.type, "url": item.url or ""}


def read_manifest(path: Path = MANIFEST_PATH) -> dict[str, Any]:
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def write_manifest(manifest: dict[str, Any], path: Path = MANIFEST_PATH) -> None:
    path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote {path.name} (git-ignored)")


def require_manifest(path: Path = MANIFEST_PATH) -> dict[str, Any]:
    m = read_manifest(path)
    if not m.get("items"):
        sys.exit(f"{path.name} not found or empty. Run scripts/publish_content.py first.")
    return m
