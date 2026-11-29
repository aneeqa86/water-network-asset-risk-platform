import {
  React, css, hooks, ReactRedux, DataSourceComponent, DataSourceStatus, type AllWidgetProps, type DataSource,
  type IMDataSourceInfo, type IMState, type QueryParams, type QueriableDataSource
} from 'jimu-core'
import { Loading, WidgetPlaceholder } from 'jimu-ui'
import {
  bandsByZone, bucket, bumpsKey, cellsWhere, emptyCounts, zonesWhere, parseCellKey, sumMatrices, toggleCell, LIVE_STATE_KEY, LIVE_STATE_WIDGET_ID,
  RISK_BANDS, type LiveZoneState, type MatrixResult, type RiskBand, type StatRow, type ZoneSummary
} from 'widgets/shared-code/water'
import type { IMConfig, MatrixLayer, MatrixView } from '../config'
import { MatrixGrid } from './matrix-grid'
import defaultMessages from './translations/default'

type Status = 'idle' | 'loading' | 'ready' | 'error'
const EMPTY: MatrixResult = { counts: emptyCounts(), total: 0, byBand: { Low: 0, Moderate: 0, High: 0, Critical: 0 } }
const COUNT_FIELD = 'rm_count'

const styles = css`
  display: flex; flex-direction: column; gap: 8px; padding: 12px; height: 100%; overflow: auto;
  background: var(--sys-color-surface-paper); color: var(--sys-color-surface-paper-text);
  font-family: var(--sys-typography-body-font-family);
  .rm-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
  .rm-head h2 { font-size: 1rem; margin: 0; }
  .rm-toggle { display: inline-flex; border: 1px solid var(--sys-color-divider-secondary); border-radius: var(--sys-shape-2, 6px); overflow: hidden; }
  .rm-toggle button { border: 0; background: transparent; color: inherit; padding: 4px 8px; font-size: 0.8125rem; cursor: pointer; }
  .rm-toggle button + button { border-inline-start: 1px solid var(--sys-color-divider-secondary); }
  .rm-toggle button[aria-pressed='true'] { background: var(--sys-color-primary-main); color: var(--sys-color-primary-text, #fff); }
  .rm-toggle button:focus-visible, .rm-chip button:focus-visible { outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 1px; }
  .rm-chip { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; padding: 2px 4px 2px 10px; border-radius: 999px;
    background: var(--sys-color-action-selected); color: var(--sys-color-action-selected-text); font-size: 0.8125rem; }
  .rm-chip button { border: 0; border-radius: 999px; background: transparent; color: inherit; cursor: pointer; padding: 2px 8px; text-decoration: underline; }
  .rm-note { font-size: 0.75rem; margin: 0; padding: 4px 8px; border-inline-start: 3px solid var(--sys-color-warning-main); background: var(--sys-color-surface-background); }
  .rm-bands { list-style: none; display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 8px 0 0; padding: 0; font-size: 0.8125rem; }
  .rm-bands li { display: inline-flex; align-items: center; gap: 4px; }
  .rm-swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
  .rm-foot { margin-top: auto; font-size: 0.6875rem; opacity: 0.8; }
  .rm-state { padding: 16px 0; text-align: center; }
  .rm-zones { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
  .rm-zones th, .rm-zones td { padding: 4px 6px; text-align: end; border-bottom: 1px solid var(--sys-color-divider-secondary); }
  .rm-zones th:first-of-type, .rm-zones td:first-of-type { text-align: start; }
  .rm-zones button { border: 1px solid var(--sys-color-divider-primary); border-radius: var(--sys-shape-1, 4px); background: transparent; color: inherit; cursor: pointer; padding: 2px 6px; font: inherit; }
  .rm-zones button[aria-pressed='true'] { background: var(--sys-color-primary-main); color: var(--sys-color-primary-text, #fff); }
  .rm-zones button:focus-visible { outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 1px; }
  .rm-zones .rm-hot { font-weight: 700; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`

