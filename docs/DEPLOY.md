# Foshole Sathi deployment

[Open the submission](https://fsathi.pages.dev) · [Check the API](https://fsathi.pages.dev/health)

Cloudflare Pages serves the Vite build and routes `/api/*` and `/health` through [pages.js](../cloudflare/pages.js). The [Worker](../cloudflare/worker.js) accepts only the listed endpoints. A SQLite-backed Durable Object named Demo holds the authenticated outbound WebSocket. It forwards only the app's session cookie, content type, path, method and body to the [Python connector](../scripts/demo_origin.py). The connector makes a fresh in-process ASGI request per call. The browser cannot choose a farmer ID.

The Windows host runs FastAPI, the local speech and image models, and the per-user SQLite index. It must stay awake, online and signed in. No desktop port is exposed. Demo data lives under `.data/public-demo`, separate from the app on port 8000. The hosted instance disables Telegram polling. The local instance supports Telegram with the same agent code and its own farmer accounts.

## Recovery

The Windows task **Foshole Sathi demo connector** starts at sign-in, skips duplicate task instances and retries failed startup once a minute up to 30 times. Temporary network interruptions trigger reconnection inside the running connector. It starts only after the Geniffy proof succeeds. If the page shows that the demo server is offline, check the task and its private log from the project folder.

```powershell
Get-ScheduledTask -TaskName 'Foshole Sathi demo connector'
Get-Content .data\connector.log -Tail 12
Invoke-RestMethod https://fsathi.pages.dev/health
```

To start an already registered, stopped task, use `Start-ScheduledTask -TaskName 'Foshole Sathi demo connector'`. To disable sign-in startup, stop the task and use `Disable-ScheduledTask -TaskName 'Foshole Sathi demo connector'`. Run `npm run demo:origin` only if the task is stopped. Never run two connectors for the same Worker.

## Updating the deployment

1. Install the dependencies and verified models from the README. The server reads keys from its environment. The private connector token lives at `.data/bridge.token`. Keep it out of source control, logs and browser assets.
2. Deploy `cloudflare/worker.js` as an ES module with the `DEMO` Durable Object binding to class `Demo` and a new SQLite class migration on first install. Use a `LIMIT` rate-limit binding with 40 writes per 60 seconds, namespace ID 2004. Bind `ORIGIN_HASH` to the lowercase SHA-256 digest of the private token, excluding whitespace. The Worker never needs a Geniffy key.
3. The standalone origin and Pages proxy must point at the same Worker hostname. The hosted backend runs from the project folder. After changing Python or its dependencies, restart the task and verify the successful startup proof and WebSocket connection.
4. Build with `npm run build`. Deploy the contents of `dist` to Pages with `cloudflare/pages.js` as the advanced-mode `_worker.js` and a version 1 `_routes.json` including only `/api/*` and `/health`. The public site and GitHub are deployed separately.
5. Test with `.venv\Scripts\python.exe -m pytest -q -s tests/live_site.py`. It creates its own account, uses synthetic plots and erases the space on completion.

## Test data and external services

The demo uses real Geniffy calls. Never enter identifying information or real private boundaries. A saved boundary and farmer-confirmed notes go to Geniffy. The selected location is used for weather, map tiles and soil layers. Market ranking is computed locally. Audio playback uses Edge TTS. If you enable Gemini in Settings, the adviser may receive farm notes, the selected plot context, tool responses and the question. Inferences, weather estimates and generated advice are kept separate from farmer memories.

The public demo accepts small photos under 5.9 MB. The local server accepts up to 32 MB. Market locations are a limited directory. Only the current farmer can see their dated reports. A market listing cannot establish stock, price, demand or whether anyone is buying today.

## Verify automatic plans

Run `python -m pytest -q -s tests/live_plans.py` against the public site. This uses real services, creates a temporary identity with two plots, revises a boundary, checks crop-specific prices and contacts, tests AI permission and asks about one plot while the other is selected. It calls Forget me on exit. Keep the Windows connector online throughout the check.
