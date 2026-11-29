import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { bumpsKey, emptyLiveState, hasActiveBumps, rewriteZoneBumps } from '../extensions/widgets/shared-code/lib/water/live-state'
import { compileFeatureExpression } from './helpers/arcade'

const renderer = fs.readFileSync(path.resolve(__dirname, '..', 'arcade', 'pipe-risk-renderer.arcade'), 'utf8')

describe('live state', () => {
  it('keys bumps stably and ignores zeros', () => {
    expect(bumpsKey({ b: 1, a: 1, c: 0 })).toBe('a:1|b:1')
    expect(bumpsKey(undefined)).toBe('')
    expect(hasActiveBumps(emptyLiveState())).toBe(false)
    expect(hasActiveBumps({ ...emptyLiveState(), bumps: { x: 1 } })).toBe(true)
  })
  it('rewrites the renderer block and keeps it valid Arcade', async () => {
    const out = rewriteZoneBumps(renderer, { 'PZ-SW': 1, 'PZ-NE': 0, 'bad key!': 1, 'PZ-SE': 9 })!
    expect(out).toContain('var ZONE_BUMPS = {"PZ-SW":1};')
    const run = await compileFeatureExpression(out)
    const pipe = { material: 'CI', install_year: 1975, breaks_5y: 2, pressure_index: 0.35, diameter_mm: 300, nearest_hospital_m: 400, nearest_school_m: 200, road_class: 'secondary' }
    expect(run({ ...pipe, pressure_zone: 'PZ-SW' })).toBe('High')
    expect(run({ ...pipe, pressure_zone: 'PZ-NE' })).toBe('Moderate')
    expect(rewriteZoneBumps(out, {})).toContain('var ZONE_BUMPS = {};')
  })
  it('returns null without a block', () => {
    expect(rewriteZoneBumps('return 1', { a: 1 })).toBeNull()
  })
})
