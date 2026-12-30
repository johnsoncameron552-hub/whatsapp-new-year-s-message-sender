import { firstName } from '../public/message.js'

const isPn = jid => /^\d+(:\d+)?@s\.whatsapp\.net$/.test(jid ?? '')
const isLid = jid => /^\d+(:\d+)?@lid$/.test(jid ?? '')
const bare = jid => jid.replace(/:\d+@/, '@')
const WHATSAPP_ITSELF = '0@s.whatsapp.net'

/**
 * WhatsApp describes one person under two ids: a phone number (…@s.whatsapp.net) and a private
 * id (…@lid). This keeps a single record per person whichever id turns up first, so nobody is
 * listed, or messaged, twice.
 */
export class ContactBook {
  constructor(saved = {}) {
    this.people = new Map((saved.people ?? []).map(p => [p.id, p]))
    this.pnByLid = new Map(saved.lids ?? [])
  }

  toJSON() {
    return { people: [...this.people.values()], lids: [...this.pnByLid] }
  }

  link(lid, pn) {
    if (!isLid(lid) || !isPn(pn)) return
    lid = bare(lid)
    pn = bare(pn)
    this.pnByLid.set(lid, pn)
    const orphan = this.people.get(lid)
    if (!orphan) return
    this.people.delete(lid)
    const known = this.people.get(pn)
    this.people.set(pn, { ...orphan, ...known, id: pn, lid, chatted: !!(orphan.chatted || known?.chatted) })
  }

  unlinked() {
    return [...this.people.keys()].filter(isLid)
  }

  /** The key for a person, or undefined for groups, channels, broadcasts and bots. */
  resolve({ id, lid, phoneNumber }) {
    if (!isPn(id) && !isLid(id)) return undefined
    const pn = isPn(phoneNumber) ? phoneNumber : isPn(id) ? id : undefined
    const theLid = isLid(lid) ? lid : isLid(id) ? id : undefined
    if (pn && theLid) this.link(theLid, pn)
    const key = pn ?? this.pnByLid.get(bare(theLid)) ?? theLid
    return bare(key) === WHATSAPP_ITSELF ? undefined : bare(key)
  }

  /** `saved` marks names that come from the address book, which win over names from chats. */
  add(contacts, { saved = false } = {}) {
    for (const c of contacts) {
      const id = this.resolve(c)
      if (!id) continue
      const person = this.people.get(id) ?? { id }
      if (c.name && (saved || !person.saved)) person.name = c.name
      if (c.name && saved) person.saved = true
      if (c.notify) person.notify = c.notify
      if (c.verifiedName) person.verifiedName = c.verifiedName
      this.people.set(id, person)
    }
  }

  update(contacts) {
    for (const c of contacts) {
      const id = this.resolve(c)
      const person = id && this.people.get(id)
      if (!person) continue
      // An explicit `name: undefined` is how WhatsApp says the contact was deleted.
      if ('name' in c && !c.name) {
        delete person.name
        delete person.saved
      }
      this.add([c])
    }
  }

  markChats(chats) {
    for (const chat of chats) {
      const id = this.resolve({ id: chat.id, lid: chat.lidJid, phoneNumber: chat.pnJid })
      if (!id) continue
      this.people.set(id, { ...(this.people.get(id) ?? { id }), chatted: true })
    }
  }

  /** Saved contacts plus people you have a chat with. Strangers from group chats are left out. */
  list(exclude = []) {
    const skip = new Set(exclude.filter(Boolean).map(bare))
    return [...this.people.values()]
      .filter(p => (p.saved || p.chatted) && !skip.has(p.id) && !skip.has(p.lid))
      .map(p => {
        const phone = isPn(p.id) ? `+${p.id.split('@')[0]}` : ''
        const name = p.name || p.verifiedName || p.notify || phone || 'Unknown'
        const known = p.name || p.notify
        return { id: p.id, name, phone, call: known ? firstName(known) : '', saved: !!p.saved, chatted: !!p.chatted }
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }
}
