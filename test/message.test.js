import assert from 'node:assert/strict'
import test from 'node:test'
import { fillMessage, nextNewYear } from '../public/message.js'
import { firstName } from '../public/names.js'

test('first names', () => {
  assert.equal(firstName('Mom ❤️'), 'Mom')
  assert.equal(firstName('❤️ Tomás Vega'), 'Tomás')
  assert.equal(firstName("O'Neil (work)"), "O'Neil")
  assert.equal(firstName('🔥🔥'), '')
})
test('filling in names', () => {
  assert.equal(fillMessage('Happy New Year {name}! Love, me', 'Mom'), 'Happy New Year Mom! Love, me')
  assert.equal(fillMessage('Happy New Year {name}!', ''), 'Happy New Year!')
  assert.equal(fillMessage('It’s midnight, {name}! Woo', ' '), 'It’s midnight! Woo')
  assert.equal(fillMessage('Hi {name}', '$& $1'), 'Hi $& $1')
})
test('next New Year is local midnight on January 1', () => {
  const d = nextNewYear(new Date(2026, 11, 31, 23, 59, 59))
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()], [2027, 0, 1, 0])
})
