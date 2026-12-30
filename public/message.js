// Shared by the page (preview) and the server (what really gets sent).

export const usesName = template => /\{name\}/i.test(template)

/** Fill in {name}. With no name, also drop the space or comma before it: "Hey {name}!" -> "Hey!" */
export function fillMessage(template, call = '') {
  const name = call.trim()
  return (name
    ? template.replace(/\{name\}/gi, () => name)
    : template.replace(/,?[ \t]*\{name\}/gi, '')
  ).trim()
}

export function nextNewYear(now = new Date()) {
  return new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0, 0)
}
