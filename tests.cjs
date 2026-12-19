// Dependency-free workflow checks using a small DOM and storage test double.
// Run with: node tests.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const source = fs.readFileSync(__dirname + '/app.js', 'utf8');
new vm.Script(source);
assert.match(html, /http-equiv="Content-Security-Policy"/);
assert.match(html, /script-src 'self'/);
assert.match(html, /object-src 'none'/);

class Node {
  constructor(tag = '') {
    this.tag = tag; this.children = []; this.listeners = {}; this.attributes = {};
    this.style = {}; this.dataset = {}; this.value = ''; this.textContent = '';
    this.classList = { add() {}, remove() {} };
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  fire(type) { return this.listeners[type]?.({ preventDefault() {} }); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  reset() {}
}
const memory = new Map();
let failWrites = false;
function boot() {
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Node()]));
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, new Node());
    return nodes.get(id);
  };
  const document = {
    getElementById: get, createElement: tag => new Node(tag),
    createElementNS: (_, tag) => new Node(tag), createTextNode: text => ({ textContent: text }),
    querySelectorAll: () => [], addEventListener() {},
    querySelector: () => {
      const selected = [...nodes.entries()].find(([id, node]) => /^energy-\d$/.test(id) && node.checked);
      return selected ? { value: selected[0].slice(-1) } : null;
    }
  };
  const windowEvents = {};
  const context = vm.createContext({
    document, localStorage: {
      get length() { return memory.size; }, key: i => [...memory.keys()][i] ?? null,
      getItem: key => memory.get(key) ?? null, setItem: (key, value) => {
        if (failWrites) throw new Error('Storage full');
        memory.set(key, value);
      }
    },
    window: { addEventListener: (name, fn) => { windowEvents[name] = fn; } }, location: { hash: '' },
    setTimeout() {}, clearTimeout() {}, setInterval() {}, Date, Math, crypto: { randomUUID: () => String(++boot.id) }
  });
  vm.runInContext(fs.readFileSync(__dirname + '/store.js', 'utf8'), context);
  vm.runInContext(source.replace('  let state = { entries: [], goal: 150 };',
    '  globalThis.testApi = { dateKey, parseDate, daysAgo, validEntry, weeklySummary, sortedEntries, isSharedGitHubPagesHostname };\n  let state = { entries: [], goal: 150 };'), context);
  return { get, api: context.testApi, storageEvent: key => windowEvents.storage?.({ key }) };
}
boot.id = 0;
(async () => {
const app = boot();
const { get, api } = app;
assert.equal(api.isSharedGitHubPagesHostname('owner.github.io'), true);
assert.equal(api.isSharedGitHubPagesHostname('fitstreak.example.com'), false);
assert.equal(api.isSharedGitHubPagesHostname('localhost'), false);
function guardResult(hostname, framed = false) {
  let replaced = null;
  const document = {
    documentElement: { hidden: false },
    body: { textContent: '' }
  };
  const window = {
    top: framed ? {} : undefined,
    self: undefined,
    location: { replace: value => { replaced = value; } }
  };
  const context = vm.createContext({
    document, window, location: { hostname }
  });
  vm.runInContext(source, context);
  return { document, replaced };
}
const framed = guardResult('127.0.0.1', true);
assert.equal(framed.document.documentElement.hidden, true);
assert.equal(framed.replaced, 'about:blank');
const sharedOrigin = guardResult('owner.github.io');
assert.equal(sharedOrigin.document.documentElement.hidden, true);
assert.match(sharedOrigin.document.body.textContent, /dedicated custom domain/);
const today = api.daysAgo(0);
const entry = (id, date, duration = 20, type = 'Walking') => ({ id, date, duration, type, energy: 3 });
assert.equal(api.parseDate('2025-02-29'), null);
assert.ok(api.parseDate('2024-02-29'));
assert.equal(api.validEntry(entry('x', api.daysAgo(-1))), false);
assert.equal(api.validEntry(entry('x', today, 0)), false);
assert.equal(api.daysAgo(1, new Date(2024, 2, 1, 0, 30)), '2024-02-29');
assert.equal(api.daysAgo(1, new Date(2025, 0, 1, 23, 30)), '2024-12-31');
assert.equal(api.daysAgo(1, new Date(2026, 2, 9, 0, 30)), '2026-03-08');
const summary = api.weeklySummary([
  entry('1', today, 25), entry('2', api.daysAgo(6), 30, 'Cycling'),
  entry('3', api.daysAgo(7), 100), entry('4', api.daysAgo(-1), 100)
], 100);
assert.equal(summary.minutes, 55);
assert.equal(summary.activeDays, 2);
assert.equal(summary.remaining, 45);
assert.equal(summary.mix.get('Cycling'), 30);
assert.equal(api.weeklySummary([entry('1', api.daysAgo(3))], 100).quietGap, true);
assert.equal(api.weeklySummary([entry('1', api.daysAgo(2))], 100).quietGap, false);
assert.equal(api.weeklySummary([], 100).quietGap, false);
await get('add-activity').fire('click');
assert.equal(get('activity-dialog').open, true);
await get('cancel-dialog').fire('click');
assert.equal(get('activity-dialog').open, false);
await get('add-activity').fire('click');
get('entry-date').value = api.daysAgo(-1);
get('entry-type').value = 'Walking';
get('entry-duration').value = '0';
await get('activity-form').fire('submit');
assert.match(get('entry-error').textContent, /Choose a date/);
await get('cancel-dialog').fire('click');
await get('add-activity').fire('click');
get('entry-date').value = today;
get('entry-type').value = 'Walking';
get('entry-duration').value = '25';
const firstSubmit = get('activity-form').fire('submit');
const repeatedSubmit = get('activity-form').fire('submit');
await Promise.all([firstSubmit, repeatedSubmit]);
await get('activity-form').fire('submit');
assert.equal(get('metric-minutes').textContent, '25 min');
assert.equal(get('bar-chart').children.length, 7);
assert.equal(get('activity-dialog').open, false);
const reloaded = boot();
assert.equal(reloaded.get('metric-minutes').textContent, '25 min');
assert.equal([...memory.keys()].filter(key => key.startsWith('fitstreak.workspace.v1.change.')).length, 1);
get('goal-input').value = '80';
await get('goal-form').fire('submit');
assert.equal(get('remaining').textContent, '55 min remaining');
reloaded.storageEvent('fitstreak.workspace.v1.change.example');
assert.equal(reloaded.get('goal-input').value, 80);
get('search').value = 'cycling';
await get('search').fire('input');
assert.equal(get('history-list').children[0].children[1].children[0].textContent, 'No matching activities');
await get('clear-filters').fire('click');
assert.equal(get('search').value, '');
get('type-filter').value = 'Cycling';
await get('type-filter').fire('input');
assert.equal(get('history-list').children[0].children[1].children[0].textContent, 'No matching activities');
await get('clear-filters').fire('click');
get('date-from').value = api.daysAgo(2);
get('date-to').value = api.daysAgo(1);
await get('date-to').fire('input');
assert.equal(get('history-list').children[0].children[1].children[0].textContent, 'No matching activities');
await get('clear-filters').fire('click');
// Exercise the row action handlers generated by the dashboard.
const row = get('recent-list').children[0];
const actions = row.children[2].children;
await actions[0].fire('click');
get('entry-duration').value = '35';
await get('activity-form').fire('submit');
assert.equal(get('metric-minutes').textContent, '35 min');
await get('recent-list').children[0].children[2].children[1].fire('click');
assert.equal(get('delete-dialog').open, true);
await get('cancel-delete').fire('click');
assert.equal(get('metric-minutes').textContent, '35 min');
await get('recent-list').children[0].children[2].children[1].fire('click');
await get('confirm-delete').fire('click');
assert.equal(get('metric-minutes').textContent, '0 min');
await get('recent-list').children[1].fire('click');
assert.equal(get('metric-minutes').textContent, '155 min');
memory.set('fitstreak.workspace.v1', '{invalid');
assert.equal(boot().get('metric-minutes').textContent, '0 min');
memory.set('fitstreak.workspace.v1', JSON.stringify({ entries: [null, entry('good', today)], goal: -1 }));
assert.equal(boot().get('metric-minutes').textContent, '0 min');
assert.equal(JSON.parse(memory.get('fitstreak.workspace.v1')).entries[1].id, 'good');
// Isolated in-memory fixture, never browser storage.
memory.clear();
memory.set('fitstreak.workspace.v1', JSON.stringify({
  goal: 300,
  entries: Array.from({ length: 20000 }, (_, i) => entry('fixture-' + i, today, 20, i === 0 ? 'Cycling' : 'Walking'))
}));
const large = boot();
assert.equal(large.get('history-list').children.length, 50);
assert.equal(large.get('metric-count').textContent, 20000);
await large.get('next-page').fire('click');
assert.match(large.get('page-label').textContent, /Page 2 of 400/);
large.get('type-filter').value = 'Cycling';
await large.get('type-filter').fire('input');
assert.equal(large.get('history-list').children.length, 1);
large.get('date-from').value = api.daysAgo(-1);
await large.get('date-from').fire('input');
assert.equal(large.get('history-list').children[0].children[1].children[0].textContent, 'No matching activities');
await large.get('clear-filters').fire('click');
await large.get('add-activity').fire('click');
large.get('entry-date').value = today;
large.get('entry-type').value = 'Walking';
large.get('entry-duration').value = '10';
failWrites = true;
await large.get('activity-form').fire('submit');
assert.equal(large.get('activity-dialog').open, true);
assert.equal(large.get('metric-count').textContent, 20000);
failWrites = false;
console.log('Passed: syntax, security guards, dates, weekly totals, alerts, add, persistence, goal, search, edit, delete, and recovery.');

})().catch(error => { console.error(error); process.exitCode = 1; throw error; });