function rowsFromRecords (records: Array<{ getData: () => { [key: string]: unknown } }>, layer: MatrixLayer): StatRow[] {
  return records.map(r => {
    const d = r.getData()
    return {
      likelihood: Number(d[layer.likelihoodField]),
      consequence: Number(d[layer.consequenceField]),
      zone: layer.zoneField ? (d[layer.zoneField] as string | null) : null,
      count: Number(d[COUNT_FIELD] ?? 0)
    }
  })
}

export default function Widget (props: AllWidgetProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, useDataSources, id } = props
  const layers = React.useMemo(() => (config.layers?.asMutable?.({ deep: true }) ?? []) as MatrixLayer[], [config.layers])
  const thresholds = config.thresholds
  const colors = config.colors as unknown as { [K in RiskBand]: string }
  const [view, setView] = React.useState<MatrixView>(config.defaultView ?? 'ALL')
  const [selected, setSelected] = React.useState<string[]>([])
  const [selectedZones, setSelectedZones] = React.useState<string[]>([])
  const display = config.display ?? 'matrix'
  const [status, setStatus] = React.useState<Status>('idle')
  const [error, setError] = React.useState('')
  const [rows, setRows] = React.useState<{ [key: string]: StatRow[] }>({})
  const dsRef = React.useRef<{ [key: string]: QueriableDataSource }>({})
  const [dsVersion, setDsVersion] = React.useState(0)
  const [refreshKey, setRefreshKey] = React.useState(0)

  const live = ReactRedux.useSelector((s: IMState) => s.widgetsState?.[LIVE_STATE_WIDGET_ID]?.[LIVE_STATE_KEY] as LiveZoneState | undefined)
  const bumps = React.useMemo(() => (config.applyTelemetry && live?.bumps ? { ...live.bumps } : {}), [config.applyTelemetry, bumpsKey(live?.bumps)]) // eslint-disable-line react-hooks/exhaustive-deps
  const bumpedZones = Object.keys(bumps).filter(z => bumps[z] > 0).sort()

  const bandLabel = (b: RiskBand) => config.labels?.[b] || translate(`rmBand${b}`)
  const activeLayers = layers.filter(l => (view === 'ALL' || l.assetType === view) && useDataSources?.some(u => u.dataSourceId === l.dataSourceId))
  const layerBumps = (l: MatrixLayer) => (l.zoneField ? bumps : {})

  // ---- load grouped counts through each data source (respects other widgets' filters, not our own)
  React.useEffect(() => {
    let cancelled = false
    const ready = layers.filter(l => dsRef.current[l.dataSourceId])
    if (ready.length === 0) return
    setStatus('loading')
    Promise.all(ready.map(async l => {
      const ds = dsRef.current[l.dataSourceId]
      const base = (ds.getRuntimeQueryParams?.(id) as { where?: string } | undefined)?.where
      const group = [l.likelihoodField, l.consequenceField, ...(l.zoneField ? [l.zoneField] : [])]
      const res = await ds.query({
        where: base && base !== '1=1' ? base : '1=1',
        outStatistics: [{ statisticType: 'count', onStatisticField: l.likelihoodField, outStatisticFieldName: COUNT_FIELD }],
        groupByFieldsForStatistics: group,
        returnGeometry: false
      } as QueryParams)
      return [l.dataSourceId, rowsFromRecords((res.records ?? []) as any, l)] as const
    })).then(entries => {
      if (cancelled) return
      setRows(Object.fromEntries(entries))
      setStatus('ready')
    }).catch((e: Error) => {
      if (cancelled) return
      setError(e?.message ?? '')
      setStatus('error')
    })
    return () => { cancelled = true }
  }, [layers, dsVersion, refreshKey, id])

  // ---- push the selection to every active data source as a where clause; clear the others
  React.useEffect(() => {
    const cells = selected.map(parseCellKey).filter(Boolean)
    const anySelected = display === 'zones' ? selectedZones.length > 0 : cells.length > 0
    for (const l of layers) {
      const ds = dsRef.current[l.dataSourceId]
      if (!ds) continue
      const active = activeLayers.includes(l)
      let where = anySelected ? '1=0' : '1=1'
      if (anySelected && active) {
        where = display === 'zones'
          ? (l.zoneField ? zonesWhere(selectedZones, l.zoneField) : '1=0')
          : cellsWhere(cells, { likelihood: l.likelihoodField, consequence: l.consequenceField, zone: l.zoneField }, layerBumps(l))
      }
      ds.updateQueryParams?.({ where } as QueryParams, id)
    }
  }, [selected.join('|'), selectedZones.join('|'), display, view, bumpsKey(bumps), layers, dsVersion]) // eslint-disable-line react-hooks/exhaustive-deps

  // Clear our filter when the widget unmounts.
  React.useEffect(() => () => {
    for (const ds of Object.values(dsRef.current)) ds.updateQueryParams?.({ where: '1=1' } as QueryParams, id)
  }, [id])

  const result = React.useMemo(() => sumMatrices(activeLayers.map(l => bucket(rows[l.dataSourceId] ?? [], thresholds, layerBumps(l)))), [rows, view, thresholds, bumpsKey(bumps), layers]) // eslint-disable-line react-hooks/exhaustive-deps

  const zoneRows = React.useMemo<ZoneSummary[]>(() => {
    const merged = new Map<string, ZoneSummary>()
    for (const l of activeLayers) {
      for (const z of bandsByZone(rows[l.dataSourceId] ?? [], thresholds, layerBumps(l))) {
        const m = merged.get(z.zone) ?? { zone: z.zone, total: 0, byBand: { Low: 0, Moderate: 0, High: 0, Critical: 0 } }
        m.total += z.total
        for (const b of RISK_BANDS) m.byBand[b] += z.byBand[b]
        merged.set(z.zone, m)
      }
    }
    return [...merged.values()].sort((a, b) => a.zone.localeCompare(b.zone))
  }, [rows, view, thresholds, bumpsKey(bumps), layers]) // eslint-disable-line react-hooks/exhaustive-deps

  const onDsCreated = (layerId: string) => (ds: DataSource) => {
    if (dsRef.current[layerId] !== ds) {
      dsRef.current[layerId] = ds as QueriableDataSource
      setDsVersion(v => v + 1)
    }
  }
  // Re-query when another widget changes the data source's filter (not on our own changes).
  const onInfoChange = (info: IMDataSourceInfo, prev?: IMDataSourceInfo) => {
    if (info?.status === DataSourceStatus.LoadError) { setStatus('error') }
    if (prev && info?.widgetQueries !== prev.widgetQueries) {
      const others = (q?: IMDataSourceInfo['widgetQueries']) => JSON.stringify(q ? Object.keys(q).filter(k => k !== id).map(k => [k, q[k]]) : [])
      if (others(info.widgetQueries) !== others(prev.widgetQueries)) setRefreshKey(k => k + 1)
    }
  }

  if (!useDataSources?.length || layers.length === 0) {
    return <WidgetPlaceholder widgetId={id} icon={require('../../icon.svg')} message={translate('rmNotConfigured')} />
  }

  const views: MatrixView[] = ['ALL', ...Array.from(new Set(layers.map(l => l.assetType)))]
  const viewLabel = (v: MatrixView) => v === 'ALL' ? translate('rmAll') : (layers.find(l => l.assetType === v)?.label ?? v)
  const chipCells = selected.map(k => k.replace(/^L(\d)C(\d)$/, '$1×$2')).join(', ')

  return (
    <div className='widget-risk-matrix jimu-widget' css={styles} aria-label={props.label}>
      {useDataSources.map(u => (
        <DataSourceComponent key={u.dataSourceId} useDataSource={u} widgetId={id}
          onDataSourceCreated={onDsCreated(u.dataSourceId)} onDataSourceInfoChange={onInfoChange}
          onCreateDataSourceFailed={() => { setStatus('error') }} />
      ))}
      <div className='rm-head'>
        <h2>{translate(display === 'zones' ? 'rmTitleZones' : 'rmTitle')}</h2>
        {views.length > 2 && (
          <div className='rm-toggle' role='group' aria-label={translate('rmShow')}>
            {views.map(v => (
              <button key={v} type='button' aria-pressed={view === v} onClick={() => { setView(v) }}>{viewLabel(v)}</button>
            ))}
          </div>
        )}
      </div>

      {display === 'zones' && selectedZones.length > 0 && (
        <div className='rm-chip' role='status'>
          <span>{translate('rmFilterActive', { cells: selectedZones.join(', ') })}</span>
          <button type='button' onClick={() => { setSelectedZones([]) }}>{translate('rmClear')}</button>
        </div>
      )}
      {display === 'matrix' && selected.length > 0 && (
        <div className='rm-chip' role='status'>
          <span>{translate('rmFilterActive', { cells: chipCells })}</span>
          <button type='button' onClick={() => { setSelected([]) }}>{translate('rmClear')}</button>
        </div>
      )}

      {bumpedZones.length > 0 && (
        <p className='rm-note' role='status'>{translate('rmTelemetryNote', { zones: bumpedZones.join(', ') })}</p>
      )}

      {status === 'loading' && Object.keys(rows).length === 0 && (
        <div className='rm-state' role='status' aria-live='polite'><Loading /> <span className='sr-only'>{translate('rmLoading')}</span></div>
      )}
      {status === 'error' && (
        <div className='rm-state' role='alert'>
          <p>{translate('rmError', { message: error })}</p>
          <button type='button' onClick={() => { setRefreshKey(k => k + 1) }}>{translate('rmRetry')}</button>
        </div>
      )}
      {status === 'ready' && result.total === 0 && <p className='rm-state' role='status'>{translate('rmEmpty')}</p>}
      {display === 'zones' && (status === 'ready' || Object.keys(rows).length > 0) && zoneRows.length > 0 && (
        <table className='rm-zones'>
          <caption className='sr-only'>{translate('rmTitleZones')}</caption>
          <thead>
            <tr>
              <th scope='col'>{translate('rmZone')}</th>
              {[...RISK_BANDS].reverse().map(b => <th key={b} scope='col'><span className='rm-swatch' style={{ background: colors[b] }} aria-hidden='true' /> {bandLabel(b)}</th>)}
              <th scope='col'>{translate('rmZoneTotal')}</th>
            </tr>
          </thead>
          <tbody>
            {zoneRows.map(z => (
              <tr key={z.zone}>
                <th scope='row'>
                  <button type='button' aria-pressed={selectedZones.includes(z.zone)} aria-label={translate('rmZoneFilter', { zone: z.zone || '-' })}
                    onClick={() => { setSelectedZones(s => (s.includes(z.zone) ? s.filter(x => x !== z.zone) : [...s, z.zone])) }}>
                    {z.zone || '-'}{bumps[z.zone] > 0 ? ' ▲' : ''}
                  </button>
                </th>
                {[...RISK_BANDS].reverse().map(b => <td key={b} className={b === 'Critical' && z.byBand[b] > 0 ? 'rm-hot' : ''}>{z.byBand[b].toLocaleString()}</td>)}
                <td>{z.total.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {display === 'matrix' && (status === 'ready' || (status === 'loading' && Object.keys(rows).length > 0)) && (
        <MatrixGrid
          result={status === 'ready' || Object.keys(rows).length ? result : EMPTY}
          thresholds={thresholds}
          colors={colors}
          bandLabel={bandLabel}
          selected={selected}
          onToggle={cell => { setSelected(s => toggleCell(s, cell)) }}
          translate={translate}
        />
      )}
      <p className='rm-foot'>{translate('rmSynthetic')}{bumpedZones.length > 0 ? ` · ${translate('rmSimulated')}` : ''}</p>
      <span className='sr-only' aria-live='polite'>{RISK_BANDS.map(b => `${bandLabel(b)} ${result.byBand[b]}`).join(', ')}</span>
    </div>
  )
}
