import { describe, expect, it } from 'vitest'
import {
  compareWorkOrders, daysOverdue, defaultDueOn, groupByStatus, inspectionFromAttributes, inspectionToAttributes, isOverdue, isValid,
  newRecordId, validateInspection, validateWorkOrder, workOrderFromAttributes, workOrderToAttributes, type Inspection, type WorkOrder
} from '../extensions/widgets/shared-code/lib/water/workorders'

const NOW = Date.UTC(2026, 10, 29, 12)
const DAY = 86400000

const insp: Inspection = {
  inspectionId: 'INS-1', assetId: 'VALV-000001', assetType: 'VALVE', assetGuid: '{A}', inspector: 'R. Ali',
  inspectedOn: NOW, conditionScore: 3, defects: ['LEAK'], notes: '', source: 'APP'
}
const wo: WorkOrder = {
  workorderId: 'WO-1', assetId: 'PIPE-000001', assetType: 'PIPE', assetGuid: null, type: 'REPAIR', priority: 'P2', status: 'OPEN',
  createdOn: NOW, dueOn: NOW + 7 * DAY, assignedTo: '', inspectionId: '', description: 'Leak at joint'
}

describe('validateInspection', () => {
  it('accepts a valid inspection', () => expect(validateInspection(insp, NOW)).toEqual({}))
  it('flags missing and invalid fields', () => {
    const e = validateInspection({ ...insp, inspector: ' ', conditionScore: 7, inspectedOn: NOW + 2 * DAY, defects: ['NONE', 'LEAK'] }, NOW)
    expect(e).toEqual({ inspector: 'errRequired', conditionScore: 'errConditionRange', inspectedOn: 'errFutureDate', defects: 'errNoneExclusive' })
  })
  it('requires an asset', () => expect(validateInspection({ ...insp, assetId: '' }, NOW).assetId).toBe('errAssetRequired'))
  it('rejects unknown defects and long notes', () => {
    expect(validateInspection({ ...insp, defects: ['BOGUS'] }, NOW).defects).toBe('errUnknownDefect')
    expect(validateInspection({ ...insp, notes: 'x'.repeat(1001) }, NOW).notes).toBe('errTooLong')
  })
})

describe('validateWorkOrder', () => {
  it('accepts a valid work order', () => expect(isValid(validateWorkOrder(wo, NOW))).toBe(true))
  it('enforces allowed types and priorities from settings', () => {
    const e = validateWorkOrder(wo, NOW, ['INSPECT'], ['P1'])
    expect(e).toEqual({ type: 'errChooseType', priority: 'errChoosePriority' })
  })
  it('due date cannot be before created date', () => {
    expect(validateWorkOrder({ ...wo, dueOn: NOW - DAY }, NOW).dueOn).toBe('errDueBeforeCreated')
  })
  it('assigned status needs an assignee', () => {
    expect(validateWorkOrder({ ...wo, status: 'ASSIGNED' }, NOW).assignedTo).toBe('errAssigneeRequired')
    expect(isValid(validateWorkOrder({ ...wo, status: 'ASSIGNED', assignedTo: 'Crew 2' }, NOW))).toBe(true)
  })
})

describe('ids, due dates and overdue', () => {
  it('makes readable ids with an injectable random source', () => {
    expect(newRecordId('WO', NOW, () => 0)).toBe('WO-20261129-AAAAA')
    expect(newRecordId('INS', NOW, () => 0.999)).toMatch(/^INS-20261129-[A-Z2-9]{5}$/)
  })
  it('defaults due date by priority', () => {
    expect(defaultDueOn('P1', NOW)).toBe(Date.UTC(2026, 10, 30))
    expect(defaultDueOn('P4', NOW)).toBe(Date.UTC(2026, 10, 29) + 90 * DAY)
  })
  it('is overdue only when open and past due (by UTC day)', () => {
    expect(isOverdue({ status: 'OPEN', dueOn: NOW - DAY }, NOW)).toBe(true)
    expect(isOverdue({ status: 'OPEN', dueOn: Date.UTC(2026, 10, 29) }, NOW)).toBe(false)
    expect(isOverdue({ status: 'DONE', dueOn: NOW - 10 * DAY }, NOW)).toBe(false)
    expect(daysOverdue({ status: 'ON_HOLD', dueOn: NOW - 3 * DAY }, NOW)).toBe(3)
  })
  it('orders the board: overdue, then priority, then due date', () => {
    const rows: WorkOrder[] = [
      { ...wo, workorderId: 'a', priority: 'P1', dueOn: NOW + DAY },
      { ...wo, workorderId: 'b', priority: 'P3', dueOn: NOW - DAY },
      { ...wo, workorderId: 'c', priority: 'P1', dueOn: NOW + 5 * DAY }
    ]
    expect(rows.sort(compareWorkOrders(NOW)).map(r => r.workorderId)).toEqual(['b', 'a', 'c'])
    expect(groupByStatus(rows).OPEN).toHaveLength(3)
  })
})

describe('field mapping', () => {
  it('round-trips inspections and work orders', () => {
    const a = inspectionToAttributes(insp)
    expect(a.defects).toBe('LEAK')
    expect(a.asset_guid).toBe('{A}')
    expect(a.valve_guid).toBe('{A}')
    expect(a.pipe_guid).toBeUndefined()
    expect(inspectionFromAttributes({ ...a, OBJECTID: 9 })).toEqual({ ...insp, objectId: 9 })
    const w = workOrderToAttributes(wo)
    expect(w.asset_guid).toBeUndefined()
    expect(w.inspection_id).toBeNull()
    expect(workOrderFromAttributes(w)).toEqual({ ...wo, objectId: undefined })
  })
  it('uses custom field names', () => {
    const f = { inspectionId: 'IID', assetGuid: 'AG', assetId: 'AID', assetType: 'AT', inspector: 'WHO', inspectedOn: 'WHEN', conditionScore: 'COND', defects: 'DEF', notes: 'N', source: 'SRC', pipeGuid: 'PG', valveGuid: 'VG', hydrantGuid: 'HG' }
    expect(Object.keys(inspectionToAttributes(insp, f)).sort()).toEqual(['AG', 'AID', 'AT', 'COND', 'DEF', 'IID', 'N', 'SRC', 'VG', 'WHEN', 'WHO'])
  })
})
