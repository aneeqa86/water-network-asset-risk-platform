// SIMULATED TELEMETRY. Deterministic, seeded pressure generator per pressure zone.
// It is random-access: pressureAt(zone, tick) depends only on (seed, zone, tick), so every viewer
// sees the same values at the same time and tests are exact. Nothing here is measured data.

export interface ZoneSim {
  code: string
  name?: string
  nominalBar: number
  /** Daily demand swing (bar). */
  diurnalAmplitudeBar: number
  /** Noise amplitude (bar). */
  noiseBar: number
}

export interface TelemetrySettings {
  seed: number
  /** Real seconds between ticks (the widget's update interval). */
  intervalSeconds: number
  /** Simulated minutes that pass per tick, so a day cycle is visible in a demo. */
  simMinutesPerTick: number
  lowAlertBar: number
  highAlertBar: number
  /** Consecutive out-of-range readings needed to raise an alert. */
  sustainTicks: number
  /** Sparkline length. */
  windowTicks: number
  /** Ticks per event block; each block may contain one anomaly. */
  eventBlockTicks: number
  /** Chance that a block contains an anomaly, 0..1. */
  eventProbability: number
  /** Deviation (bar) that maps to pressure index 1.0. */
  indexScaleBar: number
}

export const DEFAULT_TELEMETRY: TelemetrySettings = {
  seed: 20261129,
  intervalSeconds: 5,
  simMinutesPerTick: 10,
  lowAlertBar: 2.0,
  highAlertBar: 6.5,
  sustainTicks: 3,
  windowTicks: 60,
  eventBlockTicks: 72,
  eventProbability: 0.6,
  indexScaleBar: 3
}

export const DEFAULT_ZONES: ZoneSim[] = [
  { code: 'PZ-NW', name: 'Malqa North-West', nominalBar: 4.2, diurnalAmplitudeBar: 0.6, noiseBar: 0.15 },
  { code: 'PZ-NE', name: 'Malqa North-East', nominalBar: 4.0, diurnalAmplitudeBar: 0.5, noiseBar: 0.15 },
  { code: 'PZ-SW', name: 'Malqa South-West', nominalBar: 4.5, diurnalAmplitudeBar: 0.7, noiseBar: 0.2 },
  { code: 'PZ-SE', name: 'Malqa South-East', nominalBar: 3.8, diurnalAmplitudeBar: 0.5, noiseBar: 0.15 }
]

/** Fixed epoch so tick numbers are the same for every viewer. */
export const TELEMETRY_EPOCH_MS = Date.UTC(2026, 0, 1)

export type ZoneStatus = 'normal' | 'low' | 'high'

export interface Reading { tick: number, bar: number }

// ---- deterministic hashing ----

