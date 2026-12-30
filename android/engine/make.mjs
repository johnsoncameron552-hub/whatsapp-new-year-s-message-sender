// Packs the server and its dependencies into the Android app, as app/src/main/assets/engine.zip.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.join(here, '../..')
const stage = path.join(here, 'stage')
const assets = path.join(here, '../app/src/main/assets')

fs.rmSync(stage, { recursive: true, force: true })
fs.mkdirSync(stage)
for (const name of ['server.js', 'lib', 'public', 'package.json', 'package-lock.json']) {
  fs.cpSync(path.join(repo, name), path.join(stage, name), { recursive: true })
}
fs.copyFileSync(path.join(here, 'compat.cjs'), path.join(stage, 'compat.cjs'))
execFileSync('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: stage, stdio: 'inherit' })

// The phone's Node cannot read \p{…}. These are the same characters, spelled out.
const NEEDS_UNICODE = '/[\\p{Cc}\\p{Zl}\\p{Zp}]/gu'
const SPELLED_OUT = '/[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]/gu'
let patched = 0
const left = []
for (const entry of fs.readdirSync(stage, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = path.join(entry.parentPath, entry.name)
  if (/\.(d\.[cm]?ts|map|md|markdown)$/.test(entry.name)) { fs.rmSync(file); continue }
  if (!/\.[cm]?js$/.test(entry.name) || file.startsWith(path.join(stage, 'public'))) continue
  const code = fs.readFileSync(file, 'utf8')
  const fixed = code.replaceAll(NEEDS_UNICODE, SPELLED_OUT)
  if (fixed !== code) { fs.writeFileSync(file, fixed); patched++ }
  if (/\/[^/\n]*\\p\{[^/\n]*\/[a-z]*[uv]/.test(fixed)) left.push(file)
}
if (left.length) throw new Error(`These files still need Unicode data and would crash on a phone:\n${left.join('\n')}`)

fs.mkdirSync(assets, { recursive: true })
fs.rmSync(path.join(assets, 'engine.zip'), { force: true })
execFileSync('zip', ['-qr9X', path.join(assets, 'engine.zip'), '.', '-x', 'package-lock.json'], { cwd: stage })
console.log(`engine.zip: ${(fs.statSync(path.join(assets, 'engine.zip')).size / 1e6).toFixed(1)} MB, ${patched} files adapted`)
