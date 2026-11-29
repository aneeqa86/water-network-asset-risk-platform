import { React, Immutable, hooks, DataSourceManager, DataSourceTypes, type UseDataSource, type ImmutableArray } from 'jimu-core'
import type { AllWidgetSettingProps } from 'jimu-for-builder'
import { NumericInput, Option, Select, Switch, TextInput } from 'jimu-ui'
import { SettingRow, SettingSection } from 'jimu-ui/advanced/setting-components'
import { DataSourceSelector } from 'jimu-ui/advanced/data-source-selector'
import { RISK_BANDS, validateBandThresholds, type AssetType, type RiskBand } from 'widgets/shared-code/water'
import type { IMConfig, MatrixLayer, MatrixView } from '../config'
import defaultMessages from './translations/default'

const SUPPORTED = Immutable([DataSourceTypes.FeatureLayer])
const ASSET_TYPES: AssetType[] = ['PIPE', 'VALVE', 'HYDRANT']
const COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

/** Guess sensible field mappings from a layer's schema, so the standard data model needs no typing. */
function guessLayer (u: UseDataSource, fields: string[], index: number): MatrixLayer {
  const pick = (...names: string[]) => names.find(n => fields.includes(n)) ?? ''
  const id = u.dataSourceId.toLowerCase()
  const assetType: AssetType = id.includes('valve') ? 'VALVE' : id.includes('hydrant') ? 'HYDRANT' : index === 0 ? 'PIPE' : (ASSET_TYPES[index] ?? 'PIPE')
  return {
    dataSourceId: u.dataSourceId,
    label: { PIPE: 'Pipes', VALVE: 'Valves', HYDRANT: 'Hydrants' }[assetType],
    assetType,
    likelihoodField: pick('likelihood_score', 'likelihood', 'LIKELIHOOD'),
    consequenceField: pick('consequence_score', 'consequence', 'CONSEQUENCE'),
    zoneField: pick('pressure_zone', 'zone') || undefined
  }
}

