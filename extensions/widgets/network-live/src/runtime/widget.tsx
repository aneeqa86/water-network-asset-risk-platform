import { React, css, hooks, getAppStore, appActions, type AllWidgetProps } from 'jimu-core'
import { JimuMapViewComponent, type JimuMapView } from 'jimu-arcgis'
import {
  LIVE_STATE_KEY, LIVE_STATE_WIDGET_ID, bumpsKey, rewriteZoneBumps, snapshot, sparklinePath, tickAt, zoneBumps,
  type LiveZoneState, type TelemetrySettings, type ZoneSim, type ZoneSnapshot, type ZoneStatus
} from 'widgets/shared-code/water'
import type { IMConfig } from '../config'
import defaultMessages from './translations/default'

interface AlertEntry { key: string, tick: number, zone: string, status: ZoneStatus }

const styles = css`
  display: flex; flex-direction: column; gap: 8px; padding: 12px; height: 100%; overflow: auto;
  background: var(--sys-color-surface-paper); color: var(--sys-color-surface-paper-text); font-family: var(--sys-typography-body-font-family); font-size: 0.875rem;
  .nl-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
  .nl-head h2 { font-size: 1rem; margin: 0; }
  .nl-badge { font-size: 0.75rem; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--sys-color-warning-light); color: var(--sys-color-warning-dark); border: 1px solid var(--sys-color-warning-main); }
  .nl-note { margin: 0; font-size: 0.75rem; opacity: 0.85; }
  .nl-bar { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 0.8125rem; }
  .nl-btn { min-height: 32px; padding: 4px 10px; border: 1px solid var(--sys-color-divider-primary); border-radius: var(--sys-shape-1, 4px); background: transparent; color: inherit; cursor: pointer; font: inherit; }
  .nl-btn:focus-visible, .nl-zone:focus-visible { outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 1px; }
  .nl-zones { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 6px; }
  .nl-zone { width: 100%; text-align: start; padding: 6px 8px; border: 1px solid var(--sys-color-divider-secondary); border-radius: var(--sys-shape-2, 6px);
    background: var(--sys-color-surface-paper); color: inherit; cursor: pointer; font: inherit; display: flex; flex-direction: column; gap: 2px; }
  .nl-zone[aria-pressed='true'] { border-color: var(--sys-color-primary-main); box-shadow: inset 0 0 0 1px var(--sys-color-primary-main); }
  .nl-zone[data-status='low'], .nl-zone[data-status='high'] { border-color: var(--sys-color-error-main); }
  .nl-name { font-weight: 600; font-size: 0.8125rem; }
  .nl-value { font-size: 1.125rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .nl-status { font-size: 0.75rem; }
  .nl-status[data-status='low'], .nl-status[data-status='high'] { color: var(--sys-color-error-dark); font-weight: 600; }
  .nl-spark path { fill: none; stroke: var(--sys-color-primary-main); stroke-width: 1.5; }
  .nl-spark line { stroke: var(--sys-color-error-main); stroke-dasharray: 3 3; stroke-width: 1; }
  .nl-detail { border-top: 1px solid var(--sys-color-divider-secondary); padding-top: 6px; }
  .nl-detail h3 { font-size: 0.9375rem; margin: 0 0 4px; }
  .nl-alerts { list-style: none; padding: 0; margin: 0; font-size: 0.8125rem; display: flex; flex-direction: column; gap: 2px; max-height: 10rem; overflow: auto; }
  .nl-foot { margin-top: auto; font-size: 0.6875rem; opacity: 0.8; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`

