<img src="docs/readme-banner.jpg" alt="Buildathon 2026 by Studio1" width="100%">

# Foshole Sathi · ফসলে সাথী

An English and Bengali voice diary that remembers what a farmer did on each plot and asks the right question on the next visit.

**Studio1 Buildathon 2026 · PS-04 · Agriculture · Team Android (solo)**

## Demo

[Watch or download the 3-minute video](https://raw.githubusercontent.com/Kpaul-create/foshole-sathi/main/docs/demo.mp4) · [Slides](docs/slides.pdf) · [MCP transcript](docs/mcp-proof.png) · [Problem statement](https://www.buildathon.studio1hq.com/problem-statements) · [Run locally](#run-it-locally)

![Set up your field in English](docs/start.png)

## The problem

A bulletin cannot tell whether a farmer already sprayed the north plot, or whether that plot was damaged by a storm. Asking the farmer to repeat their history at every visit makes it harder to check whether the last action helped.

## What we built

Select **English** or **বাংলা** in the header. The choice changes the interface, recorded prompts and microphone language together. The browser remembers the choice and keeps unfinished field details when you switch. Pick the crop by its picture, then speak or tap a report. Each response ends with one dated action. A reported cyclone warning pauses field visits until the user confirms an official all-clear. The separate **Village alerts** exercise uses fictional plot totals and mandi prices. Change the village, crop or target to see the alert change. It never reads private diaries.

This is a test-data prototype. A farm officer must decide whether a spray is needed. The app cannot diagnose disease, prescribe a product or verify a warning. Timing follows a demo scenario. For actual emergencies follow [official NDMA guidance](https://sachet.ndma.gov.in/DosDont).

## How Geniffy is used

| Step | What happens | Code |
| --- | --- | --- |
| Save | After consent the server creates a private space. A tap or confirmed speech choice becomes a dated user report. Only a farmer-confirmed application starts the spray timer. | [Memory adapter](src/memory/index.js) |
| Return | Close the tab and open the same URL in the same browser. The opaque HttpOnly cookie resolves to the same server-assigned farmer ID. | [Session handler](src/server/index.js) |
| Retrieve | Each visit starts with `briefing({cue})`. The server reads exact event dates via `files.get()` in the same space. The memory view also calls `context()`. | [Recall](src/memory/index.js) |
| Continue | On day ten the diary asks how the spots changed. The reported outcome determines the next action. | [Decision rules](src/server/advice.js) |

The only Geniffy client lives in **src/memory**. Live diaries use Geniffy for both learned notes and the structured record. The server stores a session mapping locally. Generated summaries are read-only and never control field actions. Plot changes use `memories.correct()` on a learned profile fact. The earlier log stays accessible, and switching back to the same plot, crop, season and sowing date restores it. **Memory → Forget me** calls `forgetSpace()` and removes the local mapping. Use it before clearing browser data. A downloaded calendar file remains under your control.

Codex connected to Geniffy over MCP during development. An isolated project space held a technical note about follow-up dates. A second connection retrieved it. Both temporary scoped keys were revoked. See the [connection transcript](docs/mcp-proof.txt). The marketplace alone does not establish a connection.

![Bengali follow-up after a spray on the north paddy plot](docs/return.png)

## Impact

In the recorded case, two visits require **zero field details retyped** on return. Fewer spots schedule a check in two days. A spreading or unchanged problem prompts contact with an officer today. This measures the demo workflow only. No farmer trial, yield gain or cost saving is claimed.

## How it works

![System architecture](docs/architecture.png)

| Layer | Choice |
| --- | --- |
| Frontend | HTML, CSS, JavaScript, original SVG illustrations and English and Bengali audio clips loaded on demand |
| Backend | Node.js HTTP server on loopback, one process, no build step |
| AI and advice | Geniffy learns and retrieves notes. Explicit rules select fixed demo phrases without a separate LLM key. |
| Memory | Geniffy JavaScript SDK, one space per browser profile, synthetic events only |

## Project structure

```text
.env.example        Blank configuration
.gitignore          Excludes .env, sessions and dependencies
docs/               Slides, diagram, video and MCP proof
src/memory/         Four-function Geniffy adapter
src/app/            Bengali and English UI, audio and illustrations
src/server/         API, private sessions and dated decision rules
tests/              Local and live SDK checks
```

## Run it locally

Use Node.js 22.14+ and npm. Tested with Node 24.

```sh
git clone https://github.com/Kpaul-create/foshole-sathi.git
cd foshole-sathi
npm ci
```

Copy `.env.example` to `.env` only on a fresh checkout. Put a [Geniffy API key](https://geniffy.com/app/keys) in `GENIFFY_API_KEY`. Leave `PORT` blank for 3030. Never commit the key.

```sh
npm run dev
```

Open [127.0.0.1:3030](http://127.0.0.1:3030) and check the consent line says **Geniffy**. With no key the server labels a separate file-backed **Local rehearsal**. Use Geniffy for judging. Service failures never silently switch modes. Restart the server after changing the key.

### Reproduce the demo

1. English opens by default. Keep North field, paddy and the sample date. Consent and open the diary.
2. Tap **Leaf spots**. In this scenario an officer approves a spray and the farmer applies it. Tap **I used the approved spray** and confirm. Save the optional calendar file.
3. Close the tab. Reopen the same address. Tap **Demo · Return on…** to advance the demonstration clock ten days and reload the page.
4. Switch to **বাংলা** and press **শুনুন** (Listen). The question means “Did the spots get better?” Switch back to **English**, open **Memory** and expand the original notes. Geniffy may take a minute to learn new facts.
5. Report **Fewer spots**, then try **Storm damage** and **Cyclone warning**. Confirm the simulated all-clear. Edit the plot, review the archive and finish with **Forget me**.

Speech input needs a compatible browser, permission and possibly a network connection. Try “leaf spots” in English or “patay daag” in Bengali. The app matches short phrases to the choices on screen. Confirm the suggested report or tap a picture if the phrase is unclear. The browser may process audio externally. Only confirmed selections reach our server. Recorded prompts and tap controls work without a speech engine. The video uses synthetic narration and the same Bengali follow-up audio as the app.

Live memory requires connectivity. The app assumes one test farmer per browser profile. Use a separate browser profile for a second farmer. Production would require authenticated accounts, shared-device sign-out and field validation.

### Tests

```sh
npm test
npm run test:live
```

The local suite checks speech matching and all 13 prompts in both languages along with isolation, consent, date rollover, warning priority, stale requests, correction and deletion. The live test uses the configured account, waits for Geniffy learning, checks retrieval and correction, then erases its random test space in a finally block. It uses account quota.

## Team

[Kanish Paul](https://github.com/Kpaul-create) · Team Android · Solo developer

## Submission checklist

- [x] Public source and server-only configuration example
- [x] Save, return, retrieve and continue demonstrated with Geniffy
- [x] Three-minute video, architecture, template PDF and MCP evidence
- [ ] [Developer feedback form](https://forms.gle/mLqomeCAViCzQPEN7) and event submission by the participant

Built for [Studio1 Buildathon](https://www.buildathon.studio1hq.com) with [Geniffy](https://docs.geniffy.com/getting-started).
