# Plan

App 2 of the ESRI portfolio: a water network asset risk platform built on ArcGIS Experience Builder Developer Edition 1.21 with custom widgets. One line per milestone; each ends with lint, type-check, test, build, commit and push. Status in [STATUS.md](STATUS.md).

1. [x] **Setup**: repo layout, `.gitignore`, Developer Edition 1.21 install (git-ignored), `scripts/setup-dev-edition`, `scripts/sync-extensions`, CI, config approach, hard-coded-ID check.
2. [x] **Contracts**: `docs/DATA-MODEL.md` and `docs/RISK-MODEL.md`, then `data/generate_data.py` (seeded synthetic network on OSM roads in Al Malqa, Riyadh).
3. [x] **Content**: `scripts/publish_content.py` (layers, tables, relationships, views, groups, web map, Arcade popups and renderers) writing a git-ignored `content-manifest.json`. Publishing itself deferred until you sign in.
4. [x] **Experience**: sanitised experience template with Public, Inspector and Supervisor pages and native widgets.
5. [x] **Custom widgets**: Risk Matrix, Work Orders, Network Live (simulated telemetry), on a shared logic package.
6. [x] **Roles, demo mode, dashboard, i18n**: session-only demo service, Supervisor board, KPIs widget and dashboard expressions, `en`/`ar` bundles with RTL.
7. [x] **Portability and deploy**: `build_experience.py`, `clone_to_org.py`, `smoke_test_org.py`, download packaging, `vercel.json`, `docs/DEPLOY.md`.
8. [x] **Finish**: accessibility pass, all docs, WAB migration guide, `STATUS.md`.
