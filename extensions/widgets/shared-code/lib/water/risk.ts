// TypeScript implementation of docs/RISK-MODEL.md. Must stay identical to arcade/*.arcade and data/water_risk.py;
// tests/risk.parity.test.ts enforces that against data/schema/risk-fixtures.json.
import { DEFAULT_RISK_CONFIG } from './risk-config.generated'
import type { BandThresholds, DistanceScore, PipeInputs, PointAssetInputs, RiskBand, RiskConfig, RiskResult } from './types'

/** 1 + number of breakpoints b with value >= b. Missing values score 1. */
export function scoreByBreaks (value: number | null | undefined, breaks: readonly number[]): number {
  if (value === null || value === undefined || Number.isNaN(value)) return 1
  let s = 1
  for (const b of breaks) if (value >= b) s++
  return s
}

/** Integer weighted score with round-half-up, clamped to 1..5. Weights are integers summing to 100. */
export function weightedScore (parts: Array<[weight: number, score: number]>): number {
  let total = 0
  for (const [w, s] of parts) total += w * s
  return clampScore(Math.floor((total + 50) / 100))
}

export function clampScore (n: number): number {
  return Math.max(1, Math.min(5, n))
}

function distanceScore (distanceM: number | null | undefined, table: readonly DistanceScore[]): number {
  if (distanceM === null || distanceM === undefined || Number.isNaN(distanceM)) return 1
  let best = 1
  for (const row of table) if (distanceM <= row.maxDistanceM && row.score > best) best = row.score
  return best
}

export function facilityScore (hospitalM: number | null, schoolM: number | null, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  return Math.max(distanceScore(hospitalM, cfg.facility.hospital), distanceScore(schoolM, cfg.facility.school))
}

export function ageRatio (installYear: number | null, expectedLife: number, assessmentYear: number): number | null {
  if (installYear === null || installYear === undefined || !expectedLife) return null
  return Math.max(0, assessmentYear - installYear) / expectedLife
}

export function pipeLikelihood (p: PipeInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  const life = (p.material && cfg.pipe.expectedLifeYears[p.material]) || cfg.pipe.defaultExpectedLifeYears
  const age = scoreByBreaks(ageRatio(p.installYear, life, cfg.assessmentYear), cfg.pipe.ageRatioBreaks)
  const brk = scoreByBreaks(p.breaks5y ?? 0, cfg.pipe.breakCountBreaks)
  const prs = scoreByBreaks(p.pressureIndex ?? 0, cfg.pipe.pressureIndexBreaks)
  const w = cfg.pipe.likelihoodWeights
  return weightedScore([[w.age, age], [w.breaks, brk], [w.pressure, prs]])
}

export function roadScore (roadClass: string | null, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  if (!roadClass) return cfg.roadClassScores.other ?? 1
  return cfg.roadClassScores[roadClass] ?? cfg.roadClassScores.other ?? 1
}

export function pipeConsequence (p: PipeInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  const d = scoreByBreaks(p.diameterMm, cfg.pipe.diameterBreaksMm)
  const f = facilityScore(p.nearestHospitalM, p.nearestSchoolM, cfg)
  const r = roadScore(p.roadClass, cfg)
  const w = cfg.pipe.consequenceWeights
  return weightedScore([[w.diameter, d], [w.facility, f], [w.road, r]])
}

export function pointLikelihood (a: PointAssetInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  const m = cfg.pointAssets[a.assetType]
  const age = scoreByBreaks(ageRatio(a.installYear, m.expectedLifeYears, cfg.assessmentYear), cfg.pipe.ageRatioBreaks)
  const cond = clampScore(a.conditionScore ?? 1)
  return weightedScore([[m.likelihoodWeights.age, age], [m.likelihoodWeights.condition, cond]])
}

export function pointConsequence (a: PointAssetInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): number {
  const m = cfg.pointAssets[a.assetType]
  const d = scoreByBreaks(a.diameterMm, cfg.pipe.diameterBreaksMm)
  const f = facilityScore(a.nearestHospitalM, a.nearestSchoolM, cfg)
  return weightedScore([[m.consequenceWeights.diameter, d], [m.consequenceWeights.facility, f]])
}

export function riskBand (risk: number, t: BandThresholds = DEFAULT_RISK_CONFIG.bands.thresholds): RiskBand {
  if (risk >= t.Critical) return 'Critical'
  if (risk >= t.High) return 'High'
  if (risk >= t.Moderate) return 'Moderate'
  return 'Low'
}

