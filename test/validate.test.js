import test from 'node:test'
import assert from 'node:assert/strict'
import { validateMeasure, validateInit, money } from '../src/validate.js'

const levels = (...a) => validateMeasure(...a).map((p) => p.level)
const id = { event_id: 'x1' }

test('a correct order passes', () => assert.deepEqual(levels('order_created', { type: 'contents', amount: 12999, currency: 'USD' }, id), []))
test('decimal and text amounts are dropped', () => {
  assert.deepEqual(levels('order_created', { type: 'contents', amount: 129.99, currency: 'USD' }, id), ['drop'])
  assert.deepEqual(levels('order_created', { type: 'contents', amount: '12999', currency: 'USD' }, id), ['drop'])
})
test('an amount needs a currency, on the event or the item', () => {
  assert.deepEqual(levels('order_created', { type: 'contents', amount: 12999 }, id), ['drop'])
  assert.deepEqual(levels('order_created', { type: 'contents', contents: [{ id: 'a', amount: 500 }] }, id), ['drop'])
  assert.deepEqual(levels('order_created', { type: 'contents', contents: [{ id: 'a', amount: 500, currency: 'EUR' }] }, id), [])
})
test('unknown and server-only names are dropped', () => {
  assert.deepEqual(levels('purchase', { type: 'contents' }, id), ['drop'])
  assert.deepEqual(levels('app_installed', {}, id), ['drop'])
})
test('custom events need a valid name', () => {
  assert.deepEqual(levels('custom', { type: 'custom' }, { ...id, custom_event_name: 'quote_requested' }), [])
  assert.deepEqual(levels('custom', { type: 'custom' }, id), ['drop'])
  assert.deepEqual(levels('custom', { type: 'custom' }, { ...id, custom_event_name: '_quote' }), ['fix'])
  assert.deepEqual(levels('custom', { type: 'custom' }, { ...id, custom_event_name: 'order_created' }), ['fix'])
})
test('wrong type and missing event_id are reported', () => {
  assert.deepEqual(levels('lead_created', { type: 'contents' }, id), ['drop'])
  assert.deepEqual(levels('lead_created', { type: 'customer_action' }), ['note'])
  assert.deepEqual(levels('page_viewed', { type: 'contents' }), [])
})
test('missing data does not crash', () => assert.ok(levels('order_created').includes('drop')))
test('amounts are shown the way OpenAI reads them', () => {
  assert.equal(money(130, 'USD'), 'USD 1.30')
  assert.equal(money(1500, 'JPY'), 'JPY 1,500')
  assert.equal(money(129.99, 'USD'), null)
})
test('init catches placeholders and raw customer details', () => {
  assert.deepEqual(validateInit({ pixelId: 'px_1' }), [])
  assert.equal(validateInit({ pixelId: '<YOUR-PIXEL-ID>' })[0].level, 'fix')
  assert.equal(validateInit({ pixelId: 'px_1', user: { email: 'a@b.co' } })[0].level, 'fix')
  assert.equal(validateInit({ pixelId: 'px_1', user: { email_sha256: 'a@b.co' } })[0].level, 'fix')
})
test('the other calls the real pixel dropped are dropped here too', () => {
  assert.deepEqual(levels('items_added', { type: 'contents', contents: [{ id: 'a', quantity: 1.5 }] }, id), ['drop'])
  assert.deepEqual(levels('order_created', { type: 'contents', amount: 500, currency: 'DOLLAR' }, id), ['drop'])
  assert.deepEqual(levels('lead_created', { type: 'customer_action' }, { ...id, custom_event_name: 'x' }), ['drop'])
})
