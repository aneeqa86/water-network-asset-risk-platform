import fs from 'node:fs'
import path from 'node:path'
import type { PipeInputs, PointAssetInputs, PointAssetType, RiskBand } from '../../extensions/widgets/shared-code/lib/water/types'

export interface Expected { likelihood: number, consequence: number, risk: number, band: RiskBand, rendererBand: RiskBand }
export interface PipeFixture { name: string, attributes: Record<string, unknown>, zoneBumps?: Record<string, number>, expected: Expected | null }
export interface PointFixture { name: string, assetType: PointAssetType, attributes: Record<string, unknown>, expected: Expected | null }
export interface Fixtures { $comment: string, pipes: PipeFixture[], points: PointFixture[] }

export const fixturesPath = path.resolve(__dirname, '..', '..', 'data', 'schema', 'risk-fixtures.json')
export const loadFixtures = (): Fixtures => JSON.parse(fs.readFileSync(fixturesPath, 'utf8'))

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const s = (v: unknown) => (v === null || v === undefined ? null : String(v))

export function toPipeInputs (a: Record<string, unknown>): PipeInputs {
  return {
    material: s(a.material), installYear: n(a.install_year), breaks5y: n(a.breaks_5y), pressureIndex: n(a.pressure_index),
    diameterMm: n(a.diameter_mm), nearestHospitalM: n(a.nearest_hospital_m), nearestSchoolM: n(a.nearest_school_m), roadClass: s(a.road_class)
  }
}

export function toPointInputs (assetType: PointAssetType, a: Record<string, unknown>): PointAssetInputs {
  return {
    assetType, installYear: n(a.install_year), conditionScore: n(a.condition_score), diameterMm: n(a.diameter_mm),
    nearestHospitalM: n(a.nearest_hospital_m), nearestSchoolM: n(a.nearest_school_m)
  }
}
