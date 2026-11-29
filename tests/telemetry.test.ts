import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TELEMETRY, DEFAULT_ZONES, TELEMETRY_EPOCH_MS, anomalyForBlock, pressureAt, pressureIndex, series, snapshot,
  sparklinePath, tickAt, uniform, validateTelemetry, zoneBumps, zoneStatus
} from '../extensions/widgets/shared-code/lib/water/telemetry'

const S = DEFAULT_TELEMETRY
const NW = DEFAULT_ZONES[0]

describe('determinism', () => {
  it('uniform is deterministic and in [0,1)', () => {
    const a = uniform(1, 'PZ-NW', 42, 1)
    expect(uniform(1, 'PZ-NW', 42, 1)).toBe(a)
    expect(uniform(2, 'PZ-NW', 42, 1)).not.toBe(a)
    expect(uniform(1, 'PZ-NE', 42, 1)).not.toBe(a)
    for (let i = 0; i < 1000; i++) {
      const u = uniform(7, 'z', i, 3)
      expect(u).toBeGreaterThanOrEqual(0)
      expect(u).toBeLessThan(1)
    }
  })
  it('pressureAt depends only on (seed, zone, tick)', () => {
    expect(pressureAt(NW, 1000)).toBe(pressureAt(NW, 1000))
    expect(pressureAt(NW, 1000, { ...S, seed: 1 })).not.toBe(pressureAt(NW, 1000))
  })
  it('golden values stay fixed (change only on purpose)', () => {
    const v = [0, 1, 2, 100, 5000].map(t => pressureAt(NW, t))
    expect(v).toMatchInlineSnapshot(`
      [
        4.13,
        4.09,
        4.15,
        3.8,
        3.72,
      ]
    `)
  })
})

describe('generator shape', () => {
  it('stays near nominal outside anomalies and never goes negative', () => {
    let normal = 0
    let n = 0
    for (let t = 0; t < 5000; t++) {
      const p = pressureAt(NW, t)
      expect(p).toBeGreaterThanOrEqual(0)
      const a = anomalyForBlock(NW.code, Math.floor(t / S.eventBlockTicks), S)
      if (!a || t < a.start || t >= a.end) {
        n++
        if (Math.abs(p - NW.nominalBar) <= NW.diurnalAmplitudeBar + NW.noiseBar + 0.01) normal++
      }
    }
    expect(normal).toBe(n)
  })
  it('produces anomalies at roughly the configured rate', () => {
    let hits = 0
    for (let b = 0; b < 1000; b++) if (anomalyForBlock(NW.code, b, S)) hits++
    expect(hits / 1000).toBeGreaterThan(0.5)
    expect(hits / 1000).toBeLessThan(0.7)
  })
  it('anomalies sit inside their block and outlast the sustain window', () => {
    for (let b = 0; b < 200; b++) {
      const a = anomalyForBlock('PZ-SE', b, S)
      if (!a) continue
      expect(a.start).toBeGreaterThanOrEqual(b * S.eventBlockTicks)
      expect(a.end).toBeLessThanOrEqual((b + 1) * S.eventBlockTicks)
      expect(a.end - a.start).toBeGreaterThan(S.sustainTicks)
    }
  })
  it('some drop anomaly drives the zone into a low alert', () => {
    let found = false
    for (let t = 0; t < 20000 && !found; t++) if (zoneStatus(series(NW, t)) === 'low') found = true
    expect(found).toBe(true)
  })
})

describe('ticks and series', () => {
  it('maps wall clock to ticks from a fixed epoch', () => {
    expect(tickAt(TELEMETRY_EPOCH_MS)).toBe(0)
    expect(tickAt(TELEMETRY_EPOCH_MS + 5000 * 10 + 4999)).toBe(10)
  })
  it('series has windowTicks readings ending at tick', () => {
    const s = series(NW, 500)
    expect(s).toHaveLength(S.windowTicks)
    expect(s[s.length - 1].tick).toBe(500)
  })
})

describe('alerts', () => {
  const r = (bars: number[]) => bars.map((bar, tick) => ({ tick, bar }))
  it('needs sustainTicks consecutive readings', () => {
    expect(zoneStatus(r([4, 1.5, 1.5, 1.5]))).toBe('low')
    expect(zoneStatus(r([4, 4, 1.5, 1.5]))).toBe('normal')
    expect(zoneStatus(r([1.5, 4, 1.5]))).toBe('normal')
    expect(zoneStatus(r([7, 7, 7]))).toBe('high')
    expect(zoneStatus(r([1.0]))).toBe('normal')
  })
  it('bumps only alerting zones', () => {
    const snap = snapshot(DEFAULT_ZONES, 100)
    const forced = snap.map((z, i) => ({ ...z, status: i === 0 ? 'low' as const : 'normal' as const }))
    expect(zoneBumps(forced, 1)).toEqual({ 'PZ-NW': 1, 'PZ-NE': 0, 'PZ-SW': 0, 'PZ-SE': 0 })
  })
  it('pressure index is 0..1', () => {
    expect(pressureIndex(NW, NW.nominalBar)).toBe(0)
    expect(pressureIndex(NW, NW.nominalBar - 1.5)).toBe(0.5)
    expect(pressureIndex(NW, 0)).toBe(1)
  })
})

describe('validation and sparkline', () => {
  it('validates settings', () => {
    expect(validateTelemetry(S)).toEqual([])
    expect(validateTelemetry({ ...S, lowAlertBar: 7 })).toContain('lowNotBelowHigh')
    expect(validateTelemetry({ ...S, intervalSeconds: 0 })).toContain('intervalOutOfRange')
    expect(validateTelemetry({ ...S, windowTicks: 1 })).toContain('windowInvalid')
  })
  it('draws a path', () => {
    expect(sparklinePath([{ tick: 0, bar: 0 }, { tick: 1, bar: 10 }], 100, 20, 0, 10)).toBe('M0.0,20.0 L100.0,0.0')
    expect(sparklinePath([], 100, 20, 0, 10)).toBe('')
  })
})
