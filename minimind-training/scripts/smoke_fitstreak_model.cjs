'use strict';

// Exercises the real managed Python service through the Node coach endpoint.
const { createServer } = require('../../server');
const { startManagedMiniMind } = require('../../managed-minimind');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const managed = await startManagedMiniMind();
  const server = createServer({ miniMindUrl: managed.url });
  try {
    const health = await (await fetch(managed.url + '/health')).json();
    if (health.model !== 'minimind-768-fitstreak') throw new Error('The FITSTREAK LoRA adapter is not loaded.');
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const context = { today: '2026-05-10', goal: 150, entries: [
      { id: 'fictional-1', date: '2026-05-10', type: 'Walking', duration: 25, energy: 3 }
    ] };
    const cases = [
      ['Hi', text => /\b(hi|hello|hey)\b/i.test(text)],
      ['Summarize my week', text => /\b25\b/.test(text) && /\b1 active day\b/i.test(text)],
      ['Help me build a consistent workout habit', text => /start|schedule|rest|walk|manageable|short/i.test(text)],
      ['Explain progressive overload', text => /gradual|strength|resistance|adapt/i.test(text)],
      ['How many minutes remain toward my goal?', text => /\b125\b/.test(text) && /\b150\b/.test(text)]
    ];
    const results = [];
    for (const [question, check] of cases) {
      const start = Date.now();
      const response = await fetch(base + '/api/coach', { method: 'POST', headers: {
        'content-type': 'application/json', origin: base
      }, body: JSON.stringify({ messages: [{ role: 'user', content: question }], context }) });
      const body = await response.json();
      const passed = response.ok && typeof body.content === 'string' && check(body.content);
      results.push({ question, passed, status: response.status, milliseconds: Date.now() - start, ...body });
      console.log(JSON.stringify(results.at(-1)));
    }
    if (!process.argv.includes('--no-report')) {
      const output = path.join(__dirname, '..', 'evaluation', 'fitstreak_guarded_quality_smoke.json');
      fs.writeFileSync(output, JSON.stringify({ health, results }, null, 2), { flag: 'wx' });
    }
    if (results.some(r => !r.passed)) process.exitCode = 1;
  } finally {
    server.close();
    managed.stop();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
