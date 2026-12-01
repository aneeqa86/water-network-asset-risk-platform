// Repository guards: no hard-coded org values, generated code is fresh.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JS module
import { isAllowed, listFiles, scanRepo, scanText } from '../scripts/lib/hardcoded-ids.mjs'
// @ts-expect-error plain JS module
import { allOutputs } from '../scripts/lib/codegen-lib.mjs'

const root = path.resolve(__dirname, '..')
// Assembled at runtime so this file does not trip its own check.
const ID = 'deadbeef'.repeat(4)
const ORG = ['https://myorg', 'maps', 'arcgis', 'com'].join('.')
const SVC = ['https://services7', 'arcgis', 'com/abc/arcgis/rest/services/x/FeatureServer'].join('.')

describe('hard-coded ID check', () => {
  it('detects org hostnames, service URLs and 32-char IDs', () => {
    const f = scanText(`const a = '${ORG}'\nconst b = "${SVC}"\nconst c = '${ID}'`)
    expect(f.map((x: { rule: string }) => x.rule)).toEqual(['org-hostname', 'hosted-service-url', 'item-id'])
  })
  it('ignores GUIDs, longer hashes and generic Esri hosts', () => {
    expect(scanText('{1d392670-33e2-456d-8435-7fad3abd8bb9}')).toEqual([])
    expect(scanText(ID + 'ab12cd34')).toEqual([])
    expect(scanText('https://www.arcgis.com https://survey123.arcgis.com/share/')).toEqual([])
  })
  it('allows .env.example, docs and templates only', () => {
    expect(isAllowed('.env.example')).toBe(true)
    expect(isAllowed('docs/DEPLOY.md')).toBe(true)
    expect(isAllowed('experience/template/config.json')).toBe(true)
    expect(isAllowed('extensions/widgets/risk-matrix/src/runtime/widget.tsx')).toBe(false)
    expect(isAllowed('scripts/publish_content.py')).toBe(false)
  })
  it('skips the in-project pnpm store and other dependency folders', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ids-'))
    for (const dir of ['.pnpm-store/v11/files', 'node_modules/x', 'src']) fs.mkdirSync(path.join(tmp, dir), { recursive: true })
    fs.writeFileSync(path.join(tmp, '.pnpm-store/v11/files/a.js'), `'${ID}'`)
    fs.writeFileSync(path.join(tmp, 'node_modules/x/b.js'), `'${ID}'`)
    fs.writeFileSync(path.join(tmp, 'src/c.js'), 'ok')
    try {
      expect(listFiles(tmp)).toEqual(['src/c.js'])
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
  it('the repository is clean', () => {
    expect(scanRepo(root)).toEqual([])
  })
})

describe('codegen', () => {
  it('generated TypeScript and Arcade blocks are up to date (run `pnpm codegen`)', () => {
    for (const { file, expected } of allOutputs() as Array<{ file: string, expected: string }>) {
      const current = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
      expect(current, path.relative(root, file)).toBe(expected)
    }
  })
})
