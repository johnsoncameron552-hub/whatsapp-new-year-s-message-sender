import { fillMessage, nextNewYear, usesName } from '/message.js'
import { byName, firstName } from '/names.js'

const $ = id => document.getElementById(id)
const LINES = [
  'Happy New Year {name}! 🎉 Hope this one treats you really well.',
  'Happy New Year {name}! 🥂 So glad you’re in my life.',
  'It’s midnight, {name}! Happy New Year 🎆 Let’s make this one count.',
  'Happy New Year {name}! Thanks for being part of the last one. Here’s to the next ✨'
]
const RUNNING = ['waiting', 'sending', 'queued', 'handing', 'handed', 'unsure']

let state = { phase: 'starting', jobs: [] }
/** What the Android app offers the page. Missing in a normal browser. */
const phone = window.Phone
let typing = false
let contacts = []
const draft = JSON.parse(localStorage.getItem('draft') ?? 'null') ?? { text: LINES[0], picked: {} }
/** Contact id -> what to call them, for everyone ticked. */
const picked = new Map(Object.entries(draft.picked))
const saveDraft = () => localStorage.setItem('draft', JSON.stringify({ text: $('text').value, picked: Object.fromEntries(picked) }))

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
const at = () => new Date($('at').value).getTime()
const localValue = date => new Date(date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
const lateFor = job => job.status === 'handed' && Date.now() > job.at + 120_000

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props)
  el.append(...children)
  return el
}

