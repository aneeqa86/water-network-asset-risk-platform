import { React } from 'jimu-core'
import { Loading } from 'jimu-ui'
import { buildSurvey123Url, daysOverdue, isOverdue, type AssetRef, type Inspection, type WaterDataService, type WorkOrder } from 'widgets/shared-code/water'
import type { IMConfig } from '../config'
import { InspectionForm, WorkOrderForm, toDateInput } from './forms'

type T = (id: string, values?: { [key: string]: unknown }) => string
type Form = null | 'inspection' | 'workorder'

export interface AssetPanelProps {
  asset: AssetRef | null
  service: WaterDataService
  config: IMConfig
  portalUrl: string
  username: string
  translate: T
  widgetId: string
  onSaved: (msg: string) => void
}

const ASSET_LABEL: { [key: string]: string } = { PIPE: 'woPipe', VALVE: 'woValve', HYDRANT: 'woHydrant' }

export function AssetPanel (p: AssetPanelProps): React.ReactElement {
  const { asset, service, config, translate } = p
  const [tab, setTab] = React.useState<'inspections' | 'workorders'>('inspections')
  const [inspections, setInspections] = React.useState<Inspection[]>([])
  const [workOrders, setWorkOrders] = React.useState<WorkOrder[]>([])
  const [status, setStatus] = React.useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [error, setError] = React.useState('')
  const [form, setForm] = React.useState<Form>(null)
  const [reload, setReload] = React.useState(0)
  const now = Date.now()

  React.useEffect(() => {
    setForm(null)
    if (!asset) { setStatus('idle'); return }
    let cancelled = false
    setStatus('loading')
    Promise.all([service.listInspections(asset.assetId), service.listWorkOrders({ assetId: asset.assetId })])
      .then(([i, w]) => { if (!cancelled) { setInspections(i); setWorkOrders(w); setStatus('ready') } })
      .catch((e: Error) => { if (!cancelled) { setError(e?.message ?? ''); setStatus('error') } })
    return () => { cancelled = true }
  }, [asset?.assetId, service, reload]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!asset) return <p className='wo-empty'>{translate('woSelectAsset')}</p>

  const surveyUrl = buildSurvey123Url(asset.assetId, asset.assetType, {
    formItemId: config.surveyFormItemId,
    open: config.surveyOpen,
    portalUrl: /\.arcgis\.com\/?$/i.test(p.portalUrl) ? null : p.portalUrl,
    assetIdQuestion: config.surveyAssetIdQuestion,
    assetTypeQuestion: config.surveyAssetTypeQuestion,
    extra: asset.assetGuid ? { asset_guid: asset.assetGuid } : undefined
  })

  const saved = (id: string) => {
    p.onSaved(translate(service.mode === 'demo' ? 'woSavedDemo' : 'woSaved', { id }))
    setForm(null)
    setReload(r => r + 1)
  }

  const submitInspection = async (r: Inspection) => {
    try { await service.addInspection(r); setTab('inspections'); saved(r.inspectionId) } catch (e) { p.onSaved(translate('woSaveFailed', { message: (e as Error).message })) }
  }
  const submitWorkOrder = async (r: WorkOrder) => {
    try { await service.addWorkOrder(r); setTab('workorders'); saved(r.workorderId) } catch (e) { p.onSaved(translate('woSaveFailed', { message: (e as Error).message })) }
  }
  const tabId = (t: string) => `${p.widgetId}-tab-${t}`

  return (
    <section className='wo-asset' aria-labelledby={`${p.widgetId}-asset-title`}>
      <h3 id={`${p.widgetId}-asset-title`} className='wo-asset-title'>{translate('woSelected', { type: translate(ASSET_LABEL[asset.assetType] ?? 'woPipe'), id: asset.assetId })}</h3>

      <div className='wo-toolbar'>
        <button type='button' className='wo-btn wo-primary' onClick={() => { setForm('inspection') }} aria-expanded={form === 'inspection'}>{translate('woNewInspection')}</button>
        <button type='button' className='wo-btn' onClick={() => { setForm('workorder') }} aria-expanded={form === 'workorder'}>{translate('woNewWorkOrder')}</button>
        {surveyUrl
          ? <a className='wo-btn' href={surveyUrl} target='_blank' rel='noopener noreferrer' title={translate('woOpenFormHint')}>{translate('woOpenForm')}</a>
          : <button type='button' className='wo-btn' title={translate('woOpenFormInApp')} onClick={() => { setForm('inspection') }}>{translate('woOpenForm')}</button>}
      </div>

      {form === 'inspection' && (
        <InspectionForm asset={asset} defaultInspector={p.username || (service.mode === 'demo' ? 'Demo visitor' : '')} translate={translate} idPrefix={p.widgetId}
          onCancel={() => { setForm(null) }} onSubmit={submitInspection} />
      )}
      {form === 'workorder' && (
        <WorkOrderForm asset={asset} allowedTypes={config.allowedTypes.asMutable()} allowedPriorities={config.allowedPriorities.asMutable()} crews={config.crews.asMutable()}
          inspections={inspections} translate={translate} idPrefix={p.widgetId} onCancel={() => { setForm(null) }} onSubmit={submitWorkOrder} />
      )}

      <div role='tablist' className='wo-tabs' aria-label={translate('woTitleAsset')}>
        {(['inspections', 'workorders'] as const).map(t => (
          <button key={t} id={tabId(t)} role='tab' type='button' aria-selected={tab === t} aria-controls={`${tabId(t)}-panel`} tabIndex={tab === t ? 0 : -1}
            onClick={() => { setTab(t) }}
            onKeyDown={e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = t === 'inspections' ? 'workorders' : 'inspections'; setTab(n); document.getElementById(tabId(n))?.focus() } }}>
            {translate(t === 'inspections' ? 'woTabInspections' : 'woTabWorkOrders', { count: t === 'inspections' ? inspections.length : workOrders.length })}
          </button>
        ))}
      </div>

      <div role='tabpanel' id={`${tabId(tab)}-panel`} aria-labelledby={tabId(tab)} className='wo-panel'>
        {status === 'loading' && <div role='status'><Loading /><span className='sr-only'>{translate('woLoading')}</span></div>}
        {status === 'error' && (
          <div role='alert'><p>{translate('woError', { message: error })}</p><button type='button' className='wo-btn' onClick={() => { setReload(r => r + 1) }}>{translate('woRetry')}</button></div>
        )}
        {status === 'ready' && tab === 'inspections' && (inspections.length === 0
          ? <p className='wo-empty'>{translate('woNoInspections')}</p>
          : (
            <ul className='wo-list'>
              {inspections.map(i => (
                <li key={i.inspectionId + (i.objectId ?? '')}>
                  <div className='wo-row'><strong>{i.inspectionId}</strong><span>{toDateInput(i.inspectedOn)}</span></div>
                  <div className='wo-row'><span className={`wo-score wo-score-${i.conditionScore}`}>{translate('woCondition').split('(')[0].trim()}: {i.conditionScore}</span><span>{i.source === 'SURVEY' ? 'Survey123' : 'App'}</span></div>
                  {i.defects.length > 0 && <div className='wo-muted'>{i.defects.map(d => translate(d)).join(', ')}</div>}
                </li>
              ))}
            </ul>
            ))}
        {status === 'ready' && tab === 'workorders' && (workOrders.length === 0
          ? <p className='wo-empty'>{translate('woNoWorkOrders')}</p>
          : (
            <ul className='wo-list'>
              {workOrders.map(w => (
                <li key={w.workorderId + (w.objectId ?? '')}>
                  <div className='wo-row'><strong>{w.workorderId}</strong><span className={`wo-pill wo-${w.priority}`}>{translate(w.priority)}</span></div>
                  <div className='wo-row'><span>{translate(w.type)} · {translate(w.status)}</span>
                    {isOverdue(w, now) ? <span className='wo-overdue'>{translate('woOverdue', { days: daysOverdue(w, now) })}</span> : <span>{translate('woDueOn', { date: toDateInput(w.dueOn) })}</span>}
                  </div>
                  {w.assignedTo && <div className='wo-muted'>{translate('woAssignee')}: {w.assignedTo}</div>}
                </li>
              ))}
            </ul>
            ))}
      </div>
    </section>
  )
}
