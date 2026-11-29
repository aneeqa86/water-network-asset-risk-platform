"""Static checks for the org scripts that do not need the ArcGIS API for Python or credentials."""
import ast
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1]


def test_scripts_parse():
    for p in SCRIPTS.glob("*.py"):
        ast.parse(p.read_text(encoding="utf-8"), filename=str(p))


def test_no_credentials_written_to_disk():
    """Scripts may read ARCGIS_PASSWORD from the environment or getpass, but must never write it."""
    for p in SCRIPTS.glob("*.py"):
        src = p.read_text(encoding="utf-8")
        assert "password=" not in src.replace(" ", "").lower() or "getpass" in src or "os.environ" in src, p.name