async function post(action, body = {}) {
  $('notice').hidden = true
  const res = await fetch(`/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('The app is not running any more. Start it again from its folder.') })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error)
  return data
}
function tell(message) {
  $('notice').textContent = message
  $('notice').hidden = false
  $('notice').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
function click(id, run) {
  $(id).onclick = async () => {
    $(id).disabled = true
    try { await run() } catch (err) { tell(err.message) }
    $(id).disabled = false
    renderWrite()
  }
}

// ---------- people ----------
const busyIds = () => new Set(state.jobs.filter(j => RUNNING.includes(j.status)).map(j => j.contactId))
const everyone = () => [...(state.me ? [{ id: state.me.id, name: 'You', phone: 'Handy for a trial run', call: state.me.name === 'You' ? '' : firstName(state.me.name), saved: true, chatted: true }] : []), ...contacts]
function shown() {
  const words = $('search').value.trim().toLowerCase()
  const digits = words.replace(/\D/g, '')
  return everyone().filter(c => (c.saved || $('unsaved').checked || picked.has(c.id))
    && (!words || c.name.toLowerCase().includes(words) || (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits))))
}

function personRow(c, busy, withNames) {
  const on = picked.has(c.id)
  const taken = busy.has(c.id)
  const box = make('input', { type: 'checkbox', checked: on || taken, disabled: taken })
  const detail = taken ? 'Already lined up' : [c.phone, !c.chatted && 'no chat yet'].filter(Boolean).join(', ')
  const row = make('li', { className: taken ? 'taken' : on ? 'on' : '' },
    make('label', {}, box, make('span', { className: 'who' }, make('b', { textContent: c.name }), make('small', { textContent: detail }))))
  box.onchange = () => {
    box.checked ? picked.set(c.id, c.call) : picked.delete(c.id)
    saveDraft()
    const fresh = personRow(c, busy, withNames)
    row.replaceWith(fresh)
    fresh.querySelector('input').focus()
    renderWrite()
  }
  if (on && !taken && withNames) {
    const call = make('input', { className: 'call', value: picked.get(c.id), placeholder: 'No name', ariaLabel: `What to call ${c.name}` })
    call.oninput = () => { picked.set(c.id, call.value); saveDraft(); renderWrite() }
    row.append(call)
  }
  return row
}

let drawnFor
/** Updates arrive constantly while messages go out. Only redraw the list if it would look different. */
function renderPeopleIfNeeded() {
  const key = [state.me?.id, usesName($('text').value), ...busyIds()].join()
  if (key !== drawnFor) renderPeople()
  drawnFor = key
}

function renderPeople() {
  const busy = busyIds()
  const withNames = usesName($('text').value)
  const scroll = $('people').scrollTop
  $('people').replaceChildren(...shown().map(c => personRow(c, busy, withNames)))
  $('people').scrollTop = scroll
  $('empty').hidden = contacts.length > 0 && $('people').children.length > 0
  $('empty').textContent = $('search').value ? 'Nobody by that name.' : 'Loading your contacts from WhatsApp. The first time can take a minute or two.'
}

// ---------- message ----------
const ready = () => { const busy = busyIds(); return everyone().filter(c => picked.has(c.id) && !busy.has(c.id)) }

function renderWrite() {
  const text = $('text').value
  const list = ready()
  const sample = list[0]
  $('preview').replaceChildren(...(sample && text.trim()
    ? [make('b', { textContent: `${sample.name} gets: ` }), fillMessage(text, picked.get(sample.id))] : []))

  const strangers = list.filter(c => !c.chatted).length
  const early = at() - Date.now()
  const handover = document.querySelector('[name=way]:checked').value === 'whatsapp'
  const warnings = []
  if (strangers) warnings.push(`${plural(strangers, 'person has', 'people have')} no chat with you yet. WhatsApp is more likely to block or flag messages to them.`)
  if (handover && early < 11 * 60_000) warnings.push(`WhatsApp needs at least 10 minutes’ notice, so this ${state.device} will send these.`)
  $('warn').textContent = warnings.join(' ')
  $('warn').hidden = !warnings.length

  const problem = !list.length ? 'Pick who gets it first' : !text.trim() ? 'Write a message first' : !(early > 0) ? 'That time has passed' : ''
  $('lock').textContent = problem || `Lock in ${plural(list.length, 'person', 'people')}`
  $('lock').disabled = !!problem
  $('test').disabled = !text.trim() || busyIds().has(state.me?.id)
}

// ---------- lined up ----------
const time = ms => new Date(ms).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
function describe(job) {
  switch (job.status) {
    case 'waiting': return job.error ? [`Trying again soon: ${job.error}`, 'bad'] : [`${time(job.at)} from this ${state.device}. ${job.note ?? ''}`]
    case 'sending': return ['Sending…']
    case 'queued': case 'handing': return ['Handing over to WhatsApp…']
    case 'handed': return lateFor(job)
      ? ['WhatsApp has not confirmed this one yet. Check the chat on your phone.', 'bad']
      : [`${time(job.at)}, held by WhatsApp`, 'good']
    case 'sent': return ['Sent', 'good']
    case 'delivered': return ['Delivered', 'good']
    case 'unsure': return [`WhatsApp never confirmed the handover. Check the chat on your phone, or cancel and pick “This ${state.device}”.`, 'bad']
    case 'missed': return [`Not sent: this ${state.device} was off for too long.`, 'bad']
    default: return [`Not sent: ${job.error}`, 'bad']
  }
}

function renderJobs() {
  const { jobs } = state
  $('ready').hidden = !jobs.length
  const count = (...s) => jobs.filter(j => s.includes(j.status)).length
  const here = count('waiting', 'sending', 'queued', 'handing')
  $('summary').textContent = [
    here && `${plural(here, 'message needs', 'messages need')} this ${state.device}. Keep it ${state.device === 'phone' ? 'switched on, charged' : 'plugged in, open'} and online.`,
    count('handed') && `${count('handed')} held by WhatsApp.`,
    count('sent', 'delivered') && `${count('sent', 'delivered')} sent.`,
    count('failed', 'missed', 'unsure') && `${count('failed', 'missed', 'unsure')} to look at.`
  ].filter(Boolean).join(' ')
  $('cancel-all').textContent = jobs.some(j => RUNNING.includes(j.status)) ? 'Cancel all' : 'Clear list'
  $('jobs').replaceChildren(...jobs.map(job => {
    const [text, tone = ''] = describe(job)
    const button = make('button', { className: 'plain', textContent: RUNNING.includes(job.status) ? 'Cancel' : 'Clear', ariaLabel: `Cancel or clear ${job.name}` })
    button.onclick = () => post('cancel', { ids: [job.id] }).catch(err => tell(err.message))
    return make('li', {}, make('b', { textContent: job.name }), button, make('span', { className: `state ${tone}`, textContent: text }))
  }))
}

// ---------- connection ----------
const LINK = {
  starting: 'Starting…', connecting: 'Connecting to WhatsApp…', qr: 'Not linked yet', code: 'Waiting for you to enter the code', 'qr-expired': 'Not linked yet',
  unreachable: 'Could not reach WhatsApp',
  offline: 'Offline, reconnecting…', replaced: 'Another WhatsApp session took over', blocked: 'WhatsApp refused this account'
}
function renderLink() {
  const { phase, me } = state
  const online = phase === 'online'
  $('link').textContent = (state.demo ? 'DEMO, nothing is really sent. ' : '') + (online ? `Linked to ${me.phone}` : LINK[phase])
  $('link').className = `link ${['offline', 'unreachable', 'replaced', 'blocked'].includes(phase) ? 'bad' : ''}`
  $('pair').hidden = !!me
  $('app').hidden = !me
  $('logout').hidden = !me
  $('qr').hidden = phase !== 'qr'
  $('qr-wait').hidden = phase === 'qr'
  if (state.qr) $('qr').src = state.qr
  $('qr-wait').textContent = phase === 'qr-expired' ? 'That code ran out.' : phase === 'unreachable' ? `Could not reach WhatsApp. Check your internet. (${state.problem})` : 'Getting a code from WhatsApp…'
  $('retry').hidden = !['qr-expired', 'unreachable'].includes(phase)
  const coded = phase === 'code'
  typing ||= state.device === 'phone' // a phone cannot scan its own screen
  $('pair').classList.toggle('typed', typing || coded)
  $('number-form').hidden = !typing || coded
  $('code-box').hidden = !coded
  $('qr-box').hidden = $('qr-steps').hidden = $('use-number').hidden = typing || coded
  $('get-code').disabled = phase !== 'qr'
  $('code-problem').textContent = state.problem ?? (phase === 'qr' ? '' : LINK[phase])
  $('code').textContent = state.code ? `${state.code.slice(0, 4)}-${state.code.slice(4)}` : ''
  $('open-whatsapp').hidden = !phone
  if (state.device === 'phone') for (const el of document.querySelectorAll('[data-phone]')) el.textContent = el.dataset.phone
  renderAllow()
  if (phase === 'blocked') tell(state.problem)
  if (phase === 'replaced') tell('WhatsApp says this login is in use somewhere else. Close the other copy of Midnight Toast, then restart this one.')
}

function renderAllow() {
  $('allow').hidden = !phone || !state.me || phone.canRunInBackground()
}
window.onPhoneReturn = renderAllow // the Android app calls this when it comes back into view

// ---------- countdown ----------
let celebrated = false
function tickClock() {
  const upcoming = state.jobs.filter(j => ['waiting', 'queued', 'handing', 'handed'].includes(j.status) && j.at > Date.now()).map(j => j.at)
  const target = upcoming.length ? Math.min(...upcoming) : at() || nextNewYear().getTime()
  const left = Math.max(0, Math.ceil((target - Date.now()) / 1000))
  const parts = [[Math.floor(left / 86400), 'd'], [Math.floor(left / 3600) % 24, 'h'], [Math.floor(left / 60) % 60, 'm'], [left % 60, 's']]
  while (parts.length > 2 && !parts[0][0]) parts.shift()
  $('count').replaceChildren(...parts.flatMap(([n, unit], i) => [String(n).padStart(i ? 2 : 1, '0'), make('small', { textContent: unit })]))
  $('until').textContent = `until ${new Date(target).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' })}`
  const first = state.jobs.some(j => ['sent', 'delivered'].includes(j.status) && j.contactId !== state.me?.id && Date.now() - j.sentAt < 5000)
  if (first && !celebrated) { celebrated = true; confetti() }
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const canvas = $('confetti')
  const ctx = canvas.getContext('2d')
  const w = canvas.width = innerWidth
  const h = canvas.height = innerHeight
  const bits = Array.from({ length: 180 }, () => ({
    x: Math.random() * w, y: -Math.random() * h, vy: 2 + Math.random() * 3, sway: Math.random() * 6, size: 5 + Math.random() * 6,
    color: ['#dcbd6d', '#f5eedd', '#f0937a', '#6fae8d'][Math.floor(Math.random() * 4)]
  }))
  const end = performance.now() + 7000
  requestAnimationFrame(function frame(now) {
    ctx.clearRect(0, 0, w, h)
    if (now > end) return
    ctx.globalAlpha = Math.min(1, (end - now) / 1500)
    for (const b of bits) {
      b.y += b.vy
      if (b.y > h) b.y = -10
      ctx.fillStyle = b.color
      ctx.fillRect(b.x + Math.sin(b.y / 40 + b.sway) * 14, b.y, b.size, b.size * Math.abs(Math.cos(b.y / 25 + b.sway)))
    }
    requestAnimationFrame(frame)
  })
}

// ---------- wiring ----------
$('text').value = draft.text
$('at').value = localValue(nextNewYear())
$('text').oninput = () => { saveDraft(); renderPeopleIfNeeded(); renderWrite() }
$('at').oninput = () => { renderWrite(); tickClock() }
$('search').oninput = $('unsaved').onchange = renderPeople
document.querySelectorAll('[name=way]').forEach(r => { r.onchange = renderWrite })
$('add-name').onclick = () => { $('text').focus(); $('text').setRangeText('{name}', $('text').selectionStart, $('text').selectionEnd, 'end'); $('text').oninput() }
$('swap').onclick = () => { $('text').value = LINES[(LINES.indexOf($('text').value) + 1) % LINES.length]; $('text').oninput() }
$('all').onclick = () => {
  const busy = busyIds()
  for (const c of shown()) if (!picked.has(c.id) && !busy.has(c.id) && c.id !== state.me?.id) picked.set(c.id, c.call)
  saveDraft(); renderPeople(); renderWrite()
}
$('none').onclick = () => { picked.clear(); saveDraft(); renderPeople(); renderWrite() }

click('lock', async () => {
  const list = ready()
  const handover = document.querySelector('[name=way]:checked').value === 'whatsapp'
  await post('schedule', { recipients: list.map(c => ({ id: c.id, call: picked.get(c.id) })), template: $('text').value, at: at(), handover })
  for (const c of list) picked.delete(c.id)
  saveDraft()
  $('ready').hidden = false
  $('ready').scrollIntoView({ behavior: 'smooth' })
  if (phone && !phone.canRunInBackground()) phone.allowBackground()
})
click('test', () => post('schedule', { recipients: [{ id: state.me.id, call: ready()[0] ? picked.get(ready()[0].id) : '' }], template: $('text').value, at: Date.now(), handover: false }))
$('number-form').onsubmit = async e => {
  e.preventDefault()
  $('get-code').disabled = true
  $('code-problem').textContent = 'Asking WhatsApp for a code…'
  try { await post('link', { number: $('number').value }) } catch (err) { $('code-problem').textContent = err.message; $('get-code').disabled = false }
}
$('use-number').onclick = () => { typing = true; renderLink(); $('number').focus() }
$('copy-code').onclick = async () => {
  phone ? phone.copy(state.code) : await navigator.clipboard.writeText(state.code)
  $('copy-code').textContent = 'Copied'
  setTimeout(() => { $('copy-code').textContent = 'Copy code' }, 2000)
}
$('open-whatsapp').onclick = () => phone.openWhatsApp()
$('allow-go').onclick = () => phone.allowBackground()
click('rescan', () => post('rescan'))
click('retry', () => post('connect'))
click('cancel-all', () => post('cancel', { ids: state.jobs.map(j => j.id) }))
click('logout', async () => {
  if (confirm(`Unlink WhatsApp from this app? Messages waiting on this ${state.device} will not go out until you link it again.`)) await post('logout')
})

const events = new EventSource('/events')
events.addEventListener('state', e => {
  state = JSON.parse(e.data)
  renderLink(); renderPeopleIfNeeded(); renderJobs(); renderWrite(); tickClock()
})
events.addEventListener('contacts', e => {
  contacts = JSON.parse(e.data).map(c => ({ ...c, call: c.personal ? firstName(c.name) : '' })).sort(byName)
  renderPeople()
  renderWrite()
})
events.onopen = () => { $('notice').hidden = true }
events.onerror = () => tell(phone ? 'Midnight Toast is restarting. If this stays, close the app and open it again.' : 'Lost touch with the app. If you closed its window, start it again. Nothing goes out while it is closed.')
setInterval(tickClock, 250)
setInterval(renderJobs, 60_000)
renderWrite()
tickClock()
