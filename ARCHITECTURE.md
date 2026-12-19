# FITSTREAK AI Architecture

## Runtime

FITSTREAK is a static browser application with a small Node server:

- `index.html`, `styles.css`, `app.js`, `store.js`, `product.js`: browser UI and local storage.
- `server.js`: static hosting, `/api/health`, `/api/coach`, validation, rate limits and provider proxy.
- `mcp-adapter.js`: modular MCP stdio client, tool adapter and integration manager.
- `mcp-contracts.js`: allow-listed MCP tool schemas and permission mapping.
- Browser LocalStorage: activity, goal and change journal.
- SessionStorage: latest 50 chat messages.

No credentials are stored in frontend JavaScript or browser storage.

## Data flow

1. The browser creates a snapshot of the current activity state.
2. The browser sends the snapshot and latest conversation to `POST /api/coach`.
3. The server validates messages, dates, types, durations, energy and context size.
4. The server calculates deterministic statistics or executes an allow-listed tool.
5. If a provider is configured, the server calls its OpenAI-compatible `/chat/completions` endpoint.
6. The server validates provider tool calls and executes only the fixed FITSTREAK tools.
7. The server streams the final response to the browser using server-sent events.
8. A proposed activity is displayed as a draft. The browser activity form requires explicit confirmation before a write.
9. If MCP permissions are granted and a server is configured, the server may execute allow-listed MCP tools. Health Connect and calendar adapters remain planned.

## Tool boundary

The model never writes LocalStorage, executes arbitrary code, or receives credentials.

Allow-listed tools:

- `get_weekly_summary`
- `get_monthly_summary`
- `get_goal_status`
- `get_consistency`
- `propose_activity_log`
- MCP tools are added only after explicit permission and server discovery.

All tool arguments are schema-validated. `propose_activity_log` never saves data.

## Modes

### Development demo

When `FITSTREAK_AI_BASE_URL` or `FITSTREAK_AI_API_KEY` is absent, the server returns deterministic responses and labels them `development-demo`.

This is not a trained model and is not represented as live AI inference.

### Provider mode

When `FITSTREAK_AI_BASE_URL`, `FITSTREAK_AI_API_KEY`, and `FITSTREAK_PROXY_TOKEN` are present, the server sends requests to the configured OpenAI-compatible API.

The browser does not receive `FITSTREAK_PROXY_TOKEN`. A trusted reverse proxy must authenticate the browser user and inject `X-FITSTREAK-PROXY-TOKEN`. Provider mode fails closed when the proxy token is absent.

The server keeps:

- `FITSTREAK_AI_API_KEY`
- `FITSTREAK_PROXY_TOKEN`
- provider URL
- model name
- timeout

out of the browser.

## Security

- 100 KB request limit.
- 20-message and 5,000-entry context limits.
- 30 requests/minute per address by default.
- Same-Origin enforcement and application/json Content-Type checks.
- Reverse-proxy shared-secret authentication for provider mode.
- 20-second provider timeout.
- Fixed allow-listed tools.
- Server-side input validation.
- CSP, frame denial, `X-Content-Type-Options`, referrer policy and permissions policy.
- No frontend credentials.
- No arbitrary URL fetching.

Production response headers must be configured by the host, CDN or reverse proxy.

## MiniMind training workspace

`minimind-training/` is separate from the runtime:

- `minimind/`: official MiniMind clone.
- `dataset/`: synthetic fitness-coaching SFT data.
- `scripts/`: dataset builder, LoRA wrapper and evaluation suite.
- `evaluation/`: scenarios and generated results.

No real user activity records are used.

## MCP integration status

- MCP stdio adapter: tested with a synthetic server.
- Health Connect Android: planned, not implemented.
- Calendar: planned, not implemented.
- Google Fit: not implemented.
- Manual FITSTREAK tracking: available without integrations.

## Required configuration

The following environment variables are required for provider mode:

- `FITSTREAK_AI_BASE_URL`
- `FITSTREAK_AI_API_KEY`
- `FITSTREAK_PROXY_TOKEN`
- `FITSTREAK_AI_MODEL`
- `FITSTREAK_AI_TIMEOUT_MS`

The following remain deployment-dependent:

- Production host/CDN response headers.
- Dedicated custom domain.
- Actual MiniMind checkpoint and GPU training.
- Actual provider endpoint availability.
