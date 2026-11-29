# Architecture

```mermaid
flowchart LR
  subgraph Repo["GitHub repo (everything needed to rebuild)"]
    CFG["config/risk-model.json"] -->|pnpm codegen| ARC["arcade/*.arcade"]
    CFG -->|pnpm codegen| TS["shared-code/lib/water (TypeScript)"]
    CFG --> PY["data/water_risk.py"]
    OSM["data/osm (ODbL snapshot)"] --> GEN["data/generate_data.py (seeded)"]
    PY --> GEN
    SCH["data/schema/schema.json"] --> PUB["scripts/publish_content.py"]
    TPL["experience/template (placeholders only)"] --> BLD["scripts/build_experience.py"]
    W["extensions/widgets: risk-matrix, work-orders, network-live, risk-kpis"]
  end
  subgraph Org["ArcGIS Online org"]
    EDIT[("Hosted feature layer (editable) - groups only")]
    VIEW[("Hosted view (query only) - public")]
    MAP["Web map (public) - Arcade renderers and popups"]
    EMAP["Web map (editors)"]
    APP["Application item - OAuth client ID"]
    G["Groups: Inspectors, Supervisors"]
  end
  GEN --> PUB --> EDIT --> VIEW --> MAP
  ARC --> MAP
  PUB --> G
  BLD --> APP
  subgraph Local["Developer Edition 1.21 (git-ignored)"]
    EXB["client + server"]
  end
  W -->|scripts/sync-extensions| EXB
  BLD -->|installs app| EXB
  EXB -->|pnpm package:download| SITE["deploy/site (static)"]
  SITE --> VERCEL["Vercel"]
  VERCEL -->|anonymous: read view| VIEW
  VERCEL -->|signed-in editors: applyEdits| EDIT
```

## Components

| Part | Where | Notes |
|---|---|---|
| Risk model | `config/risk-model.json` | One editable config. Codegen copies it into Arcade and TypeScript; Python reads it. Parity tests run the same fixtures through all three, and the Arcade tests execute the real `.arcade` files with the `@arcgis/core` Arcade executor in Node. |
| Synthetic data | `data/generate_data.py` | Standard library only. Seeded, deterministic (output hash is tested). Pipes follow OSM roads in Al Malqa. GlobalIDs are deterministic UUIDv5 values so children reference parents before publishing (`applyEdits` with `useGlobalIds`). |
| Content | `scripts/publish_content.py` | Builds the service definition from `data/schema/schema.json`: 5 layers, 3 tables, 7 GlobalID relationship classes, coded-value domains, indexes. Public view hides people and notes fields. Two web maps with Arcade renderers and popups. Writes `content-manifest.json`. |
| Experience | `experience/template_builder.py` -> `experience/template/config.json` | Three pages, header, About window. Generated from code so it is reviewable and testable. Only `{{PLACEHOLDERS}}`. |
| Custom widgets | `extensions/widgets/*` | React function components on jimu APIs and data sources. Shared, framework-free logic in `shared-code/lib/water` is built once as its own chunk (27.5 KiB) and imported as `widgets/shared-code/water`. |
| Packaging | `scripts/package-download.mjs` | Calls Esri's `zipApp()` from the Developer Edition server with `NODE_ENV=production`, the same code path as the builder's Download button. |

## Widget communication

- **Risk Matrix -> map, table, list.** The matrix calls `updateQueryParams({ where }, widgetId)` on each connected data source. Every widget that uses the same data source (the map layer, the table tab) filters together. No widget touches map layers directly for filtering.
- **Network Live -> Risk Matrix.** Network Live dispatches `widgetStatePropChange('water-network-live', 'waterLiveZoneBumps', state)`. The matrix reads it with a Redux selector and adds the bump to stored likelihood for pipes in alerting zones. Its where clauses map adjusted cells back to stored values (`cellsWhere()`), so filtering stays exact.
- **Network Live -> map.** The pipe renderer's Arcade has a `// <zone-bumps>` block. Network Live clones the renderer and rewrites that block (`rewriteZoneBumps()`), so the map recolours with the same rule. This is the one place a widget changes a layer, and only its renderer.
- **Map selection -> Work Orders.** The map's selection syncs to the layer data sources; Work Orders listens to `selectedIds` and loads that asset's records.

## Simulated telemetry

`telemetry.ts` is a pure, random-access generator: `pressureAt(zone, tick)` depends only on `(seed, zone, tick)` (integer hashing, no state). Ticks count from a fixed epoch, so all viewers see the same values. Each zone has a daily demand curve, noise, and seeded anomaly blocks (drops 70%, surges 30%). An alert needs `sustainTicks` consecutive readings outside the thresholds. Nothing is measured; everything is labelled "Simulated telemetry".

## Data access and roles

`WaterDataService` has a live and a demo implementation (see [ROLES.md](ROLES.md)). The live one talks REST (`query`, `applyEdits`) through a small framework-free adapter with the user's token from the Experience Builder session. The demo one is built only with read-only adapters, so it cannot write.

## Why these choices

- **Developer Edition, downloaded and hosted.** ArcGIS Online cannot host custom widgets; Enterprise 11.0+ can, but this portfolio targets ArcGIS Online. See [DEPLOY.md](DEPLOY.md).
- **Web components era.** All map work goes through `JimuMapView` and data sources; no legacy 3.x or `esri/widgets/*` UI is used, so nothing depends on the legacy widget classes Esri is phasing out.
- **Stored score snapshot + live Arcade.** Statistics queries on stored fields keep the matrix and KPIs fast. The map and popups recalculate in Arcade, so the visible model always matches the config.
- **Template from code.** A hand-edited 40 KB `config.json` is hard to review. Generating it makes layout, data bindings and placeholders testable (`scripts/tests/test_experience.py`).
