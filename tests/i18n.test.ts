// Message bundles: en (default.ts) and ar (ar.js, machine-drafted) must have identical keys and placeholders.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const widgetsDir = path.resolve(__dirname, '..', 'extensions', 'widgets')
const widgets = fs.readdirSync(widgetsDir).filter(w => fs.existsSync(path.join(widgetsDir, w, 'manifest.json')))

function loadDefault (file: string): Record<string, string> {
  const src = fs.readFileSync(file, 'utf8').replace(/^\s*export default\s*/m, 'return ')
  return new Function(src)()
}

function loadSystemJs (file: string): Record<string, string> {
  let out: Record<string, string> = {}
  const System = { register: (_deps: string[], fn: (e: (o: Record<string, string>) => void) => { execute: () => void }) => { fn(o => { out = o }).execute() } }
  new Function('System', fs.readFileSync(file, 'utf8'))(System)
  return out
}

const placeholders = (s: string) => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort()

describe.each(widgets)('%s', widget => {
  const manifest = JSON.parse(fs.readFileSync(path.join(widgetsDir, widget, 'manifest.json'), 'utf8'))
  for (const surface of ['runtime', 'setting']) {
    const dir = path.join(widgetsDir, widget, 'src', surface, 'translations')
    if (!fs.existsSync(dir)) continue
    const en = loadDefault(path.join(dir, 'default.ts'))
    const ar = loadSystemJs(path.join(dir, 'ar.js'))

    it(`${surface}: ar has exactly the en keys`, () => {
      expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort())
    })
    it(`${surface}: placeholders match and no string is empty`, () => {
      for (const k of Object.keys(en)) {
        expect(placeholders(ar[k] ?? ''), `${widget}/${surface}/${k}`).toEqual(placeholders(en[k]))
        expect(ar[k]?.trim().length, `${widget}/${surface}/${k}`).toBeGreaterThan(0)
      }
    })
    it(`${surface}: Arabic strings contain Arabic script (not copied English)`, () => {
      const untranslatedOk = /^[\s{}\w.:,()+#‎-]*$/ // codes such as '{type} {id}' or 'Survey123 (...)' may stay Latin
      const latinOnly = Object.entries(ar).filter(([k, v]) => !/[؀-ۿ]/.test(v) && !untranslatedOk.test(v) && v !== en[k])
      expect(latinOnly).toEqual([])
    })
  }
  it('manifest declares en and ar, label matches _widgetLabel', () => {
    expect(manifest.translatedLocales).toEqual(['en', 'ar'])
    const en = loadDefault(path.join(widgetsDir, widget, 'src', 'runtime', 'translations', 'default.ts'))
    expect(en._widgetLabel).toBe(manifest.label)
  })
})

it('every widget is covered', () => {
  expect(widgets.sort()).toEqual(['network-live', 'risk-kpis', 'risk-matrix', 'work-orders'])
})
