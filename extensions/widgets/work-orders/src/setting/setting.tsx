import { React, Immutable, hooks, DataSourceTypes, type UseDataSource, type ImmutableArray } from 'jimu-core'
import type { AllWidgetSettingProps } from 'jimu-for-builder'
import { Checkbox, NumericInput, Option, Select, Switch, TextInput } from 'jimu-ui'
import { SettingRow, SettingSection } from 'jimu-ui/advanced/setting-components'
import { DataSourceSelector } from 'jimu-ui/advanced/data-source-selector'
import { PRIORITIES, WORK_ORDER_TYPES, type AssetType } from 'widgets/shared-code/water'
import type { AssetLayer, IMConfig, WorkOrdersMode } from '../config'
import runtimeMessages from '../runtime/translations/default'
import defaultMessages from './translations/default'

const SUPPORTED = Immutable([DataSourceTypes.FeatureLayer])
const ID_RE = /^[0-9a-f]{32}$/i
type Role = 'ignore' | AssetType | 'INSPECTIONS' | 'WORKORDERS'

function guessRole (dsId: string): Role {
  const s = dsId.toLowerCase()
  if (s.includes('workorder')) return 'WORKORDERS'
  if (s.includes('inspection')) return 'INSPECTIONS'
  if (s.includes('valve')) return 'VALVE'
  if (s.includes('hydrant')) return 'HYDRANT'
  if (s.includes('pipe')) return 'PIPE'
  return 'ignore'
}

