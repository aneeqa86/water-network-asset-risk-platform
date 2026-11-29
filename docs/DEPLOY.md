# Deploy

## Why not ArcGIS Online hosting

Esri's [Widget and theme deployment](https://developers.arcgis.com/experience-builder/guide/widget-theme-deployment/) guide (read 2026-11-29) lists two places custom widgets can run: the **Developer Edition**, where you download the experience and deploy it to a web server, and **ArcGIS Enterprise**, where custom widgets are hosted and registered ("The supported versions of ArcGIS Enterprise for this pattern are 11.0 and above"). It states that deployment of custom widgets and themes to ArcGIS Online is not yet supported.

So this project uses **path (a): a downloaded experience hosted as a static site on Vercel**, with data and sign-in from ArcGIS Online. Path (b), Enterprise, is described at the end.

## Prerequisites

- Node 22 or later (Esri recommends 24 for Experience Builder 1.21), pnpm 11 (`npm i -g pnpm@11.9.0`).
- ArcGIS Pro's Python (it ships the ArcGIS API for Python) for the org scripts.
- Content published (`python scripts/publish_content.py`), which writes `content-manifest.json`.

## Path (a): static site on Vercel

### 1. Set up the Developer Edition (once per machine)

```powershell
pnpm install
```

```powershell
pnpm exb:setup
```

This downloads Experience Builder 1.21 from Esri into `experience-builder/` (git-ignored), runs `pnpm ci` in `server` and `client`, and copies the widgets into `client/your-extensions`. pnpm's package store is kept inside the project at `.pnpm-store/` (git-ignored): `storeDir` in `pnpm-workspace.yaml` for the repo, and `pnpm_config_store_dir` set by the setup script for the Developer Edition installs. Nothing is written to the drive root.

### 2. Register the app and build the experience

```powershell
& 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\build_experience.py
```

This fills the template from the manifest, creates the **Application** item "Water Network Asset Risk Platform" in the org, registers it for OAuth with redirect URIs `https://localhost:3001` and `https://localhost:3001/`, stores the client ID in the manifest, and installs the app locally as `experience-builder/server/public/apps/water-risk`.

If the API cannot register the app in your org, do it by hand and pass the ID:

1. Content > New item > **Application** > Other application > Title "Water Network Asset Risk Platform", URL `https://localhost:3001`.
2. Open the item > **Settings** > **Application** > **Register** > App type **Browser** > add redirect URIs `https://localhost:3001` and `https://localhost:3001/` > Register.
3. Copy the **Client ID**, then run `scripts\build_experience.py --client-id <client ID>`.

### 3. Package the download

```powershell
pnpm package:download
```

The script calls Esri's `zipApp()` with `NODE_ENV=production` (custom widgets compiled), extracts the result to `deploy/site/`, adds `vercel.json`, and checks that every custom widget bundle is present. `deploy/` is git-ignored because it contains the Experience Builder runtime.

### 4. Create the Vercel project (you)

From `deploy/site`:

| Setting | Value |
|---|---|
| Framework preset | Other |
| Build command | none (empty) |
| Output directory | `.` (the folder you deploy) |
| Install command | none |
| Environment variables | none (the client ID and portal URL are in the packaged `config.json`; they are not secrets) |

With the Vercel CLI, run `vercel deploy --prod` inside `deploy/site`, or upload the folder in the Vercel dashboard.

Do not import the GitHub repo as the deploy source: `deploy/` (the Experience Builder runtime) is not in git, so the repo itself is not a deployable site. If the Vercel project is connected to the repo anyway, the repo-root `vercel.json` sets `git.deploymentEnabled: false`, so pushes never replace the production site.

### 5. Add the Vercel domain to the app (you)

1. Note your production URL, for example `https://water-network-asset-risk-platform.vercel.app`.
2. Either rerun `scripts\build_experience.py --app-url <that URL>` (adds the redirect URIs and updates the item URL), or in the Application item > Settings > Registered app > Redirect URIs add `<URL>` and `<URL>/`.
3. Rebuild and redeploy only if you changed the client ID (`pnpm package:download`, then deploy `deploy/site` again).

### 6. Verify

```powershell
& 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe' scripts\smoke_test_org.py --app-url https://<your-domain>
```

### What `vercel.json` sets

Security headers (`nosniff`, referrer policy, `SAMEORIGIN` framing, a permissions policy allowing only geolocation on this origin), long-term caching for `/cdn/*` (each download gets a new `cdn/<n>` folder, so the cache is safe), and `no-cache` for `index.html` and the service worker. No rewrites are needed: downloaded apps use query-string URLs.

## Path (b): custom widgets in ArcGIS Enterprise

Use this if an employer runs ArcGIS Enterprise 11.0 or later and wants the widgets inside the portal's own Experience Builder.

1. **Match versions.** Build the widgets with the Developer Edition version that matches the portal's Maps SDK. From Esri's release-versions table: Enterprise 11.5 = Developer Edition 1.17, 12.0 = 1.18, 12.1 = 1.20. Set `config/exb.json` to that version, run `pnpm exb:setup -- --force`, then `pnpm exb:tscheck` and `pnpm exb:build`.
2. **Host the built widgets** (`experience-builder/client/dist/widgets/<name>/` plus `widgets/shared-code/`) on a web server reachable by portal users over HTTPS, with CORS allowing the portal origin.
3. **Register each widget** in the portal: Content > New item > Experience Builder widget > the URL of the widget's `manifest.json`. Share the items with the people who build experiences.
4. Build the experience in the portal's Experience Builder from the same layout (use `experience/template/config.json` as the reference) or import it from the Developer Edition.

### What would need changes for Enterprise 12.x

| Widget | 12.0 (Dev Edition 1.18, Maps SDK 4.x) | 12.1 (1.20, Maps SDK 5.0) |
|---|---|---|
| Risk Matrix | Uses only `jimu-core` data source APIs (`query` with statistics, `updateQueryParams`). Should build unchanged; re-run tscheck. | Same. |
| Work Orders | Data sources plus REST calls with the session token. Should build unchanged. | Same. |
| Network Live | Uses `jimuMapView.view.map.allLayers` and `renderer.clone()`. 1.21 moved `JimuMapView` to `<arcgis-map>` components but keeps `.view`; on 1.18 and 1.20 `.view` is the primary API, so it should work, but verify the renderer rewrite on the target portal. | Same check. |
| Risk KPIs | Data source statistics only. | Same. |
| All | The translation `.js` files and `manifest.json` `exbVersion` must be set to the target version. Shared code under `widgets/shared-code` must be hosted with the widgets. | |

These are expectations from the APIs used, not tested on an Enterprise portal (this project has none).

## Rebuilding after changes

| Change | Run |
|---|---|
| Widget code | `pnpm package:download`, redeploy |
| Risk config | `pnpm codegen`, `pnpm test`, `publish_content.py --recompute-risk`, then republish the web maps (`publish_content.py`) and repackage |
| Layout | edit `experience/template_builder.py`, `python experience/template_builder.py`, `build_experience.py`, repackage |
| New org | [MOVE-TO-ANOTHER-ORG.md](MOVE-TO-ANOTHER-ORG.md) |
