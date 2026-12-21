'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, executeTool } = require('./server');

const BASE_HOST = '127.0.0.1:8000';
const BASE_ORIGIN = 'http://127.0.0.1:8000';
const BASE_HEADERS = {
  host: BASE_HOST,
  origin: BASE_ORIGIN,
  'sec-fetch-site': 'same-origin',
  'content-type': 'application/json'
};

// Keep these tests deterministic even when the developer shell has provider or
// backend configuration exported.
const ENV_KEYS = [
  'NODE_ENV', 'VERCEL', 'FITSTREAK_AI_BASE_URL', 'FITSTREAK_AI_API_KEY',
  'FITSTREAK_PROXY_TOKEN', 'FITSTREAK_AI_MODEL', 'FITSTREAK_AI_TIMEOUT_MS',
  'FITSTREAK_MINIMIND_URL', 'FITSTREAK_MINIMIND_TIMEOUT_MS',
  'FITSTREAK_ALLOWED_HOSTS', 'FITSTREAK_ALLOW_UNAUTHENTICATED_INTEGRATIONS',
  'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_TIMEOUT_MS', 'TURNSTILE_SECRET',
  'TURNSTILE_REQUIRED', 'TURNSTILE_VERIFY_URL', 'TURNSTILE_TIMEOUT_MS'
];

