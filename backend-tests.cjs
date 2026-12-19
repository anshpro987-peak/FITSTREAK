'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createSupabaseBackend, createTurnstileVerifier } = require('./backend-api');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

async function main() {
  const migration = fs.readFileSync(path.join(__dirname, 'supabase', 'migrations', '20261219000000_fitstreak_backend.sql'), 'utf8');
  assert.match(migration, /alter table public\.activities enable row level security/);
  assert.match(migration, /create policy "activities_select_own"/);
  assert.match(migration, /create policy "messages_insert_member"/);
  assert.match(migration, /security definer/);
  assert.match(migration, /create or replace function public\.create_conversation/);

  const captured = [];
  const supabase = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const parsed = body ? JSON.parse(body) : null;
      captured.push({ url: request.url, method: request.method, authorization: request.headers.authorization, body: parsed });
      response.setHeader('content-type', 'application/json');
      if (request.url === '/auth/v1/signup') {
        response.writeHead(201);
        response.end(JSON.stringify({ user: { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }, session: null }));
      } else if (request.url === '/auth/v1/token?grant_type=password') {
        response.end(JSON.stringify({
          access_token: 'access', refresh_token: 'refresh', expires_at: 9999999999,
          user: { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }
        }));
      } else if (request.url === '/auth/v1/user') {
        response.end(JSON.stringify({ id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }));
      } else if (request.url === '/auth/v1/logout') {
        response.writeHead(204);
        response.end();
      } else if (request.url === '/auth/v1/otp') {
        response.end(JSON.stringify({}));
      } else if (request.url === '/auth/v1/verify') {
        response.end(JSON.stringify({
          access_token: 'access', refresh_token: 'refresh', expires_at: 9999999999,
          user: { id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com' }
        }));
      } else if (request.url === '/auth/v1/recover') {
        response.end(JSON.stringify({}));
      } else if (request.url.startsWith('/rest/v1/profiles')) {
        response.end(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000001', display_name: 'Test' }]));
      } else if (request.url.startsWith('/rest/v1/activities')) {
        response.end(JSON.stringify(parsed ? [{ id: '00000000-0000-4000-8000-000000000002', ...parsed }] : []));
      } else if (request.url.startsWith('/rest/v1/goals')) {
        response.end(JSON.stringify(parsed ? [{ user_id: '00000000-0000-4000-8000-000000000001', ...parsed }] : []));
      } else if (request.url.startsWith('/rest/v1/preferences')) {
        response.end(JSON.stringify(parsed ? [{ user_id: '00000000-0000-4000-8000-000000000001', ...parsed }] : []));
      } else if (request.url === '/rest/v1/rpc/list_conversations') {
        response.end(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000003', title: 'Test', role: 'owner' }]));
      } else if (request.url === '/rest/v1/rpc/create_conversation') {
        response.end(JSON.stringify('00000000-0000-4000-8000-000000000003'));
      } else if (request.url === '/rest/v1/rpc/list_messages') {
        response.end(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000004', body: 'Hello' }]));
      } else if (request.url === '/rest/v1/messages') {
        response.end(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000004', ...parsed }]));
      } else {
        response.writeHead(404);
        response.end(JSON.stringify({ message: 'not found' }));
      }
    });
  });
  const port = await listen(supabase);
  const backend = createSupabaseBackend({
    url: `http://127.0.0.1:${port}`,
    anonKey: 'anon-test',
    timeoutMs: 1000
  });

  const signup = await backend.signup({ email: 'test@example.com', password: 'password123' });
  assert.equal(signup.verification_required, true);
  assert.equal(signup.session, null);

  const signin = await backend.signin({ email: 'test@example.com', password: 'password123' });
  assert.equal(signin.session.access_token, 'access');

  const session = await backend.authSession('access');
  assert.equal(session.id, '00000000-0000-4000-8000-000000000001');

  const profile = await backend.updateProfile('access', { display_name: 'Test' });
  assert.equal(profile.display_name, 'Test');

  const activity = await backend.createActivity('access', {
    date: '2026-05-10', type: 'Walking', duration: 25, energy: 3
  });
  assert.equal(activity.user_id, '00000000-0000-4000-8000-000000000001');

  const conversation = await backend.createConversation('access', {
    title: 'Test', member_ids: ['00000000-0000-4000-8000-000000000005']
  });
  assert.equal(conversation.conversation_id, '00000000-0000-4000-8000-000000000003');

  const message = await backend.sendMessage('access', '00000000-0000-4000-8000-000000000003', {
    body: 'Hello', client_message_id: 'client-1'
  });
  assert.equal(message.sender_id, '00000000-0000-4000-8000-000000000001');

  const otp = await backend.otpRequest({ email: 'test@example.com' });
  assert.equal(otp.delivery_not_verified, true);

  const invalid = await backend.createActivity('access', {
    date: '2026-05-10', type: 'Walking', duration: 0, energy: 3
  }).then(() => null, error => error);
  assert.equal(invalid.code, 'invalid_duration');

  const activityRequest = captured.find(entry => entry.url.startsWith('/rest/v1/activities') && entry.method === 'POST');
  assert.equal(activityRequest.body.user_id, '00000000-0000-4000-8000-000000000001');
  assert.equal(activityRequest.authorization, 'Bearer access');

  const turnstile = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ success: body.includes('response=valid') }));
    });
  });
  const turnstilePort = await listen(turnstile);
  const verifier = createTurnstileVerifier({
    secret: 'secret',
    verifyUrl: `http://127.0.0.1:${turnstilePort}/siteverify`,
    timeoutMs: 1000
  });
  assert.equal((await verifier.verify('valid')).verified, true);
  assert.equal((await verifier.verify('invalid')).verified, false);

  await close(turnstile);
  await close(supabase);
  console.log('Passed: Supabase Auth/REST contract, server-derived user IDs, validation, Turnstile verification and migration policy presence.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
