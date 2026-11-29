#!/usr/bin/env node
// Regenerates risk-config.generated.ts and the <config>/<functions> blocks in arcade/*.arcade.
//   node scripts/codegen.mjs          write
//   node scripts/codegen.mjs --check  exit 1 if anything is stale (CI)
import fs from 'node:fs'
import path from 'node:path'
import { allOutputs } from './lib/codegen-lib.mjs'
import { repoRoot } from './lib/paths.mjs'

const check = process.argv.includes('--check')
let stale = 0
for (const { file, expected } of allOutputs()) {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : ''
  if (current === expected) continue
  stale++
  const rel = path.relative(repoRoot, file)
  if (check) console.error(`codegen: stale ${rel}`)
  else { fs.writeFileSync(file, expected); console.log(`codegen: wrote ${rel}`) }
}
if (check && stale) { console.error('codegen: run `pnpm codegen` and commit the result.'); process.exit(1) }
if (!stale) console.log('codegen: everything up to date.')
