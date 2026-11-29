// Cross-widget contract for simulated telemetry. Network Live publishes its zone bumps into the
// Experience Builder widget state under this key; the Risk Matrix reads them.
export const LIVE_STATE_KEY = 'waterLiveZoneBumps'

export interface LiveZoneState {
  /** Zone code -> likelihood bump (0 when normal). */
  bumps: Record<string, number>
  /** Zone code -> status. */
  statuses: Record<string, 'normal' | 'low' | 'high'>
  tick: number
  /** Always true. Kept in the payload so consumers can label derived values. */
  simulated: true
}

export function emptyLiveState (): LiveZoneState {
  return { bumps: {}, statuses: {}, tick: 0, simulated: true }
}

export function hasActiveBumps (s: LiveZoneState | null | undefined): boolean {
  return !!s && Object.values(s.bumps).some(b => b > 0)
}

/** Stable string so React effects only rerun when bumps actually change. */
export function bumpsKey (bumps: Record<string, number> | null | undefined): string {
  if (!bumps) return ''
  return Object.keys(bumps).sort().filter(k => bumps[k] > 0).map(k => `${k}:${bumps[k]}`).join('|')
}
