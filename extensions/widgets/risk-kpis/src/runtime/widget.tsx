import {
  React, Immutable, css, hooks, DataSourceComponent, type AllWidgetProps, type DataSource, type QueriableDataSource, type QueryParams
} from 'jimu-core'
import { Loading, WidgetPlaceholder } from 'jimu-ui'
import {
  RISK_BANDS, addBandCounts, emptyKpis, highRiskWhere, metresToKm, openWorkOrdersWhere, overdueInspectionWhere, overdueWorkOrdersWhere,
  type KpiValues
} from 'widgets/shared-code/water'
import type { IMConfig, KpiLayer } from '../config'
import defaultMessages from './translations/default'

const styles = css`
  height: 100%; overflow: auto; padding: 8px 12px; background: var(--sys-color-surface-paper); color: var(--sys-color-surface-paper-text);
  font-family: var(--sys-typography-body-font-family); font-size: 0.8125rem;
  .kp-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .kp-head h2 { font-size: 0.9375rem; margin: 0; }
  .kp-head button { border: 1px solid var(--sys-color-divider-primary); border-radius: var(--sys-shape-1, 4px); background: transparent; color: inherit; cursor: pointer; padding: 2px 8px; font: inherit; }
  .kp-head button:focus-visible { outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 1px; }
  .kp-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: 8px; margin: 6px 0 0; padding: 0; list-style: none; }
  .kp-tile { border: 1px solid var(--sys-color-divider-secondary); border-radius: var(--sys-shape-2, 6px); padding: 6px 8px; }
  .kp-label { font-size: 0.75rem; opacity: 0.9; margin: 0 0 2px; }
  .kp-value { font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; margin: 0; }
  .kp-bands { display: flex; gap: 8px; flex-wrap: wrap; margin: 0; padding: 0; list-style: none; }
  .kp-bands li { display: inline-flex; align-items: center; gap: 3px; }
  .kp-swatch { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
  .kp-sub { font-size: 0.75rem; margin: 2px 0 0; opacity: 0.9; }
  .kp-foot { font-size: 0.6875rem; opacity: 0.8; margin: 4px 0 0; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`

const TYPE_LABEL = { PIPE: 'kpPipe', VALVE: 'kpValve', HYDRANT: 'kpHydrant' } as const

async function stat (ds: QueriableDataSource, where: string, type: 'count' | 'sum', field: string, groupBy?: string): Promise<Array<{ [key: string]: unknown }>> {
  const res = await ds.query({
    where,
    outStatistics: [{ statisticType: type, onStatisticField: field, outStatisticFieldName: 'kp_value' }],
    ...(groupBy ? { groupByFieldsForStatistics: [groupBy] } : {}),
    returnGeometry: false
  } as QueryParams)
  return (res.records ?? []).map(r => r.getData())
}

