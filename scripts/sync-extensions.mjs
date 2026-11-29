#!/usr/bin/env node
// Copies this repo's widgets and shared code into the Developer Edition's client/your-extensions/widgets.
// Copy (not symlink) is deliberate: the ExB webpack and tsconfig only process files that physically live under client/.
//
//   node scripts/sync-extensions.mjs          one-off copy
//   node scripts/sync-extensions.mjs --watch  copy, then re-copy on every change (Ctrl+C to stop)
import fs from 'node:fs'
import path from 'node:path'
import { exbClient, exbConfig, exbWidgets, ownedWidgetFolders, repoExtensions, repoWidgets } from './lib/paths.mjs'

const watch = process.argv.includes('--watch')

function fail (msg) {
  console.error(`sync-extensions: ${msg}`)
  process.exit(1)
}

if (!fs.existsSync(exbClient)) fail(`Developer Edition not found at "${exbClient}". Run: pnpm exb:setup`)
if (!fs.existsSync(repoWidgets)) fail(`No widgets at "${repoWidgets}".`)

const skip = new Set(['node_modules', 'dist', '.DS_Store'])

function syncOnce () {
  fs.mkdirSync(exbWidgets, { recursive: true })
  for (const sample of exbConfig.removeSampleWidgets ?? []) {
    const p = path.join(exbWidgets, sample)
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true })
  }
  for (const name of ownedWidgetFolders()) {
    const from = path.join(repoWidgets, name)
    const to = path.join(exbWidgets, name)
    fs.rmSync(to, { recursive: true, force: true })
    fs.cpSync(from, to, {
      recursive: true,
      filter: src => !skip.has(path.basename(src))
    })
  }
  // Keep the extension repo manifest in step with ours.
  fs.copyFileSync(path.join(repoExtensions, 'manifest.json'), path.join(exbClient, 'your-extensions', 'manifest.json'))
  console.log(`sync-extensions: copied ${ownedWidgetFolders().join(', ')} -> "${exbWidgets}"`)
}

syncOnce()

if (watch) {
  let timer
  fs.watch(repoExtensions, { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      try { syncOnce() } catch (e) { console.error(e) }
    }, 300)
  })
  console.log('sync-extensions: watching for changes. Restart `npm start` in client/ after adding or renaming widget files or editing a manifest.')
}
