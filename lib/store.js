import fs from 'node:fs'
import path from 'node:path'

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return fallback
    // Keep the damaged file for inspection instead of overwriting it.
    fs.renameSync(file, `${file}.broken-${Date.now()}`)
    console.error(`${path.basename(file)} was damaged and has been set aside.`)
    return fallback
  }
}

/** Write to a temp file and rename, so a crash never leaves half a file behind. */
export function writeJson(file, value) {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 })
  fs.renameSync(tmp, file)
}

/** The small key/value cache Baileys needs to cancel handed-over messages after a restart. */
export function fileCache(file) {
  const map = new Map(Object.entries(readJson(file, {})))
  const save = () => writeJson(file, Object.fromEntries(map))
  return {
    get: key => map.get(key),
    set: (key, value) => { map.set(key, value); save(); return true },
    del: key => { if (map.delete(key)) save() },
    flushAll: () => { map.clear(); save() }
  }
}