export default function Widget (props: AllWidgetProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, id, useDataSources } = props
  const layers = (config.layers?.asMutable?.({ deep: true }) ?? []) as KpiLayer[]
  const dsRef = React.useRef<{ [key: string]: QueriableDataSource }>({})
  const [ready, setReady] = React.useState(0)
  const [kpis, setKpis] = React.useState<KpiValues | null>(null)
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = React.useState('')
  const [refresh, setRefresh] = React.useState(0)

  React.useEffect(() => {
    const needed = [...layers.map(l => l.dataSourceId), config.workOrdersDataSourceId].filter(Boolean)
    if (!needed.every(n => dsRef.current[n])) return
    let cancelled = false
    const now = Date.now()
    setStatus('loading')
    ;(async () => {
      let k = emptyKpis()
      for (const l of layers) {
        const ds = dsRef.current[l.dataSourceId]
        const bands = await stat(ds, '1=1', 'count', l.bandField, l.bandField)
        k = addBandCounts(k, l.assetType, bands.map(r => ({ band: r[l.bandField], count: r.kp_value })))
        const overdue = await stat(ds, overdueInspectionWhere(l.lastInspectedField, l.statusField, config.inspectionIntervalYears[l.assetType] ?? 1, now), 'count', l.bandField)
        k = { ...k, overdueInspections: { ...k.overdueInspections, [l.assetType]: Number(overdue[0]?.kp_value ?? 0) } }
        if (l.lengthField) {
          const len = await stat(ds, highRiskWhere(l.bandField), 'sum', l.lengthField)
          k = { ...k, highRiskPipeKm: k.highRiskPipeKm + metresToKm(len[0]?.kp_value) }
        }
      }
      const wo = dsRef.current[config.workOrdersDataSourceId]
      if (wo) {
        const open = await stat(wo, openWorkOrdersWhere(config.woStatusField), 'count', config.woStatusField)
        const late = await stat(wo, overdueWorkOrdersWhere(config.woStatusField, config.woDueField, now), 'count', config.woStatusField)
        k = { ...k, openWorkOrders: Number(open[0]?.kp_value ?? 0), overdueWorkOrders: Number(late[0]?.kp_value ?? 0) }
      }
      if (!cancelled) { setKpis(k); setStatus('ready') }
    })().catch((e: Error) => { if (!cancelled) { setError(e?.message ?? ''); setStatus('error') } })
    return () => { cancelled = true }
  }, [ready, refresh]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!useDataSources?.length || layers.length === 0) {
    return <WidgetPlaceholder widgetId={id} icon={require('../../icon.svg')} message={translate('kpTitle')} />
  }

  const onCreated = (dsId: string) => (ds: DataSource) => {
    if (dsRef.current[dsId] !== ds) { dsRef.current[dsId] = ds as QueriableDataSource; setReady(r => r + 1) }
  }
  const overdueTotal = kpis ? Object.values(kpis.overdueInspections).reduce((a, b) => a + (b ?? 0), 0) : 0
  const bandLabel = (b: string) => translate(`kp${b}`)

  return (
    <section className='widget-risk-kpis jimu-widget' css={styles} aria-labelledby={`${id}-title`}>
      {useDataSources.map(u => (
        <DataSourceComponent key={u.dataSourceId} useDataSource={Immutable(u)} widgetId={id} onDataSourceCreated={onCreated(u.dataSourceId)} />
      ))}
      <div className='kp-head'>
        <h2 id={`${id}-title`}>{translate('kpTitle')}</h2>
        <button type='button' onClick={() => { setRefresh(r => r + 1) }} aria-label={translate('kpRefresh')}>↻</button>
      </div>
      {status === 'loading' && !kpis && <div role='status'><Loading /><span className='sr-only'>{translate('kpLoading')}</span></div>}
      {status === 'error' && <p role='alert'>{translate('kpError', { message: error })}</p>}
      {kpis && (
        <ul className='kp-grid' aria-live='polite'>
          <li className='kp-tile'>
            <p className='kp-label'>{translate('kpByBand')}</p>
            <ul className='kp-bands'>
              {[...RISK_BANDS].reverse().map(b => (
                <li key={b}><span className='kp-swatch' style={{ background: config.colors[b] }} aria-hidden='true' />{bandLabel(b)} <strong>{kpis.byBand[b].toLocaleString()}</strong></li>
              ))}
            </ul>
          </li>
          <li className='kp-tile'>
            <p className='kp-label'>{translate('kpOverdueInsp')}</p>
            <p className='kp-value'>{overdueTotal.toLocaleString()}</p>
            <p className='kp-sub'>{layers.map(l => `${translate(TYPE_LABEL[l.assetType])} ${(kpis.overdueInspections[l.assetType] ?? 0).toLocaleString()}`).join(' · ')}</p>
          </li>
          <li className='kp-tile'>
            <p className='kp-label'>{translate('kpBacklog')}</p>
            <p className='kp-value'>{kpis.openWorkOrders.toLocaleString()}</p>
            <p className='kp-sub'>{translate('kpBacklogValue', { open: kpis.openWorkOrders, overdue: kpis.overdueWorkOrders })}</p>
          </li>
          <li className='kp-tile'>
            <p className='kp-label'>{translate('kpHighRiskKm')}</p>
            <p className='kp-value'>{translate('kpKm', { value: kpis.highRiskPipeKm.toFixed(1) })}</p>
          </li>
        </ul>
      )}
      <p className='kp-foot'>{translate('kpWholeNetwork')}</p>
    </section>
  )
}
