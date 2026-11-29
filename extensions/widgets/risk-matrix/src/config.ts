import type { ImmutableObject } from 'jimu-core'
import type { AssetType, BandThresholds, RiskBand } from 'widgets/shared-code/water'

export type MatrixView = 'ALL' | AssetType

export interface MatrixLayer {
  /** Data source ID from useDataSources. */
  dataSourceId: string
  label: string
  assetType: AssetType
  likelihoodField: string
  consequenceField: string
  /** Optional. Needed to apply simulated telemetry bumps (pipes). */
  zoneField?: string
}

export interface Config {
  layers: MatrixLayer[]
  thresholds: BandThresholds
  colors: { [K in RiskBand]: string }
  /** Optional label overrides per band. Empty uses the translated defaults. */
  labels: { [K in RiskBand]?: string }
  /** Apply Network Live's simulated likelihood bumps to layers with a zone field. */
  applyTelemetry: boolean
  defaultView: MatrixView
  /** 'matrix' (5 x 5 grid) or 'zones' (risk bands per pressure zone, for the Supervisor page). */
  display?: 'matrix' | 'zones'
}

export type IMConfig = ImmutableObject<Config>
