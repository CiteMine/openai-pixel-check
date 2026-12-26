// Runs the checker against OpenAI's real pixel script and compares verdicts.
// Every event is held back, so nothing reaches OpenAI. Run: npm run test:live
import { checkPage } from '../src/check.js'

const SNIPPET = `(function (w, d, s, u) { if (w.oaiq) return; var q = function () { q.q.push(arguments); }; q.q = []; w.oaiq = q; var js = d.createElement(s); js.async = true; js.src = u; var f = d.getElementsByTagName(s)[0]; f.parentNode.insertBefore(js, f); })(window, document, "script", "https://bzrcdn.openai.com/sdk/oaiq.min.js"); oaiq("init", { pixelId: "px_pixelcheck_test" });`
const id = { event_id: 'e1' }
const order = (data) => ['order_created', { type: 'contents', ...data }, id]

// [what it is, should the pixel drop it, measure arguments]
const CASES = [
  ['order in cents', false, order({ amount: 12999, currency: 'USD' })],
  ['page view', false, ['page_viewed', { type: 'contents', contents: [{ id: 'pricing', name: 'Pricing', content_type: 'page' }] }]],
  ['items added', false, ['items_added', { type: 'contents', contents: [{ id: 'a', quantity: 2, amount: 500, currency: 'EUR' }] }, id]],
  ['content view', false, ['contents_viewed', { type: 'contents' }, id]],
  ['checkout', false, ['checkout_started', { type: 'contents', amount: 500, currency: 'USD' }, id]],
  ['lead', false, ['lead_created', { type: 'customer_action' }, id]],
  ['registration', false, ['registration_completed', { type: 'customer_action' }, id]],
  ['appointment', false, ['appointment_scheduled', { type: 'customer_action' }, id]],
  ['subscription', false, ['subscription_created', { type: 'plan_enrollment', plan_id: 'pro' }, id]],
  ['trial', false, ['trial_started', { type: 'plan_enrollment', plan_id: 'pro' }, id]],
  ['custom event', false, ['custom', { type: 'custom' }, { ...id, custom_event_name: 'quote_requested' }]],
  ['decimal amount', true, order({ amount: 129.99, currency: 'USD' })],
  ['amount as text', true, order({ amount: '12999', currency: 'USD' })],
  ['amount without currency', true, order({ amount: 500 })],
  ['currency that is not a code', true, order({ amount: 500, currency: 'DOLLAR' })],
  ['fractional quantity', true, ['items_added', { type: 'contents', contents: [{ id: 'a', quantity: 1.5 }] }, id]],
  ['unsupported name', true, ['purchase', { type: 'contents' }, id]],
  ['server-only name', true, ['app_installed', { type: 'customer_action' }, id]],
  ['wrong type', true, ['lead_created', { type: 'contents' }, id]],
  ['custom without a name', true, ['custom', { type: 'custom' }, id]],
  ['custom name on a standard event', true, ['lead_created', { type: 'customer_action' }, { ...id, custom_event_name: 'x' }]]
]

let failed = 0, version
for (const [what, expected, args] of CASES) {
  const script = `${SNIPPET} oaiq("measure", ${args.map((a) => JSON.stringify(a)).join(', ')});`
  const r = await checkPage('https://shop.test/', { wait: 5000, routes: async (context) => {
    context.on('request', (q) => { if (q.url().startsWith('https://bzr.openai.com/')) version ??= new URL(q.url()).searchParams.get('sv') })
    await context.route('https://shop.test/**', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><head><script>${script}</script></head>` }))
  } })
  const ours = r.events[0]?.problems.some((p) => p.level === 'drop') ?? null
  const pixel = r.requests.batches ? r.pixelSaid.length > 0 : null
  const ok = ours === expected && pixel === expected
  if (!ok) failed++
  const say = (v) => (v === null ? 'no answer' : v ? 'dropped' : 'accepted')
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: checker ${say(ours)}, pixel ${say(pixel)}${r.pixelSaid.length ? ` (${r.pixelSaid.join('; ')})` : ''}`)
}

// The cookie banner check: an unanswered banner with consent off is fine, the default snippet is not.
const banner = SNIPPET.replace('oaiq("init"', 'CONSENT oaiq("init"')
for (const [what, consent, expected] of [['consent off until accepted', 'oaiq("consent", false);', true], ['no consent call', '', false]]) {
  const r = await checkPage('https://shop.test/', { wait: 5000, accept: '#ok', routes: (context) => context.route('https://shop.test/**', (route) => route.fulfill({ contentType: 'text/html',
    body: `<!doctype html><head><script>${banner.replace('CONSENT', consent)} oaiq("measure", "page_viewed", { type: "contents" });</script></head><body><button id="ok" onclick='oaiq("consent", true)'>Accept</button></body>` })) })
  const ok = r.requests.batches > 0 && r.ok === expected
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${r.page.map((p) => p.message).join('; ')}`)
}
const total = CASES.length + 2
console.log(`\nPixel version ${version ?? 'unknown'}. ${total - failed} of ${total} cases agree.`)
process.exitCode = failed ? 1 : 0
