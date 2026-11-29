import { React } from 'jimu-core'
import {
  DEFECTS, WORK_ORDER_STATUSES, defaultDueOn, isValid, newRecordId, startOfUtcDay, validateInspection, validateWorkOrder,
  type AssetRef, type Errors, type Inspection, type WorkOrder
} from 'widgets/shared-code/water'

type T = (id: string, values?: { [key: string]: unknown }) => string

const DAY = 86400000
export const toDateInput = (ms: number) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '')
export const fromDateInput = (s: string) => (s ? Date.parse(`${s}T00:00:00Z`) : NaN)

function Field (props: { id: string, label: string, error?: string, translate: T, children: React.ReactElement }) {
  const errId = `${props.id}-err`
  const child = React.cloneElement(props.children as React.ReactElement<any>, {
    id: props.id, 'aria-invalid': !!props.error, 'aria-describedby': props.error ? errId : undefined
  })
  return (
    <div className='wo-field'>
      <label htmlFor={props.id}>{props.label}</label>
      {child}
      {props.error && <span id={errId} className='wo-err'>{props.translate(props.error)}</span>}
    </div>
  )
}

export interface InspectionFormProps {
  asset: AssetRef
  defaultInspector: string
  translate: T
  idPrefix: string
  onCancel: () => void
  onSubmit: (r: Inspection) => Promise<void>
}

export function InspectionForm (p: InspectionFormProps): React.ReactElement {
  const now = Date.now()
  const [inspector, setInspector] = React.useState(p.defaultInspector)
  const [date, setDate] = React.useState(toDateInput(startOfUtcDay(now)))
  const [score, setScore] = React.useState<number | ''>('')
  const [defects, setDefects] = React.useState<string[]>([])
  const [notes, setNotes] = React.useState('')
  const [errors, setErrors] = React.useState<Errors>({})
  const [busy, setBusy] = React.useState(false)
  const firstRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => { firstRef.current?.focus() }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const draft: Inspection = {
      ...p.asset, inspectionId: newRecordId('INS', now), inspector: inspector.trim(), inspectedOn: fromDateInput(date),
      conditionScore: score === '' ? NaN : score, defects, notes: notes.trim(), source: 'APP'
    }
    const errs = validateInspection(draft, now)
    setErrors(errs)
    if (!isValid(errs)) return
    setBusy(true)
    try { await p.onSubmit(draft) } finally { setBusy(false) }
  }

  const toggleDefect = (d: string) => { setDefects(s => (s.includes(d) ? s.filter(x => x !== d) : d === 'NONE' ? ['NONE'] : [...s.filter(x => x !== 'NONE'), d])) }
  const id = (k: string) => `${p.idPrefix}-ins-${k}`

  return (
    <form className='wo-form' onSubmit={submit} noValidate aria-label={p.translate('woNewInspection')}>
      {!isValid(errors) && <p role='alert' className='wo-err'>{p.translate('woFormErrors')}</p>}
      <Field id={id('inspector')} label={p.translate('woInspector')} error={errors.inspector} translate={p.translate}>
        <input ref={firstRef} type='text' maxLength={60} value={inspector} onChange={e => { setInspector(e.target.value) }} required />
      </Field>
      <Field id={id('date')} label={p.translate('woInspectedOn')} error={errors.inspectedOn} translate={p.translate}>
        <input type='date' value={date} max={toDateInput(now)} onChange={e => { setDate(e.target.value) }} required />
      </Field>
      <Field id={id('score')} label={p.translate('woCondition')} error={errors.conditionScore} translate={p.translate}>
        <select value={score} onChange={e => { setScore(e.target.value ? Number(e.target.value) : '') }} required>
          <option value=''>—</option>
          {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </Field>
      <fieldset className='wo-field' aria-invalid={!!errors.defects} aria-describedby={errors.defects ? id('defects-err') : undefined}>
        <legend>{p.translate('woDefects')}</legend>
        <div className='wo-checks'>
          {DEFECTS.map(d => (
            <label key={d}><input type='checkbox' checked={defects.includes(d)} onChange={() => { toggleDefect(d) }} /> {p.translate(d)}</label>
          ))}
        </div>
        {errors.defects && <span id={id('defects-err')} className='wo-err'>{p.translate(errors.defects)}</span>}
      </fieldset>
      <Field id={id('notes')} label={p.translate('woNotes')} error={errors.notes} translate={p.translate}>
        <textarea rows={3} maxLength={1000} value={notes} onChange={e => { setNotes(e.target.value) }} />
      </Field>
      <div className='wo-actions'>
        <button type='button' className='wo-btn' onClick={p.onCancel}>{p.translate('woCancel')}</button>
        <button type='submit' className='wo-btn wo-primary' disabled={busy} aria-busy={busy}>{busy ? p.translate('woSaving') : p.translate('woSave')}</button>
      </div>
    </form>
  )
}

