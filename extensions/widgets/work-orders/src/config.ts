import type { ImmutableObject } from 'jimu-core'
import type { AssetType, InspectionFields, WorkOrderFields } from 'widgets/shared-code/water'

export interface AssetLayer {
  dataSourceId: string
  assetType: AssetType
  assetIdField: string
  globalIdField: string
}

export type WorkOrdersMode = 'asset' | 'board'

export interface Config {
  /** 'asset': inspections and work orders for the selected asset (Inspector page). 'board': assignment and status board (Supervisor page). */
  mode: WorkOrdersMode
  /** Layers whose selection drives the asset panel. */
  assetLayers: AssetLayer[]
  /** Read-only tables in the map (public view). Used by demo mode and for reading. */
  inspectionsDataSourceId: string
  workOrdersDataSourceId: string
  /** Editable hosted feature layer item and the layer ids of the two tables in it. Set from the content manifest. */
  editItemId: string
  inspectionsLayerId: number
  workOrdersLayerId: number
  /** Groups whose members get the live service (inspectors, supervisors). Empty = any user who can edit the item. */
  editorGroupIds: string[]
  /** Optional Survey123 form item id (from App 3). Empty = the in-app inspection form is used. */
  surveyFormItemId: string
  surveyAssetIdQuestion: string
  surveyAssetTypeQuestion: string
  surveyOpen: 'web' | 'native' | 'menu'
  allowedTypes: string[]
  allowedPriorities: string[]
  /** Crews offered in the assignment picker. Free text is also allowed. */
  crews: string[]
  fieldMaps: { inspections: InspectionFields, workOrders: WorkOrderFields }
  /** Always use the session-only demo service, even for editors. */
  forceDemo: boolean
}

export type IMConfig = ImmutableObject<Config>
