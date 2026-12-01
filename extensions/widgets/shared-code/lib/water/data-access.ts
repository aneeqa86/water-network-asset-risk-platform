// Data-access abstraction for inspections and work orders.
//
//   LiveDataService  writes to the editable hosted layer. Used only when the signed-in user can edit it.
//   DemoDataService  reads from the public (read-only) view and keeps every change in memory for this
//                    browser session only. It has no write path to any service, by construction:
//                    it only ever receives ReadOnlyTable adapters.
import { and, inList, quote, assertField } from './sql'
import {
  DEFAULT_INSPECTION_FIELDS, DEFAULT_WORKORDER_FIELDS, inspectionFromAttributes, inspectionToAttributes,
  workOrderFromAttributes, workOrderToAttributes, type Inspection, type InspectionFields, type WorkOrder, type WorkOrderFields
} from './workorders'

export interface Attrs { [key: string]: unknown }

export interface QueryOptions { where: string, outFields?: string[], orderBy?: string[], max?: number }

export interface ReadOnlyTable {
  query: (q: QueryOptions) => Promise<Attrs[]>
}

export interface WritableTable extends ReadOnlyTable {
  add: (attributes: Attrs) => Promise<{ objectId: number }>
  update: (objectId: number, attributes: Attrs) => Promise<void>
}

export type ServiceMode = 'live' | 'demo'

export interface WorkOrderFilter { assetId?: string, statuses?: string[], max?: number }

export interface WaterDataService {
  readonly mode: ServiceMode
  listInspections: (assetId: string) => Promise<Inspection[]>
  listWorkOrders: (filter?: WorkOrderFilter) => Promise<WorkOrder[]>
  addInspection: (r: Inspection) => Promise<Inspection>
  addWorkOrder: (r: WorkOrder) => Promise<WorkOrder>
  updateWorkOrder: (r: WorkOrder, patch: Partial<Pick<WorkOrder, 'status' | 'assignedTo' | 'priority' | 'dueOn'>>) => Promise<WorkOrder>
}

export interface FieldMaps { inspections: InspectionFields, workOrders: WorkOrderFields }
export const DEFAULT_FIELD_MAPS: FieldMaps = { inspections: DEFAULT_INSPECTION_FIELDS, workOrders: DEFAULT_WORKORDER_FIELDS }

function woWhere (f: WorkOrderFields, filter: WorkOrderFilter = {}): string {
  return and(
    filter.assetId ? `${assertField(f.assetId)} = ${quote(filter.assetId)}` : '',
    filter.statuses?.length ? inList(f.status, filter.statuses) : ''
  )
}

class BaseReader {
  constructor (
    protected inspections: ReadOnlyTable | null,
    protected workOrders: ReadOnlyTable | null,
    protected fields: FieldMaps
  ) {}

  protected async readInspections (assetId: string): Promise<Inspection[]> {
    if (!this.inspections) return []
    const f = this.fields.inspections
    const rows = await this.inspections.query({ where: `${assertField(f.assetId)} = ${quote(assetId)}`, outFields: ['*'], orderBy: [`${f.inspectedOn} DESC`], max: 200 })
    return rows.map(r => inspectionFromAttributes(r, f))
  }

  protected async readWorkOrders (filter?: WorkOrderFilter): Promise<WorkOrder[]> {
    if (!this.workOrders) return []
    const f = this.fields.workOrders
    const rows = await this.workOrders.query({ where: woWhere(f, filter), outFields: ['*'], orderBy: [`${f.dueOn} ASC`], max: filter?.max ?? 2000 })
    return rows.map(r => workOrderFromAttributes(r, f))
  }
}

export class LiveDataService extends BaseReader implements WaterDataService {
  readonly mode = 'live' as const
  constructor (private readonly wInspections: WritableTable, private readonly wWorkOrders: WritableTable, fields: FieldMaps = DEFAULT_FIELD_MAPS) {
    super(wInspections, wWorkOrders, fields)
  }

  listInspections (assetId: string) { return this.readInspections(assetId) }
  listWorkOrders (filter?: WorkOrderFilter) { return this.readWorkOrders(filter) }

  async addInspection (r: Inspection): Promise<Inspection> {
    const { objectId } = await this.wInspections.add(inspectionToAttributes(r, this.fields.inspections))
    return { ...r, objectId }
  }

  async addWorkOrder (r: WorkOrder): Promise<WorkOrder> {
    const { objectId } = await this.wWorkOrders.add(workOrderToAttributes(r, this.fields.workOrders))
    return { ...r, objectId }
  }

  async updateWorkOrder (r: WorkOrder, patch: Partial<WorkOrder>): Promise<WorkOrder> {
    if (r.objectId === undefined) throw new Error('Work order has no objectId')
    const f = this.fields.workOrders
    const attrs: Attrs = {}
    if (patch.status !== undefined) attrs[f.status] = patch.status
    if (patch.assignedTo !== undefined) attrs[f.assignedTo] = patch.assignedTo
    if (patch.priority !== undefined) attrs[f.priority] = patch.priority
    if (patch.dueOn !== undefined) attrs[f.dueOn] = patch.dueOn
    await this.wWorkOrders.update(r.objectId, attrs)
    return { ...r, ...patch }
  }
}

