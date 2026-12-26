import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checkPage, isConsentOffDiagnostic } from '../src/check.js'

const stub = readFileSync(new URL('./fixtures/stub-sdk.js', import.meta.url), 'utf8')
const SNIPPET = `(function (w, d, s, u) { if (w.oaiq) return; var q = function () { q.q.push(arguments); }; q.q = []; w.oaiq = q; var js = d.createElement(s); js.async = true; js.src = u; var f = d.getElementsByTagName(s)[0]; f.parentNode.insertBefore(js, f); })(window, document, "script", "https://bzrcdn.openai.com/sdk/oaiq.min.js");`

const run = (script, options = {}, headers = {}, body = '', sdk = { contentType: 'text/javascript', body: stub }) => checkPage('https://shop.test/', { wait: 400, ...options, routes: async (c) => {
  await c.route('https://shop.test/**', (r) => r.fulfill({ contentType: 'text/html', headers, body: `<!doctype html><head><script>${script}</script></head><body>${body}</body>` }))
  await c.route('https://bzrcdn.openai.com/**', (r) => sdk ? r.fulfill(sdk) : r.abort('failed'))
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
  const off = await run(SNIPPET + `oaiq("consent", false);` + lead, { accept: '#ok' }, {}, button)
  assert.equal(off.ok, true, JSON.stringify(off))
  assert.deepEqual(off.page.map((p) => p.level), ['note'], 'the diagnostic request is a note')
})
test('an event blocked by consent after the banner is accepted is still reported', async () => {
  const r = await run(SNIPPET + `oaiq("consent", false); oaiq("init", { pixelId: "px_1" });`, { accept: '#ok' }, {},
    `<button id="ok" onclick='oaiq("measure", "page_viewed", { type: "contents" })'>Accept</button>`)
  assert.equal(r.ok, false)
  assert.match(r.pixelSaid.join(), /consent is not granted/)
})
test('only a bare consent-off diagnostic is let through', () => {
  const off = { type: 'oai::diagnostic', data: { consent: false } }
  const is = (body) => isConsentOffDiagnostic(JSON.stringify(body))
  assert.equal(is({ events: [off] }), true)
  assert.equal(is({ events: [off, { type: 'lead_created', data: {} }] }), false)
  assert.equal(is({ events: [{ ...off, oppref: 'x' }] }), false)
  assert.equal(is({ obref: 'x', events: [off] }), false)
  assert.equal(is({ events: [{ type: 'oai::diagnostic', data: { consent: true } }] }), false)
  assert.equal(is({ events: [] }), false)
  assert.equal(isConsentOffDiagnostic(null), false)
})
test('a Content-Security-Policy block names the directive', async () => {
  const r = await run(SNIPPET + `oaiq("init", { pixelId: "px_1" });`, {}, { 'content-security-policy': "script-src 'unsafe-inline'" })
  assert.equal(r.ok, false)
  assert.match(r.page.map((p) => p.message).join(), /script-src-elem is missing https:\/\/bzrcdn\.openai\.com/)
})
test('a pixel script that is requested but does not load fails', async () => {
  const page = SNIPPET + `oaiq("init", { pixelId: "px_1" }); oaiq("measure", "page_viewed", { type: "contents" });`
  const network = await run(page, {}, {}, '', null)
  assert.equal(network.ok, false)
  assert.equal(network.requests.sdk, false)
  assert.match(network.page[0].message, /did not load \(net::ERR_FAILED\)/)
  const missing = await run(page, {}, {}, '', { status: 404, body: '' })
  assert.equal(missing.ok, false)
  assert.match(missing.page[0].message, /did not load \(HTTP 404\)/)
})
test('a page without the pixel fails', async () => {
  const r = await run('')
  assert.equal(r.ok, false)
  assert.match(r.page[0].message, /never requested/)
})
