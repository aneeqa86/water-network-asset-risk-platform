// Parity: the TypeScript model and the Arcade expressions must agree with the shared fixtures
// (data/schema/risk-fixtures.json). Python is checked against the same file by data/tests/test_water_risk.py.
import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { adjustLikelihood, riskBand, scorePipe, scorePointAsset } from '../extensions/widgets/shared-code/lib/water/risk'
import { compileFeatureExpression, readArcade } from './helpers/arcade'
import { fixturesPath, loadFixtures, toPipeInputs, toPointInputs, type Expected } from './helpers/fixtures'

const fixtures = loadFixtures()

function tsPipe (attrs: Record<string, unknown>, bumps: Record<string, number> = {}): Expected {
  const r = scorePipe(toPipeInputs(attrs))
  const zone = attrs.pressure_zone as string | null
  const l2 = adjustLikelihood(r.likelihood, zone ? bumps[zone] ?? 0 : 0)
  return { ...r, rendererBand: riskBand(l2 * r.consequence) }
}

describe('fixtures file', () => {
  it('has every expected value filled in', () => {
    if (process.env.UPDATE_FIXTURES) {
      for (const f of fixtures.pipes) f.expected = tsPipe(f.attributes, f.zoneBumps)
      for (const f of fixtures.points) {
        const r = scorePointAsset(toPointInputs(f.assetType, f.attributes))
        f.expected = { ...r, rendererBand: r.band }
      }
      fs.writeFileSync(fixturesPath, JSON.stringify(fixtures, null, 2) + '\n')
    }
    expect(fixtures.pipes.every(f => f.expected)).toBe(true)
    expect(fixtures.points.every(f => f.expected)).toBe(true)
  })
})

describe('TypeScript matches fixtures', () => {
  for (const f of fixtures.pipes) {
    it(`pipe: ${f.name}`, () => expect(tsPipe(f.attributes, f.zoneBumps)).toEqual(f.expected))
  }
  for (const f of fixtures.points) {
    it(`${f.assetType.toLowerCase()}: ${f.name}`, () => {
      const r = scorePointAsset(toPointInputs(f.assetType, f.attributes))
      expect({ ...r, rendererBand: r.band }).toEqual(f.expected)
    })
  }
})

describe('Arcade matches fixtures', () => {
  let pointRenderer: (a: Record<string, unknown>) => unknown
  let pipePopup: (a: Record<string, unknown>) => unknown
  beforeAll(async () => {
    pointRenderer = await compileFeatureExpression(readArcade('point-risk-renderer.arcade'))
    pipePopup = await compileFeatureExpression(readArcade('pipe-risk-popup.arcade'))
  })

  for (const f of fixtures.pipes) {
    it(`pipe renderer: ${f.name}`, async () => {
      const run = await compileFeatureExpression(readArcade('pipe-risk-renderer.arcade', f.zoneBumps ?? {}))
      expect(run(f.attributes)).toBe(f.expected!.rendererBand)
    })
    it(`pipe popup: ${f.name}`, () => {
      const out = pipePopup(f.attributes) as { type: string, text: string }
      expect(out.type).toBe('text')
      expect(out.text).toContain(`${f.expected!.band} risk</b> (${f.expected!.risk} of 25)`)
      expect(out.text).toContain(`Likelihood ${f.expected!.likelihood} of 5`)
      expect(out.text).toContain(`Consequence ${f.expected!.consequence} of 5`)
    })
  }
  for (const f of fixtures.points) {
    it(`point renderer: ${f.name}`, () => {
      expect(pointRenderer(f.attributes)).toBe(f.expected!.rendererBand)
    })
  }
})
