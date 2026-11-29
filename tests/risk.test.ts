import { describe, expect, it } from 'vitest'
import {
  adjustLikelihood, ageRatio, facilityScore, pipeConsequence, pipeLikelihood, riskBand, scoreByBreaks,
  validateBandThresholds, validateRiskConfig, weightedScore
} from '../extensions/widgets/shared-code/lib/water/risk'
import { DEFAULT_RISK_CONFIG } from '../extensions/widgets/shared-code/lib/water/risk-config.generated'
import type { RiskConfig } from '../extensions/widgets/shared-code/lib/water/types'

describe('scoreByBreaks', () => {
  const b = [0.25, 0.5, 0.75, 1.0]
  it.each([[0, 1], [0.2499, 1], [0.25, 2], [0.5, 3], [0.74, 3], [0.75, 4], [1.0, 5], [9, 5]])('%s -> %s', (v, s) => {
    expect(scoreByBreaks(v, b)).toBe(s)
  })
  it('scores missing values as 1', () => {
    expect(scoreByBreaks(null, b)).toBe(1)
    expect(scoreByBreaks(undefined, b)).toBe(1)
    expect(scoreByBreaks(NaN, b)).toBe(1)
  })
})

describe('weightedScore', () => {
  it('rounds half up with integer maths', () => {
    expect(weightedScore([[50, 3], [50, 4]])).toBe(4) // 3.5
    expect(weightedScore([[50, 3], [35, 3], [15, 4]])).toBe(3) // 3.15
    expect(weightedScore([[40, 4], [35, 5], [25, 4]])).toBe(4) // 4.35
  })
  it('clamps to 1..5', () => {
    expect(weightedScore([[100, 0]])).toBe(1)
    expect(weightedScore([[100, 9]])).toBe(5)
  })
})

describe('hand-checked examples (independent of the fixtures file)', () => {
  it('old cast iron near a hospital under a primary road is Critical 4 x 4', () => {
    const p = { material: 'CI', installYear: 1960, breaks5y: 3, pressureIndex: 0.5, diameterMm: 300, nearestHospitalM: 80, nearestSchoolM: null, roadClass: 'primary' }
    expect(pipeLikelihood(p)).toBe(4)
    expect(pipeConsequence(p)).toBe(4)
    expect(riskBand(16)).toBe('Critical')
  })
  it('hospital outranks school at the same distance', () => {
    expect(facilityScore(90, null)).toBe(5)
    expect(facilityScore(null, 90)).toBe(4)
    expect(facilityScore(240, 60)).toBe(4)
  })
  it('age ratio never goes negative', () => {
    expect(ageRatio(2030, 80, 2026)).toBe(0)
    expect(ageRatio(null, 80, 2026)).toBeNull()
  })
})

describe('bands', () => {
  it.each([[1, 'Low'], [4, 'Low'], [5, 'Moderate'], [9, 'Moderate'], [10, 'High'], [15, 'High'], [16, 'Critical'], [25, 'Critical']])('%s -> %s', (r, b) => {
    expect(riskBand(r)).toBe(b)
  })
  it('honours custom thresholds', () => {
    expect(riskBand(6, { Moderate: 3, High: 6, Critical: 12 })).toBe('High')
  })
  it('validates thresholds', () => {
    expect(validateBandThresholds({ Moderate: 5, High: 10, Critical: 16 })).toEqual([])
    expect(validateBandThresholds({ Moderate: 10, High: 5, Critical: 16 })).toContain('thresholdsNotIncreasing')
    expect(validateBandThresholds({ Moderate: 1, High: 5, Critical: 30 })).toContain('thresholdsOutOfRange')
    expect(validateBandThresholds({ Moderate: 4.5, High: 10, Critical: 16 })).toContain('thresholdsNotIntegers')
  })
})

describe('adjustLikelihood', () => {
  it('adds the bump and caps at 5; negative bumps are ignored', () => {
    expect(adjustLikelihood(3, 1)).toBe(4)
    expect(adjustLikelihood(5, 1)).toBe(5)
    expect(adjustLikelihood(2, -3)).toBe(2)
  })
})

describe('validateRiskConfig', () => {
  it('accepts the shipped config', () => {
    expect(validateRiskConfig(DEFAULT_RISK_CONFIG)).toEqual([])
  })
  it('rejects weights that do not sum to 100', () => {
    const bad: RiskConfig = structuredClone(DEFAULT_RISK_CONFIG)
    bad.pipe.likelihoodWeights.age = 51
    expect(validateRiskConfig(bad).join()).toContain('sum to 100')
  })
  it('rejects non-increasing breakpoints', () => {
    const bad: RiskConfig = structuredClone(DEFAULT_RISK_CONFIG)
    bad.pipe.diameterBreaksMm = [150, 150, 300, 450]
    expect(validateRiskConfig(bad).join()).toContain('must increase')
  })
})
