import { describe, expect, it } from 'vitest'
import { bucket, cellKey, cellsWhere, parseCellKey, storedLikelihoodsFor, sumMatrices, toggleCell } from '../extensions/widgets/shared-code/lib/water/matrix'
import { assertField, quote } from '../extensions/widgets/shared-code/lib/water/sql'

const T = { Moderate: 5, High: 10, Critical: 16 }
const F = { likelihood: 'likelihood_score', consequence: 'consequence_score', zone: 'pressure_zone' }

describe('bucket', () => {
  const rows = [
    { likelihood: 1, consequence: 1, zone: 'PZ-NW', count: 10 },
    { likelihood: 3, consequence: 4, zone: 'PZ-NW', count: 5 },
    { likelihood: 3, consequence: 4, zone: 'PZ-SE', count: 2 },
    { likelihood: 5, consequence: 5, zone: 'PZ-SE', count: 1 },
    { likelihood: 0, consequence: 3, zone: 'PZ-SE', count: 99 },
    { likelihood: 2, consequence: 2, zone: null, count: 0 }
  ]
  it('counts cells and bands, skipping invalid rows', () => {
    const m = bucket(rows, T)
    expect(m.counts[0][0]).toBe(10)
    expect(m.counts[2][3]).toBe(7)
    expect(m.counts[4][4]).toBe(1)
    expect(m.total).toBe(18)
    expect(m.byBand).toEqual({ Low: 10, Moderate: 0, High: 7, Critical: 1 })
  })
  it('moves bumped zones up one likelihood row', () => {
    const m = bucket(rows, T, { 'PZ-NW': 1 })
    expect(m.counts[1][0]).toBe(10) // 1 -> 2
    expect(m.counts[3][3]).toBe(5) // 3 -> 4, risk 16 Critical
    expect(m.counts[2][3]).toBe(2)
    expect(m.byBand.Critical).toBe(6)
    expect(m.total).toBe(18)
  })
  it('sums matrices for "all assets"', () => {
    const a = bucket(rows, T)
    const s = sumMatrices([a, a])
    expect(s.total).toBe(36)
    expect(s.counts[2][3]).toBe(14)
    expect(s.byBand.Low).toBe(20)
  })
})

describe('cell keys and selection', () => {
  it('round-trips keys', () => {
    expect(cellKey({ l: 3, c: 4 })).toBe('L3C4')
    expect(parseCellKey('L3C4')).toEqual({ l: 3, c: 4 })
    expect(parseCellKey('L6C1')).toBeNull()
  })
  it('toggles cells', () => {
    let s = toggleCell([], { l: 1, c: 2 })
    s = toggleCell(s, { l: 5, c: 5 })
    expect(s).toEqual(['L1C2', 'L5C5'])
    expect(toggleCell(s, { l: 1, c: 2 })).toEqual(['L5C5'])
  })
})

describe('cellsWhere', () => {
  it('selects everything with no cells', () => {
    expect(cellsWhere([], F)).toBe('1=1')
  })
  it('builds a plain clause without bumps', () => {
    expect(cellsWhere([{ l: 3, c: 4 }], F)).toBe('(likelihood_score = 3) AND (consequence_score = 4)')
  })
  it('ORs several cells', () => {
    expect(cellsWhere([{ l: 1, c: 1 }, { l: 5, c: 5 }], F))
      .toBe('((likelihood_score = 1) AND (consequence_score = 1)) OR ((likelihood_score = 5) AND (consequence_score = 5))')
  })
  it('maps adjusted likelihood back to stored values in bumped zones', () => {
    expect(storedLikelihoodsFor(4, 1)).toEqual([3])
    expect(storedLikelihoodsFor(5, 1)).toEqual([4, 5])
    expect(storedLikelihoodsFor(1, 1)).toEqual([])
    const w = cellsWhere([{ l: 5, c: 3 }], F, { 'PZ-NW': 1, 'PZ-SE': 0 })
    expect(w).toBe("(consequence_score = 3) AND (((pressure_zone IN ('PZ-NW')) AND (likelihood_score IN (4, 5))) OR (((pressure_zone IS NULL OR pressure_zone NOT IN ('PZ-NW'))) AND (likelihood_score = 5)))")
  })
  it('ignores bumps when no zone field is mapped', () => {
    expect(cellsWhere([{ l: 2, c: 2 }], { likelihood: 'l', consequence: 'c' }, { 'PZ-NW': 1 })).toBe('(l = 2) AND (c = 2)')
  })
  it('rejects unsafe field names', () => {
    expect(() => cellsWhere([{ l: 1, c: 1 }], { likelihood: 'x; DROP', consequence: 'c' })).toThrow()
  })
})

describe('sql helpers', () => {
  it('quotes strings', () => {
    expect(quote("O'Brien")).toBe("'O''Brien'")
    expect(quote(3)).toBe('3')
    expect(() => quote(Infinity)).toThrow()
    expect(() => assertField('1abc')).toThrow()
  })
})

describe('bandsByZone and zonesWhere', () => {
  const rows = [
    { likelihood: 3, consequence: 4, zone: 'PZ-SW', count: 4 },
    { likelihood: 1, consequence: 1, zone: 'PZ-SW', count: 6 },
    { likelihood: 2, consequence: 2, zone: 'PZ-NE', count: 5 },
    { likelihood: 2, consequence: 2, zone: null, count: 1 }
  ]
  it('summarises bands per zone, unknown zone last', async () => {
    const { bandsByZone } = await import('../extensions/widgets/shared-code/lib/water/matrix')
    const s = bandsByZone(rows, T)
    expect(s.map(z => z.zone)).toEqual(['PZ-NE', 'PZ-SW', ''])
    expect(s[1]).toEqual({ zone: 'PZ-SW', total: 10, byBand: { Low: 6, Moderate: 0, High: 4, Critical: 0 } })
    const bumped = bandsByZone(rows, T, { 'PZ-SW': 1 })
    expect(bumped[1].byBand.Critical).toBe(4)
  })
  it('builds a zone filter', async () => {
    const { zonesWhere } = await import('../extensions/widgets/shared-code/lib/water/matrix')
    expect(zonesWhere([], 'pressure_zone')).toBe('1=1')
    expect(zonesWhere(['PZ-SW', 'PZ-NE'], 'pressure_zone')).toBe("pressure_zone IN ('PZ-NE', 'PZ-SW')")
  })
})