function fnv1a (s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function mix (h: number): number {
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** Uniform [0, 1) from integer inputs. */
export function uniform (seed: number, zone: string, a: number, channel: number): number {
  let h = mix((seed >>> 0) ^ fnv1a(zone))
  h = mix(h ^ Math.imul((a | 0) + 0x9e3779b9, 0x27d4eb2d))
  h = mix(h ^ Math.imul(channel + 1, 0x165667b1))
  return h / 4294967296
}

// ---- generator ----

export interface Anomaly { start: number, end: number, kind: 'drop' | 'surge', magnitudeBar: number }

/** The anomaly (if any) in the event block containing `tick`. */
export function anomalyForBlock (zone: string, block: number, s: TelemetrySettings): Anomaly | null {
  if (uniform(s.seed, zone, block, 10) >= s.eventProbability) return null
  const minDur = Math.max(s.sustainTicks + 2, Math.floor(s.eventBlockTicks / 8))
  const maxDur = Math.max(minDur + 1, Math.floor(s.eventBlockTicks / 3))
  const dur = minDur + Math.floor(uniform(s.seed, zone, block, 11) * (maxDur - minDur))
  const start = block * s.eventBlockTicks + Math.floor(uniform(s.seed, zone, block, 12) * (s.eventBlockTicks - dur))
  const kind = uniform(s.seed, zone, block, 13) < 0.7 ? 'drop' : 'surge'
  const magnitudeBar = 1.8 + uniform(s.seed, zone, block, 14) * 1.6
  return { start, end: start + dur, kind, magnitudeBar }
}

/** Simulated pressure (bar) for a zone at a tick. Rounded to 0.01 bar. */
export function pressureAt (zone: ZoneSim, tick: number, s: TelemetrySettings = DEFAULT_TELEMETRY): number {
  const minutes = tick * s.simMinutesPerTick
  const hour = (minutes / 60) % 24
  // Demand peaks around 07:00 and 19:00 lower the pressure.
  const diurnal = -zone.diurnalAmplitudeBar * 0.5 * (1 - Math.cos((2 * Math.PI * (hour - 1)) / 12))
  const noise = (uniform(s.seed, zone.code, tick, 1) + uniform(s.seed, zone.code, tick, 2) - 1) * zone.noiseBar
  let event = 0
  const a = anomalyForBlock(zone.code, Math.floor(tick / s.eventBlockTicks), s)
  if (a && tick >= a.start && tick < a.end) {
    // Short ramp in and out so it looks like a pressure transient, not a step.
    const ramp = Math.min(1, (tick - a.start + 1) / 2, (a.end - tick) / 2)
    event = (a.kind === 'drop' ? -1 : 1) * a.magnitudeBar * ramp
  }
  const bar = Math.max(0, zone.nominalBar + diurnal + noise + event)
  return Math.round(bar * 100) / 100
}

export function tickAt (nowMs: number, s: TelemetrySettings = DEFAULT_TELEMETRY): number {
  return Math.floor((nowMs - TELEMETRY_EPOCH_MS) / (s.intervalSeconds * 1000))
}

/** The last `windowTicks` readings ending at `tick` (inclusive), oldest first. */
export function series (zone: ZoneSim, tick: number, s: TelemetrySettings = DEFAULT_TELEMETRY): Reading[] {
  const out: Reading[] = []
  for (let t = tick - s.windowTicks + 1; t <= tick; t++) out.push({ tick: t, bar: pressureAt(zone, t, s) })
  return out
}

/** Alert status from the most recent `sustainTicks` readings. */
export function zoneStatus (readings: readonly Reading[], s: TelemetrySettings = DEFAULT_TELEMETRY): ZoneStatus {
  if (readings.length < s.sustainTicks) return 'normal'
  const tail = readings.slice(-s.sustainTicks)
  if (tail.every(r => r.bar < s.lowAlertBar)) return 'low'
  if (tail.every(r => r.bar > s.highAlertBar)) return 'high'
  return 'normal'
}

/** 0..1 deviation of the latest reading from nominal. */
export function pressureIndex (zone: ZoneSim, bar: number, s: TelemetrySettings = DEFAULT_TELEMETRY): number {
  const v = Math.abs(bar - zone.nominalBar) / s.indexScaleBar
  return Math.round(Math.min(1, v) * 1000) / 1000
}

export interface ZoneSnapshot {
  zone: ZoneSim
  readings: Reading[]
  latest: number
  status: ZoneStatus
  index: number
}

export function snapshot (zones: readonly ZoneSim[], tick: number, s: TelemetrySettings = DEFAULT_TELEMETRY): ZoneSnapshot[] {
  return zones.map(zone => {
    const readings = series(zone, tick, s)
    const latest = readings[readings.length - 1].bar
    return { zone, readings, latest, status: zoneStatus(readings, s), index: pressureIndex(zone, latest, s) }
  })
}

/** Likelihood bump per zone: `bump` for zones in alert, 0 otherwise. */
export function zoneBumps (snap: readonly ZoneSnapshot[], bump: number): { [key: string]: number } {
  const out: { [key: string]: number } = {}
  for (const z of snap) out[z.zone.code] = z.status === 'normal' ? 0 : bump
  return out
}

/** Validates telemetry settings. Returns error keys. */
export function validateTelemetry (s: TelemetrySettings): string[] {
  const e: string[] = []
  if (!(s.intervalSeconds >= 1 && s.intervalSeconds <= 3600)) e.push('intervalOutOfRange')
  if (!(s.lowAlertBar < s.highAlertBar)) e.push('lowNotBelowHigh')
  if (!(Number.isInteger(s.sustainTicks) && s.sustainTicks >= 1)) e.push('sustainInvalid')
  if (!(Number.isInteger(s.windowTicks) && s.windowTicks >= s.sustainTicks && s.windowTicks <= 500)) e.push('windowInvalid')
  if (!(s.eventProbability >= 0 && s.eventProbability <= 1)) e.push('probabilityInvalid')
  if (!(s.eventBlockTicks >= 16)) e.push('blockTooShort')
  return e
}

/** Sparkline SVG path for readings scaled to width x height. */
export function sparklinePath (readings: readonly Reading[], width: number, height: number, minBar: number, maxBar: number): string {
  if (readings.length === 0 || maxBar <= minBar) return ''
  const dx = readings.length > 1 ? width / (readings.length - 1) : 0
  return readings.map((r, i) => {
    const y = height - ((Math.min(maxBar, Math.max(minBar, r.bar)) - minBar) / (maxBar - minBar)) * height
    return `${i === 0 ? 'M' : 'L'}${(i * dx).toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}
