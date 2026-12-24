#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { checkPage } from '../src/check.js'

const HELP = `openai-pixel-check <url> [options]

  --click <selector>    click something, such as the submit button (repeatable)
  --accept <selector>   the cookie banner's accept button. Reports anything sent before it
  --wait <ms>           wait after the load and after each click (default 6000)
  --send                let events reach OpenAI. They count in your reports
  --browser <path>      browser to use instead of the installed Chrome or Edge
  --json                print the full result as JSON

Exit code: 0 no problems, 1 problems found, 2 the check could not run`

let args
try {
  args = parseArgs({ allowPositionals: true, options: {
    click: { type: 'string', multiple: true }, accept: { type: 'string' }, wait: { type: 'string' },
    send: { type: 'boolean' }, browser: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  } })
} catch (e) { console.error(e.message + '\n\n' + HELP); process.exit(2) }
const { values: v, positionals: [url] } = args
if (v.help || !url) { console.log(HELP); process.exit(v.help ? 0 : 2) }
const wait = v.wait === undefined ? undefined : Number(v.wait)
if (wait !== undefined && !(wait >= 0)) { console.error('--wait needs a number of milliseconds'); process.exit(2) }

const LABEL = { drop: 'DROPPED', fix: 'FIX', note: 'NOTE' }
try {
  const r = await checkPage(/^https?:/.test(url) ? url : 'https://' + url, { click: v.click, accept: v.accept, wait, send: v.send, browser: v.browser })
  if (v.json) console.log(JSON.stringify(r, null, 2))
  else {
    console.log(`\n${r.url}\n`)
    for (const p of r.page) console.log(`  ${LABEL[p.level].padEnd(8)} ${p.message}`)
    for (const e of r.events) {
      const state = e.problems.some((p) => p.level === 'drop') ? 'DROPPED' : e.problems.some((p) => p.level === 'fix') ? 'FIX' : 'OK'
      console.log(`  ${state.padEnd(8)} ${e.name}${e.value ? `  (${e.value})` : ''}`)
      for (const p of e.problems) console.log(`           ${p.level === 'note' ? 'note: ' : ''}${p.message}`)
    }
    if (r.pixelSaid.length) { console.log('\n  The pixel itself reported:'); for (const s of r.pixelSaid) console.log(`           ${s}`) }
    console.log(`\n  script ${r.requests.sdk ? 'loaded' : 'missing'}, batches ${r.requests.batches}${r.requests.delivered ? '' : ' (held back, nothing was sent to OpenAI)'}, __oppref ${r.cookies.__oppref ? 'set' : 'not set'}, __obref ${r.cookies.__obref ? 'set' : 'not set'}\n`)
  }
  process.exitCode = r.ok ? 0 : 1
} catch (e) { console.error(`Could not run the check: ${e.message.split('\n')[0]}`); process.exitCode = 2 }
