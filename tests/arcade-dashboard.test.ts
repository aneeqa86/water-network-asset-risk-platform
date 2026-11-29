// Dashboard data expressions need a portal at runtime, so here they are compiled (syntax and function names)
// with the placeholders filled, not executed.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { arcadeDir } from './helpers/arcade'

const dir = path.join(arcadeDir, 'dashboard')
const files = fs.readdirSync(dir).filter(f => f.endsWith('.arcade'))

describe('dashboard Arcade data expressions', () => {
  it('has the four KPI expressions', () => {
    expect(files.sort()).toEqual(['assets-by-band.arcade', 'high-risk-pipe-length.arcade', 'overdue-inspections.arcade', 'workorder-backlog.arcade'])
  })
  for (const f of files) {
    it(`${f} compiles`, async () => {
      const src = fs.readFileSync(path.join(dir, f), 'utf8')
        .replaceAll('{{PORTAL_URL}}', 'https://example.invalid').replaceAll('{{PUBLIC_VIEW_ITEM_ID}}', 'x'.repeat(8))
      expect(src).not.toMatch(/\{\{/)
      const arcade = await import('@arcgis/core/arcade.js')
      // createArcadeExecutor validates syntax and that every function is known to Arcade.
      const ex = await arcade.createArcadeExecutor(src, { variables: [] })
      expect(ex).toBeTruthy()
    })
  }
})
