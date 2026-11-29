// Inspection and work-order records: validation, IDs, overdue logic and field mapping.
import type { AssetType } from './types'

export const WORK_ORDER_TYPES = ['INSPECT', 'REPAIR', 'REPLACE', 'FLUSH', 'EXERCISE'] as const
export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const
export const WORK_ORDER_STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'DONE', 'CANCELLED'] as const
export const CLOSED_STATUSES: readonly string[] = ['DONE', 'CANCELLED']
export const DEFECTS = ['LEAK', 'CORROSION', 'SEIZED', 'DAMAGED_COVER', 'MISSING_MARKER', 'OBSTRUCTED', 'LOW_FLOW', 'NONE'] as const

/** Default days until due, by priority (illustrative). */
export const DUE_DAYS: { [key: string]: number } = { P1: 1, P2: 7, P3: 30, P4: 90 }

export interface AssetRef {
  assetId: string
  assetType: AssetType
  /** GlobalID of the parent asset. Optional in demo mode. */
  assetGuid?: string | null
}

export interface Inspection extends AssetRef {
  objectId?: number
  inspectionId: string
  inspector: string
  inspectedOn: number
  conditionScore: number
  defects: string[]
  notes: string
  source: 'APP' | 'SURVEY'
}

export interface WorkOrder extends AssetRef {
  objectId?: number
  workorderId: string
  type: string
  priority: string
  status: string
  createdOn: number
  dueOn: number
  assignedTo: string
  inspectionId: string
  description: string
}

export interface Errors { [key: string]: string }

const MAX = { inspector: 60, notes: 1000, assignedTo: 60, description: 1000, defects: 255 }
const DAY = 86400000

export function startOfUtcDay (ms: number): number {
  return Math.floor(ms / DAY) * DAY
}

export function validateInspection (d: Partial<Inspection>, nowMs: number): Errors {
  const e: Errors = {}
  if (!d.assetId) e.assetId = 'errAssetRequired'
  if (!d.assetType) e.assetType = 'errAssetRequired'
  if (!d.inspector?.trim()) e.inspector = 'errRequired'
  else if (d.inspector.length > MAX.inspector) e.inspector = 'errTooLong'
  if (typeof d.inspectedOn !== 'number' || Number.isNaN(d.inspectedOn)) e.inspectedOn = 'errRequired'
  else if (startOfUtcDay(d.inspectedOn) > startOfUtcDay(nowMs)) e.inspectedOn = 'errFutureDate'
  if (!Number.isInteger(d.conditionScore) || (d.conditionScore as number) < 1 || (d.conditionScore as number) > 5) e.conditionScore = 'errConditionRange'
  const defects = d.defects ?? []
  if (defects.some(x => !(DEFECTS as readonly string[]).includes(x))) e.defects = 'errUnknownDefect'
  else if (defects.includes('NONE') && defects.length > 1) e.defects = 'errNoneExclusive'
  else if (defects.join(',').length > MAX.defects) e.defects = 'errTooLong'
  if ((d.notes ?? '').length > MAX.notes) e.notes = 'errTooLong'
  return e
}

export function validateWorkOrder (
  d: Partial<WorkOrder>,
  nowMs: number,
  allowedTypes: readonly string[] = WORK_ORDER_TYPES,
  allowedPriorities: readonly string[] = PRIORITIES
): Errors {
  const e: Errors = {}
  if (!d.assetId) e.assetId = 'errAssetRequired'
  if (!d.type || !allowedTypes.includes(d.type)) e.type = 'errChooseType'
  if (!d.priority || !allowedPriorities.includes(d.priority)) e.priority = 'errChoosePriority'
  if (!d.status || !(WORK_ORDER_STATUSES as readonly string[]).includes(d.status)) e.status = 'errChooseStatus'
  if (typeof d.dueOn !== 'number' || Number.isNaN(d.dueOn)) e.dueOn = 'errRequired'
  else if (typeof d.createdOn === 'number' && startOfUtcDay(d.dueOn) < startOfUtcDay(d.createdOn)) e.dueOn = 'errDueBeforeCreated'
  else if (typeof d.createdOn !== 'number' && startOfUtcDay(d.dueOn) < startOfUtcDay(nowMs)) e.dueOn = 'errDueInPast'
  if ((d.assignedTo ?? '').length > MAX.assignedTo) e.assignedTo = 'errTooLong'
  if (d.status && ['ASSIGNED', 'IN_PROGRESS'].includes(d.status) && !d.assignedTo?.trim()) e.assignedTo = 'errAssigneeRequired'
  if ((d.description ?? '').length > MAX.description) e.description = 'errTooLong'
  return e
}

