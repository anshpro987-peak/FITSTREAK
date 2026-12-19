// Test-only harness. The caller supplies a temporary random-weight checkpoint.
const assert = require('node:assert/strict');
const { startManagedMiniMind } = require('./managed-minimind');
const { createServer } = require('./server');

(async () => {
  const managed = await startManagedMiniMind();
  const app = createServer({ miniMindUrl: managed.url });
  try {
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + app.address().port;
    assert.equal((await fetch(base + '/api/coach/health')).status, 200);
    const response = await fetch(base + '/api/coach', {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Summarize my week' }],
        context: { today: '2026-12-19', goal: 150, entries: [] }
      })
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.mode, 'provider');
    assert.ok(result.content);
    console.log('Managed Python → Node coach path passed with RANDOM test weights.');
  } finally {
    await new Promise(resolve => app.close(resolve));
    managed.stop();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
