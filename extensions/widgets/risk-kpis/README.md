# Risk KPIs widget

The companion-dashboard KPIs inside the experience (Supervisor page), computed with server-side statistics queries through the data sources:

| KPI | Query (shared code `kpis.ts`) |
|---|---|
| Assets by risk band | count grouped by `risk_band`, per asset layer |
| Overdue inspections | in service and `last_inspected_on` older than the interval in `config/risk-model.json` (pipes 5 y, valves 2 y, hydrants 1 y) or never inspected |
| Work-order backlog | open statuses (`OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`), and how many are past `due_on` |
| High-risk pipe length | sum of `length_m` where `risk_band` is High or Critical, in km |

The same four KPIs exist as Arcade data expressions for ArcGIS Dashboards in `arcade/dashboard/` (see `docs/DASHBOARD.md`). Values use the stored risk snapshot, so they do not include simulated telemetry bumps.

No settings panel: the widget is configured by the experience template (`experience/template_builder.py`).
