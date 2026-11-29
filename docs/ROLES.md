# Roles and access

## The real boundary is on the server

| Content | Shared with | Capabilities | Who can do what |
|---|---|---|---|
| `Water Network Assets (editable)` hosted feature layer | Groups **Water Network Inspectors** and **Water Network Supervisors** only | Create, Delete, Query, Update, Editing | Group members with an edit privilege can add inspections and work orders and update work orders. |
| `Water Network Assets (public view)` hosted view | Everyone | Query only | Anyone can read. Fields `Inspections.inspector`, `Inspections.notes` and `WorkOrders.assigned_to` are hidden. |
| `Water Network Risk (public)` web map | Everyone | | Used by every page of the experience. |
| `Water Network Risk (editors)` web map | The two groups | | For editing in Map Viewer or Field Maps. |
| Application item (OAuth registration) | Everyone | | Lets visitors open the app and editors sign in. |

`publish_content.py` sets all of this; `smoke_test_org.py` verifies it, including that an anonymous session cannot see the editable item.

Both groups are private and invitation-only. Inspectors and supervisors get the same layer permissions; the difference between the two pages is workflow (per-asset forms versus the assignment board), not data access. If you need supervisors-only actions (for example closing work orders), add a hosted view for inspectors with `Update` disabled on `WorkOrders.status` and share that with the inspector group instead.

## Pages

| Page | Purpose | Anonymous visitor | Signed-in group member |
|---|---|---|---|
| Public | Map, risk matrix, legend, asset table | Read | Read |
| Inspector | Inspections and work orders for the selected asset; Survey123 link | Demo mode | Live edits |
| Supervisor | KPIs, risk by pressure zone, assignment and status board, overdue list, simulated telemetry | Demo mode | Live edits |

All three pages use the public web map, so nobody is prompted to sign in just to look. Editors sign in with the header's Sign in button.

## Demo mode

The Work Orders widget picks its data service with `selectServiceMode()` (`shared-code/lib/water/data-access.ts`):

1. forced demo (setting) -> demo
2. not signed in -> demo
3. editable item not visible to the user (not shared with them) -> demo
4. no `features:user:edit` or `features:user:fullEdit` privilege -> demo
5. not in one of the configured editor groups -> demo
6. editable layer has no editing capability -> demo
7. otherwise -> live

Demo mode reads real (public) records, then keeps new inspections, new work orders and status or assignment changes in memory for the browser tab. A banner says "Demo mode: changes are not saved" and counts unsaved changes. The demo service is constructed only with read-only adapters, so there is no code path from it to `applyEdits`.

This client-side choice is a convenience. Even a modified client could not write as a visitor, because the editable layer is not shared with anonymous users and the public view is query-only.

## Adding people

1. In ArcGIS Online, open **Groups > Water Network Inspectors** (or Supervisors) > **Invite members**.
2. Members need a user type and role that include editing (for example Creator or Contributor with "Edit features").
3. They sign in from the app header. The banner changes to "Signed in as ... Changes are saved".
