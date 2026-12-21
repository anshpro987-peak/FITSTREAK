# FITSTREAK

**Small movements. Big consistency.**

A local-first movement tracker built with HTML, CSS and vanilla JavaScript. No account or frontend API keys are required.

## AI activity coach

FITSTREAK now uses a server-side, OpenAI-compatible coach integration. The browser sends the current activity context and conversation to `/api/coach`; credentials stay in the server environment and are never added to frontend JavaScript.

The server:

- Validates message and activity context size.
- Calculates all statistics deterministically.
- Provides a fixed set of tools for weekly/monthly summaries, goal progress, consistency, and activity drafts.
- Executes only allow-listed tools and validates every tool request server-side.
- Applies request limits and a 20-second provider timeout.
- Streams the final response through server-sent events.
- Requires the activity form confirmation before an activity can be saved.

Without `FITSTREAK_AI_BASE_URL` and `FITSTREAK_AI_API_KEY`, `/api/health` reports `development-demo`. This mode uses deterministic responses and is explicitly labelled in the UI. It is not a trained model and does not pretend to be AI inference.

To connect a MiniMind model or another OpenAI-compatible service:

~~~powershell
$env:FITSTREAK_AI_BASE_URL="http://127.0.0.1:8998/v1"
$env:FITSTREAK_AI_API_KEY="server-only-secret"
$env:FITSTREAK_PROXY_TOKEN="reverse-proxy-shared-secret"
$env:FITSTREAK_AI_MODEL="minimind"
$env:FITSTREAK_AI_TIMEOUT_MS="20000"
node server.js
~~~

The server reads credentials from environment variables. Provider mode is fail-closed unless `FITSTREAK_PROXY_TOKEN` is configured. A reverse proxy must authenticate the browser user and inject `X-FITSTREAK-PROXY-TOKEN` with the same shared secret. The browser itself does not receive the proxy token. Do not put provider or proxy secrets in `index.html`, `app.js`, `product.js`, `.env.example`, or browser storage.

Try `Log walking 20 minutes today energy 3`. The coach prepares a draft, but nothing is saved until the user reviews and confirms the activity form.

Messages stay in tab session storage when available, with the latest 50 messages retained. **Clear conversation** removes the conversation from that tab. The coach cannot diagnose conditions or claim an activity was saved.

## Planning and data tools

- **Planner** shows upcoming plans and a seven-day calendar. Plans remain separate from recorded activities. A past or current plan can open the activity form for review.
- An optional weekly challenge compares recorded active days with a chosen target. Monthly insights show recorded minutes by type, recent consecutive recorded days and milestones.
- **Settings & data** offers an in-app planning reminder, CSV activity export and a JSON backup of activities, goal and planning preferences. Reminders appear while the app is open. Browser push notifications are not provided.
- Restore previews the backup before importing. Existing activity and plan IDs are skipped, and goal and preference changes require separate actions. Imports retain existing records. The JSON export excludes chat and the change journal, including unresolved proposals. Resolve proposals before relying on a backup as a complete activity snapshot.
- Planner preference saves require Web Locks. Use localhost or HTTPS in a supporting browser. Storage quota failures are reported without replacing the activity log.

## Two-minute demo

1. Start the local server below and select **Load fictional sample data** on an empty workspace.
2. Show weekly progress, monthly insights and a filtered activity history.
3. Open **Activity coach**, ask for a weekly summary, then enter the example log above. Review the form and cancel or save deliberately.
4. Open **Planner**, add a future session and choose a comfortable weekly challenge.
5. Open **Settings & data** to show export and restore preview. Use a separate browser profile for an independent demo.

## Run locally

From this folder, start the secure FITSTREAK server:

~~~powershell
node server.js
~~~

