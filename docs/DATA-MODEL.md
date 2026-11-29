# Data model

This document is a **contract**. App 2 (this repository) and App 3 (the field inspection app) use the same schema. Change it only with a version bump and a note in the change log at the end.

**Schema version:** 1.1.0
**Spatial reference:** WGS 1984 Web Mercator (WKID 102100 / 3857) for hosted layers. Generator output is GeoJSON in WGS 84 (EPSG:4326).
**Data:** synthetic data for demonstration. The network is generated along OpenStreetMap road centrelines in Al Malqa, Riyadh. It is not a real utility network. See [DATA-SOURCES.md](../DATA-SOURCES.md).

The machine-readable version of this contract is [`data/schema/schema.json`](../data/schema/schema.json). `scripts/publish_content.py` builds the hosted layers from that file, and the unit tests check that this document and the JSON agree on layer names and field names.

## Conventions

- Every layer and table has `OBJECTID` (esriFieldTypeOID) and `GlobalID` (esriFieldTypeGlobalID), created by ArcGIS Online.
- `asset_id` is the human-readable key (for example `PIPE-000123`). It is unique per layer and stable across regenerations with the same seed and OSM snapshot.
- Relationships use **GlobalIDs**. ArcGIS Online enforces every relationship class as a foreign key, so a table related to several layers needs one key field per origin layer: `Inspections` and `WorkOrders` carry `pipe_guid`, `valve_guid` and `hydrant_guid` (only the one matching the asset type is filled). `asset_guid` holds the same GlobalID whatever the type, for simple queries. Child records also carry `asset_id` and `asset_type` as text, so they stay readable in tables, exports and Survey123.
- Dates are stored as esriFieldTypeDate (UTC). Date-only values use 00:00 UTC.
- Coded values are stored as short text codes. The domains below list codes and labels.
- Score fields are small integers, 1 to 5. Risk is 1 to 25.

## Layers and tables

| # | Name (service layer) | Geometry | Approx. count | Editable layer | Public view |
|---|---|---|---|---|---|
| 0 | `Pipes` | Polyline | about 4,400 (cap 5,000) | yes | yes (subset of fields) |
| 1 | `Valves` | Point | about 800 | yes | yes (subset of fields) |
| 2 | `Hydrants` | Point | about 400 | yes | yes (subset of fields) |
| 3 | `CriticalFacilities` | Point | 24 (from OSM) | read-only | yes |
| 4 | `PressureZones` | Polygon | 4 | read-only | yes |
| 5 | `BreakHistory` | Table | about 800 | yes | yes (subset of fields) |
| 6 | `Inspections` | Table | about 1,700 | yes | yes (subset of fields) |
| 7 | `WorkOrders` | Table | about 600 | yes | yes (subset of fields) |

"Public view" means a hosted feature layer view, query only, shared with everyone. "Editable layer" means the source hosted feature layer, shared only with the inspector and supervisor groups. See [ROLES.md](ROLES.md).

### 0. Pipes (polyline)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `asset_id` | String | 20 | yes | `PIPE-000001` and up |
| `material` | String | 8 | yes | Domain `Material` |
| `diameter_mm` | SmallInteger | | yes | Nominal diameter, mm |
| `install_year` | SmallInteger | | yes | Year laid |
| `length_m` | Double | | yes | Geodesic length, m |
| `pressure_zone` | String | 8 | yes | Domain `PressureZone` |
| `status` | String | 16 | yes | Domain `AssetStatus` |
| `road_class` | String | 16 | yes | OSM `highway` class of the road above the pipe. Domain `RoadClass` |
| `street_name` | String | 120 | yes | OSM `name` of the road, if any |
| `nearest_hospital_m` | Double | | yes | Distance to the nearest hospital, m |
| `nearest_school_m` | Double | | yes | Distance to the nearest school, m |
| `breaks_5y` | SmallInteger | | yes | Breaks recorded in the 5 years before the assessment date |
| `pressure_index` | Double | | yes | 0 to 1. Recent simulated pressure deviation for the pipe's zone. Simulated, not measured |
| `likelihood_score` | SmallInteger | | yes | 1 to 5. See [RISK-MODEL.md](RISK-MODEL.md) |
| `consequence_score` | SmallInteger | | yes | 1 to 5 |
| `risk_score` | SmallInteger | | yes | likelihood x consequence, 1 to 25 |
| `risk_band` | String | 12 | yes | Domain `RiskBand` |
| `risk_model_version` | String | 12 | yes | Version of the risk config used for the stored scores |
| `last_inspected_on` | Date | | yes | Latest inspection date |

