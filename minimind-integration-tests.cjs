const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer, demoResponse } = require('./server');
const { buildMiniMindMessages } = require('./minimind-adapter');

const context = {
  today: '2026-12-19', goal: 150,
  entries: [{ id: 'fictional-1', date: '2026-12-18', type: 'Walking', duration: 25, energy: 3 }]
};
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const close = server => new Promise(resolve => server.close(resolve));

test('local prompt uses calculated facts and omits activity IDs', () => {
  const messages = buildMiniMindMessages([{ role: 'user', content: 'Summarize my week' }], context, {
    week: { minutes: 25 }, month: { minutes: 25 }, goal: { remainingMinutes: 125 }
  });
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /"remainingMinutes":125/);
  assert.doesNotMatch(messages[0].content, /fictional-1/);
});

test('existing demo draft remains a preview', () => {
  const result = demoResponse([{ role: 'user', content: 'Log walking 20 minutes today energy 3' }],
    context, { status: () => ({ mcp: { status: 'unconfigured', permissions: [] } }) });
  assert.deepEqual(result.draft, { date: '2026-12-19', type: 'Walking', duration: 20, energy: 3 });
  assert.match(result.content, /Nothing has been saved/);
});

test('coach and health route reach the local inference service', async () => {
  let received;
  const actualUrl = process.env.MINIMIND_TEST_URL;
  const stub = http.createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/health') { res.end(JSON.stringify({ status: 'ready' })); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    received = JSON.parse(body);
    res.end(JSON.stringify({ choices: [{ message: { content: 'Progressive overload is gradual strength adaptation.' } }] }));
  });
  const port = actualUrl ? null : await listen(stub);
  const app = createServer({ miniMindUrl: actualUrl || 'http://127.0.0.1:' + port });
  const appPort = await listen(app);
  const base = 'http://127.0.0.1:' + appPort;
  try {
    const health = await fetch(base + '/api/coach/health');
    assert.equal(health.status, 200);
    assert.equal((await health.json()).status, 'ready');
    const response = await fetch(base + '/api/coach', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Summarize my week' }], context })
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.mode, 'calculated');
    assert.ok(result.content.length);
    assert.equal(result.draft, null);
    if (!actualUrl) {
      assert.equal(received, undefined);
      const explanation = await fetch(base + '/api/coach', {
        method: 'POST', headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Explain progressive overload' }], context })
      });
      assert.equal((await explanation.json()).mode, 'provider');
      assert.match(received.messages[0].content, /progressive overload/i);
      assert.doesNotMatch(received.messages[0].content, /Calculated FITSTREAK facts/);
      const draftResponse = await fetch(base + '/api/coach', {
        method: 'POST', headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'Log walking 20 minutes today energy 3' }], context })
      });
      const draft = await draftResponse.json();
      assert.deepEqual(draft.draft, { date: '2026-12-19', type: 'Walking', duration: 20, energy: 3 });
      assert.match(draft.content, /Nothing has been saved/);
    }
  } finally {
    await close(app);
    if (!actualUrl) await close(stub);
  }
});

test('unavailable local model reports failure without demo substitution', async () => {
  const stub = http.createServer((_, res) => { res.writeHead(503); res.end(); });
  const port = await listen(stub);
  const app = createServer({ miniMindUrl: 'http://127.0.0.1:' + port });
  const appPort = await listen(app);
  const base = 'http://127.0.0.1:' + appPort;
  try {
    assert.equal((await fetch(base + '/api/coach/health')).status, 503);
    const response = await fetch(base + '/api/coach', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }], context })
    });
    assert.equal(response.status, 502);
  } finally { await close(app); await close(stub); }
});

test('five coach prompts route to calculations or the native model', async () => {
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    const instruction = requests.at(-1).messages[0].content;
    const content = /greet/i.test(instruction) ? 'Hi!' : /habit-building/i.test(instruction)
      ? 'Start with a short walk.' : 'Progressive overload is gradual strength adaptation.';
    res.end(JSON.stringify({ model: 'minimind-768-fitstreak', choices: [{ message: { content } }] }));
  });
  const port = await listen(model);
  const app = createServer({ miniMindUrl: 'http://127.0.0.1:' + port });
  const appPort = await listen(app);
  const base = 'http://127.0.0.1:' + appPort;
  const cases = [
    ['Hi', 'provider', /greet/i],
    ['Summarize my week', 'calculated', /25 minutes.*1 active day/],
    ['Help me build a consistent workout habit', 'provider', /habit-building/i],
    ['Explain progressive overload', 'provider', /gradual adaptation/i],
    ['How many minutes remain toward my goal?', 'calculated', /150 minutes.*25 minutes.*125 minutes/]
  ];
  try {
    for (const [question, mode, expected] of cases) {
      const before = requests.length;
      const response = await fetch(base + '/api/coach', { method: 'POST', headers: {
        'content-type': 'application/json', origin: base
      }, body: JSON.stringify({ messages: [{ role: 'user', content: question }], context }) });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.mode, mode);
      if (mode === 'calculated') {
        assert.equal(requests.length, before);
        assert.match(result.content, expected);
      } else {
        assert.equal(requests.length, before + 1);
        assert.match(requests.at(-1).messages[0].content, expected);
        assert.doesNotMatch(requests.at(-1).messages[0].content, /Calculated FITSTREAK facts/);
      }
    }
  } finally { await close(app); await close(model); }
});

test('off-task model responses use clearly labelled guidance', async () => {
  const model = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'There are no recorded minutes.' } }] }));
  });
  const port = await listen(model);
  const app = createServer({ miniMindUrl: 'http://127.0.0.1:' + port });
  const appPort = await listen(app);
  const base = 'http://127.0.0.1:' + appPort;
  try {
    for (const question of ['Hi', 'Help me build a consistent workout habit', 'Explain progressive overload']) {
      const response = await fetch(base + '/api/coach', { method: 'POST', headers: {
        'content-type': 'application/json', origin: base
      }, body: JSON.stringify({ messages: [{ role: 'user', content: question }], context }) });
      const result = await response.json();
      assert.equal(result.mode, 'guidance');
      assert.doesNotMatch(result.content, /no recorded minutes/);
    }
  } finally { await close(app); await close(model); }
});
