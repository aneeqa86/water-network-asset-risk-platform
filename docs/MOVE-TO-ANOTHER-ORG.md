# Move to another ArcGIS Online org

Goal: about an hour, no code changes. No org URL, item ID, service URL or client ID lives in source code (CI enforces this with `pnpm check:ids`); everything comes from `content-manifest.json`.

Use the ArcGIS Pro Python for the `.py` scripts:

```powershell
$py = 'C:\Program Files\ArcGIS\Pro\bin\Python\envs\arcgispro-py3\python.exe'
```

## Checklist

1. **Keep the old manifest.** Rename `content-manifest.json` to `content-manifest.<old-org>.json` (git-ignored) so the scripts start clean for the new org.
2. **Sign in to the new org.** Either sign ArcGIS Pro in to the new org, or set `ARCGIS_PORTAL_URL`, `ARCGIS_USERNAME` and run with `--auth prompt` (the password is asked for and never stored).
3. **Generate the data** (no network, about 2 s): `python data/generate_data.py`
4. **Publish content:** `& $py scripts\publish_content.py`
   Creates the groups, editable layer, public view, two web maps, sharing, and a new `content-manifest.json`. Storage only, about 10 MB.
5. **Register the app and build the experience:** `& $py scripts\build_experience.py --app-url https://<new-domain>`
   New Application item, new client ID, redirect URIs for `https://localhost:3001` and the new domain.
6. **Rebuild the download:** `pnpm package:download`
7. **Redeploy** `deploy/site` to the (new or existing) Vercel project. If the domain changed, add it as a redirect URI (step 5 does this if you passed `--app-url`).
8. **Smoke test:** `& $py scripts\smoke_test_org.py --app-url https://<new-domain>` must report 0 failures.
9. **Optional:** set `SURVEY123_FORM_ITEM_ID` for the new org's Survey123 form and repeat steps 5 to 7. Recreate the dashboard with `scripts\render_dashboard_expressions.py` and [DASHBOARD.md](DASHBOARD.md).

## Alternative: clone_items

`scripts/clone_to_org.py` tries `gis.content.clone_items()` for the editable layer, view, both maps and the app item, recreates the groups and writes `content-manifest.<target-host>.json` plus a per-item report.

- Run with `SRC_*` and `TGT_*` variables (or Pro sign-in for the source).
- **Status: not yet run.** This project has one org, so what clones cleanly has not been tested. Record the report here after the first run.
- App registrations never carry over: the client ID must be re-registered (step 5 above).
- If anything fails, use the checklist above. It is the supported path and is covered by tests.

## What moves and what does not

| Moves with the repo | Recreated per org |
|---|---|
| Schema, generator, risk config, Arcade, widgets, experience template, docs | Item IDs, group IDs, service URLs, client ID, redirect URIs (all in the manifest) |
| | Group membership (invite people again) |
| | The Survey123 form (App 3) and its item ID |
| | The ArcGIS Dashboard (rebuilt from the expressions in `arcade/dashboard`) |
