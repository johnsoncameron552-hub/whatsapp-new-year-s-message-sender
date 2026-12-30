import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { ContactBook } from './contacts.js'

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const NAMES = ['Mom', 'Dad', 'Aisha Rahman', 'Ben Carter', 'Big Mike', 'Chloe', 'Coach Daniels', 'Diego Alvarez', 'Elena P.', 'Grandma Jo',
  'Hana Sato', 'Isaac', 'Jules (work)', 'Kofi Mensah', 'Landlord', 'Lina', 'Marcus', 'Nadia Haddad', 'Omar', 'Priya', 'Sam next door', 'Tomás', 'Zoe']

/** Pretends to be WhatsApp so the page can be tried without an account. Nothing leaves the computer. */
export class DemoWhatsApp extends EventEmitter {
  phase = 'starting'
  book = new ContactBook()
  me = { id: '15550100@s.whatsapp.net', name: 'You', phone: '+15550100' }
  held = new Map()

  get online() { return this.phase === 'online' }
  contacts() { return this.book.list() }
  setPhase(phase) { this.phase = phase; this.emit('change') }

  async start() {
    NAMES.forEach((name, i) => {
      const id = `1555010${100 + i}@s.whatsapp.net`
      this.book.add([{ id, name }], { saved: true })
      if (i % 5 !== 4) this.book.markChats([{ id }])
    })
    this.book.add([{ id: '1555010900@s.whatsapp.net', notify: 'Pizza Place' }])
    this.book.markChats([{ id: '1555010900@s.whatsapp.net' }])
    this.setPhase('online')
    this.emit('contacts')
  }

  connect() { this.setPhase('online') }
  async linkWithNumber() { this.setPhase('online') }
  async logout() {}
  async rescan() { await wait(600) }
  newMessageId() { return randomUUID() }

  async send(jid, text, id) {
    await wait(300)
    setTimeout(() => this.emit('receipt', { id, status: 'delivered' }), 900)
    return ''
  }

  async schedule(jid, text, id, at) {
    await wait(300)
    this.held.set(id, setTimeout(() => this.emit('posted', id), at - Date.now()))
    return ''
  }

  async unschedule(jid, id) {
    clearTimeout(this.held.get(id))
    this.held.delete(id)
  }
}
