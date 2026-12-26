import { chromium } from 'playwright-core'
import { validateInit, validateMeasure, money } from './validate.js'

const SDK = /^https:\/\/bzrcdn\.openai\.com\/sdk\/oaiq/
const CONFIG = /^https:\/\/bzrcdn\.openai\.com\/pixel-config/
const SEND = /^https:\/\/bzr\.openai\.com\//

// With consent off, the pixel still posts one diagnostic event per browser session.
// It holds no conversion, click reference or cookie ID. Anything else is data.
export function isConsentOffDiagnostic(body) {
  try {
    const { obref, events } = JSON.parse(body)
    return !obref && events.length > 0 && events.every((e) => e.type === 'oai::diagnostic' && e.data?.consent === false && !e.oppref)
  } catch { return false }
}

// Runs in the page before its own scripts. Records every oaiq() call and turns
// on the pixel's debug log, so the pixel's own verdict can be read too.
function recorder() {
  let real
  const copy = (v) => { try { return v === undefined ? null : JSON.parse(JSON.stringify(v)) } catch { return String(v) } }
  Object.defineProperty(window, 'oaiq', {
    configurable: true,
    get: () => real,
    set: (fn) => {
      real = typeof fn !== 'function' ? fn : new Proxy(fn, {
        apply(target, self, args) {
          window.__pixelCheck({ kind: 'call', page: location.href, args: args.map(copy) })
          if (args[0] === 'init' && args[1] && typeof args[1] === 'object') args = [args[0], { ...args[1], debug: true }, ...args.slice(2)]
          return Reflect.apply(target, self, args)
        }
      })
    }
  })
  document.addEventListener('securitypolicyviolation', (e) => {
    if (/bzr(cdn)?\.openai\.com/.test(e.blockedURI)) window.__pixelCheck({ kind: 'csp', directive: e.effectiveDirective, uri: e.blockedURI })
  })
}

async function launch(browser) {
  if (browser) return chromium.launch({ executablePath: browser })
  const errors = []
  for (const channel of ['chrome', 'msedge', undefined]) {
    try { return await chromium.launch({ channel }) } catch (e) { errors.push(e) }
  }
  throw new Error('No browser found. Install Chrome, or run: npx playwright-core install chromium')
}

/**
 * @param {string} url
 * @param {{click?: string[], accept?: string, wait?: number, send?: boolean, browser?: string, routes?: (context: any) => Promise<void>}} [options]
 */
