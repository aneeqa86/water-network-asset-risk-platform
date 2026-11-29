import { React } from 'jimu-core'
import { Loading } from 'jimu-ui'
import {
  CLOSED_STATUSES, WORK_ORDER_STATUSES, compareWorkOrders, daysOverdue, isOverdue, isValid, validateWorkOrder,
  type WaterDataService, type WorkOrder
} from 'widgets/shared-code/water'
import type { IMConfig } from '../config'
import { toDateInput } from './forms'

type T = (id: string, values?: { [key: string]: unknown }) => string

export interface BoardProps {
  service: WaterDataService
  config: IMConfig
  translate: T
  widgetId: string
  onMessage: (msg: string) => void
}

const OPEN_STATUSES = WORK_ORDER_STATUSES.filter(s => !CLOSED_STATUSES.includes(s))

/** Supervisor board: open work grouped by status, assignment and status changes, overdue list. */
export function Board (p: BoardProps): React.ReactElement {
  const { service, translate, config } = p
  const [rows, setRows] = React.useState<WorkOrder[]>([])
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = React.useState('')
  const [reload, setReload] = React.useState(0)
  const [busyId, setBusyId] = React.useState('')
  const now = Date.now()

  React.useEffect(() => {
    let cancelled = false
    setStatus('loading')
    service.listWorkOrders({ statuses: [...OPEN_STATUSES], max: 2000 })
      .then(r => { if (!cancelled) { setRows(r.sort(compareWorkOrders(Date.now()))); setStatus('ready') } })
      .catch((e: Error) => { if (!cancelled) { setError(e?.message ?? ''); setStatus('error') } })
    return () => { cancelled = true }
  }, [service, reload])

  const update = async (w: WorkOrder, patch: Partial<WorkOrder>) => {
    const next = { ...w, ...patch }
    const errs = validateWorkOrder(next, now, config.allowedTypes.asMutable(), config.allowedPriorities.asMutable())
    // Existing records may carry dates in the past; only block on assignment and status rules here.
    delete errs.dueOn
    if (!isValid(errs)) { p.onMessage(translate('woUpdateFailed', { id: w.workorderId, message: Object.values(errs).map(e => translate(e)).join(' ') })); return }
    setBusyId(w.workorderId)
    try {
      const saved = await service.updateWorkOrder(w, patch)
      setRows(rs => rs.map(r => (r.workorderId === w.workorderId ? saved : r)).filter(r => !CLOSED_STATUSES.includes(r.status)).sort(compareWorkOrders(Date.now())))
      p.onMessage(translate(service.mode === 'demo' ? 'woSavedDemo' : 'woSaved', { id: w.workorderId }))
    } catch (e) {
      p.onMessage(translate('woUpdateFailed', { id: w.workorderId, message: (e as Error).message }))
    } finally { setBusyId('') }
  }

  if (status === 'loading') return <div role='status'><Loading /><span className='sr-only'>{translate('woLoading')}</span></div>
  if (status === 'error') {
    return <div role='alert'><p>{translate('woError', { message: error })}</p><button type='button' className='wo-btn' onClick={() => { setReload(r => r + 1) }}>{translate('woRetry')}</button></div>
  }

  const overdue = rows.filter(r => isOverdue(r, now)).sort((a, b) => daysOverdue(b, now) - daysOverdue(a, now))
  const listId = `${p.widgetId}-crews`

  return (
    <div className='wo-board'>
      <datalist id={listId}>{config.crews.map(c => <option key={c} value={c} />)}</datalist>
      <section aria-labelledby={`${p.widgetId}-overdue`}>
        <h3 id={`${p.widgetId}-overdue`}>{translate('woBoardOverdue', { count: overdue.length })}</h3>
        {overdue.length === 0
          ? <p className='wo-empty'>{translate('woNoOverdue')}</p>
          : (
            <ol className='wo-list wo-overdue-list'>
              {overdue.slice(0, 50).map(w => (
                <li key={w.workorderId}>
                  <div className='wo-row'><strong>{w.workorderId}</strong><span className='wo-overdue'>{translate('woOverdue', { days: daysOverdue(w, now) })}</span></div>
                  <div className='wo-row wo-muted'><span>{w.assetId} · {translate(w.type)}</span><span>{translate(w.priority)}</span></div>
                </li>
              ))}
            </ol>
            )}
      </section>

      <section aria-labelledby={`${p.widgetId}-open`}>
        <h3 id={`${p.widgetId}-open`}>{translate('woBoardOpen')}</h3>
        {rows.length === 0 && <p className='wo-empty'>{translate('woBoardEmpty')}</p>}
        <div className='wo-columns'>
          {OPEN_STATUSES.map(s => {
            const col = rows.filter(r => r.status === s)
            return (
              <section key={s} className='wo-column' aria-label={`${translate(s)} (${col.length})`}>
                <h4>{translate(s)} <span className='wo-count'>{col.length}</span></h4>
                <ul className='wo-list'>
                  {col.slice(0, 40).map(w => (
                    <li key={w.workorderId} aria-busy={busyId === w.workorderId}>
                      <div className='wo-row'><strong>{w.workorderId}</strong><span className={`wo-pill wo-${w.priority}`}>{translate(w.priority)}</span></div>
                      <div className='wo-row wo-muted'><span>{w.assetId} · {translate(w.type)}</span>
                        {isOverdue(w, now) ? <span className='wo-overdue'>{translate('woOverdue', { days: daysOverdue(w, now) })}</span> : <span>{translate('woDueOn', { date: toDateInput(w.dueOn) })}</span>}
                      </div>
                      <div className='wo-card-actions'>
                        <label>
                          <span className='sr-only'>{translate('woAssign')} {w.workorderId}</span>
                          <input type='text' list={listId} defaultValue={w.assignedTo} placeholder={translate('woAssignee')} maxLength={60}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void update(w, { assignedTo: e.currentTarget.value.trim(), status: w.status === 'OPEN' && e.currentTarget.value.trim() ? 'ASSIGNED' : w.status }) } }}
                            onBlur={e => { const v = e.currentTarget.value.trim(); if (v !== w.assignedTo) void update(w, { assignedTo: v, status: w.status === 'OPEN' && v ? 'ASSIGNED' : w.status }) }} />
                        </label>
                        <label>
                          <span className='sr-only'>{translate('woChangeStatus')} {w.workorderId}</span>
                          <select value={w.status} disabled={busyId === w.workorderId} onChange={e => { void update(w, { status: e.target.value }) }}>
                            {WORK_ORDER_STATUSES.map(st => <option key={st} value={st}>{translate(st)}</option>)}
                          </select>
                        </label>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      </section>
    </div>
  )
}