export const isValid = (e: Errors): boolean => Object.keys(e).length === 0

/** IDs for new records: PREFIX-YYYYMMDD-XXXXX. `rand` is injectable for tests. */
export function newRecordId (prefix: 'INS' | 'WO', nowMs: number, rand: () => number = Math.random): string {
  const d = new Date(nowMs)
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let suffix = ''
  for (let i = 0; i < 5; i++) suffix += alphabet[Math.floor(rand() * alphabet.length) % alphabet.length]
  return `${prefix}-${ymd}-${suffix}`
}

export function defaultDueOn (priority: string, createdOn: number): number {
  return startOfUtcDay(createdOn) + (DUE_DAYS[priority] ?? 30) * DAY
}

export function isOverdue (wo: Pick<WorkOrder, 'status' | 'dueOn'>, nowMs: number): boolean {
  if (CLOSED_STATUSES.includes(wo.status)) return false
  return typeof wo.dueOn === 'number' && startOfUtcDay(wo.dueOn) < startOfUtcDay(nowMs)
}

export function daysOverdue (wo: Pick<WorkOrder, 'status' | 'dueOn'>, nowMs: number): number {
  return isOverdue(wo, nowMs) ? Math.round((startOfUtcDay(nowMs) - startOfUtcDay(wo.dueOn)) / DAY) : 0
}

const PRIORITY_RANK: { [key: string]: number } = { P1: 1, P2: 2, P3: 3, P4: 4 }

/** Board ordering: overdue first, then priority, then due date. */
export function compareWorkOrders (nowMs: number) {
  return (a: WorkOrder, b: WorkOrder): number =>
    Number(isOverdue(b, nowMs)) - Number(isOverdue(a, nowMs)) ||
    (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
    a.dueOn - b.dueOn
}

export function groupByStatus (rows: readonly WorkOrder[]): { [key: string]: WorkOrder[] } {
  const out: { [key: string]: WorkOrder[] } = Object.fromEntries(WORK_ORDER_STATUSES.map(s => [s, []]))
  for (const r of rows) (out[r.status] ??= []).push(r)
  return out
}

// ---- field mapping (record <-> feature attributes) ----

export interface TypedKeyFields { pipeGuid: string, valveGuid: string, hydrantGuid: string }

export interface InspectionFields extends TypedKeyFields {
  inspectionId: string, assetGuid: string, assetId: string, assetType: string, inspector: string,
  inspectedOn: string, conditionScore: string, defects: string, notes: string, source: string
}
export interface WorkOrderFields extends TypedKeyFields {
  workorderId: string, assetGuid: string, assetId: string, assetType: string, type: string, priority: string,
  status: string, createdOn: string, dueOn: string, assignedTo: string, inspectionId: string, description: string
}

export const DEFAULT_INSPECTION_FIELDS: InspectionFields = {
  inspectionId: 'inspection_id', assetGuid: 'asset_guid', assetId: 'asset_id', assetType: 'asset_type', inspector: 'inspector',
  inspectedOn: 'inspected_on', conditionScore: 'condition_score', defects: 'defects', notes: 'notes', source: 'source',
  pipeGuid: 'pipe_guid', valveGuid: 'valve_guid', hydrantGuid: 'hydrant_guid'
}
export const DEFAULT_WORKORDER_FIELDS: WorkOrderFields = {
  workorderId: 'workorder_id', assetGuid: 'asset_guid', assetId: 'asset_id', assetType: 'asset_type', type: 'type', priority: 'priority',
  status: 'status', createdOn: 'created_on', dueOn: 'due_on', assignedTo: 'assigned_to', inspectionId: 'inspection_id', description: 'description',
  pipeGuid: 'pipe_guid', valveGuid: 'valve_guid', hydrantGuid: 'hydrant_guid'
}

interface Attrs { [key: string]: unknown }

/** Sets the relationship key for the asset's own layer (ArcGIS Online enforces one foreign key per relationship class). */
function setTypedKey (a: Attrs, f: TypedKeyFields, assetType: string, guid: string): void {
  const key = assetType === 'PIPE' ? f.pipeGuid : assetType === 'VALVE' ? f.valveGuid : assetType === 'HYDRANT' ? f.hydrantGuid : ''
  if (key) a[key] = guid
}
const str = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v as string | number | boolean))
const num = (v: unknown): number => (typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v))

