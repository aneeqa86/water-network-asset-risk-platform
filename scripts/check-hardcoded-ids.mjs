#!/usr/bin/env node
// Fails (exit 1) if org hostnames, hosted service URLs or 32-character IDs appear outside
// .env.example, templates and docs. Run before every commit; CI runs it on every push.
import { scanRepo } from './lib/hardcoded-ids.mjs'
import { repoRoot } from './lib/paths.mjs'

const findings = scanRepo(repoRoot)
if (findings.length === 0) {
  console.log('check:ids: no hard-coded org URLs, service URLs or item IDs found.')
  process.exit(0)
}
for (const f of findings) {
  console.error(`${f.file}:${f.line}  ${f.message}  (${f.match})`)
}
console.error(`check:ids: ${findings.length} finding(s). Move these values to the content manifest, widget settings or .env.example.`)
process.exit(1)
