import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const exbConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'config', 'exb.json'), 'utf8'))
export const exbRoot = path.join(repoRoot, exbConfig.installFolder)
export const exbClient = path.join(exbRoot, 'client')
export const exbServer = path.join(exbRoot, 'server')
export const exbWidgets = path.join(exbClient, 'your-extensions', 'widgets')
export const repoExtensions = path.join(repoRoot, 'extensions')
export const repoWidgets = path.join(repoExtensions, 'widgets')

/** Folders under extensions/widgets that this repo owns (widgets plus shared-code). */
export function ownedWidgetFolders () {
  if (!fs.existsSync(repoWidgets)) return []
  return fs.readdirSync(repoWidgets, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
}
