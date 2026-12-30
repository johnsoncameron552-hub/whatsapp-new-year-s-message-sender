// Only for the page. The Android app's engine is built without Unicode data, so \p{…} would stop
// it from starting, and localeCompare would sort accented names wrongly.

/** "Mom ❤️" -> "Mom", "Dave (plumber)" -> "Dave" */
export function firstName(name = '') {
  return name.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/u)?.[0] ?? ''
}

export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
