// Functional checks for the local coach and planning tools using a DOM test double.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
class Node {
  constructor() { this.children = []; this.events = {}; this.style = {}; this.value = ''; this.textContent = ''; this.disabled = false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, fn) { this.events[name] = fn; }
  fire(name) { return this.events[name]?.({ preventDefault() {} }); }
  querySelector() { return new Node(); }
  click() { this.clicked = true; }
}
const nodes = new Map(), local = new Map(), session = new Map();
const get = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
const storage = map => ({ get length() { return map.size; }, key: i => [...map.keys()][i],
  getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) });
const entries = [{ id: 'a', date: '2026-05-10', type: 'Walking', duration: 25, energy: 3 }];
let draft, imported, goal;
const app = {
  snapshot: () => ({ entries, goal: 100 }), today: () => '2026-05-10',
  daysAgo: n => n === 0 ? '2026-05-10' : n > 0 ? '2026-05-09' : '2026-05-11',
  validEntry: e => !!e && e.date <= '2026-05-10' && e.duration > 0 && e.energy >= 1 && e.energy <= 5,
  openDraft: d => { draft = d; return true; },
  importEntries: async e => { imported = e; return true; }, setGoal: async g => { goal = g; return true; }
};
const context = vm.createContext({
  document: { getElementById: get, createElement: () => new Node() },
  window: { fitstreakApp: app, addEventListener() {}, confirm: () => true },
  localStorage: storage(local), sessionStorage: storage(session),
  navigator: { locks: { request: async (_key, fn) => fn() } }, Date, Math, Blob,
  setTimeout: fn => fn(),
  TextDecoder,
  URL: {
    createObjectURL: blob => {
      context.createdBlob = blob;
      return 'blob:test';
    },
    revokeObjectURL() {}
  },
  fetch: async (_url, options) => {
    const url = String(_url);
    if (url === '/api/integrations/status') {
      return { ok: true, json: async () => ({
        mcp: { status: 'not-configured', connected: false, permissions: [], availableTools: [] },
        health_connect: { status: 'planned', permissions: [] },
        calendar: { status: 'planned', permissions: [] },
        manual_tracking: { status: 'available' }
      }) };
    }
    if (url.startsWith('/api/integrations/')) {
      return { ok: true, json: async () => ({
        mcp: { status: 'not-configured', connected: false, permissions: [], availableTools: [] },
        health_connect: { status: 'planned', permissions: [] },
        calendar: { status: 'planned', permissions: [] },
        manual_tracking: { status: 'available' }
      }) };
    }
    const payload = JSON.parse(options.body);
    const user = payload.messages.at(-1).content;
    const isLog = /Log walking/i.test(user);
    const event = isLog ?
      { type: 'done', mode: 'development-demo', model: 'deterministic-development-demo',
        draft: { date: '2026-05-10', type: 'Walking', duration: 20, energy: 4 } } :
      { type: 'done', mode: 'development-demo', model: 'deterministic-development-demo', draft: null };
    const text = isLog ? 'Development demo prepared an activity draft.' : 'Development demo: 25 minutes on 1 active days.';
    const chunks = [
      `data: ${JSON.stringify({ type: 'chunk', text })}\n\n`,
      `data: ${JSON.stringify(event)}\n\n`
    ];
    let index = 0;
    return {
      ok: true,
      body: { getReader: () => ({
        read: async () => {
          return index < chunks.length ?
            { value: new TextEncoder().encode(chunks[index++]), done: false } :
            { value: undefined, done: true };
        }
      }) }
    };
  }
});
vm.runInContext(fs.readFileSync(__dirname + '/product-core.js', 'utf8'), context);
(async () => {
  get('coach-input').value = 'Summarize my week';
  await get('coach-form').fire('submit');
  assert.match(get('coach-messages').children.at(-1).children[1].textContent, /25 minutes on 1 active days/);
  assert.match(get('integration-status').textContent, /MCP adapter · not configured/);
  assert.equal(get('mcp-connect').disabled, true);
  get('coach-input').value = 'Log walking 20 minutes today energy 4';
  await get('coach-form').fire('submit');
  assert.equal(draft, undefined);
  assert.equal(get('coach-preview').hidden, false);
  await get('coach-preview').children[1].fire('click');
  assert.equal(draft.duration, 20);
  assert.equal(draft.energy, 4);
  get('clear-chat').fire('click');
  assert.equal(JSON.parse(session.get('fitstreak.coach.session.v1')).length, 0);
  get('plan-date').value = '2026-05-11';
  get('plan-type').value = 'Walking';
  get('plan-minutes').value = '15';
  await get('plan-form').fire('submit');
  assert.equal(JSON.parse(local.get('fitstreak.product.v1')).plans.length, 1);
  get('restore-file').files = [{ size: 100, text: async () => JSON.stringify({ version: 1, goal: 80,
    entries: [{ id: 'b', date: '2026-05-10', type: 'Yoga', duration: 10, energy: 3 }] }) }];
  await get('restore-form').fire('submit');
  assert.equal(imported, undefined);
  await get('restore-preview').children[1].fire('click');
  assert.equal(imported.length, 1);
  await get('restore-form').fire('submit');
  await get('restore-preview').children[2].fire('click');
  assert.equal(goal, 80);
  get('restore-file').files = [{ size: 100, text: async () => '{broken' }];
  await get('restore-form').fire('submit');
  assert.match(get('restore-preview').children[0].textContent, /could not be read/);
  get('restore-file').files = [{ size: 100, text: async () => JSON.stringify({
    version: 1, goal: 80,
    entries: [{ id: 'b', date: '2026-05-10', type: 'Yoga', duration: 10, energy: 3 }],
    preferences: { plans: [{ id: 'bad-date', date: '2026-02-30', type: 'Walking', duration: 15 }],
      challenge: null, reminder: false }
  }) }];
  await get('restore-form').fire('submit');
  assert.equal(get('restore-preview').children.length, 4);
  entries[0].type = '=HYPERLINK("https://evil.example")';
  get('export-csv').fire('click');
  const csv = await context.createdBlob.text();
  assert.match(csv, /"'=HYPERLINK/);
  entries[0].type = 'Walking';
  console.log('Passed: local summaries, preview, chat clearing, planning and restore confirmation.');
})().catch(error => { console.error(error); process.exitCode = 1; });
