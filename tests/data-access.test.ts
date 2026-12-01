import { describe, expect, it, vi } from 'vitest'
import { DemoDataService, LiveDataService, selectServiceMode, waitForValue, type ReadOnlyTable, type WritableTable } from '../extensions/widgets/shared-code/lib/water/data-access'
import type { Inspection, WorkOrder } from '../extensions/widgets/shared-code/lib/water/workorders'

const NOW = Date.UTC(2026, 10, 29)
const insp: Inspection = { inspectionId: 'INS-X', assetId: 'PIPE-000002', assetType: 'PIPE', inspector: 'Demo', inspectedOn: NOW, conditionScore: 2, defects: [], notes: '', source: 'APP' }
const wo: WorkOrder = { workorderId: 'WO-X', assetId: 'PIPE-000002', assetType: 'PIPE', type: 'INSPECT', priority: 'P3', status: 'OPEN', createdOn: NOW, dueOn: NOW, assignedTo: '', inspectionId: '', description: '' }

function readOnly (rows: Record<string, unknown>[]): ReadOnlyTable & { calls: string[] } {
  const calls: string[] = []
  return { calls, query: async q => { calls.push(q.where); return rows } }
}

describe('selectServiceMode', () => {
  const editor = {
    signedIn: true, itemAccessible: true, privileges: ['features:user:edit'], userGroupIds: ['g1'], editorGroupIds: ['g1', 'g2'], layerCapabilities: 'Create,Delete,Query,Update,Editing'
  }
  it('gives editors the live service', () => expect(selectServiceMode(editor)).toEqual({ mode: 'live', reason: 'editor' }))
  it.each([
    [{ ...editor, signedIn: false }, 'anonymous'],
    [{ ...editor, forceDemo: true }, 'forced-demo'],
    [{ ...editor, itemAccessible: false }, 'no-item-access'],
    [{ ...editor, privileges: ['portal:user:viewOrgItems'] }, 'no-edit-privilege'],
    [{ ...editor, userGroupIds: ['other'] }, 'not-in-editor-group'],
    [{ ...editor, layerCapabilities: 'Query' }, 'layer-not-editable']
  ])('falls back to demo (%#)', (access, reason) => {
    expect(selectServiceMode(access)).toEqual({ mode: 'demo', reason })
  })
  it('does not require editor groups when none are configured', () => {
    expect(selectServiceMode({ ...editor, editorGroupIds: [], userGroupIds: [] }).mode).toBe('live')
  })
})

describe('DemoDataService', () => {
  it('never writes: it only holds read-only tables and keeps changes in memory', async () => {
    const inspections = readOnly([{ inspection_id: 'INS-1', asset_id: 'PIPE-000002', asset_type: 'PIPE', inspected_on: NOW - 1000, condition_score: 3, defects: 'LEAK', source: 'SURVEY' }])
    const workOrders = readOnly([{ workorder_id: 'WO-1', asset_id: 'PIPE-000002', status: 'OPEN', due_on: NOW }])
    const svc = new DemoDataService(inspections, workOrders)
    expect(svc.mode).toBe('demo')
    expect(Object.keys(inspections)).toEqual(['calls', 'query'])

    await svc.addInspection(insp)
    const list = await svc.listInspections('PIPE-000002')
    expect(list.map(r => r.inspectionId)).toEqual(['INS-X', 'INS-1'])
    expect(list[0].objectId).toBeLessThan(0)
    expect(inspections.calls[0]).toBe("asset_id = 'PIPE-000002'")

    await svc.addWorkOrder(wo)
    const [first] = await svc.listWorkOrders({ assetId: 'PIPE-000002' })
    await svc.updateWorkOrder(first, { status: 'DONE' })
    const after = await svc.listWorkOrders({ statuses: ['DONE'] })
    expect(after.map(r => r.workorderId)).toEqual(['WO-X'])
    expect(svc.pendingChanges).toBe(3)
  })
  it('works with no tables at all and survives read errors', async () => {
    const failing: ReadOnlyTable = { query: async () => { throw new Error('network') } }
    const svc = new DemoDataService(failing, null)
    expect(await svc.listInspections('A')).toEqual([])
    expect(await svc.listWorkOrders()).toEqual([])
  })
})

describe('LiveDataService', () => {
  it('writes through the adapter with mapped attributes', async () => {
    const t = (): WritableTable => ({ query: vi.fn(async () => []), add: vi.fn(async () => ({ objectId: 41 })), update: vi.fn(async () => undefined) })
    const ins = t()
    const wos = t()
    const svc = new LiveDataService(ins, wos)
    const saved = await svc.addInspection(insp)
    expect(saved.objectId).toBe(41)
    expect(ins.add).toHaveBeenCalledWith(expect.objectContaining({ inspection_id: 'INS-X', asset_type: 'PIPE', source: 'APP' }))
    await svc.updateWorkOrder({ ...wo, objectId: 7 }, { status: 'ASSIGNED', assignedTo: 'Crew 1' })
    expect(wos.update).toHaveBeenCalledWith(7, { status: 'ASSIGNED', assigned_to: 'Crew 1' })
    await expect(svc.updateWorkOrder(wo, { status: 'DONE' })).rejects.toThrow('objectId')
  })
  it('filters work orders by asset and status', async () => {
    const wos = { query: vi.fn(async () => []), add: vi.fn(), update: vi.fn() } as unknown as WritableTable
    const svc = new LiveDataService(wos, wos)
    await svc.listWorkOrders({ assetId: "A'1", statuses: ['OPEN', 'ASSIGNED'] })
    expect((wos.query as ReturnType<typeof vi.fn>).mock.calls[0][0].where).toBe("(asset_id = 'A''1') AND (status IN ('OPEN', 'ASSIGNED'))")
  })
})

describe('waitForValue', () => {
  it('waits until the value exists (data source created after the first query)', async () => {
    let calls = 0
    const sleep = vi.fn(async () => {})
    const v = await waitForValue(() => (++calls >= 4 ? 'ds' : undefined), { sleep })
    expect(v).toBe('ds')
    expect(sleep).toHaveBeenCalledTimes(3)
  })
  it('returns at once when the value is there, and null after the last try', async () => {
    const sleep = vi.fn(async () => {})
    expect(await waitForValue(() => 0, { sleep })).toBe(0)
    expect(sleep).not.toHaveBeenCalled()
    expect(await waitForValue(() => null, { tries: 2, sleep })).toBeNull()
    expect(sleep).toHaveBeenCalledTimes(2)
  })
})
