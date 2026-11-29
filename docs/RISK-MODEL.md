# Risk model

The model follows the general approach of ISO 55000 style asset management: risk is the product of the **likelihood** of failure and the **consequence** of failure, each scored 1 to 5, so risk runs from 1 to 25.

> **All expected-life values, breakpoints, weights and thresholds are illustrative.** They are chosen to give a plausible spread on synthetic data. They are not engineering standards, and they are not calibrated against any real utility's failure records.

## One config, three faithful copies

The model has a single editable config: [`config/risk-model.json`](../config/risk-model.json).

| Where | What it does | How it stays in sync |
|---|---|---|
| `arcade/*.arcade` | Renderers, popups and dashboard expressions in the web map. This is the reference implementation that users see. | `pnpm codegen` rewrites the `// <config> ... // </config>` block in each Arcade file from the JSON. |
| `extensions/widgets/shared-code/lib/water/risk.ts` | Risk Matrix and Network Live widgets. | Same codegen writes `risk-config.generated.ts`. |
| `data/water_risk.py` | Stores score snapshots on features when the data is generated. | Reads the JSON directly. |

All three are tested against the same fixtures, [`data/schema/risk-fixtures.json`](../data/schema/risk-fixtures.json):

- `tests/risk.parity.test.ts` runs the fixtures through the TypeScript implementation **and** through the Arcade files, using the Arcade executor in `@arcgis/core`, and requires identical results.
- `data/tests/test_water_risk.py` runs the same fixtures through the Python implementation.
- `tests/codegen.test.ts` fails if the generated TypeScript or Arcade config blocks are stale.

To avoid floating-point drift between languages, weights are **integers that sum to 100**, and every weighted score uses integer arithmetic with round-half-up: `score = floor((sum(weight_i * subscore_i) + 50) / 100)`, then clamped to 1..5.

## Breakpoint scoring

A breakpoint list `[b1, b2, b3, b4]` turns a value into a 1 to 5 score: `score = 1 + number of breakpoints b where value >= b`.

## Pipes

### Likelihood

| Factor | Input | Breakpoints (score 2, 3, 4, 5 at or above) |
|---|---|---|
| Age | `(assessmentYear - install_year) / expectedLife(material)` | 0.25, 0.5, 0.75, 1.0 |
| Breaks | `breaks_5y` | 1, 2, 3, 5 |
| Pressure | `pressure_index` (simulated) | 0.2, 0.4, 0.6, 0.8 |

Expected life by material (years): CI 80, DI 100, AC 70, STL 60, PVC 80, HDPE 100; 75 for anything else.

`likelihood = round((50 * age + 35 * breaks + 15 * pressure) / 100)`

### Consequence

| Factor | Input | Scoring |
|---|---|---|
| Diameter | `diameter_mm` | Breakpoints 150, 200, 300, 450 |
| Critical facility | `nearest_hospital_m`, `nearest_school_m` | Hospital: within 100 m = 5, 250 m = 4, 500 m = 3. School: within 100 m = 4, 250 m = 3, 500 m = 2. Otherwise 1. The higher of the two scores wins, so hospitals rank above schools. |
| Road class | `road_class` (OSM `highway` above the pipe) | motorway/trunk 5, primary 4, secondary 3, tertiary 2, residential/service/other 1 |

`consequence = round((40 * diameter + 35 * facility + 25 * road) / 100)`

## Valves and hydrants

Point assets use the same structure with two factors each:

| Asset | Expected life | Likelihood weights | Consequence weights |
|---|---|---|---|
| Valve | 40 years | age 60, condition 40 | diameter 60, facility 40 |
| Hydrant | 50 years | age 50, condition 50 | diameter 30, facility 70 |

`condition_score` (1 very good to 5 very poor) comes from the latest inspection.

## Risk and bands

`risk = likelihood x consequence`

| Band | Default range | Colour |
|---|---|---|
| Low | 1 to 4 | `#2e7d32` |
| Moderate | 5 to 9 | `#f9a825` |
| High | 10 to 15 | `#ef6c00` |
| Critical | 16 to 25 | `#c62828` |

Thresholds are the lower bounds of Moderate, High and Critical. They must be strictly increasing integers between 2 and 25. The Risk Matrix widget lets a builder override thresholds, colours and labels in its settings panel. Those overrides change only how the widget groups and colours cells. They do not change stored scores.

## Simulated pressure and live likelihood

Real stream layers need ArcGIS Velocity or GeoEvent Server, which this project does not use. The Network Live widget runs a **deterministic, seeded pressure simulator** per pressure zone (see [ARCHITECTURE.md](ARCHITECTURE.md)). When a zone's simulated pressure is in alert, every pipe in that zone gets `likelihood + alertLikelihoodBump` (default +1), capped at 5. The Risk Matrix, the map renderer and the zone summary all apply the same bump through `adjustLikelihood()` in TypeScript and the `zoneBump` dictionary in the renderer Arcade. Everything driven by this is labelled "Simulated telemetry".

## Stored snapshot vs live calculation

The generator stores `likelihood_score`, `consequence_score`, `risk_score`, `risk_band` and `risk_model_version` on each feature. The Risk Matrix queries these stored fields (with server-side group-by statistics), so it stays fast. The map renderer and popups recalculate in Arcade from the input fields, so they always reflect the current Arcade config. After you change `config/risk-model.json`, run `python scripts/publish_content.py --recompute-risk` to refresh the stored snapshots in the hosted layer.

## Limitations

- No hydraulic model. Pressure is simulated per zone, not per pipe.
- Proximity uses straight-line distance to the facility point, not network distance or service areas.
- Break history is synthetic, generated from an age and material hazard, so it agrees with the likelihood model by construction.