/** Session-only store. Data is lost on reload, never sent anywhere. */
export class DemoDataService extends BaseReader implements WaterDataService {
  readonly mode = 'demo' as const
  private readonly addedInspections: Inspection[] = []
  private readonly addedWorkOrders: WorkOrder[] = []
  private readonly patches = new Map<string, Partial<WorkOrder>>()
  private nextLocalId = -1

  constructor (inspections: ReadOnlyTable | null, workOrders: ReadOnlyTable | null, fields: FieldMaps = DEFAULT_FIELD_MAPS) {
    super(inspections, workOrders, fields)
  }

  async listInspections (assetId: string): Promise<Inspection[]> {
    const base = await this.readInspections(assetId).catch(() => [])
    return [...this.addedInspections.filter(r => r.assetId === assetId), ...base]
      .sort((a, b) => b.inspectedOn - a.inspectedOn)
  }

  async listWorkOrders (filter: WorkOrderFilter = {}): Promise<WorkOrder[]> {
    const base = await this.readWorkOrders({ ...filter, statuses: undefined }).catch(() => [])
    const all = [...this.addedWorkOrders.filter(r => !filter.assetId || r.assetId === filter.assetId), ...base]
      .map(r => ({ ...r, ...this.patches.get(r.workorderId) }))
    const statuses = filter.statuses ?? []
    return statuses.length ? all.filter(r => statuses.includes(r.status)) : all
  }

  addInspection (r: Inspection): Promise<Inspection> {
    const rec = { ...r, objectId: this.nextLocalId-- }
    this.addedInspections.unshift(rec)
    return Promise.resolve(rec)
  }

  addWorkOrder (r: WorkOrder): Promise<WorkOrder> {
    const rec = { ...r, objectId: this.nextLocalId-- }
    this.addedWorkOrders.unshift(rec)
    return Promise.resolve(rec)
  }

  updateWorkOrder (r: WorkOrder, patch: Partial<WorkOrder>): Promise<WorkOrder> {
    this.patches.set(r.workorderId, { ...this.patches.get(r.workorderId), ...patch })
    return Promise.resolve({ ...r, ...patch })
  }

  /** Number of unsaved local changes, shown in the demo banner. */
  get pendingChanges (): number {
    return this.addedInspections.length + this.addedWorkOrders.length + this.patches.size
  }
}

// ---- service selection ----

export interface EditAccess {
  signedIn: boolean
  /** User privileges from the portal self call, e.g. 'features:user:edit'. */
  privileges?: readonly string[]
  /** Group IDs the user belongs to. */
  userGroupIds?: readonly string[]
  /** Groups allowed to edit (inspector and supervisor groups from widget settings). */
  editorGroupIds?: readonly string[]
  /** True when the editable item loaded for this user (it is shared with them). */
  itemAccessible: boolean
  /** Capabilities string of the editable layer, e.g. 'Create,Query,Update,Editing'. */
  layerCapabilities?: string
  /** Builder or URL override to force demo mode. */
  forceDemo?: boolean
}

export type SelectionReason = 'forced-demo' | 'anonymous' | 'no-item-access' | 'no-edit-privilege' | 'not-in-editor-group' | 'layer-not-editable' | 'editor'

export function selectServiceMode (a: EditAccess): { mode: ServiceMode, reason: SelectionReason } {
  if (a.forceDemo) return { mode: 'demo', reason: 'forced-demo' }
  if (!a.signedIn) return { mode: 'demo', reason: 'anonymous' }
  if (!a.itemAccessible) return { mode: 'demo', reason: 'no-item-access' }
  const privs = a.privileges ?? []
  if (!privs.some(p => p === 'features:user:edit' || p === 'features:user:fullEdit')) return { mode: 'demo', reason: 'no-edit-privilege' }
  if (a.editorGroupIds?.length && !a.editorGroupIds.some(g => a.userGroupIds?.includes(g))) return { mode: 'demo', reason: 'not-in-editor-group' }
  const caps = (a.layerCapabilities ?? '').toLowerCase().split(',').map(s => s.trim())
  if (!(caps.includes('editing') || caps.includes('create'))) return { mode: 'demo', reason: 'layer-not-editable' }
  return { mode: 'live', reason: 'editor' }
}

/**
 * Polls `get` until it returns a value (or gives up and returns null). Experience Builder creates data
 * sources asynchronously: a widget that queries a table on first render can run before the table's data
 * source exists, and would otherwise read nothing (the Supervisor board showed 0 work orders on a fresh load).
 */
export async function waitForValue<T> (
  get: () => T | null | undefined,
  { tries = 150, intervalMs = 200, sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)) }:
  { tries?: number, intervalMs?: number, sleep?: (ms: number) => Promise<void> } = {}
): Promise<T | null> {
  for (let i = 0; ; i++) {
    const v = get()
    if (v != null) return v
    if (i >= tries) return null
    await sleep(intervalMs)
  }
}