### 1. Valves (point)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `asset_id` | String | 20 | yes | `VALV-000001` and up |
| `valve_type` | String | 12 | yes | Domain `ValveType` |
| `diameter_mm` | SmallInteger | | yes | Diameter of the host main |
| `install_year` | SmallInteger | | yes | |
| `pressure_zone` | String | 8 | yes | |
| `status` | String | 16 | yes | Domain `AssetStatus` |
| `normal_position` | String | 8 | yes | `OPEN` or `CLOSED` |
| `condition_score` | SmallInteger | | yes | 1 (very good) to 5 (very poor), from the latest inspection |
| `last_inspected_on` | Date | | yes | |
| `pipe_asset_id` | String | 20 | yes | Host pipe |
| `nearest_hospital_m` | Double | | yes | |
| `nearest_school_m` | Double | | yes | |
| `likelihood_score` | SmallInteger | | yes | |
| `consequence_score` | SmallInteger | | yes | |
| `risk_score` | SmallInteger | | yes | |
| `risk_band` | String | 12 | yes | |
| `risk_model_version` | String | 12 | yes | |

### 2. Hydrants (point)

Same fields as Valves, except `valve_type` and `normal_position` are replaced by:

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `asset_id` | String | 20 | yes | `HYDR-000001` and up |
| `hydrant_type` | String | 12 | yes | Domain `HydrantType` |
| `flow_lps` | Double | | yes | Last tested flow, litres per second (synthetic) |

### 3. CriticalFacilities (point)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `facility_id` | String | 20 | yes | `FAC-0001` and up |
| `name` | String | 160 | yes | OSM `name` (Arabic or English, as tagged) |
| `facility_type` | String | 12 | yes | `HOSPITAL` or `SCHOOL` |
| `criticality_weight` | Double | | yes | Hospital 1.0, school 0.6 (illustrative) |
| `osm_ref` | String | 32 | yes | For example `way/123456` |

### 4. PressureZones (polygon)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `zone_code` | String | 8 | yes | Domain `PressureZone` |
| `zone_name` | String | 60 | yes | |
| `nominal_bar` | Double | | yes | Nominal service pressure, bar (illustrative) |

### 5. BreakHistory (table)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `break_id` | String | 20 | yes | `BRK-000001` and up |
| `asset_guid` | GUID | | yes | Pipe `GlobalID` |
| `asset_id` | String | 20 | yes | Pipe `asset_id` |
| `break_date` | Date | | yes | |
| `cause` | String | 16 | yes | Domain `BreakCause` |
| `repair_hours` | Double | | yes | |

### 6. Inspections (table)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `inspection_id` | String | 24 | yes | `INS-000001` and up. New records: `INS-` + timestamp + random suffix |
| `pipe_guid` | GUID | | yes | Pipe `GlobalID` when the asset is a pipe (relationship key) |
| `valve_guid` | GUID | | yes | Valve `GlobalID` when the asset is a valve (relationship key) |
| `hydrant_guid` | GUID | | yes | Hydrant `GlobalID` when the asset is a hydrant (relationship key) |
| `asset_guid` | GUID | | yes | Parent asset `GlobalID` |
| `asset_id` | String | 20 | yes | |
| `asset_type` | String | 8 | yes | Domain `AssetType` |
| `inspector` | String | 60 | no | Synthetic name or the signed-in username |
| `inspected_on` | Date | | yes | |
| `condition_score` | SmallInteger | | yes | 1 to 5 |
| `defects` | String | 255 | yes | Comma-separated codes from domain `Defect` |
| `notes` | String | 1000 | no | |
| `source` | String | 8 | yes | `APP` (this app) or `SURVEY` (Survey123) |

### 7. WorkOrders (table)

