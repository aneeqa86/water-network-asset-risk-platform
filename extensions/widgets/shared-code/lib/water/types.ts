// Framework-free types shared by the widgets. No jimu-* or @arcgis/* imports in lib/water,
// so this code can be unit-tested in plain Node.

export type AssetType = 'PIPE' | 'VALVE' | 'HYDRANT'
export type PointAssetType = Exclude<AssetType, 'PIPE'>
export type RiskBand = 'Low' | 'Moderate' | 'High' | 'Critical'
export const RISK_BANDS: readonly RiskBand[] = ['Low', 'Moderate', 'High', 'Critical']
export const ASSET_TYPES: readonly AssetType[] = ['PIPE', 'VALVE', 'HYDRANT']

export interface Weighted { [factor: string]: number }

export interface DistanceScore { maxDistanceM: number, score: number }

export interface RiskConfig {
  version: string
  assessmentYear: number
  pipe: {
    expectedLifeYears: { [key: string]: number }
    defaultExpectedLifeYears: number
    ageRatioBreaks: number[]
    breakCountBreaks: number[]
    pressureIndexBreaks: number[]
    likelihoodWeights: { age: number, breaks: number, pressure: number }
    diameterBreaksMm: number[]
    consequenceWeights: { diameter: number, facility: number, road: number }
  }
  facility: { hospital: DistanceScore[], school: DistanceScore[] }
  roadClassScores: { [key: string]: number }
  pointAssets: { [K in PointAssetType]: {
    expectedLifeYears: number
    likelihoodWeights: { age: number, condition: number }
    consequenceWeights: { diameter: number, facility: number }
  } }
  bands: {
    thresholds: { Moderate: number, High: number, Critical: number }
    colors: { [K in RiskBand]: string }
  }
  telemetry: { alertLikelihoodBump: number }
  inspectionIntervalYears: { [K in AssetType]: number }
}

export interface PipeInputs {
  material: string | null
  installYear: number | null
  breaks5y: number | null
  pressureIndex: number | null
  diameterMm: number | null
  nearestHospitalM: number | null
  nearestSchoolM: number | null
  roadClass: string | null
}

export interface PointAssetInputs {
  assetType: PointAssetType
  installYear: number | null
  conditionScore: number | null
  diameterMm: number | null
  nearestHospitalM: number | null
  nearestSchoolM: number | null
}

export interface RiskResult {
  likelihood: number
  consequence: number
  risk: number
  band: RiskBand
}

/** Lower bounds of Moderate, High and Critical. */
export interface BandThresholds { Moderate: number, High: number, Critical: number }
