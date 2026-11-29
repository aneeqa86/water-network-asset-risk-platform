#!/usr/bin/env node
// One-command setup for a fresh clone:
//   1. downloads Experience Builder Developer Edition (version pinned in config/exb.json) from Esri
//   2. extracts it into the git-ignored install folder
//   3. installs server and client dependencies with pnpm (as Esri requires from 1.21)
//   4. copies this repo's widgets into client/your-extensions
//
// Options:
//   --zip "<path>"     use a Developer Edition zip you already downloaded (for example if Esri's download starts requiring sign-in)
//   --skip-install     extract and sync only
//   --force            delete and re-extract an existing install
//
// The Developer Edition is Esri software under the Esri licence terms. It is never committed to this repo.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, execSync } from 'node:child_process'
import { exbClient, exbConfig, exbRoot, exbServer, repoRoot } from './lib/paths.mjs'

const args = process.argv.slice(2)
const opt = name => args.includes(name)
const zipArgIndex = args.indexOf('--zip')
const zipArg = zipArgIndex >= 0 ? args[zipArgIndex + 1] : undefined

function log (msg) { console.log(`setup: ${msg}`) }
function fail (msg) { console.error(`setup: ${msg}`); process.exit(1) }

const nodeMajor = Number(process.versions.node.split('.')[0])
if (nodeMajor < Number(exbConfig.minimumNode)) {
  fail(`Node ${process.versions.node} found. Experience Builder ${exbConfig.version} needs Node ${exbConfig.minimumNode}+ (${exbConfig.recommendedNode} recommended).`)
}
if (String(nodeMajor) !== exbConfig.recommendedNode) {
  log(`note: Node ${process.versions.node}. Esri recommends Node ${exbConfig.recommendedNode} for ${exbConfig.version}.`)
}

// pnpm 11 reads pnpm_config_*; older releases read npm_config_*. Set both.
const STORE = path.join(repoRoot, '.pnpm-store')

function run (cmd, cwd) {
  log(`${cmd}   (in "${path.relative(repoRoot, cwd) || '.'}")`)
  // The Developer Edition client and server are their own pnpm workspaces, so pin their store to this repo's folder too.
  execSync(cmd, { cwd, stdio: 'inherit', shell: true, env: { ...process.env, pnpm_config_store_dir: STORE, npm_config_store_dir: STORE } })
}

async function download (target) {
  const api = exbConfig.downloadApi.replaceAll('{version}', exbConfig.version)
  log(`asking Esri for the ${exbConfig.version} download link`)
  const res = await fetch(api)
  if (!res.ok) fail(`download API returned HTTP ${res.status}. Download the zip manually from https://developers.arcgis.com/experience-builder/guide/downloads/ and rerun with --zip "<path>".`)
  const body = await res.json()
  if (!body.url) fail(`download API did not return a URL (${JSON.stringify(body).slice(0, 200)}). It may now need sign-in: download manually and rerun with --zip "<path>".`)
  log('downloading (about 90 MB)')
  const zipRes = await fetch(body.url)
  if (!zipRes.ok) fail(`download failed with HTTP ${zipRes.status}`)
  fs.writeFileSync(target, Buffer.from(await zipRes.arrayBuffer()))
}

function extract (zip, dest) {
  log(`extracting into "${dest}"`)
  if (process.platform === 'win32') {
    execFileSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dest], { stdio: 'inherit' })
  } else {
    execFileSync('unzip', ['-q', '-o', zip, '-d', dest], { stdio: 'inherit' })
  }
}

async function main () {
  if (opt('--force') && fs.existsSync(exbRoot)) {
    log(`removing existing install "${exbRoot}"`)
    fs.rmSync(exbRoot, { recursive: true, force: true })
  }

  if (!fs.existsSync(path.join(exbClient, 'package.json'))) {
    const dlDir = path.join(exbRoot, '_download')
    fs.mkdirSync(dlDir, { recursive: true })
    let zip = zipArg ? path.resolve(zipArg) : path.join(dlDir, `exb-${exbConfig.version}.zip`)
    if (!fs.existsSync(zip)) {
      if (zipArg) fail(`zip not found: "${zip}"`)
      await download(zip)
    }
    extract(zip, exbRoot)
    zip = undefined
  } else {
    log(`Developer Edition already present at "${exbRoot}"`)
  }

  const version = JSON.parse(fs.readFileSync(path.join(exbRoot, 'version.json'), 'utf8')).exbVersion
  if (version !== exbConfig.exbVersion) fail(`installed version ${version} does not match pinned ${exbConfig.exbVersion}. Rerun with --force.`)
  log(`Experience Builder ${version}`)

  if (!opt('--skip-install')) {
    try {
      execSync('pnpm --version', { stdio: 'ignore', shell: true })
    } catch {
      fail(`pnpm not found. Install it with: npm i -g pnpm@${exbConfig.pnpmVersion}`)
    }
    log(`pnpm store: "${STORE}"`)
    run('pnpm ci', exbServer)
    run('pnpm ci', exbClient)
  }

  run('node scripts/sync-extensions.mjs', repoRoot)

  log('done. Next steps:')
  log(`  1. cd "${path.relative(repoRoot, exbServer)}" && npm start      (builder at https://localhost:3001, sign in with your org URL and app client ID)`)
  log(`  2. cd "${path.relative(repoRoot, exbClient)}" && npm start      (rebuilds widgets on change)`)
  log('  3. node scripts/sync-extensions.mjs --watch                    (copies widget edits into the client)')
}

main().catch(e => fail(e.stack || String(e)))