| Field | Type | Length | Public | Description |
|---|---|---|---|---|
| `workorder_id` | String | 24 | yes | `WO-000001` and up |
| `pipe_guid` | GUID | | yes | Pipe `GlobalID` when the asset is a pipe (relationship key) |
| `valve_guid` | GUID | | yes | Valve `GlobalID` when the asset is a valve (relationship key) |
| `hydrant_guid` | GUID | | yes | Hydrant `GlobalID` when the asset is a hydrant (relationship key) |
| `asset_guid` | GUID | | yes | Parent asset `GlobalID` |
| `asset_id` | String | 20 | yes | |
| `asset_type` | String | 8 | yes | |
| `type` | String | 16 | yes | Domain `WorkOrderType` |
| `priority` | String | 8 | yes | Domain `Priority` |
| `status` | String | 12 | yes | Domain `WorkOrderStatus` |
| `created_on` | Date | | yes | |
| `due_on` | Date | | yes | |
| `assigned_to` | String | 60 | no | Crew or username |
| `inspection_id` | String | 24 | yes | Optional link to the inspection that raised it |
| `description` | String | 1000 | yes | |

## Relationship classes

All are one-to-many, origin primary key `GlobalID`, composite = false.

| Name | Origin | Destination | Destination key |
|---|---|---|---|
| `Pipes_Inspections` | Pipes | Inspections | `pipe_guid` |
| `Valves_Inspections` | Valves | Inspections | `valve_guid` |
| `Hydrants_Inspections` | Hydrants | Inspections | `hydrant_guid` |
| `Pipes_WorkOrders` | Pipes | WorkOrders | `pipe_guid` |
| `Valves_WorkOrders` | Valves | WorkOrders | `valve_guid` |
| `Hydrants_WorkOrders` | Hydrants | WorkOrders | `hydrant_guid` |
| `Pipes_Breaks` | Pipes | BreakHistory | `asset_guid` |

The public view hides only the fields that name people or hold free text: `Inspections.inspector`, `Inspections.notes` and `WorkOrders.assigned_to`. Everything else stays visible because the web map's Arcade renderers and popups recalculate risk from the input fields (distances, pressure index), and the relationship key `asset_guid` must be readable for related records to show. The widgets query by `asset_id`, so they work even where a view does not return related records.

## Domains

| Domain | Codes |
|---|---|
| `Material` | `CI` cast iron, `DI` ductile iron, `AC` asbestos cement, `STL` steel, `PVC` PVC, `HDPE` HDPE |
| `AssetStatus` | `IN_SERVICE`, `OUT_OF_SERVICE`, `ABANDONED` |
| `PressureZone` | `PZ-NW`, `PZ-NE`, `PZ-SW`, `PZ-SE` |
| `RoadClass` | `motorway`, `trunk`, `primary`, `secondary`, `tertiary`, `residential`, `service`, `other` |
| `RiskBand` | `Low`, `Moderate`, `High`, `Critical` |
| `ValveType` | `GATE`, `BUTTERFLY`, `PRV`, `AIR` |
| `HydrantType` | `PILLAR`, `UNDERGROUND` |
| `AssetType` | `PIPE`, `VALVE`, `HYDRANT` |
| `BreakCause` | `CORROSION`, `JOINT`, `THIRD_PARTY`, `PRESSURE`, `GROUND_MOVE`, `UNKNOWN` |
| `Defect` | `LEAK`, `CORROSION`, `SEIZED`, `DAMAGED_COVER`, `MISSING_MARKER`, `OBSTRUCTED`, `LOW_FLOW`, `NONE` |
| `WorkOrderType` | `INSPECT`, `REPAIR`, `REPLACE`, `FLUSH`, `EXERCISE` |
| `Priority` | `P1` urgent, `P2` high, `P3` normal, `P4` low |
| `WorkOrderStatus` | `OPEN`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`, `DONE`, `CANCELLED` |

A work order is **overdue** when `status` is not `DONE` or `CANCELLED` and `due_on` is before today (UTC).
An inspection is **overdue** for an asset when `last_inspected_on` is older than the inspection interval in the risk config (pipes 5 years, valves 2 years, hydrants 1 year, illustrative).

## Change log

- 1.1.0 (2026-11-29): `pipe_guid`, `valve_guid`, `hydrant_guid` relationship keys on Inspections and WorkOrders (ArcGIS Online enforces relationships as foreign keys).
- 1.0.0 (2026-11-29): first version.
