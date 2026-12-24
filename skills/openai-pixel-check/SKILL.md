---
name: openai-pixel-check
description: Check a ChatGPT Ads pixel (oaiq) install. Use when OpenAI pixel events are missing, conversions look wrong, or someone asks to verify, debug or test the OpenAI Measurement Pixel.
---

# Check an OpenAI Pixel install

1. Ask for the page URL and the action that should send an event, unless they are already clear.
2. Run `npx github:CiteMine/openai-pixel-check <url> --json`. Add `--click "<selector>"` for each step and `--accept "<selector>"` for a cookie banner.
3. Never click a control that places a real order, pays or messages someone. Ask for a test page first.
4. Leave `--send` off unless the user agrees that test events may count in their reports.
5. Read the result in this order: `page`, then each event's `problems`, then `pixelSaid`, which is the pixel's own log.
6. Check every `value`. An amount sent in whole dollars passes the rules and is counted as cents: `130` means USD 1.30.
7. Fix the code that calls `oaiq`, then run the check again.
8. Tell the user that a clean result proves the calls are valid. The final proof is Event Stream in Ads Manager.

Rules: https://developers.openai.com/ads/measurement-pixel