function simTime (tick: number, s: TelemetrySettings): string {
  const minutes = ((tick * s.simMinutesPerTick) % 1440 + 1440) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function Spark (props: { z: ZoneSnapshot, s: TelemetrySettings, width: number, height: number, label: string }) {
  const { z, s, width, height } = props
  const min = Math.min(s.lowAlertBar - 0.5, ...z.readings.map(r => r.bar))
  const max = Math.max(s.highAlertBar + 0.5, ...z.readings.map(r => r.bar))
  const y = (bar: number) => height - ((bar - min) / (max - min)) * height
  return (
    <svg className='nl-spark' width='100%' height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio='none' role='img' aria-label={props.label}>
      <line x1={0} x2={width} y1={y(s.lowAlertBar)} y2={y(s.lowAlertBar)} />
      <line x1={0} x2={width} y1={y(s.highAlertBar)} y2={y(s.highAlertBar)} />
      <path d={sparklinePath(z.readings, width, height, min, max)} vectorEffect='non-scaling-stroke' />
    </svg>
  )
}

export default function Widget (props: AllWidgetProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, id } = props
  const settings = React.useMemo(() => config.telemetry.asMutable() as TelemetrySettings, [config.telemetry])
  const zones = React.useMemo(() => config.zones.asMutable({ deep: true }) as ZoneSim[], [config.zones])
  const [tick, setTick] = React.useState(() => tickAt(Date.now(), settings))
  const [paused, setPaused] = React.useState(false)
  const [selected, setSelected] = React.useState<string>(zones[0]?.code ?? '')
  const [alerts, setAlerts] = React.useState<AlertEntry[]>([])
  const prevStatus = React.useRef<{ [key: string]: ZoneStatus }>({})
  const [jimuMapView, setJimuMapView] = React.useState<JimuMapView>()

  // Clock: one tick per interval, paused when hidden or by the user (WCAG 2.2.2).
  React.useEffect(() => {
    if (paused) return
    setTick(tickAt(Date.now(), settings))
    const h = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      setTick(tickAt(Date.now(), settings))
    }, settings.intervalSeconds * 1000)
    return () => { clearInterval(h) }
  }, [paused, settings])

  const snap = React.useMemo(() => snapshot(zones, tick, settings), [zones, tick, settings])
  const bumps = React.useMemo(() => zoneBumps(snap, config.alertLikelihoodBump), [snap, config.alertLikelihoodBump])
  const key = bumpsKey(bumps)

  // Alert log on status transitions.
  React.useEffect(() => {
    const entries: AlertEntry[] = []
    for (const z of snap) {
      const before = prevStatus.current[z.zone.code]
      if (before !== undefined && before !== z.status) entries.push({ key: `${z.zone.code}-${tick}`, tick, zone: z.zone.code, status: z.status })
      prevStatus.current[z.zone.code] = z.status
    }
    if (entries.length) setAlerts(a => [...entries, ...a].slice(0, 20))
  }, [snap, tick])

  // Publish bumps to app state for the Risk Matrix (only when they change).
  React.useEffect(() => {
    const state: LiveZoneState = { bumps, statuses: Object.fromEntries(snap.map(z => [z.zone.code, z.status])), tick, simulated: true }
    getAppStore().dispatch(appActions.widgetStatePropChange(LIVE_STATE_WIDGET_ID, LIVE_STATE_KEY, state))
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => () => {
    getAppStore().dispatch(appActions.widgetStatePropChange(LIVE_STATE_WIDGET_ID, LIVE_STATE_KEY, { bumps: {}, statuses: {}, tick: 0, simulated: true }))
  }, [])

  // Keep the map renderer in step: rewrite the zone-bumps block in any renderer that has one.
  React.useEffect(() => {
    const view = jimuMapView?.view
    if (!config.rewriteRenderers || !view?.map) return
    view.map.allLayers.forEach((layer: any) => {
      const r = layer?.renderer
      if (!r?.valueExpression) return
      const next = rewriteZoneBumps(r.valueExpression as string, bumps)
      if (next === null || next === r.valueExpression) return
      const clone = r.clone()
      clone.valueExpression = next
      layer.renderer = clone
    })
  }, [jimuMapView, key, config.rewriteRenderers]) // eslint-disable-line react-hooks/exhaustive-deps

  const statusText = (s: ZoneStatus) => translate(s === 'low' ? 'nlLow' : s === 'high' ? 'nlHigh' : 'nlNormal')
  const zoneName = (code: string) => zones.find(z => z.code === code)?.name ?? code
  const detail = snap.find(z => z.zone.code === selected) ?? snap[0]
  const trendLabel = (z: ZoneSnapshot) => translate('nlTrend', {
    zone: z.zone.name ?? z.zone.code, latest: z.latest.toFixed(2),
    min: Math.min(...z.readings.map(r => r.bar)).toFixed(2), max: Math.max(...z.readings.map(r => r.bar)).toFixed(2), status: statusText(z.status)
  })

  return (
    <div className='widget-network-live jimu-widget' css={styles} aria-label={props.label}>
      {props.useMapWidgetIds?.[0] && <JimuMapViewComponent useMapWidgetId={props.useMapWidgetIds[0]} onActiveViewChange={setJimuMapView} />}
      <div className='nl-head'>
        <h2>{translate('nlTitle')}</h2>
        <span className='nl-badge'>{translate('nlSimulated')}</span>
      </div>
      <p className='nl-note'>{translate('nlSimulatedNote')}</p>
      <div className='nl-bar'>
        <span>{translate('nlSimTime', { time: simTime(tick, settings) })}{paused ? ` · ${translate('nlPaused')}` : ''}</span>
        <button type='button' className='nl-btn' aria-pressed={paused} onClick={() => { setPaused(p => !p) }}>{translate(paused ? 'nlResume' : 'nlPause')}</button>
      </div>

      {zones.length === 0
        ? <p>{translate('nlNoZones')}</p>
        : (
          <ul className='nl-zones'>
            {snap.map(z => (
              <li key={z.zone.code}>
                <button type='button' className='nl-zone' data-status={z.status} aria-pressed={selected === z.zone.code}
                  aria-label={`${translate('nlSelectZone', { zone: z.zone.name ?? z.zone.code })}. ${translate('nlLatest', { value: z.latest.toFixed(2) })}, ${statusText(z.status)}`}
                  onClick={() => { setSelected(z.zone.code) }}>
                  <span className='nl-name'>{z.zone.code}</span>
                  <span className='nl-value'>{translate('nlLatest', { value: z.latest.toFixed(2) })}</span>
                  <span className='nl-status' data-status={z.status}>{statusText(z.status)}</span>
                  <Spark z={z} s={settings} width={120} height={28} label={trendLabel(z)} />
                </button>
              </li>
            ))}
          </ul>
          )}

      {detail && (
        <section className='nl-detail' aria-labelledby={`${id}-detail`}>
          <h3 id={`${id}-detail`}>{translate('nlZone', { name: detail.zone.name ?? detail.zone.code, code: detail.zone.code })}</h3>
          <Spark z={detail} s={settings} width={300} height={80} label={trendLabel(detail)} />
          <p className='nl-note'>{translate('nlNominal', { value: detail.zone.nominalBar.toFixed(1) })}. {translate('nlThresholds', { low: settings.lowAlertBar, high: settings.highAlertBar, n: settings.sustainTicks })}</p>
        </section>
      )}

      <section aria-labelledby={`${id}-alerts`}>
        <h3 id={`${id}-alerts`} style={{ fontSize: '0.9375rem', margin: '4px 0' }}>{translate('nlAlerts')}</h3>
        <ul className='nl-alerts' aria-live='polite'>
          {alerts.length === 0 && <li>{translate('nlNoAlerts')}</li>}
          {alerts.map(a => (
            <li key={a.key}>
              {a.status === 'normal'
                ? translate('nlAlertCleared', { time: simTime(a.tick, settings), zone: zoneName(a.zone) })
                : translate('nlAlertRaised', { time: simTime(a.tick, settings), zone: zoneName(a.zone), status: statusText(a.status), bump: config.alertLikelihoodBump })}
            </li>
          ))}
        </ul>
      </section>
      <p className='nl-foot'>{translate('nlSimulated')}</p>
    </div>
  )
}
