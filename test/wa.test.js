import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { proto } from 'baileys'
import { WhatsApp } from '../lib/wa.js'

const MOM = '15550001@s.whatsapp.net'
function setup(sock) {
  const wa = new WhatsApp({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'toast-')) })
  wa.auth = { creds: { account: {}, me: { id: '15550100:7@s.whatsapp.net', lid: '42:7@lid', name: 'Me' } } }
  wa.sock = sock
  return wa
}
const read = raw => proto.Message.decode(Buffer.from(raw, 'base64'))
const closed = code => ({ connection: 'close', lastDisconnect: { error: { message: 'x', output: { statusCode: code } } } })

test('send: right person, text and id, and waits for the server', async () => {
  let call
  const wa = setup({ relayMessage: async (...args) => { call = args } })
  const raw = await wa.send(MOM, 'Happy New Year Mom! 🎉', 'ID1')
  assert.equal(call[0], MOM)
  assert.equal(call[1].extendedTextMessage.text, 'Happy New Year Mom! 🎉')
  assert.deepEqual(call[2], { messageId: 'ID1', awaitServerAck: true })
  assert.equal(read(raw).extendedTextMessage.text, 'Happy New Year Mom! 🎉')
})
test('schedule: passes the exact time', async () => {
  let call
  const wa = setup({ sendMessage: async (...args) => { call = args; return { message: { conversation: 'sealed' } } } })
  await wa.schedule(MOM, 'hi', 'ID2', 1_800_000_000_000)
  assert.deepEqual(call, [MOM, { text: 'hi' }, { messageId: 'ID2', scheduledTimestamp: new Date(1_800_000_000_000) }])
})
test('refusals carry their code', async () => {
  const wa = setup({ relayMessage: async () => { throw Object.assign(new Error('no'), { output: { statusCode: 463 } }) } })
  await assert.rejects(wa.send(MOM, 'hi', 'ID3'), { code: 463 })
})
test('connection states', async () => {
  const sock = {}
  const wa = setup(sock)
  await wa.onConnection(sock, { connection: 'open' })
  assert.equal(wa.online, true)
  for (const [code, phase] of [[408, 'offline'], [440, 'replaced'], [403, 'blocked'], [515, 'connecting']]) {
    await wa.onConnection(sock, closed(code))
    assert.deepEqual([wa.phase, wa.online], [phase, false])
  }
})
test('linking by number: not linked until WhatsApp agrees, and QR updates do not hide the code', async () => {
  const sock = { requestPairingCode: async n => `CODE-${n}` }
  const wa = setup(sock)
  delete wa.auth.creds.account
  await wa.linkWithNumber('15550100')
  assert.deepEqual([wa.phase, wa.code, wa.me], ['code', 'CODE-15550100', undefined])
  await wa.onConnection(sock, { qr: 'fresh' })
  assert.equal(wa.phase, 'code')
  await wa.onConnection(sock, closed(408))
  assert.equal(wa.phase, 'connecting')
  await wa.onConnection(sock, { qr: 'fresh' })
  assert.deepEqual([wa.phase, wa.problem], ['qr', 'That code ran out. Get a new one.'])
})
test('your own number is not in the list', () => {
  const wa = setup({})
  wa.book.add([{ id: '15550100@s.whatsapp.net', name: 'Me' }, { id: '42@lid', name: 'Me too' }, { id: MOM, name: 'Mom' }], { saved: true })
  assert.deepEqual(wa.contacts().map(c => c.name), ['Mom'])
})
