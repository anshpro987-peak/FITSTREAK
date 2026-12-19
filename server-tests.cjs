'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('./server.js');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

async function request(port, pathname, options = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, options);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
}

function context(entries = []) {
  return { today: '2026-05-10', goal: 100, entries };
}

async function main() {
  const demo = createServer({ rateLimit: 20 });
  const demoPort = await listen(demo);
  const health = await request(demoPort, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.mode, 'development-demo');
  assert.equal(health.body.model, 'deterministic-development-demo');

  const summary = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Summarize my week' }],
      context: context([{ id: 'a', date: '2026-05-10', type: 'Walking', duration: 25, energy: 3 }])
    })
  });
  assert.equal(summary.status, 200);
  assert.equal(summary.body.mode, 'development-demo');
  assert.match(summary.body.content, /25/);

  const log = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Log walking 20 minutes today energy 4' }],
      context: context()
    })
  });
  assert.equal(log.status, 200);
  assert.deepEqual(log.body.draft, { date: '2026-05-10', type: 'Walking', duration: 20, energy: 4 });

  const invalid = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context([{ id: 'bad', date: 'bad' }]) })
  });
  assert.equal(invalid.status, 400);

  const malformed = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: '{broken'
  });
  assert.equal(malformed.status, 400);

  const nullBody = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: 'null'
  });
  assert.equal(nullBody.status, 400);

  const oversized = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'hello' }],
      context: context(),
      padding: 'x'.repeat(110 * 1024)
    })
  });
  assert.equal(oversized.status, 400);

  const wrongOrigin = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  assert.equal(wrongOrigin.status, 403);

  const sameOriginWithoutOrigin = await request(demoPort, '/api/integrations/status', {
    headers: { 'sec-fetch-site': 'same-origin' }
  });
  assert.equal(sameOriginWithoutOrigin.status, 200);

  const wrongContentType = await request(demoPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  assert.equal(wrongContentType.status, 415);

  const staticResponse = await fetch(`http://127.0.0.1:${demoPort}/`);
  assert.equal(staticResponse.status, 200);
  assert.equal(staticResponse.headers.get('x-frame-options'), 'DENY');
  assert.match(staticResponse.headers.get('content-security-policy'), /frame-ancestors 'none'/);

  const integrationStatus = await request(demoPort, '/api/integrations/status', {
    headers: { 'sec-fetch-site': 'same-origin' }
  });
  assert.equal(integrationStatus.status, 200);
  assert.equal(integrationStatus.body.mcp.status, 'not-configured');
  assert.equal(integrationStatus.body.health_connect.status, 'planned');
  assert.equal(integrationStatus.body.calendar.status, 'planned');

  const consent = await request(demoPort, '/api/integrations/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({ permission: 'health.steps' })
  });
  assert.equal(consent.status, 200);
  assert.deepEqual(consent.body.mcp.permissions, ['health.steps']);

  const revoke = await request(demoPort, '/api/integrations/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: JSON.stringify({ permission: 'health.steps' })
  });
  assert.equal(revoke.status, 200);
  assert.deepEqual(revoke.body.mcp.permissions, []);

  const connectWithoutConfig = await request(demoPort, '/api/integrations/connect', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${demoPort}` },
    body: '{}'
  });
  assert.equal(connectWithoutConfig.status, 400);
  await close(demo);

  const demoWithMcp = createServer({
    rateLimit: 20,
    mcpCommand: process.execPath,
    mcpArgs: [require('node:path').join(__dirname, 'test-mcp-server.cjs')],
    mcpEnv: {},
    mcpTimeoutMs: 2000
  });
  const demoWithMcpPort = await listen(demoWithMcp);
  await request(demoWithMcpPort, '/api/integrations/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ permission: 'health.steps' })
  });
  const unavailableExternal = await request(demoWithMcpPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'How many steps?' }],
      context: context([])
    })
  });
  assert.equal(unavailableExternal.status, 200);
  assert.match(unavailableExternal.body.content, /cannot execute external MCP tools/);
  assert.doesNotMatch(unavailableExternal.body.content, /12500/);
  await close(demoWithMcp);

  const supabase = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/auth/v1/signup') {
        response.writeHead(201);
        response.end(JSON.stringify({ user: { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }, session: null }));
      } else if (request.url === '/auth/v1/user') {
        response.end(JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }));
      } else if (request.url.startsWith('/rest/v1/profiles')) {
        response.end(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000001', display_name: 'Test' }]));
      } else {
        response.writeHead(404);
        response.end(JSON.stringify({ message: 'not found' }));
      }
    });
  });
  const supabasePort = await listen(supabase);
  const backend = createServer({
    supabaseUrl: `http://127.0.0.1:${supabasePort}`,
    supabaseAnonKey: 'anon-test',
    rateLimit: 20
  });
  const backendPort = await listen(backend);
  const signup = await request(backendPort, '/api/auth/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${backendPort}` },
    body: JSON.stringify({ email: 'test@example.com', password: 'password123' })
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.verification_required, true);
  const profile = await request(backendPort, '/api/profile', {
    headers: { authorization: 'Bearer access', origin: `http://127.0.0.1:${backendPort}` }
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.id, '00000000-0000-4000-8000-000000000001');
  const missingToken = await request(backendPort, '/api/profile', {
    headers: { origin: `http://127.0.0.1:${backendPort}` }
  });
  assert.equal(missingToken.status, 401);
  await close(backend);
  await close(supabase);

  const limited = createServer({ rateLimit: 1 });
  const limitedPort = await listen(limited);
  const first = await request(limitedPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${limitedPort}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  const second = await request(limitedPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${limitedPort}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  assert.equal(first.status, 200);
  assert.equal(second.status, 429);
  await close(limited);

  let upstreamAuth = '';
  let upstreamCalls = 0;
  const upstream = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      upstreamAuth = request.headers.authorization || '';
      upstreamCalls++;
      const payload = JSON.parse(body);
      const toolRound = payload.messages.some(message => message.role === 'tool');
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(toolRound ? {
        choices: [{ message: { role: 'assistant', content: 'The recorded week has 25 minutes.' } }]
      } : {
        choices: [{ message: {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'get_weekly_summary', arguments: '{}' } }]
        } }]
      }));
    });
  });
  const upstreamPort = await listen(upstream);
  const provider = createServer({ baseUrl: `http://127.0.0.1:${upstreamPort}/v1`, apiKey: 'server-secret', proxyToken: 'proxy-secret', model: 'test-model', timeoutMs: 1000, rateLimit: 20 });
  const providerPort = await listen(provider);
  const missingProxyAuth = await request(providerPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${providerPort}` },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Summarize my week' }],
      context: context([])
    })
  });
  assert.equal(missingProxyAuth.status, 401);
  assert.equal(upstreamCalls, 0);

  const invalidProxyAuth = await request(providerPort, '/api/coach', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${providerPort}`,
      'x-fitstreak-proxy-token': 'wrong'
    },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Summarize my week' }],
      context: context([])
    })
  });
  assert.equal(invalidProxyAuth.status, 401);
  assert.equal(upstreamCalls, 0);

  const providerResult = await request(providerPort, '/api/coach', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${providerPort}`,
      'x-fitstreak-proxy-token': 'proxy-secret'
    },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Summarize my week' }],
      context: context([{ id: 'a', date: '2026-05-10', type: 'Walking', duration: 25, energy: 3 }])
    })
  });
  assert.equal(providerResult.status, 200);
  assert.equal(providerResult.body.mode, 'provider');
  assert.equal(providerResult.body.model, 'test-model');
  assert.equal(upstreamAuth, 'Bearer server-secret');
  assert.equal(upstreamCalls, 2);
  await close(provider);
  await close(upstream);

  let externalProviderCalls = 0;
  let externalToolAvailable = false;
  let externalToolResult = false;
  const externalUpstream = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      externalProviderCalls++;
      const payload = JSON.parse(body);
      externalToolAvailable = payload.tools.some(tool => tool.function.name === 'mcp_health_steps');
      const toolRound = payload.messages.some(message => message.role === 'tool');
      if (toolRound) {
        externalToolResult = payload.messages.some(message =>
          message.role === 'tool' && message.content.includes('"steps":12500'));
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(toolRound ? {
        choices: [{ message: { role: 'assistant', content: 'The external step total is 12,500.' } }]
      } : {
        choices: [{ message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            id: 'call_external',
            type: 'function',
            function: {
              name: 'mcp_health_steps',
              arguments: JSON.stringify({ startDate: '2026-05-04', endDate: '2026-05-10' })
            }
          }]
        } }]
      }));
    });
  });
  const externalUpstreamPort = await listen(externalUpstream);
  const externalProvider = createServer({
    baseUrl: `http://127.0.0.1:${externalUpstreamPort}/v1`,
    apiKey: 'server-secret',
    proxyToken: 'proxy-secret',
    model: 'test-model',
    timeoutMs: 1000,
    rateLimit: 20,
    mcpCommand: process.execPath,
    mcpArgs: [require('node:path').join(__dirname, 'test-mcp-server.cjs')],
    mcpEnv: {},
    mcpTimeoutMs: 2000
  });
  const externalProviderPort = await listen(externalProvider);
  const consentExternal = await request(externalProviderPort, '/api/integrations/consent', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${externalProviderPort}`,
      'x-fitstreak-proxy-token': 'proxy-secret'
    },
    body: JSON.stringify({ permission: 'health.steps' })
  });
  assert.equal(consentExternal.status, 200);
  const externalResult = await request(externalProviderPort, '/api/coach', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${externalProviderPort}`,
      'x-fitstreak-proxy-token': 'proxy-secret'
    },
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'How many steps?' }],
      context: context([])
    })
  });
  assert.equal(externalResult.status, 200);
  assert.equal(externalProviderCalls, 2);
  assert.equal(externalToolAvailable, true);
  assert.equal(externalToolResult, true);
  await close(externalProvider);
  await close(externalUpstream);

  const failingUpstream = http.createServer((_request, response) => {
    response.writeHead(500, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'provider-secret-detail' }));
  });
  const failingPort = await listen(failingUpstream);
  const failingProvider = createServer({
    baseUrl: `http://127.0.0.1:${failingPort}/v1`,
    apiKey: 'server-secret',
    proxyToken: 'proxy-secret',
    model: 'test-model',
    timeoutMs: 1000,
    rateLimit: 20
  });
  const failingProviderPort = await listen(failingProvider);
  const failingResult = await request(failingProviderPort, '/api/coach', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: `http://127.0.0.1:${failingProviderPort}`,
      'x-fitstreak-proxy-token': 'proxy-secret'
    },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  assert.equal(failingResult.status, 502);
  assert.equal(failingResult.body.error, 'The AI service could not complete the request.');
  assert.doesNotMatch(JSON.stringify(failingResult.body), /provider-secret-detail/);
  await close(failingProvider);
  await close(failingUpstream);

  const authRequired = createServer({ baseUrl: 'http://127.0.0.1:8998/v1', apiKey: 'server-secret', rateLimit: 20 });
  const authRequiredPort = await listen(authRequired);
  const authRequiredResult = await request(authRequiredPort, '/api/health');
  assert.equal(authRequiredResult.body.mode, 'provider-auth-required');
  const authRequiredCoach = await request(authRequiredPort, '/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: `http://127.0.0.1:${authRequiredPort}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], context: context() })
  });
  assert.equal(authRequiredCoach.status, 503);
  await close(authRequired);

  console.log('Passed: server health, demo mode, tool validation, provider auth, origin/content-type checks, request-size/rate limits and security headers.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
