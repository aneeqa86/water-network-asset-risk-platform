import { describe, expect, it } from 'vitest'
import { createRestTable, probeEditAccess, RestError, type FetchLike } from '../extensions/widgets/shared-code/lib/water/rest-table'

const LAYER = 'https://example.org/arcgis/rest/services/W/FeatureServer/6'

function fakeFetch (handler: (url: string, params: URLSearchParams) => unknown): FetchLike & { calls: Array<{ url: string, params: URLSearchParams }> } {
  const calls: Array<{ url: string, params: URLSearchParams }> = []
  const fn = (async (url: string, init?: { body?: string | URLSearchParams }) => {
    const params = new URLSearchParams(init?.body?.toString() ?? '')
    calls.push({ url, params })
    const out = handler(url, params)
    if (out instanceof Error) return { ok: false, status: 500, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => out }
  }) as FetchLike & { calls: typeof calls }
  fn.calls = calls
  return fn
}

describe('createRestTable', () => {
  it('queries with token, order and limit', async () => {
    const f = fakeFetch(() => ({ features: [{ attributes: { a: 1 } }] }))
    const t = createRestTable(LAYER, async () => 'tok', f)
    expect(await t.query({ where: "asset_id = 'X'", orderBy: ['inspected_on DESC'], max: 5 })).toEqual([{ a: 1 }])
    const p = f.calls[0].params
    expect(f.calls[0].url).toBe(`${LAYER}/query`)
    expect(p.get('token')).toBe('tok')
    expect(p.get('orderByFields')).toBe('inspected_on DESC')
    expect(p.get('resultRecordCount')).toBe('5')
    expect(p.get('f')).toBe('json')
  })
  it('adds and updates through applyEdits', async () => {
    const f = fakeFetch((_u, p) => p.has('adds') ? { addResults: [{ success: true, objectId: 12 }] } : { updateResults: [{ success: true }] })
    const t = createRestTable(LAYER, async () => undefined, f)
    expect(await t.add({ x: 1 })).toEqual({ objectId: 12 })
    expect(JSON.parse(f.calls[0].params.get('adds')!)).toEqual([{ attributes: { x: 1 } }])
    expect(f.calls[0].params.has('token')).toBe(false)
    await t.update(12, { status: 'DONE' })
    expect(JSON.parse(f.calls[1].params.get('updates')!)).toEqual([{ attributes: { OBJECTID: 12, status: 'DONE' } }])
  })
  it('surfaces service errors', async () => {
    const t = createRestTable(LAYER, async () => 't', fakeFetch(() => ({ error: { code: 403, message: 'No permission' } })))
    await expect(t.query({ where: '1=1' })).rejects.toThrow('No permission')
    const t2 = createRestTable(LAYER, async () => 't', fakeFetch(() => ({ addResults: [{ success: false, error: { code: 1000, description: 'bad' } }] })))
    await expect(t2.add({})).rejects.toBeInstanceOf(RestError)
    const t3 = createRestTable(LAYER, async () => 't', fakeFetch(() => new Error('x')))
    await expect(t3.query({ where: '1=1' })).rejects.toThrow('HTTP 500')
  })
  it('rejects non-layer URLs', () => {
    expect(() => createRestTable('https://example.org/x', async () => '', fakeFetch(() => ({})))).toThrow()
  })
})

describe('probeEditAccess', () => {
  it('collects privileges, groups and layer capabilities', async () => {
    const f = fakeFetch(url => {
      if (url.endsWith('/community/self')) return { username: 'u', privileges: ['features:user:edit'], groups: [{ id: 'g1' }] }
      if (url.includes('/content/items/')) return { url: 'https://example.org/arcgis/rest/services/W/FeatureServer/' }
      return { capabilities: 'Create,Query,Update,Editing' }
    })
    const p = await probeEditAccess('https://portal.example.org/', 'item1', 6, async () => 'tok', f)
    expect(p).toEqual({ privileges: ['features:user:edit'], groupIds: ['g1'], username: 'u', itemUrl: 'https://example.org/arcgis/rest/services/W/FeatureServer', layerCapabilities: 'Create,Query,Update,Editing' })
    expect(f.calls[0].url).toBe('https://portal.example.org/sharing/rest/community/self')
    expect(f.calls[2].url).toBe('https://example.org/arcgis/rest/services/W/FeatureServer/6')
  })
  it('treats an inaccessible item as no access', async () => {
    const f = fakeFetch(url => url.endsWith('/community/self') ? { username: 'u', privileges: [], groups: [] } : { error: { code: 403, message: 'denied' } })
    const p = await probeEditAccess('https://portal.example.org', 'item1', 6, async () => undefined, f)
    expect(p.itemUrl).toBeNull()
    expect(p.layerCapabilities).toBe('')
  })
})