export async function checkPage(url, options = {}) {
  const { click = [], accept, wait = 6000, send = false, browser: path, routes } = options
  const target = new URL(url)
  if (!target.searchParams.has('oppref')) target.searchParams.set('oppref', 'pixelcheck')
  const browser = await launch(path)
  try {
    const context = await browser.newContext()
    const calls = [], csp = [], said = [], sends = []
    let sdk = false, sdkError = null, config = false, accepted = !accept
    await context.exposeBinding('__pixelCheck', (_, m) => {
      if (m.kind === 'csp') csp.push(m)
      else calls.push({ args: m.args, page: m.page, beforeAccept: !accepted })
    })
    await context.addInitScript(recorder)
    if (routes) await routes(context)
    // Test events count in Ads Manager reports, so nothing is delivered unless asked.
    if (!send) await context.route(SEND, (route) => route.abort())
    context.on('request', (r) => {
      if (CONFIG.test(r.url())) config = true
      if (SEND.test(r.url())) sends.push({ beforeAccept: !accepted, diagnostic: isConsentOffDiagnostic(r.postData()) })
    })
    // A request alone proves nothing: the script has to arrive.
    context.on('response', (r) => {
      if (!SDK.test(r.url())) return
      if (r.ok()) sdk = true
      else sdkError ??= `HTTP ${r.status()}`
    })
    context.on('requestfailed', (r) => { if (SDK.test(r.url())) sdkError ??= r.failure()?.errorText ?? 'request failed' })
    const reading = []
    context.on('console', (m) => {
      if (!/event dropped/i.test(m.text())) return
      // Before the banner is answered, blocking events is what consent is for.
      if (!accepted && /consent is not granted/i.test(m.text())) return
      // The pixel logs an object with the event name and the reasons.
      reading.push(Promise.all(m.args().map((a) => a.jsonValue().catch(() => null))).then((values) => {
        const d = values.find((v) => v && typeof v === 'object')
        said.push(d?.issues ? `${d.eventName}: ${d.issues.join(' ')}` : m.text().slice(0, 400))
      }).catch(() => said.push(m.text().slice(0, 400))))
    })

    const page = await context.newPage()
    const response = await page.goto(target.href, { waitUntil: 'load', timeout: 45000 })
    await page.waitForTimeout(wait)
    if (accept) {
      accepted = true
      await page.click(accept, { timeout: 10000 })
      await page.waitForTimeout(wait)
    }
    for (const selector of click) {
      await page.click(selector, { timeout: 10000 })
      await page.waitForTimeout(wait)
    }
    await Promise.all(reading)
    const cookies = (await context.cookies()).map((c) => c.name)
    return report({ url: page.url(), status: response?.status() ?? null, calls, csp, said, sends, sdk, sdkError, config, delivered: send,
      cookies: { __oppref: cookies.includes('__oppref'), __obref: cookies.includes('__obref') } })
  } finally { await browser.close() }
}

export function report(raw) {
  const page = [], events = [], seen = new Map()
  const add = (level, message) => page.push({ level, message })
  if (raw.status >= 400) add('fix', `the page answered with HTTP ${raw.status}`)
  if (!raw.sdk) add('fix', raw.csp.length ? 'the pixel script was blocked' : raw.sdkError ? `the pixel script did not load (${raw.sdkError}). No event can be sent without it` : 'the pixel script was never requested')
  for (const key of new Set(raw.csp.map((c) => c.directive))) add('fix', `your Content-Security-Policy blocks the pixel: ${key} is missing ${new URL(raw.csp.find((c) => c.directive === key).uri).origin}`)

  let inits = 0
  for (const call of raw.calls) {
    const [command, a, b, c] = call.args
    if (command === 'init') { inits++; for (const p of validateInit(a)) add(p.level, p.message) }
    if (command !== 'measure') continue
    const problems = validateMeasure(a, b, c)
    if (!inits) problems.push({ level: 'fix', message: 'measure ran before init' })
    if (c?.event_id) {
      const key = `${a === 'custom' ? c.custom_event_name : a} ${c.event_id}`
      if (seen.has(key)) problems.push({ level: 'note', message: 'same event and event_id sent twice. OpenAI keeps the first' })
      seen.set(key, true)
    }
    events.push({ name: a === 'custom' && c?.custom_event_name ? `custom: ${c.custom_event_name}` : String(a), value: money(b?.amount, b?.currency), problems, beforeAccept: call.beforeAccept, data: b, options: c })
  }
  if (raw.sdk && !inits) add('fix', 'the script loaded but init was never called')
  if (inits && !events.length) add('note', 'no measure() call was seen. The pixel does not send page views on its own')
  const early = raw.sends.filter((s) => s.beforeAccept)
  if (early.some((s) => !s.diagnostic)) add('fix', 'the pixel sent data before the visitor accepted cookies')
  else if (early.length) add('note', 'consent was off and no event was sent. The pixel still posts one diagnostic request. To stop that too, load the script after the visitor accepts')
  const failed = [...page, ...events.flatMap((e) => e.problems)].some((p) => p.level !== 'note') || raw.said.length > 0
  return { ok: !failed, url: raw.url, page, events, pixelSaid: raw.said, requests: { sdk: raw.sdk, config: raw.config, batches: raw.sends.length, delivered: raw.delivered }, cookies: raw.cookies }
}
