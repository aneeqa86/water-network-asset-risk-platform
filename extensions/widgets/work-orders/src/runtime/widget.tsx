import {
  React, Immutable, css, hooks, ReactRedux, DataSourceComponent, type AllWidgetProps, type DataSource, type IMDataSourceInfo, type IMState
} from 'jimu-core'
import { Loading, WidgetPlaceholder } from 'jimu-ui'
import type { AssetRef, AssetType, DemoDataService } from 'widgets/shared-code/water'
import type { AssetLayer, IMConfig } from '../config'
import { AssetPanel } from './asset-panel'
import { Board } from './board'
import { useWaterService } from './use-service'
import defaultMessages from './translations/default'

const styles = css`
  display: flex; flex-direction: column; gap: 8px; padding: 12px; height: 100%; overflow: auto;
  background: var(--sys-color-surface-paper); color: var(--sys-color-surface-paper-text); font-family: var(--sys-typography-body-font-family);
  font-size: 0.875rem;
  h2 { font-size: 1rem; margin: 0; } h3 { font-size: 0.9375rem; margin: 4px 0; } h4 { font-size: 0.8125rem; margin: 4px 0; }
  .wo-banner { margin: 0; padding: 6px 10px; border-radius: var(--sys-shape-1, 4px); border-inline-start: 4px solid; }
  .wo-banner.demo { background: var(--sys-color-warning-light); color: var(--sys-color-warning-dark); border-color: var(--sys-color-warning-main); }
  .wo-banner.live { background: var(--sys-color-success-light); color: var(--sys-color-success-dark); border-color: var(--sys-color-success-main); }
  .wo-toolbar, .wo-actions, .wo-card-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .wo-btn { display: inline-flex; align-items: center; min-height: 32px; padding: 4px 10px; border: 1px solid var(--sys-color-divider-primary);
    border-radius: var(--sys-shape-1, 4px); background: var(--sys-color-surface-paper); color: inherit; cursor: pointer; text-decoration: none; font: inherit; }
  .wo-primary { background: var(--sys-color-primary-main); color: var(--sys-color-primary-text, #fff); border-color: var(--sys-color-primary-main); }
  .wo-btn:focus-visible, .wo-tabs button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible {
    outline: 3px solid var(--sys-color-action-focus, #005fcc); outline-offset: 1px; }
  .wo-tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--sys-color-divider-secondary); }
  .wo-tabs button { border: 0; background: transparent; color: inherit; padding: 6px 10px; cursor: pointer; font: inherit; border-bottom: 3px solid transparent; }
  .wo-tabs button[aria-selected='true'] { border-bottom-color: var(--sys-color-primary-main); font-weight: 600; }
  .wo-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .wo-list li { padding: 6px 8px; border: 1px solid var(--sys-color-divider-secondary); border-radius: var(--sys-shape-1, 4px); }
  .wo-row { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .wo-muted { opacity: 0.85; font-size: 0.8125rem; }
  .wo-overdue { color: var(--sys-color-error-dark); font-weight: 600; }
  .wo-pill { font-size: 0.75rem; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; }
  .wo-P1 { color: var(--sys-color-error-dark); } .wo-P2 { color: var(--sys-color-warning-dark); }
  .wo-form { display: flex; flex-direction: column; gap: 8px; padding: 8px; border: 1px solid var(--sys-color-divider-primary); border-radius: var(--sys-shape-2, 6px); }
  .wo-field { display: flex; flex-direction: column; gap: 2px; border: 0; padding: 0; margin: 0; }
  .wo-field input, .wo-field select, .wo-field textarea, .wo-card-actions input, .wo-card-actions select {
    font: inherit; padding: 4px 6px; border: 1px solid var(--sys-color-divider-input-field, #949494); border-radius: var(--sys-shape-input-field, 2px);
    background: var(--sys-color-action-input-field, #fff); color: var(--sys-color-action-input-field-text, inherit); }
  [aria-invalid='true'] { border-color: var(--sys-color-error-main) !important; }
  .wo-err { color: var(--sys-color-error-dark); font-size: 0.8125rem; }
  .wo-checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 2px 8px; }
  .wo-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: 8px; }
  .wo-column { background: var(--sys-color-surface-background); padding: 6px; border-radius: var(--sys-shape-2, 6px); }
  .wo-count { font-weight: 400; opacity: 0.8; }
  .wo-empty { opacity: 0.85; }
  .wo-foot { margin-top: auto; font-size: 0.6875rem; opacity: 0.8; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`