export function combine (likelihood: number, consequence: number, t?: BandThresholds): RiskResult {
  const risk = likelihood * consequence
  return { likelihood, consequence, risk, band: riskBand(risk, t) }
}

export function scorePipe (p: PipeInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): RiskResult {
  return combine(pipeLikelihood(p, cfg), pipeConsequence(p, cfg), cfg.bands.thresholds)
}

export function scorePointAsset (a: PointAssetInputs, cfg: RiskConfig = DEFAULT_RISK_CONFIG): RiskResult {
  return combine(pointLikelihood(a, cfg), pointConsequence(a, cfg), cfg.bands.thresholds)
}

/** Live likelihood under simulated telemetry: +bump for assets in an alerting zone, capped at 5. */
export function adjustLikelihood (likelihood: number, bump: number): number {
  return clampScore(likelihood + Math.max(0, bump))
}

export function isBandThresholds (t: unknown): t is BandThresholds {
  if (!t || typeof t !== 'object') return false
  const o = t as { [key: string]: unknown }
  return ['Moderate', 'High', 'Critical'].every(k => Number.isInteger(o[k]))
}

/** Validates band thresholds: integers, strictly increasing, within 2..25. Returns error keys (empty = valid). */
export function validateBandThresholds (t: BandThresholds): string[] {
  const errors: string[] = []
  const vals = [t.Moderate, t.High, t.Critical]
  if (!vals.every(Number.isInteger)) errors.push('thresholdsNotIntegers')
  if (!vals.every(v => v >= 2 && v <= 25)) errors.push('thresholdsOutOfRange')
  if (!(t.Moderate < t.High && t.High < t.Critical)) errors.push('thresholdsNotIncreasing')
  return errors
}

/** Validates a whole risk config (used by tests and by the codegen script). Returns human-readable errors. */
export function validateRiskConfig (cfg: RiskConfig): string[] {
  const errors: string[] = []
  const sum100 = (name: string, w: { [key: string]: number }) => {
    const vals = Object.values(w)
    if (!vals.every(Number.isInteger)) errors.push(`${name}: weights must be integers`)
    if (vals.reduce((a, b) => a + b, 0) !== 100) errors.push(`${name}: weights must sum to 100`)
  }
  const increasing = (name: string, a: number[]) => {
    if (a.length !== 4) errors.push(`${name}: needs exactly 4 breakpoints`)
    for (let i = 1; i < a.length; i++) if (!(a[i] > a[i - 1])) errors.push(`${name}: breakpoints must increase`)
  }
  sum100('pipe.likelihoodWeights', cfg.pipe.likelihoodWeights)
  sum100('pipe.consequenceWeights', cfg.pipe.consequenceWeights)
  for (const [k, m] of Object.entries(cfg.pointAssets)) {
    sum100(`pointAssets.${k}.likelihoodWeights`, m.likelihoodWeights)
    sum100(`pointAssets.${k}.consequenceWeights`, m.consequenceWeights)
    if (!(m.expectedLifeYears > 0)) errors.push(`pointAssets.${k}.expectedLifeYears must be > 0`)
  }
  increasing('pipe.ageRatioBreaks', cfg.pipe.ageRatioBreaks)
  increasing('pipe.breakCountBreaks', cfg.pipe.breakCountBreaks)
  increasing('pipe.pressureIndexBreaks', cfg.pipe.pressureIndexBreaks)
  increasing('pipe.diameterBreaksMm', cfg.pipe.diameterBreaksMm)
  for (const [k, v] of Object.entries(cfg.pipe.expectedLifeYears)) if (!(v > 0)) errors.push(`expectedLifeYears.${k} must be > 0`)
  for (const k of ['hospital', 'school'] as const) {
    for (const row of cfg.facility[k]) if (row.score < 1 || row.score > 5) errors.push(`facility.${k}: scores must be 1..5`)
  }
  for (const e of validateBandThresholds(cfg.bands.thresholds)) errors.push(`bands.${e}`)
  if (!Number.isInteger(cfg.telemetry.alertLikelihoodBump) || cfg.telemetry.alertLikelihoodBump < 0 || cfg.telemetry.alertLikelihoodBump > 4) {
    errors.push('telemetry.alertLikelihoodBump must be an integer 0..4')
  }
  return errors
}
