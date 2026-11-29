# Network Live widget (simulated telemetry)

**Everything this widget shows is simulated.** Real stream layers need ArcGIS Velocity or GeoEvent Server, which this project does not use. Instead, a deterministic generator (`shared-code/lib/water/telemetry.ts`) produces pressure per pressure zone from a seed and the clock:

- nominal pressure + a daily demand cycle + small noise + occasional seeded anomalies (drops or surges)
- random-access: the value for (seed, zone, tick) never changes, so every viewer sees the same values at the same time, and tests are exact

The widget shows a sparkline, the latest value and a status per zone, details for the selected zone, and an alert log. An alert needs a configurable number of consecutive readings outside the low/high thresholds.

## Effect on risk

While a zone is in alert, Network Live publishes `{ zone: bump }` to the Experience Builder app state (`widgetsState['water-network-live']`). The Risk Matrix adds the bump to the likelihood of pipes in that zone, and Network Live rewrites the `// <zone-bumps>` block of the map's renderer Arcade (`rewriteZoneBumps()`), so the pipes recolour. Both use the same `adjustLikelihood()` rule as `docs/RISK-MODEL.md`.

## Settings

Map (optional, for renderer updates), update interval, simulated minutes per update, low and high alert thresholds, readings needed for an alert, sparkline length, anomaly probability, seed, likelihood bump, and the list of zones with nominal pressures.

## Accessibility

Updates can be paused (WCAG 2.2.2); the clock also stops while the tab is hidden. Sparklines have text alternatives with the latest value, range and status. Alerts are announced politely.
