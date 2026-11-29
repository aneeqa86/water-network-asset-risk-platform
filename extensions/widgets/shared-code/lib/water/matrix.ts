// Risk matrix bucketing and cell-filter SQL. Pure functions; the Risk Matrix widget feeds them
// group-by statistics rows from its data sources and applies the resulting where clause through the data source.
import { adjustLikelihood, riskBand } from './risk'
import { and, assertField, inList, or } from './sql'
import { RISK_BANDS, type BandThresholds, type RiskBand } from './types'

export interface MatrixFieldMap {
  likelihood: string
  consequence: string
  /** Optional. Needed for telemetry-driven likelihood bumps. */
  zone?: string
}

/** One row of a group-by statistics query: (likelihood, consequence[, zone]) -> count. */
export interface StatRow {
  likelihood: number
  consequence: number
  zone?: string | null
  count: number
}

export interface Cell { l: number, c: number }

export type ZoneBumps = Readonly<{ [key: string]: number }>

export interface MatrixResult {
  /** counts[l-1][c-1] */
  counts: number[][]
  total: number
  byBand: { [K in RiskBand]: number }
}

export const cellKey = (cell: Cell): string => `L${cell.l}C${cell.c}`
export function parseCellKey (key: string): Cell | null {
  const m = /^L([1-5])C([1-5])$/.exec(key)
  return m ? { l: Number(m[1]), c: Number(m[2]) } : null
}

export function emptyCounts (): number[][] {
  return Array.from({ length: 5 }, () => [0, 0, 0, 0, 0])
}

const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5

/** Buckets rows into a 5x5 grid, applying zone likelihood bumps. Rows with invalid scores are skipped. */
export function bucket (rows: readonly StatRow[], thresholds: BandThresholds, bumps: ZoneBumps = {}): MatrixResult {
  const counts = emptyCounts()
  const byBand = Object.fromEntries(RISK_BANDS.map(b => [b, 0])) as { [K in RiskBand]: number }
  let total = 0
  for (const r of rows) {
    if (!valid(r.likelihood) || !valid(r.consequence) || !(r.count > 0)) continue
    const bump = r.zone ? (bumps[r.zone] ?? 0) : 0
    const l = adjustLikelihood(r.likelihood, bump)
    counts[l - 1][r.consequence - 1] += r.count
    byBand[riskBand(l * r.consequence, thresholds)] += r.count
    total += r.count
  }
  return { counts, total, byBand }
}

/** Adds several matrices (for the "All assets" toggle). */
export function sumMatrices (parts: readonly MatrixResult[]): MatrixResult {
  const counts = emptyCounts()
  const byBand = Object.fromEntries(RISK_BANDS.map(b => [b, 0])) as { [K in RiskBand]: number }
  let total = 0
  for (const p of parts) {
    for (let l = 0; l < 5; l++) for (let c = 0; c < 5; c++) counts[l][c] += p.counts[l][c]
    for (const b of RISK_BANDS) byBand[b] += p.byBand[b]
    total += p.total
  }
  return { counts, total, byBand }
}

export function cellBand (cell: Cell, thresholds: BandThresholds): RiskBand {
  return riskBand(cell.l * cell.c, thresholds)
}

/** Stored likelihood values that end up at adjusted likelihood `l` under `bump`. */
export function storedLikelihoodsFor (l: number, bump: number): number[] {
  const out: number[] = []
  for (let s = 1; s <= 5; s++) if (adjustLikelihood(s, bump) === l) out.push(s)
  return out
}

/**
 * Where clause selecting the assets in the given cells, in terms of the STORED fields,
 * so it can be pushed to the data source (and from there to the map and table).
 */
export function cellsWhere (cells: readonly Cell[], fields: MatrixFieldMap, bumps: ZoneBumps = {}): string {
  if (cells.length === 0) return '1=1'
  const L = assertField(fields.likelihood)
  const C = assertField(fields.consequence)
  const bumped = fields.zone ? Object.entries(bumps).filter(([, b]) => b > 0) : []
  const byBump = new Map<number, string[]>()
  for (const [zone, b] of bumped) byBump.set(b, [...(byBump.get(b) ?? []), zone])
  const allBumpedZones = bumped.map(([z]) => z).sort()

  const lCond = (values: number[]) => values.length === 0 ? '1=0' : values.length === 1 ? `${L} = ${values[0]}` : inList(L, values)

  const parts = cells.filter(c => valid(c.l) && valid(c.c)).map(cell => {
    if (!fields.zone || bumped.length === 0) return and(`${L} = ${cell.l}`, `${C} = ${cell.c}`)
    const zone = assertField(fields.zone)
    const branches: string[] = []
    for (const [b, zones] of [...byBump.entries()].sort((a, z) => a[0] - z[0])) {
      const stored = storedLikelihoodsFor(cell.l, b)
      if (stored.length) branches.push(and(inList(zone, zones.sort()), lCond(stored)))
    }
    branches.push(and(`(${zone} IS NULL OR ${zone} NOT IN (${allBumpedZones.map(z => `'${z.replace(/'/g, "''")}'`).join(', ')}))`, `${L} = ${cell.l}`))
    return and(`${C} = ${cell.c}`, or(...branches))
  })
  return or(...parts)
}

/** Toggle a cell in a selection (multi-select). */
export function toggleCell (selection: readonly string[], cell: Cell): string[] {
  const k = cellKey(cell)
  return selection.includes(k) ? selection.filter(x => x !== k) : [...selection, k].sort()
}

export interface ZoneSummary { zone: string, total: number, byBand: { [K in RiskBand]: number } }

/** Counts by risk band per pressure zone (Supervisor summary), applying the same zone bumps as the matrix. */
export function bandsByZone (rows: readonly StatRow[], thresholds: BandThresholds, bumps: ZoneBumps = {}): ZoneSummary[] {
  const byZone = new Map<string, StatRow[]>()
  for (const r of rows) {
    const z = r.zone ?? ''
    byZone.set(z, [...(byZone.get(z) ?? []), r])
  }
  return [...byZone.entries()]
    .map(([zone, rs]) => {
      const m = bucket(rs, thresholds, bumps)
      return { zone, total: m.total, byBand: m.byBand }
    })
    .filter(z => z.total > 0)
    .sort((a, b) => (a.zone === '' ? 1 : b.zone === '' ? -1 : a.zone.localeCompare(b.zone)))
}

/** Where clause for a set of zones. */
export function zonesWhere (zones: readonly string[], zoneField: string): string {
  return zones.length ? inList(zoneField, [...zones].sort()) : '1=1'
}