export default function Setting (props: AllWidgetSettingProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(runtimeMessages, defaultMessages)
  const { config, id, useDataSources, onSettingChange } = props
  const set = (key: string, value: unknown) => { onSettingChange({ id, config: config.set(key, value) }) }
  const setIn = (path: string[], value: unknown) => { onSettingChange({ id, config: config.setIn(path, value) }) }
  const layers = (config.assetLayers?.asMutable?.({ deep: true }) ?? []) as AssetLayer[]

  const roleOf = (dsId: string): Role => {
    if (dsId === config.inspectionsDataSourceId) return 'INSPECTIONS'
    if (dsId === config.workOrdersDataSourceId) return 'WORKORDERS'
    return layers.find(l => l.dataSourceId === dsId)?.assetType ?? 'ignore'
  }

  const applyRoles = (uds: UseDataSource[], roles: { [key: string]: Role }) => {
    let c = config
    const asset: AssetLayer[] = []
    let insp = ''
    let wo = ''
    for (const u of uds) {
      const r = roles[u.dataSourceId]
      if (r === 'INSPECTIONS') insp = u.dataSourceId
      else if (r === 'WORKORDERS') wo = u.dataSourceId
      else if (r !== 'ignore') asset.push(layers.find(l => l.dataSourceId === u.dataSourceId && l.assetType === r) ?? { dataSourceId: u.dataSourceId, assetType: r, assetIdField: 'asset_id', globalIdField: 'GlobalID' })
    }
    c = c.set('assetLayers', asset).set('inspectionsDataSourceId', insp).set('workOrdersDataSourceId', wo)
    onSettingChange({ id, useDataSources: uds as any, config: c })
  }

  const onDsChange = (uds: UseDataSource[]) => {
    const roles: { [key: string]: Role } = {}
    for (const u of uds) roles[u.dataSourceId] = (useDataSources?.some(x => x.dataSourceId === u.dataSourceId) ? roleOf(u.dataSourceId) : guessRole(u.dataSourceId))
    applyRoles(uds, roles)
  }

  const uds = ((useDataSources as unknown as ImmutableArray<UseDataSource>)?.asMutable?.({ deep: true }) ?? []) as UseDataSource[]
  const setRole = (dsId: string, role: Role) => {
    const roles: { [key: string]: Role } = Object.fromEntries(uds.map(u => [u.dataSourceId, roleOf(u.dataSourceId)]))
    roles[dsId] = role
    applyRoles(uds, roles)
  }

  const list = (v: string) => v.split(',').map(s => s.trim()).filter(Boolean)
  const toggleIn = (key: 'allowedTypes' | 'allowedPriorities', value: string, on: boolean) => {
    const cur = config[key].asMutable()
    const next = on ? Array.from(new Set([...cur, value])) : cur.filter(x => x !== value)
    if (next.length) set(key, next)
  }
  const editIdBad = !!config.editItemId && !ID_RE.test(config.editItemId)
  const surveyIdBad = !!config.surveyFormItemId && !ID_RE.test(config.surveyFormItemId)

  return (
    <div className='widget-setting-work-orders'>
      <SettingSection title={translate('wosMode')}>
        <SettingRow flow='wrap'>
          <Select size='sm' value={config.mode} aria-label={translate('wosMode')} onChange={e => { set('mode', e.target.value as WorkOrdersMode) }}>
            <Option value='asset'>{translate('wosModeAsset')}</Option>
            <Option value='board'>{translate('wosModeBoard')}</Option>
          </Select>
        </SettingRow>
      </SettingSection>

      <SettingSection title={translate('wosData')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('wosDataHint')}</p></SettingRow>
        <SettingRow>
          <DataSourceSelector types={SUPPORTED} isMultiple mustUseDataSource useDataSources={useDataSources as ImmutableArray<UseDataSource>} onChange={onDsChange} widgetId={id} />
        </SettingRow>
        {uds.map(u => (
          <SettingRow key={u.dataSourceId} flow='wrap' label={translate('wosRole', { name: u.dataSourceId })}>
            <Select size='sm' value={roleOf(u.dataSourceId)} aria-label={translate('wosRole', { name: u.dataSourceId })} onChange={e => { setRole(u.dataSourceId, e.target.value as Role) }}>
              <Option value='ignore'>{translate('wosRoleIgnore')}</Option>
              <Option value='PIPE'>{translate('wosRolePipe')}</Option>
              <Option value='VALVE'>{translate('wosRoleValve')}</Option>
              <Option value='HYDRANT'>{translate('wosRoleHydrant')}</Option>
              <Option value='INSPECTIONS'>{translate('wosRoleInspections')}</Option>
              <Option value='WORKORDERS'>{translate('wosRoleWorkOrders')}</Option>
            </Select>
          </SettingRow>
        ))}
      </SettingSection>

      <SettingSection title={translate('wosEditing')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('wosEditHint')}</p></SettingRow>
        <SettingRow flow='wrap' label={translate('wosEditItem')}>
          <TextInput size='sm' value={config.editItemId} aria-label={translate('wosEditItem')} aria-invalid={editIdBad} onChange={e => { set('editItemId', e.target.value.trim()) }} />
        </SettingRow>
        {editIdBad && <SettingRow flow='wrap'><p role='alert' className='m-0' style={{ color: 'var(--sys-color-error-main)' }}>{translate('wosInvalidId')}</p></SettingRow>}
        <SettingRow label={translate('wosInspLayer')}>
          <NumericInput size='sm' min={0} step={1} value={config.inspectionsLayerId} aria-label={translate('wosInspLayer')} onChange={v => { if (v !== undefined) set('inspectionsLayerId', Math.round(v)) }} />
        </SettingRow>
        <SettingRow label={translate('wosWoLayer')}>
          <NumericInput size='sm' min={0} step={1} value={config.workOrdersLayerId} aria-label={translate('wosWoLayer')} onChange={v => { if (v !== undefined) set('workOrdersLayerId', Math.round(v)) }} />
        </SettingRow>
        <SettingRow flow='wrap' label={translate('wosGroups')}>
          <TextInput size='sm' value={config.editorGroupIds.join(', ')} aria-label={translate('wosGroups')} onChange={e => { set('editorGroupIds', list(e.target.value)) }} />
        </SettingRow>
        <SettingRow label={translate('wosForceDemo')}>
          <Switch checked={config.forceDemo} aria-label={translate('wosForceDemo')} onChange={(_e, c) => { set('forceDemo', c) }} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={translate('wosSurvey')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('wosSurveyHint')}</p></SettingRow>
        <SettingRow flow='wrap' label={translate('wosSurveyForm')}>
          <TextInput size='sm' value={config.surveyFormItemId} aria-label={translate('wosSurveyForm')} aria-invalid={surveyIdBad} onChange={e => { set('surveyFormItemId', e.target.value.trim()) }} />
        </SettingRow>
        {surveyIdBad && <SettingRow flow='wrap'><p role='alert' className='m-0' style={{ color: 'var(--sys-color-error-main)' }}>{translate('wosInvalidId')}</p></SettingRow>}
        <SettingRow flow='wrap' label={translate('wosSurveyIdQ')}>
          <TextInput size='sm' value={config.surveyAssetIdQuestion} aria-label={translate('wosSurveyIdQ')} onChange={e => { set('surveyAssetIdQuestion', e.target.value.trim()) }} />
        </SettingRow>
        <SettingRow flow='wrap' label={translate('wosSurveyTypeQ')}>
          <TextInput size='sm' value={config.surveyAssetTypeQuestion} aria-label={translate('wosSurveyTypeQ')} onChange={e => { set('surveyAssetTypeQuestion', e.target.value.trim()) }} />
        </SettingRow>
        <SettingRow flow='wrap' label={translate('wosSurveyOpen')}>
          <Select size='sm' value={config.surveyOpen} aria-label={translate('wosSurveyOpen')} onChange={e => { set('surveyOpen', e.target.value) }}>
            <Option value='web'>{translate('wosOpenWeb')}</Option>
            <Option value='native'>{translate('wosOpenNative')}</Option>
            <Option value='menu'>{translate('wosOpenMenu')}</Option>
          </Select>
        </SettingRow>
      </SettingSection>

      <SettingSection title={translate('wosLists')}>
        <SettingRow flow='wrap' label={translate('wosTypes')}>
          <div role='group' aria-label={translate('wosTypes')}>
            {WORK_ORDER_TYPES.map(t => (
              <label key={t} className='d-flex align-items-center'>
                <Checkbox checked={config.allowedTypes.includes(t)} onChange={(_e, c) => { toggleIn('allowedTypes', t, c) }} /> <span className='ml-1'>{translate(t)}</span>
              </label>
            ))}
          </div>
        </SettingRow>
        <SettingRow flow='wrap' label={translate('wosPriorities')}>
          <div role='group' aria-label={translate('wosPriorities')}>
            {PRIORITIES.map(t => (
              <label key={t} className='d-flex align-items-center'>
                <Checkbox checked={config.allowedPriorities.includes(t)} onChange={(_e, c) => { toggleIn('allowedPriorities', t, c) }} /> <span className='ml-1'>{translate(t)}</span>
              </label>
            ))}
          </div>
        </SettingRow>
        <SettingRow flow='wrap' label={translate('wosCrews')}>
          <TextInput size='sm' value={config.crews.join(', ')} aria-label={translate('wosCrews')} onChange={e => { set('crews', list(e.target.value)) }} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={translate('wosFields')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('wosFieldsHint')}</p></SettingRow>
        {(['inspections', 'workOrders'] as const).map(table => Object.entries(config.fieldMaps[table]).map(([k, v]) => (
          <SettingRow key={`${table}.${k}`} flow='wrap' label={`${table}.${k}`}>
            <TextInput size='sm' value={v as string} aria-label={`${table}.${k}`} onChange={e => { if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(e.target.value)) setIn(['fieldMaps', table, k], e.target.value) }} />
          </SettingRow>
        )))}
      </SettingSection>
    </div>
  )
}
