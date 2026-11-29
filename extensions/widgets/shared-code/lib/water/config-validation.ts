// Validation of widget configs (shared by settings panels and runtime fallbacks).
import { validateBandThresholds } from './risk'
import { validateTelemetry, type TelemetrySettings, type ZoneSim } from './telemetry'
import type { BandThresholds, RiskBand } from './types'
import { PRIORITIES, WORK_ORDER_TYPES } from './workorders'

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const COLOR_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i

export interface MatrixLayerConfig {
  /** Label shown in the toggle, e.g. "Pipes". */
  label: string
  assetType: 'PIPE' | 'VALVE' | 'HYDRANT'
  likelihoodField: string
  consequenceField: string
  zoneField?: string
}

export interface RiskMatrixConfigShape {
  layers: MatrixLayerConfig[]
  thresholds: BandThresholds
  colors: Record<RiskBand, string>
  labels?: Partial<Record<RiskBand, string>>
  applyTelemetry: boolean
}

export function validateRiskMatrixConfig (c: RiskMatrixConfigShape): string[] {
  const e: string[] = []
  c.layers.forEach((l, i) => {
    if (!FIELD_RE.test(l.likelihoodField)) e.push(`layers[${i}].likelihoodField`)
    if (!FIELD_RE.test(l.consequenceField)) e.push(`layers[${i}].consequenceField`)
    if (l.zoneField && !FIELD_RE.test(l.zoneField)) e.push(`layers[${i}].zoneField`)
  })
  e.push(...validateBandThresholds(c.thresholds))
  for (const [band, color] of Object.entries(c.colors)) if (!COLOR_RE.test(color)) e.push(`colors.${band}`)
  for (const [band, label] of Object.entries(c.labels ?? {})) if ((label ?? '').length > 40) e.push(`labels.${band}`)
  return e
}

export interface WorkOrdersConfigShape {
  surveyFormItemId?: string
  allowedTypes: string[]
  allowedPriorities: string[]
}

export function validateWorkOrdersConfig (c: WorkOrdersConfigShape): string[] {
  const e: string[] = []
  if (c.surveyFormItemId && !/^[0-9a-f]{32}$/i.test(c.surveyFormItemId.trim())) e.push('surveyFormItemId')
  if (!c.allowedTypes.length || c.allowedTypes.some(t => !(WORK_ORDER_TYPES as readonly string[]).includes(t))) e.push('allowedTypes')
  if (!c.allowedPriorities.length || c.allowedPriorities.some(p => !(PRIORITIES as readonly string[]).includes(p))) e.push('allowedPriorities')
  return e
}

export function validateZones (zones: readonly ZoneSim[]): string[] {
  const e: string[] = []
  const seen = new Set<string>()
  zones.forEach((z, i) => {
    if (!z.code || seen.has(z.code)) e.push(`zones[${i}].code`)
    seen.add(z.code)
    if (!(z.nominalBar > 0 && z.nominalBar < 20)) e.push(`zones[${i}].nominalBar`)
    if (!(z.diurnalAmplitudeBar >= 0) || !(z.noiseBar >= 0)) e.push(`zones[${i}].amplitude`)
  })
  return e
}

export function validateNetworkLiveConfig (c: { telemetry: TelemetrySettings, zones: ZoneSim[] }): string[] {
  return [...validateTelemetry(c.telemetry), ...validateZones(c.zones)]
}
