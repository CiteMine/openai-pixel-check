// Checks one oaiq() call against the rules in OpenAI's Measurement Pixel docs.
// Levels:
//   drop  the pixel refuses the event in the browser
//   fix   the call breaks a documented rule
//   note  allowed, but worth a look

export const EVENTS = {
  page_viewed: 'contents',
  contents_viewed: 'contents',
  items_added: 'contents',
  checkout_started: 'contents',
  order_created: 'contents',
  lead_created: 'customer_action',
  registration_completed: 'customer_action',
  appointment_scheduled: 'customer_action',
  subscription_created: 'plan_enrollment',
  trial_started: 'plan_enrollment'
}
const SERVER_ONLY = ['app_installed', 'app_opened']
const BROWSING = ['page_viewed', 'contents_viewed', 'items_added']
const CUSTOM_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/
const SHA256 = /^[0-9a-f]{64}$/
const has = (v) => v !== undefined && v !== null && v !== ''

export function money(amount, currency) {
  if (!Number.isInteger(amount) || !/^[A-Za-z]{3}$/.test(currency || '')) return null
  try {
    const f = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code' })
    return f.format(amount / 10 ** f.resolvedOptions().maximumFractionDigits).replace(/\u00a0/g, ' ')
  } catch { return null }
}

export function validateMeasure(name, data, options) {
  const out = []
  const add = (level, message) => out.push({ level, message })
  const d = data && typeof data === 'object' ? data : {}
  const o = options && typeof options === 'object' ? options : {}

  if (SERVER_ONLY.includes(name)) add('drop', `"${name}" only works through the Conversions API`)
  else if (name !== 'custom' && !EVENTS[name]) add('drop', `"${name}" is not a supported event. Use a standard event, or "custom" with a custom_event_name`)

  const type = name === 'custom' ? 'custom' : EVENTS[name]
  if (type && d.type !== type) add('drop', `type should be "${type}", got ${JSON.stringify(d.type) ?? 'nothing'}`)

  if (name === 'custom') {
    if (!has(o.custom_event_name)) add('drop', 'custom events need custom_event_name in the fourth argument')
    else if (!CUSTOM_NAME.test(o.custom_event_name) || EVENTS[o.custom_event_name]) add('fix', 'custom_event_name must be 1 to 64 letters, numbers, dashes or underscores, start and end with a letter or number, and differ from the standard names')
  } else if (has(o.custom_event_name)) add('drop', 'custom_event_name only works on "custom" events')

  const amount = (row, where, currency) => {
    if (!has(row.amount)) return
    if (!Number.isInteger(row.amount)) {
      add('drop', `${where}amount must be an integer in the smallest currency unit, got ${JSON.stringify(row.amount)}. 129.99 USD is 12999`)
    }
    if (!has(currency)) add('drop', `${where}amount needs a currency`)
  }
  const code = (value, where) => {
    if (has(value) && !/^[A-Za-z]{3}$/.test(value)) add('drop', `${where}currency must be a three-letter code such as USD, got ${JSON.stringify(value)}`)
  }
  amount(d, '', d.currency)
  code(d.currency, '')
  if (d.contents !== undefined && !Array.isArray(d.contents)) add('fix', 'contents must be an array')
  for (const [i, row] of (Array.isArray(d.contents) ? d.contents : []).entries()) {
    const at = `contents[${i}].`
    amount(row || {}, at, row?.currency || d.currency)
    code(row?.currency, at)
    if (has(row?.quantity) && !Number.isInteger(row.quantity)) add('drop', `${at}quantity must be an integer`)
  }
  if (!has(o.event_id) && !BROWSING.includes(name)) add('note', 'no event_id, so a copy sent from your server would count twice')
  return out
}

export function validateInit(config) {
  const out = []
  const c = config && typeof config === 'object' ? config : {}
  if (!has(c.pixelId)) out.push({ level: 'fix', message: 'init has no pixelId' })
  else if (/YOUR|<|>/.test(String(c.pixelId))) out.push({ level: 'fix', message: 'pixelId is still the placeholder' })
  if (c.debug) out.push({ level: 'note', message: 'debug is on. Remove it after testing' })
  for (const [key, value] of Object.entries(c.user || {})) {
    if (!has(value)) continue
    if (key.endsWith('_sha256')) {
      if (!SHA256.test(value)) out.push({ level: 'fix', message: `user.${key} is not a lowercase SHA-256 hash` })
    } else if (!['country', 'city', 'region', 'postal_code'].includes(key)) {
      out.push({ level: 'fix', message: `user.${key} is not a documented field. Never send raw customer details` })
    }
  }
  return out
}