Open [http://localhost:8000](http://localhost:8000). Stop the server with Ctrl+C.

The Python server remains suitable for static-only testing, but it cannot run `/api/coach`. Use `node server.js` for the AI integration.

## Using the app

- Select **Add activity** to record a local calendar date, type, duration and energy rating.
- Use the edit and delete controls on any entry. Deletion requires confirmation.
- Open **Activity history** to search and filter by type or inclusive date range. **Clear filters** resets all filters.
- Open **Weekly goal** to set your own target in minutes.
- The dashboard shows the rolling seven calendar days ending today. Each day counts once toward active days. The activity mix is based on minutes.
- A quiet-period notice appears when the last three calendar days have no entries and an earlier recorded day exists. Remaining goal minutes are calculated from the same seven-day window. Future entries are rejected.
- For a demonstration, select **Load fictional sample data** on the empty dashboard. Sample entries are saved like ordinary entries and can be edited or deleted individually.
- For a demo, open Activity history, combine a type and date filter, then return to Dashboard to show the rolling totals. Use a separate browser profile for a fresh demo workspace.

The activity form validates the date, type, whole-minute duration and energy rating. Repeated submissions of the same open form use the same activity ID. Separate forms can record identical details for genuinely separate sessions.

## Application structure

The static page loads `store.js` before `app.js`. The store reconstructs the workspace from the original baseline and ordered change records. The interface renders a maximum of 50 history entries per page. Dashboard totals use the full workspace.

`server.js` serves the static app and `/api/coach`. `product.js` handles the conversational interface, loading/error states, conversation history, and explicit activity confirmation.

`backend-api.js` provides the Supabase Auth and REST adapter. `supabase/migrations/20261219000000_fitstreak_backend.sql` defines profiles, activities, goals, preferences, conversations, membership and messages with RLS.

No live Supabase credentials were supplied, so cloud persistence and RLS were not verified. See [BACKEND_API_CONTRACT.md](BACKEND_API_CONTRACT.md) for exact API contracts and [SUPABASE_SETUP.md](SUPABASE_SETUP.md) for setup and blockers.

## Storage and privacy

Entries and the goal are stored in this browser's LocalStorage. The original `fitstreak.workspace.v1` workspace remains the baseline. Subsequent changes use separate keys beginning with `fitstreak.workspace.v1.change.`. They persist across refreshes and browser restarts on the same origin. Clearing browser site data removes the log. Different browsers, devices and origins have separate logs.

Tabs use Web Locks when available. Without locks, each change still has its own key. Changes to different entries are combined. Concurrent changes to the same entry or goal retain the competing proposal for review in the interface. Choose **Keep current** or **Apply proposal** after reviewing the notice. Storage events refresh other tabs. Keep older versions of the app closed while using this version because older versions can still overwrite the baseline.

If storage is unavailable or malformed, the app leaves existing storage untouched and refuses further writes until it can read the workspace. A failed save leaves the form open where possible. Preserve a copy of the browser's stored values before attempting manual recovery. A failed confirmation after a write may mean the change was saved, so refresh before retrying.

Dates are stored as local calendar strings and compared without UTC conversion. The dashboard refreshes its date calculations when the local day changes. Change records accumulate over time and can reach the browser's storage quota. This version does not compact them automatically.

Compaction is deliberately deferred. Removing records while another tab is reading or writing could lose changes or unresolved proposals. The current implementation retains the journal, including competing proposals, and reports failed writes. No automatic cleanup or reset is performed.

## GitHub Pages

Do not publish FITSTREAK at a shared `*.github.io` project URL. LocalStorage is origin-wide, so another project on the same `owner.github.io` origin could read or replace this app's workspace.

1. Create a GitHub repository and add `index.html`, `styles.css`, `store.js`, `app.js` and `README.md` to its root. The test files can be included.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**. Choose the desired branch and **/ (root)**, then save.
4. Configure a dedicated custom domain for the Pages site and update DNS. GitHub Pages will create or update the repository's `CNAME` file.
5. Open the custom-domain URL. The app intentionally refuses to run on `*.github.io` shared origins.

GitHub Pages cannot configure arbitrary response headers. A header-capable host, CDN or reverse proxy must add `Content-Security-Policy: frame-ancestors 'none'` and `X-Frame-Options: DENY` for production. The CSP meta policy in `index.html` provides defense-in-depth but cannot enforce `frame-ancestors`.

No deployment has been performed by this project, so the actual custom domain and production response headers remain unverified.

## Tests

With Node.js installed, run:

~~~powershell
npm test
~~~

The dependency-free test suite checks CSP metadata, shared-origin and frame guards, calendar calculations, workflows, pagination, storage failures and malformed data using a simulated DOM and LocalStorage. The concurrency test uses two independent store instances, a lock queue and forced write interleavings. The benchmark measures history rendering for 20,000 entries using a DOM test double. Security tests cover request validation, host/origin controls, integration authorization and least-privilege migrations. These tests do not replace testing in real browser tabs.

## Files

- `index.html` contains the interface and inline SVG icons.
- `styles.css` contains responsive styles and design tokens.
- `app.js` contains the application, rendering and storage logic.
- `store.js` contains the change journal and reconciliation logic.
- `product.js` contains the AI coach interface, planner, insights and data tools.
- `server.js` contains static hosting, request validation, rate limits, deterministic demo mode and OpenAI-compatible provider proxying.
- `server-tests.cjs` checks the server, demo mode, provider proxy and security headers.
- `mcp-tests.cjs` checks MCP handshake, tool discovery, permissions and disconnect with a synthetic server.
- `backend-tests.cjs` checks the Supabase Auth/REST contract with a synthetic server.
- `product-tests.cjs` checks local product workflows with a simulated DOM.
- `tests.cjs` contains the dependency-free workflow tests.
- `concurrency.cjs` and `benchmark.cjs` contain concurrency and rendering checks.
- `minimind-training/` contains the separate official MiniMind clone, synthetic dataset, LoRA training wrapper and evaluation suite.
- `mcp-adapter.js` and `mcp-contracts.js` contain the modular MCP client and allow-listed tool contracts.
- `ARCHITECTURE.md` documents runtime, data flow, tool boundaries and required configuration.
- `BACKEND_API_CONTRACT.md` documents implemented authentication, profile, activity and messaging contracts.
- `SUPABASE_SETUP.md` documents migration, credentials, RLS verification and Vercel/Turnstile setup.
- `MCP_INTEGRATIONS.md` documents the MCP adapter, consent model, and planned Health Connect/calendar pathways.

## Attribution and license

FITSTREAK is maintained by [anshpro987-peak](https://github.com/anshpro987-peak). Development assistance has included GitHub Copilot; project maintainers retain review and release responsibility. The project is licensed under the MIT License in [LICENSE](LICENSE).
# Frontend presentation sources

For the local MiniMind inference integration and checkpoint setup, see [MINIMIND_INFERENCE.md](MINIMIND_INFERENCE.md).

The browser app includes a local workspace setup guide. It requires no account and can be reopened from the top bar. The guide saves the weekly goal through the existing workspace workflow.

To edit presentation styles, change `styles-base.css`, `experience.css` or `terminal-theme.css`. Workspace guide, mobile navigation, theme preferences and presentation behavior live in `onboarding.js`, `mobile-navigation.js`, `theme-preference.js`, `ui-motion.js` and `experience.js`. The main product UI source is `product-core.js`.

The terminal-inspired palette is in `terminal-theme.css`. The local avatar picker and month planner are in `local-profile.js` and `month-calendar.js`. The profile is a browser-local nickname and avatar. FITSTREAK has no account sign-in or OTP service.

Interaction sounds are off by default. Enable them in Settings & data for the current page session.

Run `npm run build:ui` after changing these sources. This generates `styles.css` and `product.js`, which are the files loaded by the app. The generated files are included for static hosting and local use without a build step.

Run `node --test onboarding-tests.cjs` to check the guide.

## Connected apps and reminders

Settings & data lists native health platforms and their current availability.
This web build does not sync with Health Connect, Apple Health, Google Fit or
wearables. Health Connect requires an Android SDK integration, and Apple Health
requires an iOS HealthKit integration. Google recommends Health Connect or the
Google Health API for new integrations as Google Fit APIs are deprecated in 2026.

Smart notifications are off by default. Enable the desired reminders and summary
frequency in Settings & data. They run while a visible FITSTREAK tab is open.
Browser notifications require browser permission and support; in-app notices
remain available. There is no background scheduler or smartwatch delivery.
MiniMind remains the default coach. Gemini is unavailable in this build.

Run `npm run test:notifications` for reminder calculation tests.

