# Status

Last updated 2026-11-29.

## Done

| Area | State | Verified by |
|---|---|---|
| Repo, CI, setup | Developer Edition 1.21 downloaded from Esri by `pnpm exb:setup` (git-ignored), pnpm install, widget sync, GitHub Actions | CI green on GitHub (core job and the ExB job: download, tscheck, lint, Jest, build) |
| Data model and risk model | `docs/DATA-MODEL.md`, `data/schema/schema.json`, `docs/RISK-MODEL.md`, `config/risk-model.json` | contract test (doc vs schema), fixtures |
| Risk model in Arcade, TypeScript, Python | one config, codegen, parity fixtures; the Arcade tests execute the real `.arcade` files with the `@arcgis/core` 5.1 Arcade executor | `pnpm test`, `pytest data/tests` |
| Synthetic data | 4,415 pipes, 800 valves, 400 hydrants, 24 facilities, 4 zones, 797 breaks, 1,721 inspections, 612 work orders; deterministic | `pytest data/tests` (hash, schema, references) |
| Published to `grel.maps.arcgis.com` (2026-11-29) | 2 private groups; editable hosted layer (5 layers, 3 tables, 7 relationship classes, 9,173 rows) shared with the groups only; public query-only view; public and editor web maps; registered Application item | `smoke_test_org.py`: **67 passed, 0 failed** (sharing, anonymous access, view fields, capabilities, relationships, row counts, web map) |
| Widgets | Risk Matrix, Work Orders, Network Live, Risk KPIs; en and ar; settings panels for the three main widgets | ExB `tscheck`, ExB ESLint, Jest with `jimu-for-test` (12 tests), production build |
| Shared logic | risk, matrix bucketing and filter SQL, telemetry, work-order validation, data-access selection, Survey123 links, KPIs, REST adapter, config validation | 212 Vitest tests |
| Experience | three pages, header, About window, native and custom widgets, small-screen layouts; generated, placeholders only | `pytest scripts/tests` (layout and binding integrity) |
| Packaging | `pnpm package:download` runs Esri's `zipApp()`; `deploy/site` is built with the real web map, portal URL and client ID, all four custom widgets compiled | package check (index, config, widget bundles) |
| Portability | `build_experience.py`, `clone_to_org.py`, `smoke_test_org.py`, hard-coded-ID check in CI | unit tests for the pure parts |
| Docs | README, all files in `docs/`, DATA-SOURCES, LICENSE | |

## Still manual for you

