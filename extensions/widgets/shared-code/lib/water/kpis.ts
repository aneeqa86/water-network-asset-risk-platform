// KPI definitions shared by the Risk KPIs widget and documented in docs/DASHBOARD.md.
// The where clauses use standardized SQL date literals, which ArcGIS Online hosted layers accept.
import { and, assertField, inList } from './sql'
import { CLOSED_STATUSES, WORK_ORDER_STATUSES } from './workorders'
import { RISK_BANDS, type AssetType, type RiskBand } from './types'

const DAY = 86400000

/** `DATE 'YYYY-MM-DD'` for the UTC day of `ms`. */
export function dateLiteral (ms: number): string {
  return `DATE '${new Date(Math.floor(ms / DAY) * DAY).toISOString().slice(0, 10)}'`
}

/** Start of the UTC day `years` before `now` (calendar years, so leap days are handled). */
export function cutoffMs (years: number, now: number): number {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear() - years, d.getUTCMonth(), d.getUTCDate())
}

export function overdueInspectionWhere (lastInspectedField: string, statusField: string, intervalYears: number, now: number): string {
  const f = assertField(lastInspectedField)
  return and(`${assertField(statusField)} = 'IN_SERVICE'`, `${f} IS NULL OR ${f} < ${dateLiteral(cutoffMs(intervalYears, now))}`)
}

export const OPEN_WORK_ORDER_STATUSES = WORK_ORDER_STATUSES.filter(s => !CLOSED_STATUSES.includes(s))

export function openWorkOrdersWhere (statusField: string): string {
  return inList(statusField, OPEN_WORK_ORDER_STATUSES)
}

export function overdueWorkOrdersWhere (statusField: string, dueField: string, now: number): string {
  return and(openWorkOrdersWhere(statusField), `${assertField(dueField)} < ${dateLiteral(now)}`)
}

export function highRiskWhere (bandField: string, bands: readonly RiskBand[] = ['High', 'Critical']): string {
  return inList(bandField, bands)
}

export interface KpiValues {
  byBand: { [K in RiskBand]: number }
  byAssetBand: { [K in AssetType]?: { [B in RiskBand]: number } }
  overdueInspections: { [K in AssetType]?: number }
  openWorkOrders: number
  overdueWorkOrders: number
  highRiskPipeKm: number
}

export function emptyKpis (): KpiValues {
  return { byBand: { Low: 0, Moderate: 0, High: 0, Critical: 0 }, byAssetBand: {}, overdueInspections: {}, openWorkOrders: 0, overdueWorkOrders: 0, highRiskPipeKm: 0 }
}

/** Adds a band-count statistics result ({band: count}) for one asset type. Unknown bands are ignored. */
export function addBandCounts (k: KpiValues, assetType: AssetType, rows: ReadonlyArray<{ band: unknown, count: unknown }>): KpiValues {
  const per: { [B in RiskBand]: number } = { Low: 0, Moderate: 0, High: 0, Critical: 0 }
  for (const r of rows) {
    const b = r.band as RiskBand
    if (!RISK_BANDS.includes(b)) continue
    const n = Number(r.count) || 0
    per[b] += n
  }
  const byBand = { ...k.byBand }
  for (const b of RISK_BANDS) byBand[b] += per[b]
  return { ...k, byBand, byAssetBand: { ...k.byAssetBand, [assetType]: per } }
}

export const metresToKm = (m: unknown): number => Math.round((Number(m) || 0) / 100) / 10
