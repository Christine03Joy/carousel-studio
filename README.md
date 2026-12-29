# Carousel Studio

AI-powered seamless carousel designer and 9:16 auto-slicer. **Bring your own AI key:** every visitor enters their own
OpenAI (and optionally Anthropic) API key, so *their* credits are used — the app owner pays nothing for AI.

## How it is built for public use
- **No keys on the server.** Keys live in the visitor's browser (localStorage, or sessionStorage if "remember" is off) and are
  attached to each AI request only so the server can relay it to OpenAI/Anthropic. They are never stored or logged.
- **No visitor data on the server.** Projects, images and brand kits are stored in the visitor's browser (IndexedDB).
  The Dashboard has **Backup / Restore** (one ZIP file) because browser storage can be cleared.
- The server is a stateless helper: AI relay, panorama blending and pixel-exact slicing with quality control.
  AI results and exports are held in memory for a few minutes, then dropped. Rate limits and size caps protect it.
- Without any key the app still works: upload a panorama, templates, editing, live checks, slicing and export.

## Visitor setup (shown in the app)
1. Get an OpenAI API key at platform.openai.com/api-keys and add credit under Billing
   (a ChatGPT Plus/Pro subscription is *not* the API and does not include API credit).
2. Open **AI settings**, paste the key, click **Test key & load models**, Save.
3. Optional: add an Anthropic key and choose Claude for planning/review.

## Run locally
```powershell
.\setup.ps1   # once
.\start.ps1   # http://localhost:5188
.\stop.ps1
```

## Host it publicly
Needs a host that runs Node 24 (sharp does the image work), over **HTTPS** (keys travel in request headers).
A `Dockerfile` is included: it listens on `$PORT`, binds `0.0.0.0`, and sets `TRUST_PROXY=1`.
Give the container at least 1 GB RAM (exports of many 4K slides are memory-hungry).

## Development
```powershell
npm test            # engine + API tests (fake OpenAI endpoint, test painter; no keys, no cost)
node tests/e2e.mjs  # real-browser walkthrough with screenshots in tests/output
npm run typecheck
```
Image providers live in `server/ai/providers/` — implement `ImageProvider` and register it in `index.ts`.
Text/vision providers are in `server/ai/llm.ts`.

## Copyright
© 2026 **Christine Joy Portuguez**. All rights reserved. Carousel Studio was designed and developed by Christine Joy Portuguez.
The code is public for viewing only — see [LICENSE](LICENSE). Copying, redistribution, resale or claiming authorship is not permitted.

<img src="client/public/brand/cjp-logo.png" alt="Christine Joy Portuguez logo" height="80" />
