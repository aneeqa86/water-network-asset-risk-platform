#!/usr/bin/env node
// Runs Developer Edition checks against this repo's widgets. Always syncs first.
//   node scripts/exb.mjs tscheck   Esri's type-check of client/your-extensions
//   node scripts/exb.mjs lint      Esri's ESLint config on our widgets
//   node scripts/exb.mjs test      Esri's Jest setup (jimu-for-test) on our widget tests
//   node scripts/exb.mjs build     production webpack build of the widgets
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { exbClient, ownedWidgetFolders, repoRoot } from './lib/paths.mjs'

const task = process.argv[2]
const tasks = ['tscheck', 'lint', 'test', 'build']
if (!tasks.includes(task)) {
  console.error(`usage: node scripts/exb.mjs <${tasks.join('|')}>`)
  process.exit(2)
}
if (!fs.existsSync(path.join(exbClient, 'node_modules'))) {
  console.error('exb: Developer Edition client is not installed. Run: pnpm exb:setup')
  process.exit(1)
}

const run = (cmd, cwd = exbClient) => {
  try {
    execSync(cmd, { cwd, stdio: 'inherit', shell: true, env: { ...process.env } })
  } catch (e) {
    console.error(`exb: "${cmd}" failed (exit ${e.status})`)
    process.exit(e.status || 1)
  }
}

run('node scripts/sync-extensions.mjs', repoRoot)

const widgetGlobs = ownedWidgetFolders().map(w => `"your-extensions/widgets/${w}"`).join(' ')

switch (task) {
  case 'tscheck':
    run('npm run tscheck')
    break
  case 'lint':
    run(`npx eslint ${widgetGlobs}`)
    break
  case 'test':
    run(`npx jest --runInBand --passWithNoTests --config "${path.join(repoRoot, 'scripts', 'exb-jest.config.cjs')}" ${ownedWidgetFolders().map(w => `"your-extensions/widgets/${w}/"`).join(' ')}`)
    break
  case 'build':
    run('npm run build:prod')
    break
}
