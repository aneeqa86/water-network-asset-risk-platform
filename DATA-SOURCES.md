# Data sources

**Everything in this app is synthetic data for demonstration, except the OpenStreetMap inputs listed below.** The water network is not a real utility network. No real asset records, telemetry, break history, inspections or work orders are used.

## Study area: Al Malqa, Riyadh

- **What:** the boundary of the Al Malqa district (*حي الملقا*), north Riyadh, about 21.9 km².
- **Why here:** it contains the study area of App 1 in this portfolio (Urban Digital Twin & Growth Explorer), so the apps can be shown together.
- **Source:** OpenStreetMap administrative boundary, relation `13254431` (`admin_level=10`), as simplified and used by App 1.
- **File:** [`data/osm/al_malqa_boundary.geojson`](data/osm/al_malqa_boundary.geojson)
- **Licence:** © OpenStreetMap contributors, [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

## Roads, hospitals and schools (OpenStreetMap)

- **What:** road centrelines (`highway` = motorway, trunk, primary, secondary, tertiary and their links, residential, unclassified, service), street names, hospitals (`amenity=hospital` or `healthcare=hospital`) and schools (`amenity=school`) within 1 km of the district.
- **How:** fetched once with the Overpass API by [`data/fetch_osm.py`](data/fetch_osm.py) and saved as a committed snapshot so the generator is reproducible without network access. The snapshot records the OSM base timestamp (2026-11-29T05:45:17Z for the committed file).
- **File:** [`data/osm/al_malqa_osm.geojson`](data/osm/al_malqa_osm.geojson): 2,264 road ways, 5 hospitals, 19 schools.
- **Licence:** © OpenStreetMap contributors, ODbL 1.0. The snapshot and all generated layers derived from it (pipes follow these roads; facility distances use these points) are a Derivative Database under the same licence. Attribution must be shown wherever the data is displayed; the app shows it in the map attribution and the About panel.

## Generated (synthetic) data

Produced by [`data/generate_data.py`](data/generate_data.py) with a fixed seed (`20261129`). The same seed and OSM snapshot always give identical output (checked by `data/tests/test_generator.py`).

| Layer | Count | How it is made |
|---|---|---|
| Pipes | 4,415 (357 km) | Road centrelines clipped to the district, split at intersections and into pieces of at most 150 m. Material, diameter and install year are drawn from road class and an invented development era per pressure zone. |
| Valves | 800 | At road intersections chosen by a seeded hash. |
| Hydrants | 400 | Midpoints of mains of 150 mm and above, at least 90 m apart. |
| Pressure zones | 4 | The district split into quadrants. Nominal pressures are invented. |
| Break history | about 800 | A hazard model by material, age and a per-pipe frailty factor, 2015 to 2026. |
| Inspections | about 1,700 | Synthetic histories, 2018 to 2026. Inspector names are invented placeholders. |
| Work orders | about 600 | Raised from poor inspections plus routine valve exercising and hydrant flushing. |
| Risk scores | all assets | [`docs/RISK-MODEL.md`](docs/RISK-MODEL.md). Illustrative weights and expected lives. |
| Pressure index | all pipes | Synthetic per-zone value. Labelled "simulated". |

## Simulated telemetry

The Network Live widget shows **simulated** pressure from a deterministic generator (`extensions/widgets/shared-code/lib/water/telemetry.ts`). It is computed in the browser from a seed and the clock. No sensor, SCADA system or stream layer is involved, and the app labels it "Simulated telemetry" everywhere it appears.

## Basemap

The web map uses an Esri basemap. Its attribution is shown by the map automatically.
