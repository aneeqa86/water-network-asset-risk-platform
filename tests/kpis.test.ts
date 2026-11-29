import { describe, expect, it } from 'vitest'
import {
  addBandCounts, cutoffMs, dateLiteral, emptyKpis, highRiskWhere, metresToKm, openWorkOrdersWhere, overdueInspectionWhere, overdueWorkOrdersWhere
} from '../extensions/widgets/shared-code/lib/water/kpis'

const NOW = Date.UTC(2026, 10, 29, 15, 30)

describe('KPI where clauses', () => {
  it('formats UTC date literals', () => {
    expect(dateLiteral(NOW)).toBe("DATE '2026-11-29'")
  })
  it('computes calendar-year cutoffs', () => {
    expect(new Date(cutoffMs(2, NOW)).toISOString()).toBe('2024-11-29T00:00:00.000Z')
    expect(new Date(cutoffMs(1, Date.UTC(2028, 1, 29))).toISOString()).toBe('2027-03-01T00:00:00.000Z')
  })
  it('overdue inspections include never-inspected, in-service assets', () => {
    expect(overdueInspectionWhere('last_inspected_on', 'status', 2, NOW))
      .toBe("(status = 'IN_SERVICE') AND (last_inspected_on IS NULL OR last_inspected_on < DATE '2024-11-29')")
  })
  it('work order backlog and overdue', () => {
    expect(openWorkOrdersWhere('status')).toBe("status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD')")
    expect(overdueWorkOrdersWhere('status', 'due_on', NOW)).toBe("(status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD')) AND (due_on < DATE '2026-11-29')")
  })
  it('high-risk bands', () => {
    expect(highRiskWhere('risk_band')).toBe("risk_band IN ('High', 'Critical')")
    expect(() => highRiskWhere('bad field')).toThrow()
  })
})

describe('KPI assembly', () => {
  it('sums band counts across asset types and ignores unknown bands', () => {
    let k = addBandCounts(emptyKpis(), 'PIPE', [{ band: 'Low', count: 10 }, { band: 'High', count: '3' }, { band: 'Weird', count: 99 }])
    k = addBandCounts(k, 'VALVE', [{ band: 'High', count: 2 }])
    expect(k.byBand).toEqual({ Low: 10, Moderate: 0, High: 5, Critical: 0 })
    expect(k.byAssetBand.PIPE?.High).toBe(3)
  })
  it('converts metres to km with one decimal', () => {
    expect(metresToKm(12345)).toBe(12.3)
    expect(metresToKm(null)).toBe(0)
  })
})
