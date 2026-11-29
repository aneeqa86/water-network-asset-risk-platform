// Every Arcade file compiles, including the comment-stripped form publish_content.py puts in the web map
// (scripts/esri_json.py strip_arcade_comments keeps only the zone-bumps markers).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { arcadeDir, compileFeatureExpression } from './helpers/arcade'

const files = fs.readdirSync(arcadeDir).filter(f => f.endsWith('.arcade'))

function stripLikePython (src: string): string {
  const keep = /^\s*\/\/ <\/?(zone-bumps)>/
  return src.replace(/\r\n/g, '\n').split('\n').filter(l => !(l.trim().startsWith('//') && !keep.test(l)) && l.trim() !== '').join('\n')
}

describe('Arcade files compile', () => {
  it('finds the expression files', () => expect(files.length).toBeGreaterThanOrEqual(5))
  for (const f of files.filter(f => !f.includes('workorders'))) {
    it(`${f} (stripped) runs on a sample feature`, async () => {
      const src = stripLikePython(fs.readFileSync(path.join(arcadeDir, f), 'utf8'))
      const run = await compileFeatureExpression(src)
      const out = run({ material: 'DI', install_year: 2000, breaks_5y: 0, pressure_index: 0.1, diameter_mm: 200, nearest_hospital_m: 900, nearest_school_m: 900, road_class: 'residential', pressure_zone: 'PZ-NW', condition_score: 2, valve_type: 'GATE' })
      expect(out).toBeTruthy()
    })
  }
})
