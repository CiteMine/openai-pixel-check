// A small stand-in for oaiq.min.js, written for these tests. It is not OpenAI's code.
(() => {
  const queued = window.oaiq.q
  let consent = true, debug = false
  const run = (command, a, b) => {
    if (command === 'consent') consent = a
    if (command === 'init') { debug = a.debug; if (consent) document.cookie = '__obref=stub' }
    if (command === 'measure' && consent) {
      if (b?.amount !== undefined && !Number.isInteger(b.amount)) { if (debug) console.warn('[stub]', 'validation failed; event dropped', { command, issues: ['eventProps.amount should be an integer.'], eventName: a }); return }
      fetch('https://bzr.openai.com/v1/sdk/events', { method: 'POST', mode: 'no-cors', body: a }).catch(() => {})
    }
  }
  window.oaiq = (...args) => run(...args)
  for (const args of queued) run(...args)
})()
