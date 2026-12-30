import { EventEmitter } from 'node:events'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { keepAwake } from './lib/awake.js'
import { Jobs } from './lib/jobs.js'
import { readJson, writeJson } from './lib/store.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const demo = process.argv.includes('--demo')
const PORT = Number(process.env.PORT) || 2027
const dataDir = process.env.NYE_DATA || path.join(here, demo ? 'data/demo' : 'data')
const jobsFile = path.join(dataDir, 'messages.json')
const MAX_BODY = 1_000_000
/** The Android app sets these. On a phone, other apps could reach this server, so it wants a key. */
const device = process.env.NYE_DEVICE === 'phone' ? 'phone' : 'computer'
const KEY = process.env.NYE_KEY
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }

fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })

// A hiccup somewhere in the WhatsApp library must not take the app down before midnight.
process.on('unhandledRejection', err => console.error('Background error:', err?.message ?? err))

let jobs
const wa = demo
  ? new (await import('./lib/demo.js')).DemoWhatsApp()
  : new (await import('./lib/wa.js')).WhatsApp({
      dir: dataDir,
      findMessage: id => jobs.get(id)?.raw,
      // Leave time to switch to WhatsApp and type the code before the connection is recycled.
      socketOptions: device === 'phone' ? { qrTimeout: 180_000 } : {}
    })
jobs = new Jobs({ wa, device, saved: readJson(jobsFile, []) })

const changed = new EventEmitter().setMaxListeners(0)
jobs.on('change', () => {
  writeJson(jobsFile, jobs.list)
  keepAwake(jobs.needsComputer)
  changed.emit('state')
})
wa.on('change', () => changed.emit('state'))
wa.on('contacts', () => changed.emit('contacts'))
keepAwake(jobs.needsComputer)
setInterval(() => jobs.tick(), 200)

const state = () => ({
  demo,
  device,
  phase: wa.phase,
  qr: wa.qr,
  code: wa.code,
  problem: wa.problem,
  me: wa.me,
  jobs: jobs.list.map(({ raw, retryAt, ...job }) => job)
})

class UserError extends Error {}
const need = (ok, message) => { if (!ok) throw new UserError(message) }

const actions = {
  async schedule({ recipients, template, at, handover }) {
    need(wa.me, 'Link your WhatsApp first.')
    need(typeof template === 'string' && template.trim(), 'Write a message first.')
    need(template.length <= 4000, 'That message is too long.')
    need(Number.isFinite(at) && at > Date.now() - 60_000, 'That time has already passed.')
    need(Array.isArray(recipients) && recipients.length, 'Pick at least one person.')
    const known = new Map([...wa.contacts(), { id: wa.me.id, name: 'You' }].map(c => [c.id, c]))
    const picked = recipients.map(r => ({ contact: known.get(r.id), call: String(r.call ?? '').slice(0, 60) }))
    need(picked.every(p => p.contact), 'Your contact list changed. Refresh the page and pick again.')
    return { skipped: jobs.add(picked, { template, at, handover: !!handover }) }
  },
  async cancel({ ids }) {
    need(Array.isArray(ids), 'Nothing to cancel.')
    const problems = []
    for (const id of ids) await jobs.cancel(id).catch(err => problems.push(err.message))
    need(!problems.length, [...new Set(problems)].join(' '))
  },
  async rescan() {
    need(wa.online, 'Not connected to WhatsApp right now.')
    await wa.rescan()
  },
  async connect() { wa.connect() },
  async link({ number }) {
    const digits = String(number ?? '').replace(/\D/g, '').replace(/^00/, '')
    need(/^[1-9]\d{7,14}$/.test(digits), 'Type your full number, starting with the country code. For example +1 555 010 0100.')
    need(wa.phase === 'qr' || wa.phase === 'code', 'Still connecting to WhatsApp. Try again in a few seconds.')
    await wa.linkWithNumber(digits)
  },
  async logout() {
    need(!jobs.list.some(j => j.status === 'handed' && j.at > Date.now()),
      'WhatsApp is still holding messages for you. Cancel them first, because they cannot be cancelled from here after unlinking.')
    await wa.logout()
  }
}

async function readBody(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    need(body.length < MAX_BODY, 'Too much data.')
  }
  try { return JSON.parse(body || '{}') } catch { throw new UserError('Bad request.') }
}

function stream(req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  const push = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  const sendContacts = () => push('contacts', wa.contacts())
  let queued = false
  const sendState = () => {
    if (queued) return
    queued = true
    setTimeout(() => { queued = false; push('state', state()) }, 80)
  }
  push('state', state())
  sendContacts()
  changed.on('state', sendState)
  changed.on('contacts', sendContacts)
  req.on('close', () => {
    changed.off('state', sendState)
    changed.off('contacts', sendContacts)
  })
}

const server = http.createServer(async (req, res) => {
  const json = (code, value) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  // Only this computer may talk to the app, and only from its own page. Without these checks any
  // website open in the browser could try to send messages through it.
  const ownHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`]
  if (!ownHosts.includes(req.headers.host)) return json(403, { error: 'Forbidden' })
  const url = new URL(req.url, `http://${req.headers.host}`)
  if (KEY && url.pathname === '/' && url.searchParams.get('key') === KEY) {
    res.writeHead(302, { location: '/', 'set-cookie': `key=${KEY}; HttpOnly; SameSite=Strict; Path=/` })
    return res.end()
  }
  if (KEY && !(req.headers.cookie ?? '').split('; ').includes(`key=${KEY}`)) return json(403, { error: 'Forbidden' })

  if (req.method === 'POST') {
    if (req.headers.origin !== `http://${req.headers.host}`) return json(403, { error: 'Forbidden' })
    const name = url.pathname.replace('/api/', '')
    if (!Object.hasOwn(actions, name)) return json(404, { error: 'Not found' })
    try {
      return json(200, (await actions[name](await readBody(req))) ?? {})
    } catch (err) {
      if (!(err instanceof UserError)) console.error(err)
      return json(400, { error: err.message })
    }
  }
  if (url.pathname === '/events') return stream(req, res)

  const file = url.pathname === '/' ? 'index.html' : path.basename(url.pathname)
  fs.readFile(path.join(here, 'public', file), (err, content) => {
    if (err) return json(404, { error: 'Not found' })
    res.writeHead(200, {
      'content-type': `${TYPES[path.extname(file)] ?? 'application/octet-stream'}; charset=utf-8`,
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'"
    })
    res.end(content)
  })
})

const address = `http://127.0.0.1:${PORT}`
function openBrowser() {
  if (process.env.NO_OPEN) return
  const [cmd, args] = process.platform === 'darwin' ? ['open', [address]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', address]]
    : ['xdg-open', [address]]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

server.on('error', err => {
  if (err.code !== 'EADDRINUSE') throw err
  console.log(`Something is already running at ${address}, probably this app. Opening it.`)
  openBrowser()
  setTimeout(() => process.exit(1), 1000)
})
// Connect only once the port is ours: two copies sharing one login would knock each other offline.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Midnight Toast is running${demo ? ' in DEMO mode (nothing is really sent)' : ''}\n  ${address}\n\n  Keep this window open.\n`)
  openBrowser()
  wa.start().catch(err => {
    console.error(err)
    wa.setPhase('offline', { problem: err.message })
  })
})
process.on('SIGINT', () => process.exit(0))
process.on('SIGTERM', () => process.exit(0))
