# Foshole Sathi deployment

## PC-independent deployment

Cloudflare Pages serves the browser build and proxies same-origin API calls to the Python Worker. The Worker routes requests to a SQLite-backed Durable Object named Farm, which holds the structured tables and session digests. Geniffy remains the source for verbatim farmer statements and memory. The cloud build packages the project’s installed Geniffy SDK with an HTTP transport for Workers fetch. The Worker receives no local .env file, model weights, farm records or personal files through its code bundle.

The Python build requires the project venv and the pinned plant model configuration installed by the models script. Generate the modules with `python cloudflare/build.py <empty-output-directory>`. Use entry.py as the main module, compatibility date 2026-07-10 and flags python_workers and disable_python_external_sdk. Bind DB to the Farm SQLite Durable Object, AI to Workers AI and LIMIT to a rate limiter. Provision the SQLite class in the first migration only. Keep STAGING set to 1 during validation. Use Cloudflare's encrypted Worker secrets for GENIFFY_API_KEY, GEMINI_API_KEY, GEMINI_MODEL and a temporary high-entropy DEPLOY_TOKEN. Do not pass secret values via source code, logs or command-line arguments.

1. Keep the public Pages deployment unchanged. The staging service requires the X-Deploy header. Check that an unauthenticated request is rejected, then issue a protected POST to /internal/probe for a write, wait, briefing and deletion check.
2. Run the disposable-account tests with SATHI_SITE set to the staging origin and SATHI_TEST_TOKEN from the private token. Run `npm run test:site`. Confirm test identities have been removed. Check Bengali speech and real crop-specific prices.
3. Freeze writes to the old service and back up the public demo databases. Use `python scripts/migrate_demo.py --import` from the project root with the token in .data/cloud-staging.token. The import requires an empty destination and refuses to skip photos. It transfers the session signing secret and session digests over HTTPS to this project only. No transcript is copied from Geniffy. Run `python scripts/migrate_demo.py --verify` before release. Stop if any counts differ or the source changes.
4. Set STAGING to 0, remove DEPLOY_TOKEN, verify the health response and deploy the Vite assets and pages.js with the API and health routes. Pages uses the cloud service by default. Only use SATHI_ORIGIN=desktop for a coordinated rollback. Confirm X-Sathi-Origin is cloud on /health. Run the site and browser tests against Pages. Never activate an empty database over an existing farmer account.
5. Keep the former connector as a fallback until verification. Roll back to the previous Pages deployment if no cloud writes occurred. If cloud writes have occurred, freeze both origins and reconcile the changes first. Do not run both backends as active writers.

### Routine updates to the cloud deployment

Keep the existing Farm namespace, bindings, secrets and compatibility flags. Record the current Worker version and Pages deployment IDs. Test the new build against isolated accounts before switching traffic. Routine releases do not need the import route or a migration token.

1. Run `npm test`, `npm run test:live` and `npm run build`. Package the Python modules with the project virtual environment and `cloudflare/build.py`.
2. Release the backwards-compatible Worker first. Check `/health`, an anonymous session, and the disposable-account tests. Keep the migration endpoint closed.
3. Upload the built assets with [the Pages proxy](../cloudflare/pages.js) and routes for `/api/*` and `/health`. Test a preview before switching the production branch. The proxy must preserve `X-Sathi-Session` and `X-Sathi-Boundary` as well as the session cookie. Older clients can omit the markers.
4. Run `npm run test:site` through Pages and use `CHECK_SYNC=1` for the browser check. The edit-conflict test expects HTTP 409 on the stale write. Confirm the release hash, hosted assets, account cleanup and cloud health. A code rollback must retain the active farm database.

### Cloud runtime differences

The cloud build uses Workers AI Whisper for transcription, the existing Edge speech protocol for playback and the browser voice as fallback. Speech recordings go to Workers AI. Scans run the pinned PlantVillage model in the browser, with a first-use download of about 21 MB. Only the thumbnail and result are submitted to the farm service. Screening results are advisory. The cloud classifier uses local aliases and conservative rules, and the cloud reference set contains a limited subset of the desktop agronomy library. The desktop build retains its native models and optional Telegram integration.

## Legacy desktop connector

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

## Updating the legacy desktop connector

1. Install the dependencies and verified models from the README. The server reads keys from its environment. The private connector token lives at `.data/bridge.token`. Keep it out of source control, logs and browser assets.
2. Deploy `cloudflare/worker.js` as an ES module with the `DEMO` Durable Object binding to class `Demo` and a new SQLite class migration on first install. Use a `LIMIT` rate-limit binding with 40 writes per 60 seconds, namespace ID 2004. Bind `ORIGIN_HASH` to the lowercase SHA-256 digest of the private token, excluding whitespace. The Worker never needs a Geniffy key.
3. The standalone origin and Pages proxy must point at the same Worker hostname. The hosted backend runs from the project folder. After changing Python or its dependencies, restart the task and verify the successful startup proof and WebSocket connection.
4. Build with `npm run build`. Deploy the contents of `dist` to Pages with `cloudflare/pages.js` as the advanced-mode `_worker.js` and a version 1 `_routes.json` including only `/api/*` and `/health`. The public site and GitHub are deployed separately.
5. Test with `.venv\Scripts\python.exe -m pytest -q -s tests/live_site.py`. It creates its own account, uses synthetic plots and erases the space on completion.

## Test data and external services

The demo uses real Geniffy calls. Never enter identifying information or real private boundaries. A saved boundary and farmer-confirmed notes go to Geniffy. The selected location is used for weather, map tiles and soil layers. Market ranking is computed locally. Audio playback uses Edge TTS. If you enable Gemini in Settings, the adviser may receive farm notes, the selected plot context, tool responses and the question. Inferences, weather estimates and generated advice are kept separate from farmer memories.

The public demo accepts small photos under 5.9 MB. The local server accepts up to 32 MB. Market locations are a limited directory. Only the current farmer can see their dated reports. A market listing cannot establish stock, price, demand or whether anyone is buying today.

## Verify automatic plans

Run `python -m pytest -q -s tests/live_plans.py` against the public site. This uses real services, creates a temporary identity with two plots, revises a boundary, checks crop-specific prices and contacts, tests AI permission and asks about one plot while the other is selected. It calls Forget me on exit. Verify the cloud origin with the Windows connector stopped.
