import type { ImmutableObject } from 'jimu-core'
import type { AssetType, RiskBand } from 'widgets/shared-code/water'

export interface KpiLayer {
  dataSourceId: string
  assetType: AssetType
  bandField: string
  statusField: string
  lastInspectedField: string
  /** Pipes only: length in metres, for high-risk length. */
  lengthField?: string
}

export interface Config {
  layers: KpiLayer[]
  workOrdersDataSourceId: string
  woStatusField: string
  woDueField: string
  inspectionIntervalYears: { [K in AssetType]: number }
  colors: { [K in RiskBand]: string }
}

export type IMConfig = ImmutableObject<Config>
