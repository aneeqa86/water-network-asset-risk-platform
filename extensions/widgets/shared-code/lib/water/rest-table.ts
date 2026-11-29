// Feature-service table adapter over the ArcGIS REST API (query + applyEdits), for the LIVE service only.
// Framework-free: the widget injects `getToken` (from the Experience Builder session) and `fetch`.
import type { Attrs, QueryOptions, WritableTable } from './data-access'

export type TokenGetter = (url: string) => Promise<string | undefined>
export type FetchLike = (url: string, init?: { method?: string, body?: string | URLSearchParams, headers?: { [key: string]: string } }) => Promise<{ ok: boolean, status: number, json: () => Promise<unknown> }>

export class RestError extends Error {
  constructor (message: string, public readonly code?: number) { super(message) }
}

const LAYER_URL_RE = /^https:\/\/[^\s?#]+\/(FeatureServer|MapServer)\/\d+$/i

/** Untyped REST JSON; callers narrow the fields they use. */
interface RestBody {
  error?: { message?: string, code?: number }
  features?: Array<{ attributes: Attrs }>
  addResults?: Array<{ success: boolean, objectId: number, error?: { description?: string, code?: number } }>
  updateResults?: Array<{ success: boolean, error?: { description?: string, code?: number } }>
  privileges?: unknown
  groups?: unknown
  username?: unknown
  url?: unknown
  capabilities?: unknown
}

async function post (fetchFn: FetchLike, url: string, params: { [key: string]: string }): Promise<RestBody> {
  const body = new URLSearchParams({ f: 'json', ...params })
  const res = await fetchFn(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
  if (!res.ok) throw new RestError(`HTTP ${res.status}`, res.status)
  const json = (await res.json()) as RestBody
  if (json?.error) throw new RestError(json.error.message || 'Request failed', json.error.code)
  return json
}

export function createRestTable (layerUrl: string, getToken: TokenGetter, fetchFn: FetchLike): WritableTable {
  if (!LAYER_URL_RE.test(layerUrl)) throw new RestError(`Not a layer URL: ${layerUrl}`)
  const withToken = async (params: { [key: string]: string }) => {
    const token = await getToken(layerUrl)
    return token ? { ...params, token } : params
  }
  return {
    async query (q: QueryOptions): Promise<Attrs[]> {
      const params: { [key: string]: string } = { where: q.where || '1=1', outFields: (q.outFields ?? ['*']).join(','), returnGeometry: 'false' }
      if (q.orderBy?.length) params.orderByFields = q.orderBy.join(',')
      if (q.max) params.resultRecordCount = String(q.max)
      const json = await post(fetchFn, `${layerUrl}/query`, await withToken(params))
      return (json.features ?? []).map(f => f.attributes)
    },
    async add (attributes: Attrs): Promise<{ objectId: number }> {
      const json = await post(fetchFn, `${layerUrl}/applyEdits`, await withToken({ adds: JSON.stringify([{ attributes }]), rollbackOnFailure: 'true' }))
      const r = json.addResults?.[0]
      if (!r?.success) throw new RestError(r?.error?.description || 'Add failed', r?.error?.code)
      return { objectId: r.objectId }
    },
    async update (objectId: number, attributes: Attrs): Promise<void> {
      const json = await post(fetchFn, `${layerUrl}/applyEdits`, await withToken({ updates: JSON.stringify([{ attributes: { OBJECTID: objectId, ...attributes } }]), rollbackOnFailure: 'true' }))
      const r = json.updateResults?.[0]
      if (!r?.success) throw new RestError(r?.error?.description || 'Update failed', r?.error?.code)
    }
  }
}

/** Portal lookups the Work Orders widget needs to decide between live and demo mode. */
export interface PortalProbe {
  privileges: string[]
  groupIds: string[]
  username: string
  itemUrl: string | null
  layerCapabilities: string
}

export async function probeEditAccess (
  portalUrl: string, editItemId: string, layerId: number, getToken: TokenGetter, fetchFn: FetchLike
): Promise<PortalProbe> {
  const rest = `${portalUrl.replace(/\/+$/, '')}/sharing/rest`
  const token = await getToken(rest)
  const t: { [key: string]: string } = token ? { token } : {}
  const self = await post(fetchFn, `${rest}/community/self`, t)
  let itemUrl: string | null
  let caps = ''
  try {
    const item = await post(fetchFn, `${rest}/content/items/${encodeURIComponent(editItemId)}`, t)
    itemUrl = typeof item.url === 'string' ? item.url.replace(/\/+$/, '') : null
    if (itemUrl) {
      const lt = await getToken(itemUrl)
      const layer = await post(fetchFn, `${itemUrl}/${layerId}`, lt ? { token: lt } : {})
      caps = typeof layer.capabilities === 'string' ? layer.capabilities : ''
    }
  } catch {
    itemUrl = null // not shared with this user
  }
  return {
    privileges: Array.isArray(self.privileges) ? self.privileges.map(String) : [],
    groupIds: Array.isArray(self.groups) ? (self.groups as Array<{ id: string }>).map(g => g.id) : [],
    username: typeof self.username === 'string' ? self.username : '',
    itemUrl,
    layerCapabilities: caps
  }
}
