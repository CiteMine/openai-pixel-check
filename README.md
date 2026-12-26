# openai-pixel-check

Find out which OpenAI Pixel (`oaiq`) events ChatGPT Ads will never receive, and why.

The pixel checks every event in the browser and drops the ones that break its rules. The page keeps working and nothing shows up in the console unless debug is on. This tool opens your page in a real browser, reads every `oaiq()` call and lists the problems.

```
$ openai-pixel-check https://shop.example/thank-you

  DROPPED  order_created
           amount must be an integer in the smallest currency unit, got 129.99. 129.99 USD is 12999
  DROPPED  purchase
           "purchase" is not a supported event. Use a standard event, or "custom" with a custom_event_name
  OK       order_created  (USD 1.30)
```

Look at the last line. An order of $130 sent as `130` passes every rule, and it is counted as $1.30. The tool prints each amount in full currency so you can spot that.

## Install

Node 20 or newer, and Chrome or Edge.

```
npx openai-pixel-check https://yoursite.com
```

## Use

```
# click the button that triggers the event
openai-pixel-check https://yoursite.com/contact --click "#submit"

# check that no event is sent before the visitor accepts cookies
openai-pixel-check https://yoursite.com --accept "#accept-cookies"

# in CI: exit code 1 when something is wrong
openai-pixel-check https://staging.yoursite.com --json
```

By default the tool blocks requests to `bzr.openai.com`, because test events count in your Ads Manager reports. Add `--send` to let them through. A click is a real click: use a test page or test order.

## What it checks

| Problem | Example | Result |
|---|---|---|
| Amount is a decimal or text | `129.99` | Event dropped |
| Amount without a currency | `amount: 12999` | Event dropped |
| Event name OpenAI doesn't support | `purchase` | Event dropped |
| Wrong `type` for the event | `lead_created` with `contents` | Event dropped |
| Quantity isn't a whole number | `quantity: 1.5` | Event dropped |
| `custom` without a `custom_event_name`, or a standard event with one | | Event dropped |
| Raw or badly hashed customer details in `init` | `email: "a@b.co"` | Breaks the documentation |
| The pixel script doesn't load | HTTP 404, network error | Reported with the reason |
| Content-Security-Policy blocks the pixel | `connect-src` | Names the missing source |
| Data sent before cookies are accepted | | Reported with `--accept`. The pixel's own consent-off diagnostic request is a note |
| Missing or repeated `event_id` | | Note |

We ran every "Event dropped" case against OpenAI's real pixel, version 0.1.106, on 23 December 2026. The pixel logs each distinct warning once, so a second event with the same mistake disappears without a line in the console. This tool lists every one.

The other rules come from [OpenAI's Measurement Pixel documentation](https://developers.openai.com/ads/measurement-pixel).

## Use the rules in your own tests

```js
import { validateMeasure } from 'openai-pixel-check'

validateMeasure('order_created', { type: 'contents', amount: 129.99, currency: 'USD' })
// [{ level: 'drop', message: 'amount must be an integer ...' }, { level: 'note', ... }]
```

## Use it from Claude Code or Codex

Copy `skills/openai-pixel-check` into your agent's skills folder, then ask it to check your ChatGPT Ads pixel.

## Questions

**What is oaiq?** The JavaScript function behind OpenAI's Measurement Pixel, which records what visitors do on a website after they click an ad in ChatGPT.

**What are bzrcdn.openai.com and bzr.openai.com?** The first serves the pixel script. The second receives its events. We wrote up [what the pixel loads and sends](https://www.citemine.ai/blog/openai-pixel-oaiq).

**Does a clean result mean OpenAI counted the conversion?** No. It means the calls follow the rules. Confirm the event in Ads Manager with the Test tool and Event Stream.

**Can I install the pixel with Google Tag Manager?** Yes, OpenAI has an [official template](https://github.com/openai/ads-measurement-pixel-gtm-template). This tool checks the result of any install method.

## Limits

- One page load per run, plus the clicks you ask for. Logged-in pages and payment steps need your own test setup.
- Calls inside cross-origin iframes with a strict sandbox may be missed.
- Conversions API events are sent from your server, so this tool can't see them.
- OpenAI can change the pixel at any time. A [weekly test](https://github.com/CiteMine/openai-pixel-check/actions/workflows/pixel.yml) compares this tool's verdicts with the real pixel's.

Made by [CiteMine](https://www.citemine.ai). MIT license. Independent project, not affiliated with or endorsed by OpenAI.
