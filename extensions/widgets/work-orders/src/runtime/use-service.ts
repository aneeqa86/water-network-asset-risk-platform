import { React, SessionManager, DataSourceManager, type QueriableDataSource, type QueryParams } from 'jimu-core'
import {
  DemoDataService, LiveDataService, createRestTable, probeEditAccess, selectServiceMode, waitForValue,
  type ReadOnlyTable, type SelectionReason, type WaterDataService
} from 'widgets/shared-code/water'
import type { IMConfig } from '../config'

export interface ServiceState {
  service: WaterDataService | null
  reason: SelectionReason | 'checking'
  username: string
}

/** Read-only adapter over an Experience Builder data source (public view table in the map). */
function dsTable (dataSourceId: string): ReadOnlyTable | null {
  if (!dataSourceId) return null
  return {
    async query (q) {
      // The table's data source is created by this widget's DataSourceComponent, possibly after the first query.
      const ds = await waitForValue(() => {
        const d = DataSourceManager.getInstance().getDataSource(dataSourceId) as QueriableDataSource
        return d?.query ? d : null
      })
      if (!ds) return []
      const res = await ds.query({ where: q.where, outFields: q.outFields ?? ['*'], orderByFields: q.orderBy, pageSize: q.max ?? 500, page: 1, returnGeometry: false } as QueryParams)
      return (res.records ?? []).map(r => r.getData())
    }
  }
}

const fetchFn = (url: string, init?: any) => fetch(url, init)

/**
 * Picks the data service: LIVE for signed-in editors of the editable item, otherwise the
 * session-only DEMO service, which is constructed with read-only tables and so cannot write.
 */
export function useWaterService (config: IMConfig, portalUrl: string): ServiceState {
  const [state, setState] = React.useState<ServiceState>({ service: null, reason: 'checking', username: '' })
  const demoRef = React.useRef<DemoDataService | null>(null)

  React.useEffect(() => {
    let cancelled = false
    const fieldMaps = config.fieldMaps.asMutable({ deep: true })
    const demo = () => {
      demoRef.current ??= new DemoDataService(dsTable(config.inspectionsDataSourceId), dsTable(config.workOrdersDataSourceId), fieldMaps)
      return demoRef.current
    }
    const session = SessionManager.getInstance().getMainSession()
    if (config.forceDemo || !session || !config.editItemId || !portalUrl) {
      setState({ service: demo(), reason: config.forceDemo ? 'forced-demo' : 'anonymous', username: '' })
      return
    }
    const getToken = async (url: string) => { try { return await session.getToken(url) } catch { return undefined } }
    probeEditAccess(portalUrl, config.editItemId, config.inspectionsLayerId, getToken, fetchFn).then(p => {
      if (cancelled) return
      const choice = selectServiceMode({
        signedIn: true,
        privileges: p.privileges,
        userGroupIds: p.groupIds,
        editorGroupIds: config.editorGroupIds?.asMutable?.() ?? [],
        itemAccessible: !!p.itemUrl,
        layerCapabilities: p.layerCapabilities
      })
      if (choice.mode === 'live' && p.itemUrl) {
        const live = new LiveDataService(
          createRestTable(`${p.itemUrl}/${config.inspectionsLayerId}`, getToken, fetchFn),
          createRestTable(`${p.itemUrl}/${config.workOrdersLayerId}`, getToken, fetchFn),
          fieldMaps
        )
        setState({ service: live, reason: choice.reason, username: p.username })
      } else {
        setState({ service: demo(), reason: choice.reason, username: p.username })
      }
    }).catch(() => {
      if (!cancelled) setState({ service: demo(), reason: 'no-item-access', username: '' })
    })
    return () => { cancelled = true }
  }, [config.editItemId, config.forceDemo, config.inspectionsDataSourceId, config.workOrdersDataSourceId, config.inspectionsLayerId, config.workOrdersLayerId, config.editorGroupIds, config.fieldMaps, portalUrl])

  return state
}
