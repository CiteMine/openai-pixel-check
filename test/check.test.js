import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkPage } from '../src/check.js'

const stub = readFileSync(new URL('./fixtures/stub-sdk.js', import.meta.url), 'utf8')
const SNIPPET = `(function (w, d, s, u) { if (w.oaiq) return; var q = function () { q.q.push(arguments); }; q.q = []; w.oaiq = q; var js = d.createElement(s); js.async = true; js.src = u; var f = d.getElementsByTagName(s)[0]; f.parentNode.insertBefore(js, f); })(window, document, "script", "https://bzrcdn.openai.com/sdk/oaiq.min.js");`

const run = (script, options = {}, headers = {}, body = '') => checkPage('https://shop.test/', { wait: 400, ...options, routes: async (c) => {
  await c.route('https://shop.test/**', (r) => r.fulfill({ contentType: 'text/html', headers, body: `<!doctype html><head><script>${script}</script></head><body>${body}</body>` }))
  await c.route('https://bzrcdn.openai.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: stub }))
} })

test('queued and later calls are both read', async () => {
  const r = await run(SNIPPET + `oaiq("init", { pixelId: "px_1" }); oaiq("measure", "page_viewed", { type: "contents" });`, { click: ['#buy'] }, {},
    `<button id="buy" onclick='oaiq("measure", "order_created", { type: "contents", amount: 12999, currency: "USD" }, { event_id: "o1" })'>Buy</button>`)
  assert.equal(r.ok, true, JSON.stringify(r))
  assert.deepEqual(r.events.map((e) => [e.name, e.value]), [['page_viewed', null], ['order_created', 'USD 129.99']])
  assert.equal(r.requests.batches, 2)
  assert.equal(r.requests.delivered, false)
})
test('a decimal amount is reported by us and by the pixel log', async () => {
  const r = await run(SNIPPET + `oaiq("init", { pixelId: "px_1" }); oaiq("measure", "order_created", { type: "contents", amount: 129.99, currency: "USD" }, { event_id: "o1" });`)
  assert.equal(r.ok, false)
  assert.equal(r.events[0].problems[0].level, 'drop')
  assert.deepEqual(r.pixelSaid, ['order_created: eventProps.amount should be an integer.'])
  assert.equal(r.requests.batches, 0)
  assert.equal(r.page.length, 0, 'the debug flag we add must not be reported')
})
test('data sent before the banner is accepted is reported', async () => {
  const button = `<button id="ok" onclick='oaiq("consent", true)'>Accept</button>`
  const lead = `oaiq("init", { pixelId: "px_1" }); oaiq("measure", "page_viewed", { type: "contents" });`
  assert.equal((await run(SNIPPET + lead, { accept: '#ok' }, {}, button)).ok, false)
  assert.equal((await run(SNIPPET + `oaiq("consent", false);` + lead, { accept: '#ok' }, {}, button)).ok, true)
})
test('a Content-Security-Policy block names the directive', async () => {
  const r = await run(SNIPPET + `oaiq("init", { pixelId: "px_1" });`, {}, { 'content-security-policy': "script-src 'unsafe-inline'" })
  assert.equal(r.ok, false)
  assert.match(r.page.map((p) => p.message).join(), /script-src-elem is missing https:\/\/bzrcdn\.openai\.com/)
})
test('a page without the pixel fails', async () => {
  const r = await run('')
  assert.equal(r.ok, false)
  assert.match(r.page[0].message, /never requested/)
})