1. **Create and deploy the Vercel project** from `deploy/site` (already built with this org's IDs; settings in [docs/DEPLOY.md](docs/DEPLOY.md), step 4).
2. **Add the Vercel domain** as a redirect URI:
   ```powershell
   & 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\build_experience.py --app-url https://<your-domain>
   ```
   (or add `<URL>` and `<URL>/` in the Application item > Settings > Registered app). The client ID does not change, so no repackage is needed.
3. **Smoke test the deployed site:** `scripts\smoke_test_org.py --app-url https://<your-domain>`.
4. **Open the app in a browser once** and check each page. Nothing in this project has been rendered in a browser (see "Not verified").
5. **Arabic review** by a native speaker: files listed in [docs/I18N.md](docs/I18N.md).
6. **Optional:** add App 3's Survey123 form ID (`SURVEY123_FORM_ITEM_ID`), invite people to the two groups, build the Dashboard from [docs/DASHBOARD.md](docs/DASHBOARD.md), add media to the README.

## Not verified (no browser, no org access in this session)

- The experience has never been opened in the builder or a browser. The config follows the 1.21 schema and Esri's templates and is integrity-tested, but layout pixel positions, the About button's dialog link, the language switcher and the Table's map mode need a visual check. If the builder reports a config problem, open the app in the builder, fix it there, and copy the change into `experience/template_builder.py`.
- `publish_content.py`, `build_experience.py` and `smoke_test_org.py` have run against the org. Fixes found on that first run are committed (see "Publishing log").
- `clone_to_org.py`: which items clone cleanly is untested (one org only).
- Enterprise 12.x builds of the widgets (expectations are in DEPLOY.md).

## Decisions made

- **Al Malqa, Riyadh** as the district: it contains App 1's study origin.
- **Public view hides only people and notes fields** (`inspector`, `notes`, `assigned_to`). The map's Arcade renderer needs the risk input fields, and relationships need `asset_guid`, so those stay visible.
- **All pages use the public web map**, so visitors are never prompted to sign in; editors sign in from the header and the Work Orders widget switches to live mode.
- **No native Edit widget**: it would need the private map (forcing sign-in) and cannot fall back to demo mode. Editing goes through the Work Orders widget. An editors' web map is published for Map Viewer or Field Maps.
- **No native Search or Filter widget**: the Map widget's search tool searches assets by ID with the place finder disabled (no geocoding credits), and the Risk Matrix plus Table cover filtering. Native widgets used: Map (layer list, search, scale bar), Legend, Table, Text, Menu, Button, Login, Language switcher.
- **Org item is an "Application"** (OAuth registration plus the config as item data), not a hosted Web Experience, which ArcGIS Online could not run with custom widgets.
- **Dashboard**: scripted Dashboards JSON judged too brittle; KPIs built as a widget on the Supervisor page plus Arcade data expressions and manual steps ([docs/DASHBOARD.md](docs/DASHBOARD.md)).
- **Risk KPIs** is a fourth custom widget (no settings panel; configured by the template).
- **Stored scores plus live Arcade**: widgets query stored snapshot fields; the map recalculates. `publish_content.py --recompute-risk` refreshes the snapshot after config changes.
- **Synthetic history tuned for a realistic spread**: most pipes Low, a tail of High and Critical. Simulated pressure alerts visibly move a zone's pipes up.
- **Arcade has no imports**, so shared functions live in `arcade/lib/risk-functions.arcade` and codegen copies them into each expression between markers.
- **Developer Edition 1.21 with Node 25**: Esri recommends Node 24 (minimum 22). Builds, type-check and tests pass on Node 25 locally and Node 24 in CI.
- **pnpm 11.9.0** installed globally, as Esri requires for 1.21; `pytest` installed for the user's Python 3.14.
- **Esri's open-source `arcgis-exb-widget-dev` skill** (from `esri/arcgis-experience-builder-sdk-resources`) was read and followed: function components, `sys` theme tokens, widget-prefixed translation keys, manifest `translatedLocales`, `jimu-for-test`, `npm run tscheck` as the finishing check.
- **WAB migration guide dates** come from Esri's pages as indexed by search; those sites refused automated reading. Please confirm the dates by opening the links in the guide before quoting them.

## Publishing log (2026-11-29)

First real run against `grel.maps.arcgis.com` with ArcGIS Pro sign-in (arcgis 2.4.2). Problems found and fixed:

- `create_service` in 2.4 takes `wkid`/`create_params`, not `spatial_reference`; `create_params` must repeat the service name.
- ArcGIS Online rejects relationships in the same `addToDefinition` call as the layers they reference: layers are now added first, relationships second (resumable).
- **Data model change (schema 1.1.0):** ArcGIS Online enforces each relationship class as a foreign key, so one `asset_guid` key cannot serve three origin layers. Inspections and WorkOrders now carry `pipe_guid`, `valve_guid` and `hydrant_guid`. App 3 must use the same fields ([docs/DATA-MODEL.md](docs/DATA-MODEL.md)).
- Generator bug: valves and hydrants had infinite facility distances (single-point geometry). Fixed, with a regression test; valves and hydrants now include a few Critical assets.
- Every generated record now has a deterministic GlobalID (required by `applyEdits` with `useGlobalIds`).
- Read-only reference layers inherited the service's editing capability; they are now set to query only.
- The first, partially loaded editable layer from the failed run was permanently deleted by the script and recreated. It held only synthetic data created minutes earlier.
- Smoke test: anonymous refusals (HTTP 403) count as "hidden", and sharing uses `Item.sharing`.

Credits: feature storage only. The org had 81.9 credits before publishing.

## Accessibility pass

- Every control is a native button, input or select with a visible or `aria-label` label; forms use `aria-invalid` and `aria-describedby` for errors and an alert summary.
- The risk matrix is a `role="grid"` with a roving tab stop and arrow-key navigation (mirrored in RTL); tabs in Work Orders use `role="tablist"` with arrow keys.
- Live regions announce saves, band totals and alerts politely; Network Live can be paused (WCAG 2.2.2) and stops while the tab is hidden.
- Focus is visible (`:focus-visible` outlines); hover scaling only runs with `prefers-reduced-motion: no-preference`.
- Matrix cell text colour is chosen per band colour for contrast; status is never shown by colour alone (labels and counts accompany every colour).
- Not yet done: a screen-reader and contrast audit in a real browser (needs step 7 above).
