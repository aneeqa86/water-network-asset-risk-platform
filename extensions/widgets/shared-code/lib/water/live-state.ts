// Cross-widget contract for simulated telemetry. Network Live publishes its zone bumps into the
// Experience Builder widget state under this key; the Risk Matrix reads them.
export const LIVE_STATE_KEY = 'waterLiveZoneBumps'

export interface LiveZoneState {
  /** Zone code -> likelihood bump (0 when normal). */
  bumps: { [key: string]: number }
  /** Zone code -> status. */
  statuses: { [key: string]: 'normal' | 'low' | 'high' }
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
export function bumpsKey (bumps: { [key: string]: number } | null | undefined): string {
  if (!bumps) return ''
  return Object.keys(bumps).sort().filter(k => bumps[k] > 0).map(k => `${k}:${bumps[k]}`).join('|')
}

/** Pseudo widget id under which Network Live stores its state in appState.widgetsState. */
export const LIVE_STATE_WIDGET_ID = 'water-network-live'

const ZONE_BUMPS_BLOCK = /(\/\/ <zone-bumps>\r?\n)[\s\S]*?(\/\/ <\/zone-bumps>)/

/**
 * Rewrites the `// <zone-bumps>` block of a renderer Arcade expression with the current bumps.
 * Returns null if the expression has no such block (then the renderer is left alone).
 */
export function rewriteZoneBumps (expression: string, bumps: { [key: string]: number }): string | null {
  if (!ZONE_BUMPS_BLOCK.test(expression)) return null
  const clean: { [key: string]: number } = {}
  for (const k of Object.keys(bumps).sort()) {
    const v = bumps[k]
    if (/^[A-Za-z0-9_-]{1,16}$/.test(k) && Number.isInteger(v) && v > 0 && v <= 4) clean[k] = v
  }
  return expression.replace(ZONE_BUMPS_BLOCK, (_m, open: string, close: string) => `${open}var ZONE_BUMPS = ${JSON.stringify(clean)};\n${close}`)
}