export interface WorkOrderFormProps {
  asset: AssetRef
  allowedTypes: readonly string[]
  allowedPriorities: readonly string[]
  crews: readonly string[]
  inspections: readonly Inspection[]
  translate: T
  idPrefix: string
  onCancel: () => void
  onSubmit: (r: WorkOrder) => Promise<void>
}

export function WorkOrderForm (p: WorkOrderFormProps): React.ReactElement {
  const now = Date.now()
  const [type, setType] = React.useState(p.allowedTypes.includes('REPAIR') ? 'REPAIR' : p.allowedTypes[0] ?? '')
  const [priority, setPriority] = React.useState(p.allowedPriorities.includes('P3') ? 'P3' : p.allowedPriorities[0] ?? '')
  const [status, setStatus] = React.useState('OPEN')
  const [due, setDue] = React.useState(toDateInput(defaultDueOn('P3', now)))
  const [dueTouched, setDueTouched] = React.useState(false)
  const [assignee, setAssignee] = React.useState('')
  const [inspectionId, setInspectionId] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [errors, setErrors] = React.useState<Errors>({})
  const [busy, setBusy] = React.useState(false)
  const firstRef = React.useRef<HTMLSelectElement>(null)
  React.useEffect(() => { firstRef.current?.focus() }, [])
  React.useEffect(() => { if (!dueTouched) setDue(toDateInput(defaultDueOn(priority, now))) }, [priority]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const created = startOfUtcDay(now)
    const draft: WorkOrder = {
      ...p.asset, workorderId: newRecordId('WO', now), type, priority, status, createdOn: created, dueOn: fromDateInput(due),
      assignedTo: assignee.trim(), inspectionId, description: description.trim()
    }
    const errs = validateWorkOrder(draft, now, p.allowedTypes, p.allowedPriorities)
    setErrors(errs)
    if (!isValid(errs)) return
    setBusy(true)
    try { await p.onSubmit(draft) } finally { setBusy(false) }
  }
  const id = (k: string) => `${p.idPrefix}-wo-${k}`
  const listId = id('crews')

  return (
    <form className='wo-form' onSubmit={submit} noValidate aria-label={p.translate('woNewWorkOrder')}>
      {!isValid(errors) && <p role='alert' className='wo-err'>{p.translate('woFormErrors')}</p>}
      <Field id={id('type')} label={p.translate('woType')} error={errors.type} translate={p.translate}>
        <select ref={firstRef} value={type} onChange={e => { setType(e.target.value) }}>
          {p.allowedTypes.map(t => <option key={t} value={t}>{p.translate(t)}</option>)}
        </select>
      </Field>
      <Field id={id('priority')} label={p.translate('woPriority')} error={errors.priority} translate={p.translate}>
        <select value={priority} onChange={e => { setPriority(e.target.value) }}>
          {p.allowedPriorities.map(t => <option key={t} value={t}>{p.translate(t)}</option>)}
        </select>
      </Field>
      <Field id={id('status')} label={p.translate('woStatus')} error={errors.status} translate={p.translate}>
        <select value={status} onChange={e => { setStatus(e.target.value) }}>
          {WORK_ORDER_STATUSES.filter(s => s !== 'DONE' && s !== 'CANCELLED').map(s => <option key={s} value={s}>{p.translate(s)}</option>)}
        </select>
      </Field>
      <Field id={id('due')} label={p.translate('woDue')} error={errors.dueOn} translate={p.translate}>
        <input type='date' value={due} min={toDateInput(now)} onChange={e => { setDue(e.target.value); setDueTouched(true) }} />
      </Field>
      <Field id={id('assignee')} label={p.translate('woAssignee')} error={errors.assignedTo} translate={p.translate}>
        <input type='text' list={listId} maxLength={60} value={assignee} onChange={e => { setAssignee(e.target.value) }} />
      </Field>
      <datalist id={listId}>{p.crews.map(c => <option key={c} value={c} />)}</datalist>
      {p.inspections.length > 0 && (
        <Field id={id('insp')} label={p.translate('woLinkInspection')} translate={p.translate}>
          <select value={inspectionId} onChange={e => { setInspectionId(e.target.value) }}>
            <option value=''>{p.translate('woNone')}</option>
            {p.inspections.slice(0, 20).map(i => <option key={i.inspectionId} value={i.inspectionId}>{i.inspectionId} ({toDateInput(i.inspectedOn)})</option>)}
          </select>
        </Field>
      )}
      <Field id={id('desc')} label={p.translate('woDescription')} error={errors.description} translate={p.translate}>
        <textarea rows={3} maxLength={1000} value={description} onChange={e => { setDescription(e.target.value) }} />
      </Field>
      <div className='wo-actions'>
        <button type='button' className='wo-btn' onClick={p.onCancel}>{p.translate('woCancel')}</button>
        <button type='submit' className='wo-btn wo-primary' disabled={busy} aria-busy={busy}>{busy ? p.translate('woSaving') : p.translate('woSave')}</button>
      </div>
    </form>
  )
}

export const daysBetween = (a: number, b: number) => Math.round((startOfUtcDay(b) - startOfUtcDay(a)) / DAY)
