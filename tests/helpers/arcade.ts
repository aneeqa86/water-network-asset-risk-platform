// Runs Arcade expressions in Node with the official executor from @arcgis/core, so the parity tests
// exercise the real Arcade language rather than a re-implementation.
import fs from 'node:fs'
import path from 'node:path'

let arcadeMod: typeof import('@arcgis/core/arcade.js') | null = null
let GraphicCtor: typeof import('@arcgis/core/Graphic.js').default | null = null

async function load () {
  if (!arcadeMod) {
    arcadeMod = await import('@arcgis/core/arcade.js')
    GraphicCtor = (await import('@arcgis/core/Graphic.js')).default
  }
  return { arcade: arcadeMod, Graphic: GraphicCtor! }
}

export const arcadeDir = path.resolve(__dirname, '..', '..', 'arcade')

export function readArcade (name: string, zoneBumps?: Record<string, number>): string {
  let src = fs.readFileSync(path.join(arcadeDir, name), 'utf8').replace(/\r\n/g, '\n')
  if (zoneBumps) {
    src = src.replace(/(\/\/ <zone-bumps>\n)[\s\S]*?(\/\/ <\/zone-bumps>)/, `$1var ZONE_BUMPS = ${JSON.stringify(zoneBumps)};\n$2`)
  }
  return src
}

export async function compileFeatureExpression (script: string) {
  const { arcade, Graphic } = await load()
  const executor = await arcade.createArcadeExecutor(script, {
    variables: [{ name: '$feature', type: 'feature' }]
  })
  return (attributes: Record<string, unknown>) => executor.execute({ $feature: new Graphic({ attributes }) })
}
