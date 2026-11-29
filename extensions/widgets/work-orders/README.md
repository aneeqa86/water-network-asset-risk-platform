# Work Orders widget

Two modes:

- **Selected asset** (Inspector page). Select a pipe, valve or hydrant on the map. The widget lists its inspections and work orders and lets you create either, with validation. **Open inspection form** deep-links to a Survey123 form pre-filled with `asset_id`, `asset_type` and `asset_guid` when a form ID is configured; otherwise it opens the in-app inspection form.
- **Assignment board** (Supervisor page). Open work grouped by status, assign crews and change status inline, and an overdue list sorted by days overdue.

## Two data services, one interface

`WaterDataService` in `shared-code/lib/water/data-access.ts` has two implementations:

| Service | When | Writes to |
|---|---|---|
| `LiveDataService` | Signed in, the editable item is shared with the user, the user has an edit privilege, is in one of the configured editor groups, and the layer allows editing (`selectServiceMode()`). | The editable hosted layer, through `applyEdits` with the user's own token. |
| `DemoDataService` | Everyone else, including anonymous visitors. | Nothing. It is constructed only with read-only adapters over the public view, and keeps changes in memory for the browser tab. A banner says "Demo mode: changes are not saved". |

The real protection is on the server: the editable layer is shared only with the two groups, and the public view is query-only. The client-side choice is a convenience, not the security boundary. See [docs/ROLES.md](../../../docs/ROLES.md).

## Settings

Mode; data sources (asset layers and the Inspections and WorkOrders tables, with roles guessed from their IDs); editable item ID and layer IDs (set by `scripts/build_experience.py` from the content manifest); editor group IDs; optional Survey123 form ID, question names and open mode; allowed work-order types and priorities; crews; field mapping; force demo mode.

## Survey123 link

Built by `buildSurvey123Url()` using the syntax in Esri's "Launch the web app" documentation: `https://survey123.arcgis.com/share/<itemID>?field:<question>=<value>`, values percent-encoded, `portalUrl` added for non-ArcGIS Online portals, `open=native|menu` when chosen. See [docs/SURVEY123-INTEGRATION.md](../../../docs/SURVEY123-INTEGRATION.md).
