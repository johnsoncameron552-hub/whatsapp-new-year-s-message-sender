import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { Jobs, LATE_LIMIT } from '../lib/jobs.js'

const MIDNIGHT = 1_000_000_000_000
const HOUR = 3_600_000
const failure = code => Object.assign(new Error('nope'), { code })

function setup({ start = MIDNIGHT - HOUR, saved, people = 3 } = {}) {
  const clock = { t: start }
  let n = 0
  const wa = Object.assign(new EventEmitter(), {
    online: true, sent: [], held: [], undone: [], reply: undefined,
    newMessageId: () => `m${++n}`,
    async send(jid, text, id) { this.sent.push({ jid, text, id, t: clock.t }); if (this.reply) throw this.reply; return 'raw' },
    async schedule(jid, text, id, at) { this.held.push({ jid, id, at }); if (this.reply) throw this.reply; return 'raw' },
    async unschedule(jid, id) { this.undone.push(id) }
  })
  const jobs = new Jobs({ wa, saved, now: () => clock.t, gap: () => 1000 })
  const recipients = Array.from({ length: people }, (_, i) => ({ contact: { id: `p${i}`, name: `P${i}` }, call: `N${i}` }))
  const run = async (ms, step = 200) => { for (const end = clock.t + ms; clock.t < end; clock.t += step) await jobs.tick() }
  const statuses = () => jobs.list.map(j => j.status)
  return { clock, wa, jobs, recipients, run, statuses }
}
const plan = { template: 'Hi {name}', at: MIDNIGHT, handover: false }

test('nothing goes out before midnight, then everyone gets exactly one', async () => {
  const { wa, jobs, recipients, run, statuses } = setup()
  jobs.add(recipients, plan)
  await run(HOUR)
  assert.equal(wa.sent.length, 0)
  await run(10_000)
  assert.deepEqual(wa.sent.map(s => s.text), ['Hi N0', 'Hi N1', 'Hi N2'])
  assert.equal(wa.sent[0].t, MIDNIGHT)
  assert.ok(wa.sent[2].t - MIDNIGHT <= 2200)
  assert.deepEqual(statuses(), ['sent', 'sent', 'sent'])
})
test('one stuck send does not hold up the others', async () => {
  const { wa, jobs, recipients, clock } = setup({ start: MIDNIGHT })
  const send = wa.send
  wa.send = function (jid, ...rest) { const done = send.call(this, jid, ...rest); return jid === 'p0' ? new Promise(() => {}) : done }
  jobs.add(recipients, plan)
  for (let i = 0; i < 30; i++, clock.t += 200) { jobs.tick(); await null }
  assert.equal(wa.sent.length, 3)
})
test('offline at midnight: sends when back, unless it is far too late', async () => {
  for (const [away, expected] of [[HOUR, 'sent'], [LATE_LIMIT + HOUR, 'missed']]) {
    const { wa, jobs, recipients, run, clock, statuses } = setup({ people: 1 })
    jobs.add(recipients, plan)
    wa.online = false
    await run(HOUR + 5000, 1000)
    clock.t = MIDNIGHT + away
    wa.online = true
    await run(5000)
    assert.deepEqual(statuses(), [expected])
  }
})
test('no answer: retries under the same message id, then gives up', async () => {
  const { wa, jobs, recipients, run, statuses } = setup({ start: MIDNIGHT, people: 1 })
  wa.reply = failure(408)
  jobs.add(recipients, plan)
  await run(HOUR, 1000)
  assert.equal(wa.sent.length, 6)
  assert.equal(new Set(wa.sent.map(s => s.id)).size, 1)
  assert.deepEqual(statuses(), ['failed'])
})
test('a refusal is not retried', async () => {
  const { wa, jobs, recipients, run, statuses } = setup({ start: MIDNIGHT, people: 1 })
  wa.reply = failure(463)
  jobs.add(recipients, plan)
  await run(HOUR, 1000)
  assert.equal(wa.sent.length, 1)
  assert.deepEqual(statuses(), ['failed'])
})
test('handover: WhatsApp holds them and this computer sends nothing', async () => {
  const { wa, jobs, recipients, run, statuses } = setup()
  jobs.add(recipients, { ...plan, handover: true })
  await run(10_000)
  assert.deepEqual(statuses(), ['handed', 'handed', 'handed'])
  assert.equal(jobs.needsComputer, false)
  await run(HOUR + 10_000, 1000)
  assert.equal(wa.sent.length, 0)
  wa.emit('posted', wa.held[0].id)
  assert.equal(statuses()[0], 'sent')
})
test('handover refused: this computer sends it at midnight instead', async () => {
  const { wa, jobs, recipients, run, statuses } = setup({ people: 1 })
  wa.reply = failure(400)
  jobs.add(recipients, { ...plan, handover: true })
  await run(5000)
  assert.deepEqual(statuses(), ['waiting'])
  wa.reply = undefined
  await run(HOUR + 5000, 1000)
  assert.deepEqual([wa.sent.length, ...statuses()], [1, 'sent'])
})
test('handover with no answer is never sent a second time', async () => {
  const { wa, jobs, recipients, run, statuses } = setup({ people: 1 })
  wa.reply = failure(408)
  jobs.add(recipients, { ...plan, handover: true })
  await run(HOUR * 2, 1000)
  assert.deepEqual([wa.held.length, wa.sent.length, ...statuses()], [1, 0, 'unsure'])
})
test('too close to midnight for a handover: this computer does it', async () => {
  const { wa, jobs, recipients, run } = setup({ start: MIDNIGHT - 5 * 60_000 })
  jobs.add(recipients, { ...plan, handover: true })
  await run(6 * 60_000)
  assert.deepEqual([wa.held.length, wa.sent.length], [0, 3])
})
test('nobody can be lined up twice', () => {
  const { jobs, recipients } = setup({ people: 2 })
  assert.deepEqual(jobs.add(recipients, plan), [])
  assert.deepEqual(jobs.add(recipients, plan), ['P0', 'P1'])
  assert.equal(jobs.list.length, 2)
})
test('cancelling a held message tells WhatsApp, and keeps it if that fails', async () => {
  const { wa, jobs, recipients, run } = setup({ people: 1 })
  jobs.add(recipients, { ...plan, handover: true })
  await run(3000)
  wa.online = false
  await assert.rejects(jobs.cancel('m1'), /Connect to WhatsApp/)
  assert.equal(jobs.list.length, 1)
  wa.online = true
  await jobs.cancel('m1')
  assert.deepEqual([wa.undone, jobs.list.length], [['m1'], 0])
})
test('closed mid-send: sends are repeated under the same id, handovers are not', () => {
  const { jobs } = setup({ saved: [{ id: 'a', status: 'sending' }, { id: 'b', status: 'handing' }, { id: 'c', status: 'sent' }] })
  assert.deepEqual(jobs.list.map(j => [j.id, j.status]), [['a', 'waiting'], ['b', 'unsure'], ['c', 'sent']])
})
test('receipts: delivered sticks, and a late refusal shows up', async () => {
  const { wa, jobs, recipients, run, statuses } = setup({ start: MIDNIGHT, people: 2 })
  jobs.add(recipients, plan)
  await run(5000)
  wa.emit('receipt', { id: 'm1', status: 'delivered' })
  wa.emit('receipt', { id: 'm1', status: 'error', code: 463 })
  wa.emit('receipt', { id: 'm2', status: 'error', code: 463 })
  assert.deepEqual(statuses(), ['delivered', 'failed'])
})
