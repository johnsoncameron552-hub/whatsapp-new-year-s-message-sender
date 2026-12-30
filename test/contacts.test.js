import assert from 'node:assert/strict'
import test from 'node:test'
import { ContactBook } from '../lib/contacts.js'

const PN = '15550001@s.whatsapp.net'
const LID = '99887766@lid'

test('one person under two ids is listed once, whichever comes first', () => {
  for (const linkFirst of [true, false]) {
    const book = new ContactBook()
    if (linkFirst) book.link(LID, PN)
    book.markChats([{ id: LID }])
    book.add([{ id: PN, name: 'Mom' }], { saved: true })
    if (!linkFirst) book.link(LID, PN)
    assert.deepEqual(book.list().map(p => [p.id, p.name, p.saved, p.chatted]), [[PN, 'Mom', true, true]])
  }
})
test('groups, channels, broadcasts and group strangers are left out', () => {
  const book = new ContactBook()
  book.add([{ id: '123-456@g.us', name: 'Fam' }, { id: '1@newsletter', name: 'News' }, { id: 'status@broadcast', name: 'x' }], { saved: true })
  book.markChats([{ id: '123@g.us' }, { id: '0@s.whatsapp.net' }])
  book.add([{ id: '15559999@s.whatsapp.net', notify: 'Stranger' }])
  assert.deepEqual(book.list(), [])
})
test('address book names win over chat names, and deleting a contact forgets the name', () => {
  const book = new ContactBook()
  book.add([{ id: PN, name: 'Mom' }], { saved: true })
  book.add([{ id: PN, name: 'linda_1962', notify: 'Linda' }])
  assert.equal(book.list()[0].name, 'Mom')
  book.update([{ id: PN, notify: 'Lin' }])
  assert.equal(book.list()[0].name, 'Mom')
  book.update([{ id: PN, name: undefined, notify: undefined }])
  assert.deepEqual(book.list(), [])
})
test('survives saving, and leaves you out', () => {
  const book = new ContactBook()
  book.add([{ id: PN, name: 'Mom' }, { id: '15550002@s.whatsapp.net', name: 'Me' }], { saved: true })
  const again = new ContactBook(JSON.parse(JSON.stringify(book)))
  assert.deepEqual(again.list(['15550002:4@s.whatsapp.net']).map(p => p.name), ['Mom'])
})
