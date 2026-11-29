import { describe, expect, it } from 'vitest'
import { validateNetworkLiveConfig, validateRiskMatrixConfig, validateWorkOrdersConfig } from '../extensions/widgets/shared-code/lib/water/config-validation'
import { DEFAULT_TELEMETRY, DEFAULT_ZONES } from '../extensions/widgets/shared-code/lib/water/telemetry'

const matrix = {
  layers: [{ label: 'Pipes', assetType: 'PIPE' as const, likelihoodField: 'likelihood_score', consequenceField: 'consequence_score', zoneField: 'pressure_zone' }],
  thresholds: { Moderate: 5, High: 10, Critical: 16 },
  colors: { Low: '#2e7d32', Moderate: '#f9a825', High: '#ef6c00', Critical: '#c62828' },
  applyTelemetry: true
}

describe('risk matrix config', () => {
  it('accepts the defaults', () => expect(validateRiskMatrixConfig(matrix)).toEqual([]))
  it('flags bad fields, colours and thresholds', () => {
    const e = validateRiskMatrixConfig({
      ...matrix,
      layers: [{ ...matrix.layers[0], likelihoodField: 'bad field' }],
      colors: { ...matrix.colors, Low: 'green' },
      thresholds: { Moderate: 9, High: 9, Critical: 16 },
      labels: { Low: 'x'.repeat(41) }
    })
    expect(e).toEqual(['layers[0].likelihoodField', 'thresholdsNotIncreasing', 'colors.Low', 'labels.Low'])
  })
})

describe('work orders config', () => {
  it('form ID is optional', () => expect(validateWorkOrdersConfig({ allowedTypes: ['REPAIR'], allowedPriorities: ['P1'] })).toEqual([]))
  it('rejects a malformed form ID and unknown types', () => {
    expect(validateWorkOrdersConfig({ surveyFormItemId: 'abc', allowedTypes: ['PAINT'], allowedPriorities: [] }))
      .toEqual(['surveyFormItemId', 'allowedTypes', 'allowedPriorities'])
  })
})

describe('network live config', () => {
  it('accepts defaults', () => expect(validateNetworkLiveConfig({ telemetry: DEFAULT_TELEMETRY, zones: DEFAULT_ZONES })).toEqual([]))
  it('rejects duplicate zones and bad pressure', () => {
    const zones = [DEFAULT_ZONES[0], { ...DEFAULT_ZONES[0], nominalBar: -1 }]
    expect(validateNetworkLiveConfig({ telemetry: DEFAULT_TELEMETRY, zones })).toEqual(['zones[1].code', 'zones[1].nominalBar'])
  })
})
