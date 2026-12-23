# ফসল সাথী · Foshole Sathi

[Open the working demo](https://fsathi.pages.dev) · [Deployment and recovery](docs/DEPLOY.md) · [Public integration test](tests/live_site.py)

Studio1 Buildathon 2026 · PS-04 · Team Android (solo) · [@kpaul-create](https://github.com/Kpaul-create)

![Foshole Sathi dashboard](docs/dashboard.png)

## Working with more than one plot

Choose a plot in Fields, select a saved polygon on Map, or use a tool’s plot picker. The server remembers the selection across pages and reloads. Draw and save the boundary to see its approximate area. Settings shows the sum of mapped areas separately from the farmer’s own measurement. Overlapping plots count towards both areas.

While drawing, Map previews the approximate area in hectares, square metres and acres. Drag a corner or use Undo to adjust it. Save checks the outline again. If another tab has saved a newer boundary, the editor leaves your draft visible and blocks the overwrite. Cancel to see the saved version.

A due check-in temporarily focuses the dashboard, adviser and tools on the plot where the action was recorded. Ask about a different plot by name for a one-off lookup. For example, “North Pond” still works if there is another plot called “Pond”. Ask about one plot at a time.

Map shows boundaries and a short next step. Plot plan summarizes conditions and links to the detailed tools. Soil keeps the SoilGrids estimate separate from personal readings. Tasks and Reports follow the selected plot. Stores holds shared farm supplies. The adviser uses the selected plot by default. Asking about another named plot leaves the current selection unchanged.

Set `CHECK_SYNC=1` for the two-plot browser test and `CHECK_LEAF=1` to load the on-device model. Run `npm run test:browser` with Chromium installed. These checks use disposable records and real services.

## Shared phones and recovery

In Settings choose **Create recovery code**. Keep the code privately before signing out. Anyone holding it can access this farm. A replacement invalidates the previous code. To return, choose **Use a recovery code** on the welcome screen. Successful recovery signs out other sessions. Forgetting a farm removes its code too. There is no SMS provider or staff recovery. The browser refreshes other open tabs when sign-in changes. Each tab also sends a session marker so an old form cannot silently write into another farm. The server still authenticates every private request with the session cookie.

## Checks

Run `npm test` for the drawing and Python tests, `npm run test:live` for real Geniffy diary and recovery checks, and `npm run test:site` for the deployed API. Run `npm run test:browser` with Chromium installed and CHROMIUM_PATH set if needed. Set `LIVE_SOIL=1` to include an external SoilGrids check. The live tests create and erase temporary farms. [The consistency test](tests/live_consistency.py) checks stale edits, shared phones, named questions and a Day 10 reminder after switching plots. See [Cloudflare deployment and migration](docs/DEPLOY.md) for rollout constraints and the cloud speech and image-processing differences.

## Automatic plot plans

Save a boundary in Map to open [Plot plan](https://fsathi.pages.dev/?view=plan). Switch plots to see each field's area, weather, soil estimate, tractor fuel, market reports and contacts. For automatic Gemini advice, enable **Automatic AI recommendations** in Settings and save. The adviser recalls the selected plot through Geniffy. Generated questions and advice stay out of farmer memory.

[West Bengal prices](src/server/mandi.py) use dated AGMARKNET reports via [Voice of Village](https://www.voiceofvillage.com/mandi/west-bengal). Check the selected commodity, unit, market and date before comparing. Common names such as dhan and alu select a commodity without changing the farmer's words. Prices are cached for 45 minutes. Reports older than 14 days are excluded. Distance uses district reference points. A listed price does not confirm a buyer, stock or an order.

Public leads include [Santi Rice Group](https://www.santiricegroup.com/contact), [Root Valley Farms](https://www.rootvalleyfarms.in/) and [A Ansari Traders](https://aansaritraders.co.in/). Call before travelling to confirm crop, quantity, grade, price and collection.

Ploughing and optional mechanical seeding estimates use 21 and 4 litres per hectare respectively from [historical UK benchmarks in Teagasc Table 1](https://teagasc.ie/wp-content/uploads/media/website/publications/2008/National-Tillage-Conference-2008.pdf#page=34). Replace them with local measurements in Fuel.

## Try the save and return demo

Use invented details only. Choose বাংলা or English. Tap Listen, then say yes with the microphone or type it. Short Bengali recordings can be hard to recognize. If speech fails, tap the checkmark to agree explicitly or try again. Add a plot such as “the field by the pond”, with “dhan” and “aman”. You can add up to eight separate plots in Fields.

1. In Map, choose a plot. Enter a test location such as `22.43, 88.51`, press Go to point, then draw three or more corners. Drag corners to adjust and save. Switch plots or reload to see the saved outline.
2. In Dashboard report “white spots on leaves”. Confirm only what was done. Advance the demo clock ten days. Reopen the page and answer the plot-specific question with your voice or a thumb. The advisory step asks for professional confirmation before treatment.
3. Use Weather, Growing guide, Fuel or Markets for the selected plot. Compare two vehicle measurements for the same field task. Check the consent box to save a measurement. In Advisory try “How much fuel will I need?” or “Which markets are nearby?”.
4. Use Settings → Privacy to review or erase saved data. The waveform opens the Geniffy activity log.

The [memory module](src/memory/memory.py) calls Geniffy with a server-issued space. [Diary](src/server/diary.py) preserves original words and dated outcomes. [Plot tools](src/server/plot_tools.py) combine measurements and location context for the [adviser](src/server/agent.py). Only the farmer's submissions go into memory. The generated answers and estimates do not.

[Earlier prototype slides](https://github.com/Kpaul-create/foshole-sathi/blob/0faca6a/docs/slides.pdf) · [Earlier demo video](https://github.com/Kpaul-create/foshole-sathi/blob/0faca6a/docs/demo.mp4) · [Earlier architecture](https://github.com/Kpaul-create/foshole-sathi/blob/0faca6a/docs/architecture.png). See [deployment notes](docs/DEPLOY.md) for the current architecture.

## Plot tools

- [Map](src/app/pages/MapPage.jsx) and [weather](src/server/weather.py) use the saved boundary for each field. Temperature, humidity and surface soil moisture are weather model estimates. A missing boundary prompts you to draw one.
- [Growing guide](src/server/growing.py) uses the mapped centre to sample [ISRIC SoilGrids](https://isric.org/explore/soilgrids/) predictions for the top 5 cm at 250 m resolution. The texture triangle organizes sand, silt and clay estimates. Check the farmer's own observations or a soil test first. Examples link to the National Horticulture Board's guidance for guava and tomato nurseries.
- [Fuel](src/server/fuel.py) multiplies measured litres per hectare by area and passes. The price is optional. A comparison holds the field job, area, pass count and price constant.
- [Markets](src/server/markets.py) ranks a limited directory of 36 West Bengal locations by straight-line distance. The directory uses [OpenStreetMap contributors' data under ODbL](https://www.openstreetmap.org/copyright). Individual locations link to their source. Stock and demand are private, dated, farmer-confirmed observations. There is no live mandi stock feed.
- [Advisory](src/app/pages/AdvisorPage.jsx) answers direct measurement lookups from the selected plot, including when Gemini is off. Gemini receives context only after a separate opt-in. On the local Telegram integration, use `/fuel`, `/markets`, `/demand`, `/soil`, `/grow` and `/weather`.

![Growing guide with separate reported and mapped soil](docs/growing.png)

Voice-first, Bengali farm diary for the Studio1 Buildathon 2026 PS-04 climate-resilient farm advisory. Each test farmer has a private Geniffy space. The app preserves a farmer's own words for plots, crops, seasons, and symptoms; aliases only help classify what was said.

## What works

- Spoken Bengali consent before a test account is created; no real phone number is collected.
- Local Whisper transcription; audio is converted to 16 kHz PCM in the browser and sent only to this server.
- One local Geniffy client and one `user_<server-issued-phone-digest>` space per account. Only `src/memory/memory.py` calls Geniffy.
- `briefing(cue=...)` before each diary action and before local classification; briefings are notes inside the local model's `<memory>` system-prompt tags.
- Dated, farmer-worded notes in Geniffy, a verbatim file journal, plot/crop corrections, a live request-ID log, `context()` recall, and forget-space.
- A voice-first farm journal and inventory log. Exact stock statements (for example, farmer-described seed, compost, tools or spray) are recalled before the next reply; safe, limited storage/use reminders do not invent quantities or prescribe chemicals.
- A Day 0 report → confirmed action → fast-forward to Day 10 → voice/thumbs follow-up; cyclone warning and per-plot damage recording.
- Bengali and English navigation, speech transcription, and speech playback; the original-word farm journal remains available in either interface language.
- Farm-size profile and inventory statements are written to the farmer's Geniffy space and linked to their structured local records; corrections replace the prior learned fact. Typed or spoken questions use the latest Geniffy briefing with current plots, journal, inventory, and photo labels.
- A seasonal photo storage API and a CPU MobileNet image sorter. The sorter only labels broad image categories.
- An interactive field map (Leaflet + OpenStreetMap) where each plot's boundary can be tapped out; the server computes the polygon area in hectares and stores it per plot.
- A per-plot soil card (farmer-reported type, colour, texture, pH, drainage, organic matter, moisture) that only turns those observations into grounded, non-prescriptive notes — there is no soil-from-photo model.
- Leaf screening with a pinned CPU MobileNetV2 PlantVillage classifier (38 named plant/disease classes). It reports the top three labels with confidence, flags when the plant family does not match the plot crop, and always routes to a local extension worker instead of prescribing a spray.
- The Foshole Sathi Agent, a grounded advisory agent: Gemini plans over read-only tools (memory, plots, soil, scans, inventory, tasks) and can save one next step as a task. Agronomic claims are checked against KissanAI's climate-smart agriculture QA reference notes (`scripts/kb.py` builds the local knowledge base). Without a Gemini key it degrades to a clearly labelled retrieval-only answer. It never diagnoses from a photo alone and never invents doses, prices or quantities.
- JPG, PNG, WebP, AVIF, and HEIC/HEIF uploads are decoded on the server and resized before storage. Use files under 5.9 MB for the public demo or up to 32 MB on localhost.
- Optional Gemini suggestions, only after the farmer opts in. Gemini receives text context, never photo bytes; its answer is kept separate from farmer memory.
- A SQLite structured store with a D1-compatible schema migration, keeping the local demo runnable without a cloud account.
- The live Geniffy log uses a lightweight, pointer-only React Bits Spotlight Card adaptation; it stays static on touch and for reduced-motion preferences.
- An optional Telegram bot with voice-note transcription, Bengali audio replies, farm/inventory actions, and a one-time pairing code tied to the signed-in test farmer.

This is a test-data demo, not an agronomist or an operational weather warning service. It does not prescribe pesticides. For suspected disease or a worsening crop, it directs the farmer to a local agricultural extension worker.

## Windows setup

Prerequisites: Node.js 22.14+, Python 3.12 x64, and a Geniffy API key. A Gemini key is optional and is needed only for the Ask page. Both keys stay in server environment variables only.

```powershell
npm install
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path -LiteralPath .env)) { Copy-Item -LiteralPath .env.example -Destination .env }
```

Put your Geniffy key in `.env` as `GENIFFY_API_KEY=...`; do not commit `.env`. To enable Gemini suggestions, set `GEMINI_API_KEY=...` and optionally `GEMINI_MODEL=gemini-2.5-flash`. Farmers must separately enable Gemini in Settings. Download and verify the pinned speech and image models once:

```powershell
npm run models
```

Start the app:

```powershell
npm run dev
```

Open http://127.0.0.1:8000. Startup writes a unique temporary note to Geniffy, waits for it to be learned, checks `briefing()` retrieves it, then erases the temporary space. Missing Geniffy keys or any failed check stop server startup. Without a Gemini key, the farm journal, inventory, local photo sorting, and Geniffy memory still work; the Ask page reports that Gemini is not configured.

If port 8000 is already in use, start on another local port:

```powershell
$env:PORT = "8001"
npm run dev
```

## Optional Telegram bot

Create a bot with BotFather and set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` in `.env`. The local app automatically long-polls Telegram when no webhook is configured, so localhost works without a public URL. For a public HTTPS deployment, set `TELEGRAM_WEBHOOK_SECRET` and configure the webhook instead; the app detects it and disables polling. Keep all values server-side. Then use the Telegram icon in the app to create a ten-minute pairing code. The farmer sends that code to the bot; future text and voice messages use the same local login and Geniffy space as the web app. Telegram sender IDs are hashed for the account-to-bot link and never select a Geniffy space directly.

The bot works like the agent: free text and voice notes are recorded as field activities, questions reach the advisory agent, `/ask` forces an agent question, and `🌤 আজকের খবর` (or `/recap`) sends a daily recap with live Open-Meteo weather, the next step and an open task. Replies are text plus Bengali/English voice.

```powershell
.\.venv\Scripts\python.exe scripts\set-telegram-webhook.py https://your-host.example/api/telegram/webhook
```

Install `ffmpeg` on the server for Telegram voice-note transcription. Text messages work without ffmpeg. The bot uses Telegram's real Bot API and Edge TTS; no Telegram or Geniffy responses are mocked.

## Tests

```powershell
npm test
npm run test:live
```

`test:live` uses the real Geniffy service and the configured key; it creates throwaway test spaces and deletes them at the end. It proves private-space isolation, exact farmer words across a recovered session, Day 10 recall, correction, and cyclone damage capture. It is never a mock/offline Geniffy test.

## Stack and data boundaries

- FastAPI backend in `server.py`; React/Vite farmer dashboard in `src/app/` (Leaflet map, soil, leaf scans, the advisory agent, tasks), plus the paired Telegram route.
- Local models in `.models/` (installed by `npm run models` with pinned SHA-256): Whisper speech, Qwen classification, MobileNet ImageNet sorting and the MobileNetV2 PlantVillage leaf screener. The KissanAI reference notes are stored in `src/server/data/agronomy_kb.json`, rebuilt with `scripts/kb.py`.
- The advisory agent receives the farmer's plots, briefing, recent diary notes and the matched reference notes as untrusted data. Image bytes are never sent to Gemini, and the local leaf classifier never authorises a treatment.
- All Geniffy calls live in `src/memory/memory.py`. `GENIFFY_API_KEY` is read by the server-side Geniffy client from the environment, never exposed to Vite.
- Local sign-in uses a random, non-dialable test identity; the browser never chooses or submits a farmer ID.
- Local SQLite stores session/account state, structured acreage, inventory, photo metadata, and the Geniffy source IDs that allow later profile/inventory edits to correct prior facts. Verbatim farmer statements live in that farmer's Geniffy space; Gemini replies are not written as memory.
- Photo files and local inference models stay on the server. Gemini receives no image data, and the ImageNet classifier is an organizer, not a crop-health diagnostic.
- The hosted UI runs on Cloudflare Pages. A Python Worker handles requests with private SQLite storage in a Durable Object. The site can operate while the desktop is off. Create a private recovery code in Settings before signing out on a shared device. See [deployment notes](docs/DEPLOY.md).
- The portrait and panorama artwork are optimized public assets; local inference models, `.env`, and account data are git-ignored.
- The main mic is high-contrast and accessible; field details can be spoken, controls provide audio labels, and reduced-motion is respected.
- The Spotlight Card treatment is based on [React Bits](https://reactbits.dev/components/spotlight-card) and is limited to the technical demo log.
