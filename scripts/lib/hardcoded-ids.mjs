// Detects org-specific ArcGIS values that must never be hard-coded in source:
// org portal hostnames, hosted service URLs and 32-character item / client IDs.
import fs from 'node:fs'
import path from 'node:path'

export const RULES = [
  { id: 'org-hostname', re: /\b[a-z0-9-]+\.maps\.arcgis\.com\b/gi, message: 'ArcGIS Online org hostname' },
  { id: 'hosted-service-url', re: /\bservices\d*\.arcgis\.com\b/gi, message: 'hosted feature service URL' },
  { id: 'item-id', re: /(?<![0-9a-f-])[0-9a-f]{32}(?![0-9a-f-])/gi, message: '32-character item or client ID' }
]

// Paths (relative, forward slashes) where real values are allowed: env example, templates and docs.
export const ALLOW = [
  /^\.env\.example$/,
  /^docs\//,
  /\.md$/i,
  /^experience\/template\//,
  /^dashboard\/template\//
]

const SKIP_DIRS = new Set([
  '.git', 'node_modules', '.pnpm-store', 'experience-builder', 'dist', 'deploy', 'coverage', '.vercel',
  '__pycache__', '.venv', 'venv', '.pytest_cache', '.ruff_cache'
])
const SKIP_PATHS = [/^data\/raw\//, /^data\/cache\//, /^data\/out\//, /^experience\/out\//]
const SKIP_FILES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'content-manifest.json'])
// Git-ignored, per-org outputs of the scripts.
const SKIP_FILE_RE = [/^content-manifest\..+\.json$/, /^clone-report\..+\.json$/, /^\.env(\.(?!example$).+)?$/]
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.py', '.arcade', '.yml', '.yaml', '.html', '.css', '.svg', '.txt', '.toml', '.cfg', '.ini', '.ps1', '.sh', ''])

/** Returns findings for one text. */
export function scanText (text) {
  const findings = []
  const lines = text.split(/\r?\n/)
  lines.forEach((line, i) => {
    for (const rule of RULES) {
      rule.re.lastIndex = 0
      let m
      while ((m = rule.re.exec(line)) !== null) {
        findings.push({ line: i + 1, rule: rule.id, message: rule.message, match: m[0] })
      }
    }
  })
  return findings
}

export function isAllowed (relPath) {
  return ALLOW.some(re => re.test(relPath))
}

export function listFiles (root) {
  const out = []
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name)
      const rel = path.relative(root, abs).split(path.sep).join('/')
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || SKIP_PATHS.some(re => re.test(rel + '/'))) continue
        walk(abs)
      } else if (entry.isFile()) {
        if (SKIP_FILES.has(entry.name) || SKIP_FILE_RE.some(re => re.test(entry.name))) continue
        if (!TEXT_EXT.has(path.extname(entry.name).toLowerCase()) && !entry.name.startsWith('.env')) continue
        out.push(rel)
      }
    }
  }
  walk(root)
  return out
}

export function scanRepo (root) {
  const results = []
  for (const rel of listFiles(root)) {
    if (isAllowed(rel)) continue
    const text = fs.readFileSync(path.join(root, rel), 'utf8')
    for (const f of scanText(text)) results.push({ file: rel, ...f })
  }
  return results
}