async function withEnv(overrides, run) {
  const saved = new Map(ENV_KEYS.map(key => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
  try {
    return await run();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function fakeRequest({ method = 'GET', url = '/', headers = {}, body, socketMode = 'live' }) {
  let consumed = false;
  const request = { method, url, headers };
  Object.defineProperty(request, 'socket', {
    get() {
      if (socketMode === 'none') return undefined;
      if (socketMode === 'detach-after-read') return consumed ? undefined : { remoteAddress: '127.0.0.1' };
      return { remoteAddress: '127.0.0.1' };
    }
  });
  request[Symbol.asyncIterator] = async function* () {
    if (body !== undefined) yield Buffer.from(body);
    consumed = true;
  };
  return request;
}

function invoke(server, request) {
  const listener = server.listeners('request')[0];
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Request timed out: ${request.method} ${request.url}`)), 2000);
    timer.unref?.();
    const response = {
      status: null,
      headers: null,
      body: '',
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
      },
      end(body) {
        clearTimeout(timer);
        this.body = body == null ? '' : body.toString();
        resolve(this);
      }
    };
    try {
      listener(request, response);
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}

function request(server, options) {
  return invoke(server, fakeRequest(options));
}

function json(response) {
  return JSON.parse(response.body);
}

async function main() {
  await withEnv({}, async () => {
    const server = createServer({ rateLimit: 20 });
    const blocked = await request(server, {
      url: '/api/integrations/status',
      headers: { host: 'evil.example:8000', origin: 'http://evil.example:8000', 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(blocked.status, 403);

    const loopback = await request(server, {
      url: '/api/integrations/status',
      headers: { host: 'localhost:8000', origin: 'http://localhost:8000', 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(loopback.status, 200);

    const ipLiteral = await request(server, {
      url: '/api/integrations/status',
      headers: { host: '192.168.1.50:8000', origin: 'http://192.168.1.50:8000', 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(ipLiteral.status, 200);

    const badHost = await request(server, {
      url: '/api/integrations/status',
      headers: { host: 'evil@127.0.0.1:8000', origin: BASE_ORIGIN, 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(badHost.status, 403);
  });

  await withEnv({ FITSTREAK_ALLOWED_HOSTS: 'fitstreak.local' }, async () => {
    const server = createServer({ rateLimit: 20 });
    const allowed = await request(server, {
      url: '/api/integrations/status',
      headers: { host: 'fitstreak.local:8000', origin: 'http://fitstreak.local:8000', 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(allowed.status, 200);
  });

  await withEnv({ VERCEL: '1' }, async () => {
    const server = createServer({ rateLimit: 20 });
    const hosted = await request(server, {
      url: '/api/integrations/status',
      headers: {
        host: 'fitstreak-kappa.vercel.app',
        origin: 'https://fitstreak-kappa.vercel.app',
        'sec-fetch-site': 'same-origin'
      }
    });
    assert.equal(hosted.status, 200);
  });

  await withEnv({}, async () => {
    const server = createServer({ rateLimit: 20 });
    assert.equal(
      (await request(server, { url: '/.env' })).status,
      404
    );
    assert.equal(
      (await request(server, { url: '/.env.local' })).status,
      404
    );
    assert.equal(
      (await request(server, { url: '/server.js' })).status,
      404
    );
    const home = await request(server, { url: '/' });
    assert.equal(home.status, 200);
    assert.equal(home.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(home.headers['cross-origin-resource-policy'], 'same-origin');
  });

  await withEnv({ NODE_ENV: 'production' }, async () => {
    const server = createServer({ rateLimit: 20 });
    const health = await request(server, { url: '/api/health', headers: { host: BASE_HOST } });
    assert.equal(health.status, 200);
    assert.equal(json(health).mode, 'development-demo');

    const coach = await request(server, {
      method: 'POST',
      url: '/api/coach',
      headers: BASE_HEADERS,
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Summarize my week' }],
        context: { today: '2026-12-21', goal: 150, entries: [] }
      })
    });
    assert.equal(coach.status, 200);
    assert.equal(json(coach).mode, 'development-demo');
  });

  await withEnv({ NODE_ENV: 'production' }, async () => {
    const server = createServer({ rateLimit: 20 });
    const before = await request(server, {
      url: '/api/integrations/status',
      headers: { host: BASE_HOST, 'sec-fetch-site': 'same-origin' }
    });
    assert.equal(before.status, 200);
    assert.deepEqual(json(before).mcp.permissions, []);

    const blocked = await request(server, {
      method: 'POST',
      url: '/api/integrations/consent',
      headers: BASE_HEADERS,
      body: JSON.stringify({ permission: 'health.steps' })
    });
    assert.equal(blocked.status, 403);

    const after = await request(server, {
      url: '/api/integrations/status',
      headers: { host: BASE_HOST, 'sec-fetch-site': 'same-origin' }
    });
    assert.deepEqual(json(after).mcp.permissions, []);
  });

  await withEnv({ NODE_ENV: 'production', FITSTREAK_ALLOW_UNAUTHENTICATED_INTEGRATIONS: 'true' }, async () => {
    const server = createServer({ rateLimit: 20 });
    const allowed = await request(server, {
      method: 'POST',
      url: '/api/integrations/consent',
      headers: BASE_HEADERS,
      body: JSON.stringify({ permission: 'health.steps' })
    });
    assert.equal(allowed.status, 200);
    assert.deepEqual(json(allowed).mcp.permissions, ['health.steps']);
  });

  await withEnv({ NODE_ENV: 'production' }, async () => {
    const server = createServer({
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: 'server-key',
      proxyToken: 'proxy-token',
      rateLimit: 20
    });
    const noToken = await request(server, {
      method: 'POST',
      url: '/api/integrations/consent',
      headers: BASE_HEADERS,
      body: JSON.stringify({ permission: 'health.steps' })
    });
    assert.equal(noToken.status, 401);

    const withToken = await request(server, {
      method: 'POST',
      url: '/api/integrations/consent',
      headers: { ...BASE_HEADERS, 'x-fitstreak-proxy-token': 'proxy-token' },
      body: JSON.stringify({ permission: 'health.steps' })
    });
    assert.equal(withToken.status, 200);
    assert.deepEqual(json(withToken).mcp.permissions, ['health.steps']);
  });

  await withEnv({}, async () => {
    const server = createServer({
      supabaseUrl: 'http://127.0.0.1:9',
      supabaseAnonKey: 'audit-anon-key',
      turnstileSecret: 'audit-turnstile-secret',
      turnstileRequired: true,
      rateLimit: 20
    });

    const signup = await request(server, {
      method: 'POST',
      url: '/api/auth/signup',
      headers: BASE_HEADERS,
      body: JSON.stringify({ email: 'not-an-email', password: 'x' }),
      socketMode: 'detach-after-read'
    });
    assert.equal(signup.status, 403);
    assert.equal(json(signup).error.code, 'turnstile_failed');

    const otp = await request(server, {
      method: 'POST',
      url: '/api/auth/otp/request',
      headers: BASE_HEADERS,
      body: JSON.stringify({ email: 'not-an-email' }),
      socketMode: 'none'
    });
    assert.equal(otp.status, 403);
    assert.equal(json(otp).error.code, 'turnstile_failed');

    const malformed = await request(server, {
      method: 'POST',
      url: '/api/auth/signin',
      headers: BASE_HEADERS,
      body: '{broken'
    });
    assert.equal(malformed.status, 400);
    assert.equal(json(malformed).error.code, 'invalid_json');

    const oversized = await request(server, {
      method: 'POST',
      url: '/api/auth/signin',
      headers: BASE_HEADERS,
      body: JSON.stringify({ padding: 'x'.repeat(101 * 1024) })
    });
    assert.equal(oversized.status, 413);
    assert.equal(json(oversized).error.code, 'request_too_large');
  });

  await withEnv({}, async () => {
    const server = createServer({ miniMindUnavailable: true, rateLimit: 20 });
    const coach = await request(server, {
      method: 'POST',
      url: '/api/coach',
      headers: BASE_HEADERS,
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'hello' }],
        context: { today: '2026-12-21', goal: 150, entries: [] }
      }),
      socketMode: 'none'
    });
    assert.equal(coach.status, 503);
  });

  const migrationPath = path.join(__dirname, 'supabase', 'migrations', '20261221000000_least_privilege_grants.sql');
  const migration = fs.readFileSync(migrationPath, 'utf8');
  assert.doesNotMatch(migration, /disable\s+row\s+level\s+security/i);
  assert.match(migration, /revoke\s+all\s+on\s+table\s+public\.profiles[\s\S]*from\s+public,\s*anon,\s*authenticated/i);
  assert.match(migration, /grant\s+select,\s*insert,\s*update\s+on\s+table\s+public\.profiles\s+to\s+authenticated/i);
  assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.list_conversations\(integer,\s*integer\)\s+from\s+public,\s*anon/i);
  assert.match(migration, /grant\s+execute\s+on\s+function\s+public\.list_conversations\(integer,\s*integer\)\s+to\s+authenticated/i);

  assert.throws(
    () => executeTool('get_weekly_summary', [], {
      today: '2026-12-21', goal: 150, entries: []
    }),
    /unsupported tool|invalid/i
  );

  console.log('Passed: production demo fallback, serverless socket handling, request-body errors, Host allowlisting, integration authorization and least-privilege migration guards.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
