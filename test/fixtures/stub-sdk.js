// A small stand-in for oaiq.min.js, written for these tests. It is not OpenAI's code.
(() => {
  const queued = window.oaiq.q
  let consent = true, debug = false
  const send = (body) => fetch('https://bzr.openai.com/v1/sdk/events', { method: 'POST', mode: 'no-cors', body: JSON.stringify(body) }).catch(() => {})
  const run = (command, a, b) => {
    if (command === 'consent') consent = a
    if (command === 'init') { debug = a.debug; if (consent) document.cookie = '__obref=stub'; else send({ events: [{ type: 'oai::diagnostic', data: { type: 'diagnostic', consent: false } }] }) }
    if (command === 'measure' && !consent && debug) console.debug('[stub]', 'event dropped because consent is not granted', { eventName: a, consent })
    if (command === 'measure' && consent) {
      if (b?.amount !== undefined && !Number.isInteger(b.amount)) { if (debug) console.warn('[stub]', 'validation failed; event dropped', { command, issues: ['eventProps.amount should be an integer.'], eventName: a }); return }
      send({ obref: 'stub', events: [{ type: a, data: b }] })
    }
  }
  window.oaiq = (...args) => run(...args)
  for (const args of queued) run(...args)
})()