function assetFromRecord (layer: AssetLayer, data: { [key: string]: unknown }): AssetRef | null {
  const id = data[layer.assetIdField]
  if (!id) return null
  const guid = data[layer.globalIdField]
  return { assetId: String(id as string | number), assetType: layer.assetType as AssetType, assetGuid: guid ? String(guid as string) : null }
}

export default function Widget (props: AllWidgetProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, id, useDataSources } = props
  const portalUrl = ReactRedux.useSelector((s: IMState) => s.portalUrl) ?? ''
  const { service, reason, username } = useWaterService(config, portalUrl)
  const [asset, setAsset] = React.useState<AssetRef | null>(null)
  const [message, setMessage] = React.useState('')
  const dsRef = React.useRef<{ [key: string]: DataSource }>({})
  const layers = (config.assetLayers?.asMutable?.({ deep: true }) ?? []) as AssetLayer[]

  const onSelection = (layer: AssetLayer) => (info: IMDataSourceInfo, prev?: IMDataSourceInfo) => {
    if (info?.selectedIds === prev?.selectedIds) return
    const ds = dsRef.current[layer.dataSourceId]
    const rec = ds?.getSelectedRecords?.()?.[0]
    if (rec) {
      const a = assetFromRecord(layer, rec.getData())
      if (a) setAsset(a)
    } else if (asset?.assetType === layer.assetType && !(info?.selectedIds?.length)) {
      setAsset(null)
    }
  }

  if (!useDataSources?.length && config.mode === 'asset') {
    return <WidgetPlaceholder widgetId={id} icon={require('../../icon.svg')} message={translate('woNotConfigured')} />
  }

  const pending = service?.mode === 'demo' ? (service as DemoDataService).pendingChanges : 0

  return (
    <div className='widget-work-orders jimu-widget' css={styles} aria-label={props.label}>
      {layers.map(l => {
        const u = useDataSources?.find(x => x.dataSourceId === l.dataSourceId)
        return u
          ? <DataSourceComponent key={l.dataSourceId} useDataSource={Immutable(u)} widgetId={id}
              onDataSourceCreated={ds => { dsRef.current[l.dataSourceId] = ds }} onDataSourceInfoChange={onSelection(l)} />
          : null
      })}
      {/* Tables are created so the demo service can read them through the data source. */}
      {[config.inspectionsDataSourceId, config.workOrdersDataSourceId].filter(Boolean).map(dsId => {
        const u = useDataSources?.find(x => x.dataSourceId === dsId)
        return u ? <DataSourceComponent key={dsId} useDataSource={Immutable(u)} widgetId={id} /> : null
      })}

      <h2>{translate(config.mode === 'board' ? 'woTitleBoard' : 'woTitleAsset')}</h2>

      {reason === 'checking' && <div role='status'><Loading /><span className='sr-only'>{translate('woChecking')}</span></div>}
      {service?.mode === 'demo' && (
        <p className='wo-banner demo' role='status'>
          {translate('woDemoBanner')}{pending > 0 ? ` ${translate('woDemoPending', { count: pending })}` : ''}
        </p>
      )}
      {service?.mode === 'live' && <p className='wo-banner live' role='status'>{translate('woLiveBanner', { user: username })}</p>}

      <p className='sr-only' role='status' aria-live='polite'>{message}</p>
      {message && <p className='wo-muted' aria-hidden='true'>{message}</p>}

      {service && config.mode === 'asset' && (
        <AssetPanel asset={asset} service={service} config={config} portalUrl={portalUrl} username={username} translate={translate}
          widgetId={id} onSaved={setMessage} />
      )}
      {service && config.mode === 'board' && <Board service={service} config={config} translate={translate} widgetId={id} onMessage={setMessage} />}

      <p className='wo-foot'>{translate('woSynthetic')}</p>
    </div>
  )
}
