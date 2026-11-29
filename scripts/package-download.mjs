#!/usr/bin/env node
// Packages the experience as a static site ready for Vercel (or any static host), without a browser:
//   1. syncs the widgets into the Developer Edition
//   2. calls Esri's zipApp() from the Developer Edition server with NODE_ENV=production, which compiles the custom
//      widgets (npm run build:for-download) and writes the same zip as the builder's "Download" button
//   3. extracts it to deploy/site/ and adds vercel.json
//
//   node scripts/package-download.mjs [--app-id water-risk] [--client-id <id>]
//
// The client ID comes from --client-id, EXB_CLIENT_ID, or content-manifest.json (appRegistration.clientId).
// deploy/ is git-ignored: the site contains Esri's Experience Builder runtime, which is not committed to this repo.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, execSync } from 'node:child_process'
import { exbClient, exbServer, repoRoot } from './lib/paths.mjs'

const args = process.argv.slice(2)
const arg = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def }
const appId = arg('--app-id', 'water-risk')
const manifestPath = path.join(repoRoot, 'content-manifest.json')
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {}
const clientId = arg('--client-id', process.env.EXB_CLIENT_ID || manifest.items?.appRegistration?.clientId || '')

function fail (msg) { console.error(`package: ${msg}`); process.exit(1) }

const appDir = path.join(exbServer, 'public', 'apps', appId)
if (!fs.existsSync(path.join(appDir, 'config.json'))) fail(`no local app "${appId}". Run: python scripts/build_experience.py --local-only`)
if (!clientId) console.warn('package: warning: no client ID. Sign-in will not work in the packaged app until you rebuild with one.')

const deployDir = path.join(repoRoot, 'deploy')
const zipPath = path.join(deployDir, 'water-network-asset-risk-platform.zip')
const siteDir = path.join(deployDir, 'site')
fs.mkdirSync(deployDir, { recursive: true })
fs.rmSync(zipPath, { force: true })
fs.rmSync(siteDir, { recursive: true, force: true })

execSync('node scripts/sync-extensions.mjs', { cwd: repoRoot, stdio: 'inherit' })

console.log('package: building and zipping (this compiles the custom widgets, about a minute)')
const script = `require('./src/middlewares/dev/apps/app-download.js').zipApp(${JSON.stringify(appId)}, ${JSON.stringify(zipPath)}, ${JSON.stringify(clientId)}, { locales: ['en', 'ar'] })`
execFileSync(process.execPath, ['-e', script], { cwd: exbServer, stdio: 'inherit', env: { ...process.env, NODE_ENV: 'production' } })

// zipApp writes asynchronously; wait for the file to appear and settle.
const t0 = Date.now()
let last = -1
while (Date.now() - t0 < 120000) {
  if (fs.existsSync(zipPath)) {
    const size = fs.statSync(zipPath).size
    if (size > 0 && size === last) break
    last = size
  }
  execSync(process.platform === 'win32' ? 'ping -n 2 127.0.0.1 >NUL' : 'sleep 1', { shell: true })
}
if (!fs.existsSync(zipPath)) fail('zip was not created')

fs.mkdirSync(siteDir, { recursive: true })
if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-xf', zipPath, '-C', siteDir], { stdio: 'inherit' })
else execFileSync('unzip', ['-q', '-o', zipPath, '-d', siteDir], { stdio: 'inherit' })
fs.copyFileSync(path.join(repoRoot, 'deploy-config', 'vercel.json'), path.join(siteDir, 'vercel.json'))

const index = path.join(siteDir, 'index.html')
if (!fs.existsSync(index)) fail('index.html missing from the package')
const cfgFile = fs.readdirSync(path.join(siteDir, 'cdn')).map(d => path.join(siteDir, 'cdn', d, 'config.json')).find(f => fs.existsSync(f))
const cfg = cfgFile ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {}
const widgets = Object.values(cfg.widgets ?? {}).map(w => w.uri).filter(u => !u.includes('/arcgis/') && !u.includes('/common/'))
const missing = widgets.filter(u => !fs.existsSync(path.join(path.dirname(cfgFile), u, 'dist', 'runtime', 'widget.js')))
if (missing.length) fail(`custom widget bundles missing: ${missing.join(', ')}`)

console.log(`package: done.
  zip:  ${zipPath}
  site: ${siteDir}  (custom widgets: ${[...new Set(widgets)].join(', ')})
  client ID in app: ${cfg.attributes?.clientId ? 'set' : 'NOT SET'}
Deploy deploy/site as a static site. See docs/DEPLOY.md.`)
void exbClient
