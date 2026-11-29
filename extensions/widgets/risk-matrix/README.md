# Risk Matrix widget

A 5 x 5 likelihood-by-consequence matrix with counts per cell, coloured by risk band.

- **Filtering through the data source.** Clicking cells builds a `where` clause on the stored score fields and calls `updateQueryParams()` on each connected data source, so the map, table and list that use the same data source filter together. The widget never touches map layers. Several cells can be selected; an active-filter chip shows them and clears them.
- **Toggle** between all assets and each configured layer (pipes, valves, hydrants).
- **Totals by band** under the grid.
- **Simulated telemetry.** When Network Live reports an alerting zone, pipes in that zone move up by the configured likelihood bump. The where clause maps the adjusted cell back to the stored values (`cellsWhere()` in shared code), so filtering stays correct.
- **Counts** come from one group-by statistics query per data source, respecting filters set by other widgets but not its own.

## Settings

| Setting | Notes |
|---|---|
| Data sources | One feature layer per asset type. Multiple allowed. |
| Field mapping | Likelihood, consequence (integers 1 to 5) and optional pressure zone field per layer. The standard schema is detected automatically. |
| Band thresholds | Lowest risk score for Moderate, High and Critical. Validated: whole numbers 2 to 25, increasing. |
| Colours and labels | Per band. Text colour on each cell is chosen for contrast automatically. |
| Apply simulated telemetry | On by default. |
| Default view | All assets or one layer. |

It works with any dataset that has 1 to 5 likelihood and consequence fields; nothing is hard-coded.

## Accessibility

The grid is a `role="grid"` with a roving tab stop: arrow keys move between cells, Home and End jump along a row (mirrored in right-to-left layouts), Enter or Space toggles a cell. Each cell has a full label ("Likelihood 4, consequence 3, High risk, 12 assets"). Hover scaling is disabled for users who prefer reduced motion.