export default function Setting (props: AllWidgetSettingProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, id, useDataSources, onSettingChange } = props
  const [fieldsByDs, setFieldsByDs] = React.useState<{ [key: string]: string[] }>({})
  const layers = (config.layers?.asMutable?.({ deep: true }) ?? []) as MatrixLayer[]

  React.useEffect(() => {
    let cancelled = false
    const mgr = DataSourceManager.getInstance()
    for (const u of (useDataSources ?? []) as unknown as UseDataSource[]) {
      if (fieldsByDs[u.dataSourceId]) continue
      mgr.createDataSourceByUseDataSource(Immutable(u)).then(ds => {
        const f = Object.keys(ds?.getSchema?.()?.fields ?? {})
        if (!cancelled) setFieldsByDs(m => ({ ...m, [u.dataSourceId]: f }))
      }).catch(() => undefined)
    }
    return () => { cancelled = true }
  }, [useDataSources]) // eslint-disable-line react-hooks/exhaustive-deps

  const setConfig = (key: string, value: unknown) => { onSettingChange({ id, config: config.set(key, value) }) }
  const setLayer = (i: number, patch: Partial<MatrixLayer>) => {
    const next = layers.map((l, j) => (j === i ? { ...l, ...patch } : l))
    setConfig('layers', next)
  }

  const onDsChange = (uds: UseDataSource[]) => {
    const next = uds.map((u, i) => layers.find(l => l.dataSourceId === u.dataSourceId) ?? guessLayer(u, fieldsByDs[u.dataSourceId] ?? [], i))
    const withFields = uds.map(u => ({ ...u, fields: Array.from(new Set(next.filter(l => l.dataSourceId === u.dataSourceId).flatMap(l => [l.likelihoodField, l.consequenceField, l.zoneField].filter(Boolean)))) }))
    onSettingChange({ id, useDataSources: withFields as any, config: config.set('layers', next) })
  }

  // Re-guess empty mappings once fields arrive.
  React.useEffect(() => {
    let changed = false
    const next = layers.map((l, i) => {
      const f = fieldsByDs[l.dataSourceId]
      if (!f?.length || (l.likelihoodField && l.consequenceField)) return l
      changed = true
      const g = guessLayer({ dataSourceId: l.dataSourceId } as UseDataSource, f, i)
      return { ...l, likelihoodField: l.likelihoodField || g.likelihoodField, consequenceField: l.consequenceField || g.consequenceField, zoneField: l.zoneField ?? g.zoneField }
    })
    if (changed) setConfig('layers', next)
  }, [fieldsByDs]) // eslint-disable-line react-hooks/exhaustive-deps

  const t = config.thresholds
  const thresholdErrors = validateBandThresholds({ Moderate: t.Moderate, High: t.High, Critical: t.Critical })
  const bandName = (b: RiskBand) => translate(`rmBand${b}`, undefined) === `rmBand${b}` ? b : translate(`rmBand${b}`)

  const fieldSelect = (i: number, key: 'likelihoodField' | 'consequenceField' | 'zoneField', label: string, optional = false) => {
    const fields = fieldsByDs[layers[i].dataSourceId]
    const value = layers[i][key] ?? ''
    return (
      <SettingRow flow='wrap' label={label}>
        {fields?.length
          ? (
            <Select size='sm' value={value} aria-label={label} onChange={e => { setLayer(i, { [key]: e.target.value || undefined }) }}>
              {optional && <Option value=''>{translate('rmsNone')}</Option>}
              {fields.map(f => <Option key={f} value={f}>{f}</Option>)}
            </Select>
            )
          : <TextInput size='sm' value={value} aria-label={label} onChange={e => { setLayer(i, { [key]: e.target.value.trim() || undefined }) }} />}
      </SettingRow>
    )
  }

  return (
    <div className='widget-setting-risk-matrix'>
      <SettingSection title={translate('rmsData')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('rmsDataHint')}</p></SettingRow>
        <SettingRow>
          <DataSourceSelector
            types={SUPPORTED}
            isMultiple
            mustUseDataSource
            useDataSources={useDataSources as ImmutableArray<UseDataSource>}
            onChange={onDsChange}
            widgetId={id}
          />
        </SettingRow>
      </SettingSection>

      {layers.map((l, i) => (
        <SettingSection key={l.dataSourceId} title={`${translate('rmsLayer', { n: i + 1 })}: ${l.label}`}>
          <SettingRow flow='wrap' label={translate('rmsLabel')}>
            <TextInput size='sm' value={l.label} aria-label={translate('rmsLabel')} onChange={e => { setLayer(i, { label: e.target.value }) }} />
          </SettingRow>
          <SettingRow flow='wrap' label={translate('rmsAssetType')}>
            <Select size='sm' value={l.assetType} aria-label={translate('rmsAssetType')} onChange={e => { setLayer(i, { assetType: e.target.value as AssetType }) }}>
              {ASSET_TYPES.map(a => <Option key={a} value={a}>{translate({ PIPE: 'rmsPipe', VALVE: 'rmsValve', HYDRANT: 'rmsHydrant' }[a])}</Option>)}
            </Select>
          </SettingRow>
          {fieldSelect(i, 'likelihoodField', translate('rmsLikelihoodField'))}
          {fieldSelect(i, 'consequenceField', translate('rmsConsequenceField'))}
          {fieldSelect(i, 'zoneField', translate('rmsZoneField'), true)}
        </SettingSection>
      ))}

      <SettingSection title={translate('rmsBands')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('rmsThresholdHint')}</p></SettingRow>
        {(['Moderate', 'High', 'Critical'] as const).map(b => (
          <SettingRow key={b} label={translate('rmsThreshold', { band: bandName(b) })}>
            <NumericInput size='sm' min={2} max={25} step={1} value={t[b]} aria-label={translate('rmsThreshold', { band: bandName(b) })}
              onChange={v => { if (v !== undefined) setConfig('thresholds', { ...t, [b]: Math.round(v) }) }} />
          </SettingRow>
        ))}
        {thresholdErrors.length > 0 && <SettingRow flow='wrap'><p role='alert' className='m-0' style={{ color: 'var(--sys-color-error-main)' }}>{translate('rmsErrThresholds')}</p></SettingRow>}
        {RISK_BANDS.map(b => {
          const color = config.colors?.[b] ?? '#999999'
          const label = translate('rmsColor', { band: bandName(b) })
          return (
            <SettingRow key={b} label={label}>
              <input type='color' value={COLOR_RE.test(color) ? color : '#999999'} aria-label={label}
                onChange={e => { setConfig('colors', { ...config.colors, [b]: e.target.value }) }} />
            </SettingRow>
          )
        })}
        {RISK_BANDS.map(b => (
          <SettingRow key={`l-${b}`} flow='wrap' label={translate('rmsBandLabel', { band: bandName(b) })}>
            <TextInput size='sm' value={config.labels?.[b] ?? ''} placeholder={bandName(b)} maxLength={40} aria-label={translate('rmsBandLabel', { band: bandName(b) })}
              onChange={e => { setConfig('labels', { ...config.labels, [b]: e.target.value }) }} />
          </SettingRow>
        ))}
      </SettingSection>

      <SettingSection title={translate('rmsOptions')}>
        <SettingRow flow='wrap' label={translate('rmsDisplay')}>
          <Select size='sm' value={config.display ?? 'matrix'} aria-label={translate('rmsDisplay')} onChange={e => { setConfig('display', e.target.value) }}>
            <Option value='matrix'>{translate('rmsDisplayMatrix')}</Option>
            <Option value='zones'>{translate('rmsDisplayZones')}</Option>
          </Select>
        </SettingRow>
        <SettingRow label={translate('rmsApplyTelemetry')}>
          <Switch checked={!!config.applyTelemetry} aria-label={translate('rmsApplyTelemetry')} onChange={(_e, checked) => { setConfig('applyTelemetry', checked) }} />
        </SettingRow>
        <SettingRow flow='wrap' label={translate('rmsDefaultView')}>
          <Select size='sm' value={config.defaultView ?? 'ALL'} aria-label={translate('rmsDefaultView')} onChange={e => { setConfig('defaultView', e.target.value as MatrixView) }}>
            <Option value='ALL'>{translate('rmsAll')}</Option>
            {Array.from(new Set(layers.map(l => l.assetType))).map(a => <Option key={a} value={a}>{layers.find(l => l.assetType === a)?.label}</Option>)}
          </Select>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
