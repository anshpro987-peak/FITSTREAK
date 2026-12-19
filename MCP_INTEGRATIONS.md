# FITSTREAK MCP Integration Architecture

## Status

| Integration | Status | Current behavior |
|---|---|---|
| MCP stdio adapter | Working adapter architecture | Tested with a synthetic MCP server |
| Health Connect Android | Planned | No Android app or Health Connect SDK integration exists |
| Google Fit | Not implemented | No Google Fit claims or credentials |
| Calendar | Planned | No calendar provider or OAuth flow exists |
| Manual FITSTREAK tracking | Working | Fully available without MCP |

The MCP adapter is working infrastructure, not a claim that an external health or calendar service is connected.

## Architecture

The server owns MCP process execution and credentials:

```text
Browser
  -> /api/integrations/* consent/status/revoke/disconnect
  -> /api/coach
Server
  -> IntegrationManager
     -> McpToolAdapter
        -> McpStdioClient
           -> configured MCP process
```

The browser never receives MCP command strings, environment variables, credentials or tokens.

## MCP client

`mcp-adapter.js` provides:

- JSON-RPC 2.0 initialization.
- `tools/list` discovery.
- `tools/call` execution.
- Process timeout and response-size limits.
- Allow-listed tool mapping.
- Input and output JSON-schema validation.
- Granular permission checks.
- Explicit disconnect and permission revoke.

The adapter uses newline-delimited JSON over a child-process stdin/stdout transport.

## Tool contracts

The following external tool names are expected from a configured MCP server:

| FITSTREAK tool | External MCP tool | Permission |
|---|---|---|
| `mcp_health_activity_summary` | `health.read_activity_summary` | `health.activity_summary` |
| `mcp_health_steps` | `health.read_steps` | `health.steps` |
| `mcp_health_exercise_sessions` | `health.read_exercise_sessions` | `health.exercise_sessions` |
| `mcp_calendar_schedule` | `calendar.read_schedule` | `calendar.schedule` |

The server only exposes a tool to the model after:

1. An MCP server is configured.
2. The user grants the matching permission.
3. The MCP server exposes the external tool.

The model cannot invoke an ungranted tool.

## Consent and revocation

Server endpoints:

- `GET /api/integrations/status`
- `POST /api/integrations/consent`
- `POST /api/integrations/revoke`
- `POST /api/integrations/connect`
- `POST /api/integrations/disconnect`

The settings UI offers granular permission controls. `Disconnect MCP` clears all permissions and closes the MCP process.

The current consent state is process-local. A server restart clears it. A production deployment should persist consent in a user-authenticated server store.

## Health Connect pathway

Health Connect is planned, not implemented.

A future Android bridge would need to:

1. Use Android Health Connect permission APIs.
2. Request only the needed read permissions.
3. Run a local MCP server or bridge process.
4. Expose the four read-only tool contracts above.
5. Return only validated summaries, step totals and exercise metadata.
6. Never return fabricated data when permission or data is unavailable.
7. Support disconnect and per-permission revoke.

No Android code or Health Connect SDK dependency is included.

## Calendar pathway

Calendar integration is planned, not implemented.

A future adapter would need:

- Explicit calendar read consent.
- A server-side OAuth/token flow.
- A narrow date-range query.
- Validated event metadata.
- No frontend credentials.
- Disconnect and revoke.

No calendar provider or OAuth flow is included.

## Server configuration

```powershell
$env:FITSTREAK_MCP_COMMAND="node"
$env:FITSTREAK_MCP_ARGS='["C:\\path\\to\\mcp-server.cjs"]'
$env:FITSTREAK_MCP_ENV_JSON='{}'
$env:FITSTREAK_MCP_TIMEOUT_MS="10000"
$env:FITSTREAK_MCP_MAX_RESPONSE_BYTES="1048576"
```

The command and arguments are server configuration only. Do not put them in frontend JavaScript.

## Validation

The adapter validates:

- JSON-RPC response shape.
- Tool names.
- Input schemas.
- Date ranges.
- Output schemas.
- Response size.
- Process timeout.
- Permission grants.

Unavailable integrations are reported as unavailable. The coach does not fabricate health or calendar data.

## Tests

`mcp-tests.cjs` starts a synthetic MCP server and verifies:

- Initialization handshake.
- Tool discovery.
- Activity-summary read.
- Steps read.
- Input rejection.
- Output validation.
- Permission enforcement.
- Permission revoke.
- Disconnect.

The synthetic server is test-only. It is not a connected health or calendar service.