export function inspectionToAttributes (r: Inspection, f: InspectionFields = DEFAULT_INSPECTION_FIELDS): Attrs {
  const a: Attrs = {
    [f.inspectionId]: r.inspectionId, [f.assetId]: r.assetId, [f.assetType]: r.assetType, [f.inspector]: r.inspector,
    [f.inspectedOn]: r.inspectedOn, [f.conditionScore]: r.conditionScore, [f.defects]: r.defects.join(','), [f.notes]: r.notes, [f.source]: r.source
  }
  if (r.assetGuid) { a[f.assetGuid] = r.assetGuid; setTypedKey(a, f, r.assetType, r.assetGuid) }
  return a
}

export function inspectionFromAttributes (a: Attrs, f: InspectionFields = DEFAULT_INSPECTION_FIELDS, objectIdField = 'OBJECTID'): Inspection {
  return {
    objectId: typeof a[objectIdField] === 'number' ? a[objectIdField] as number : undefined,
    inspectionId: str(a[f.inspectionId]), assetId: str(a[f.assetId]), assetType: str(a[f.assetType]) as AssetType,
    assetGuid: a[f.assetGuid] ? str(a[f.assetGuid]) : null, inspector: str(a[f.inspector]), inspectedOn: num(a[f.inspectedOn]),
    conditionScore: num(a[f.conditionScore]), defects: str(a[f.defects]).split(',').map(s => s.trim()).filter(Boolean),
    notes: str(a[f.notes]), source: str(a[f.source]) === 'SURVEY' ? 'SURVEY' : 'APP'
  }
}

export function workOrderToAttributes (r: WorkOrder, f: WorkOrderFields = DEFAULT_WORKORDER_FIELDS): Attrs {
  const a: Attrs = {
    [f.workorderId]: r.workorderId, [f.assetId]: r.assetId, [f.assetType]: r.assetType, [f.type]: r.type, [f.priority]: r.priority,
    [f.status]: r.status, [f.createdOn]: r.createdOn, [f.dueOn]: r.dueOn, [f.assignedTo]: r.assignedTo,
    [f.inspectionId]: r.inspectionId || null, [f.description]: r.description
  }
  if (r.assetGuid) { a[f.assetGuid] = r.assetGuid; setTypedKey(a, f, r.assetType, r.assetGuid) }
  return a
}

export function workOrderFromAttributes (a: Attrs, f: WorkOrderFields = DEFAULT_WORKORDER_FIELDS, objectIdField = 'OBJECTID'): WorkOrder {
  return {
    objectId: typeof a[objectIdField] === 'number' ? a[objectIdField] as number : undefined,
    workorderId: str(a[f.workorderId]), assetId: str(a[f.assetId]), assetType: str(a[f.assetType]) as AssetType,
    assetGuid: a[f.assetGuid] ? str(a[f.assetGuid]) : null, type: str(a[f.type]), priority: str(a[f.priority]),
    status: str(a[f.status]), createdOn: num(a[f.createdOn]), dueOn: num(a[f.dueOn]), assignedTo: str(a[f.assignedTo]),
    inspectionId: str(a[f.inspectionId]), description: str(a[f.description])
  }
}
