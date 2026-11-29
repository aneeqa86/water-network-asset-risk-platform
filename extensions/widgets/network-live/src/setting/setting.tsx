import { React, hooks } from 'jimu-core'
import type { AllWidgetSettingProps } from 'jimu-for-builder'
import { NumericInput, Switch, TextInput } from 'jimu-ui'
import { MapWidgetSelector, SettingRow, SettingSection } from 'jimu-ui/advanced/setting-components'
import { validateNetworkLiveConfig, type TelemetrySettings, type ZoneSim } from 'widgets/shared-code/water'
import type { IMConfig } from '../config'
import defaultMessages from './translations/default'

type NumKey = keyof Pick<TelemetrySettings, 'intervalSeconds' | 'simMinutesPerTick' | 'lowAlertBar' | 'highAlertBar' | 'sustainTicks' | 'windowTicks' | 'eventProbability' | 'seed'>

const NUMS: Array<{ key: NumKey, label: string, min: number, max: number, step: number, int?: boolean }> = [
  { key: 'intervalSeconds', label: 'nlsInterval', min: 1, max: 3600, step: 1, int: true },
  { key: 'simMinutesPerTick', label: 'nlsSimMinutes', min: 1, max: 120, step: 1, int: true },
  { key: 'lowAlertBar', label: 'nlsLow', min: 0, max: 20, step: 0.1 },
  { key: 'highAlertBar', label: 'nlsHigh', min: 0, max: 20, step: 0.1 },
  { key: 'sustainTicks', label: 'nlsSustain', min: 1, max: 50, step: 1, int: true },
  { key: 'windowTicks', label: 'nlsWindow', min: 5, max: 500, step: 1, int: true },
  { key: 'eventProbability', label: 'nlsProbability', min: 0, max: 1, step: 0.05 },
  { key: 'seed', label: 'nlsSeed', min: 0, max: 2147483647, step: 1, int: true }
]

export default function Setting (props: AllWidgetSettingProps<IMConfig>): React.ReactElement {
  const translate = hooks.useTranslation(defaultMessages)
  const { config, id, onSettingChange } = props
  const set = (path: Array<string | number>, value: unknown) => { onSettingChange({ id, config: config.setIn(path as string[], value) }) }
  const zones = config.zones.asMutable({ deep: true }) as ZoneSim[]
  const errors = validateNetworkLiveConfig({ telemetry: config.telemetry.asMutable() as TelemetrySettings, zones })

  return (
    <div className='widget-setting-network-live'>
      <SettingSection title={translate('nlsMap')}>
        <SettingRow flow='wrap'><p className='m-0 text-break'>{translate('nlsMapHint')}</p></SettingRow>
        <SettingRow>
          <MapWidgetSelector useMapWidgetIds={props.useMapWidgetIds} onSelect={ids => { onSettingChange({ id, useMapWidgetIds: ids }) }} />
        </SettingRow>
        <SettingRow label={translate('nlsRewrite')}>
          <Switch checked={config.rewriteRenderers} aria-label={translate('nlsRewrite')} onChange={(_e, c) => { set(['rewriteRenderers'], c) }} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={translate('nlsTelemetry')}>
        {NUMS.map(n => (
          <SettingRow key={n.key} label={translate(n.label)}>
            <NumericInput size='sm' min={n.min} max={n.max} step={n.step} value={config.telemetry[n.key]} aria-label={translate(n.label)}
              onChange={v => { if (v !== undefined) set(['telemetry', n.key], n.int ? Math.round(v) : v) }} />
          </SettingRow>
        ))}
        <SettingRow label={translate('nlsBump')}>
          <NumericInput size='sm' min={0} max={4} step={1} value={config.alertLikelihoodBump} aria-label={translate('nlsBump')}
            onChange={v => { if (v !== undefined) set(['alertLikelihoodBump'], Math.round(v)) }} />
        </SettingRow>
        {errors.length > 0 && <SettingRow flow='wrap'><p role='alert' className='m-0' style={{ color: 'var(--sys-color-error-main)' }}>{translate('nlsInvalid', { errors: errors.join(', ') })}</p></SettingRow>}
      </SettingSection>

      <SettingSection title={translate('nlsZones')}>
        {zones.map((z, i) => (
          <SettingRow key={i} flow='wrap' label={`${i + 1}. ${z.code}`}>
            <div className='d-flex flex-column w-100' style={{ gap: 4 }}>
              <TextInput size='sm' value={z.code} aria-label={translate('nlsZoneCode')} placeholder={translate('nlsZoneCode')} onChange={e => { set(['zones', i, 'code'], e.target.value.trim()) }} />
              <TextInput size='sm' value={z.name ?? ''} aria-label={translate('nlsZoneName')} placeholder={translate('nlsZoneName')} onChange={e => { set(['zones', i, 'name'], e.target.value) }} />
              <NumericInput size='sm' min={0.5} max={20} step={0.1} value={z.nominalBar} aria-label={translate('nlsZoneNominal')} onChange={v => { if (v !== undefined) set(['zones', i, 'nominalBar'], v) }} />
              <button type='button' className='btn btn-sm btn-default' onClick={() => { set(['zones'], zones.filter((_, j) => j !== i)) }}>{translate('nlsRemoveZone', { code: z.code })}</button>
            </div>
          </SettingRow>
        ))}
        <SettingRow>
          <button type='button' className='btn btn-sm btn-primary' onClick={() => { set(['zones'], [...zones, { code: `PZ-${zones.length + 1}`, name: '', nominalBar: 4, diurnalAmplitudeBar: 0.5, noiseBar: 0.15 }]) }}>
            {translate('nlsAddZone')}
          </button>
        </SettingRow>
      </SettingSection>
    </div>
  )
}
