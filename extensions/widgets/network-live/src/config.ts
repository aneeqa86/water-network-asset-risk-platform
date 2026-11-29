import type { ImmutableObject } from 'jimu-core'
import type { TelemetrySettings, ZoneSim } from 'widgets/shared-code/water'

export interface Config {
  telemetry: TelemetrySettings
  zones: ZoneSim[]
  /** Likelihood added to pipes in a zone while its simulated pressure is in alert. */
  alertLikelihoodBump: number
  /** Rewrite the `// <zone-bumps>` block in renderers of the connected map so the map follows the alerts. */
  rewriteRenderers: boolean
}

export type IMConfig = ImmutableObject<Config>
