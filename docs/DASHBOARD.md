# Companion dashboard

## Decision

The brief asked for an ArcGIS Dashboard built from a JSON template by script, or, if that proved too brittle, the same KPIs as an Experience Builder page plus documented Dashboard steps. **I judged the scripted Dashboard definition too brittle and did not build it**: the Dashboards item JSON is not a documented, versioned public schema, and without opening a browser there is no way to check that a hand-written definition renders. Instead:

1. The four KPIs are on the **Supervisor page** as the Risk KPIs widget (`extensions/widgets/risk-kpis`), using statistics queries through the data sources.
2. The same four KPIs are written as **Arcade data expressions** in `arcade/dashboard/`. They compile under the real Arcade parser in the tests. Building the Dashboard from them takes about 15 minutes in the browser (steps below).

## KPIs

| KPI | Expression | Element |
|---|---|---|
| Assets by risk band | `assets-by-band.arcade` | Serial chart (category `band`, value `assets`, sort by `order`) or a table |
| Overdue inspections | `overdue-inspections.arcade` | Indicator (sum of `overdue`) plus a table by `asset_type` |
| Work-order backlog | `workorder-backlog.arcade` | Indicator (sum of `open`, reference sum of `overdue`) and a bar chart by `status` |
| High-risk length of pipe | `high-risk-pipe-length.arcade` | Indicator (sum of `length_km`) and a bar chart by `pressure_zone` |

Inspection intervals and band names come from `config/risk-model.json` through the `<config>` block that `pnpm codegen` writes.

## Build it (about 15 minutes)

1. `& $py scripts\render_dashboard_expressions.py` writes the four expressions with your portal URL and public view ID into `experience/out/dashboard/`.
2. ArcGIS Online > **Create app > Dashboards** > title "Water Network Risk KPIs" > Create.
3. For each KPI: **Add element** > Indicator / Serial chart / Table > **Select a layer** > **New data expression** > paste the file contents > **Run** > **Done**, then set the fields from the table above.
4. Add a **Header** with "Synthetic data for demonstration" and a **Rich text** element with the OSM attribution.
5. Share the dashboard with **Everyone** (it reads only the public view).
6. Optional: put the dashboard's item ID in the README and link it from the About window.

Data expressions run in the viewer's browser against the public view: they use no credits.
